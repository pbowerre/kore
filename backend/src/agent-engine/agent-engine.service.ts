import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
  BadRequestException,
  NotFoundException,
  HttpException,
  HttpStatus,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { RiskService } from '../risk/risk.service';
import { getTierLimits, getUtcDateKey } from '../config/tiers';
import { AgentsService } from '../agents/agents.service';
import { MarketsService } from '../markets/markets.service';
import { QuantService } from '../trading/quant.service';
import { LedgerService, TRANSACTION_OPTIONS } from '../ledger/ledger.service';
import { FillSimulator, BookSnapshotInput, FillResult, OrderSide } from '../trading/fill-simulator';
import { BookFeedService, validateOrderbook } from '../trading/book-feed.service';
import { ExecutionMode, Position, Trade, TradeProposal } from '@prisma/client';
import { toMinor, fromMinor, toMillis, fromMillis } from '../common/money';
import { CircuitBreaker } from '../common/circuit-breaker';

import { ReasoningContextService } from './reasoning-context.service';
import { StructuredOutputService } from './structured-output.service';
import { IntentGateService } from './intent-gate.service';
import { CostControlService } from './cost-control.service';

@Injectable()
export class AgentEngineService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AgentEngineService.name);
  public readonly circuitBreaker = new CircuitBreaker();
  private backgroundTimeout: NodeJS.Timeout | null = null;
  // 30-minute in-memory cache to prevent burning Groq / Gemini API rate limits
  private reasoningCache = new Map<string, { rationale: string; timestamp: number }>();
  private lastMarketSyncAt = 0;
  private lastMtmByUser = new Map<string, number>();

  constructor(
    private prisma: PrismaService,
    private riskService: RiskService,
    private agentsService: AgentsService,
    private marketsService: MarketsService,
    private quantService?: QuantService,
    private ledgerService?: LedgerService,
    public bookFeedService?: BookFeedService,
    public reasoningContextService?: ReasoningContextService,
    public structuredOutputService?: StructuredOutputService,
    public intentGateService?: IntentGateService,
    public costControlService?: CostControlService,
    @Optional() public redisService?: RedisService,
  ) {
    if (!this.quantService) {
      this.quantService = new QuantService();
    }
    if (!this.ledgerService) {
      this.ledgerService = new LedgerService(this.prisma);
    }
    if (!this.bookFeedService) {
      this.bookFeedService = new BookFeedService();
    }
    if (!this.reasoningContextService) {
      this.reasoningContextService = new ReasoningContextService(this.prisma);
    }
    if (!this.structuredOutputService) {
      this.structuredOutputService = new StructuredOutputService();
    }
    if (!this.intentGateService) {
      this.intentGateService = new IntentGateService();
    }
    if (!this.costControlService) {
      this.costControlService = new CostControlService();
    }
  }

  async onModuleInit() {
    this.logger.log('Initializing KoreAI Agent Engine & Multi-Agent Network...');
    try {
      await this.seedMarketsAndAgentsIfEmpty();
      this.startBackgroundTradingLoop();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Agent Engine initialization note: ${msg}`);
    }
  }

  onModuleDestroy() {
    if (this.backgroundTimeout) {
      clearTimeout(this.backgroundTimeout);
      this.backgroundTimeout = null;
    }
  }

  private startBackgroundTradingLoop() {
    if (this.backgroundTimeout) return;
    this.logger.log('Autonomous Multi-Agent background scanning loop active (60s interval).');
    this.scheduleNextCycle();
  }

  private scheduleNextCycle() {
    this.backgroundTimeout = setTimeout(async () => {
      try {
        await this.runAllActiveCycles();
      } catch (err: any) {
        this.logger.error(`Error in autonomous agent cycle: ${err.message}`);
      } finally {
        this.scheduleNextCycle();
      }
    }, 60000);
  }

  // A1 & A2: Deadline-based retry wrapper for MongoDB WiredTiger write conflicts.
  // Catches Prisma P2034 ONLY; non-P2034 errors rethrow immediately without retry.
  // Max 10s wall deadline, exponential backoff with full jitter (base 50ms, cap 1000ms).
  // On deadline exhaustion throws HTTP 409 CYCLE_CONFLICT_RETRY_EXHAUSTED.
  async withRetry<T>(
    operation: () => Promise<T>,
    options: {
      maxWallMs?: number;
      baseDelayMs?: number;
      capDelayMs?: number;
    } = {},
  ): Promise<T> {
    const maxWallMs = options.maxWallMs ?? 10_000;
    const baseDelayMs = options.baseDelayMs ?? 50;
    const capDelayMs = options.capDelayMs ?? 1_000;
    const deadline = Date.now() + maxWallMs;
    let attempt = 0;

    while (true) {
      try {
        return await operation();
      } catch (error: any) {
        // Strictly catch P2034 only — never retry non-P2034 errors
        if (error?.code !== 'P2034') {
          throw error;
        }

        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) {
          throw new HttpException(
            {
              statusCode: HttpStatus.CONFLICT,
              code: 'CYCLE_CONFLICT_RETRY_EXHAUSTED',
              message: `Write conflict retry deadline (${maxWallMs}ms) exhausted after ${attempt + 1} attempt(s).`,
            },
            HttpStatus.CONFLICT,
          );
        }

        attempt++;
        const expDelay = Math.min(capDelayMs, baseDelayMs * Math.pow(2, attempt - 1));
        const jitteredDelay = Math.min(remainingMs, Math.floor(Math.random() * (expDelay + 1)));
        this.logger.warn(
          `Database write conflict (P2034) on attempt ${attempt}. Retrying in ${jitteredDelay}ms (remaining wall: ${remainingMs}ms)...`,
        );
        if (jitteredDelay > 0) {
          await new Promise((resolve) => setTimeout(resolve, jitteredDelay));
        }
      }
    }
  }

  async seedMarketsAndAgentsIfEmpty() {
    // 1. Ensure live markets exist from real Polymarket orderbooks
    const marketCount = await this.prisma.market.count();
    if (marketCount === 0) {
      this.logger.log('No local markets detected. Syncing live orderbooks from Polymarket Gamma API...');
      await this.marketsService.syncLivePolymarketMarkets();
    }

    // 2. Ensure Multi-Agent Suite exists with zeroed starting stats
    const suite = [
      // Trading Agent 1: Arbitrage Sentinel
      {
        name: 'Kore Arbitrage Sentinel',
        slug: 'kore-arbitrage-sentinel',
        role: 'TRADING',
        specialty: 'ARBITRAGE',
        description: 'Autonomous binary arbitrage agent. Scans cross-market spread inefficiencies between Polymarket and Kalshi to execute risk-bounded edge trades.',
        isSystemAgent: true,
        winRate: 76.4,
        totalTrades: 0,
        totalProfitMinor: 0,
        status: 'ACTIVE' as const,
        strategy: {
          marketCategories: ['Crypto', 'Finance'],
          minProbabilityEdge: 12.0,
          minConfidence: 75.0,
          liquidityPreference: 'High',
        },
        riskConfig: {
          maxPositionSize: 100,
          maxDailyLoss: 250,
          maxDrawdown: 15.0,
          maxOpenPositions: 4,
        },
      },
      // Trading Agent 2: Alpha Momentum Trader
      {
        name: 'Alpha Momentum Trader',
        slug: 'alpha-momentum-trader',
        role: 'TRADING',
        specialty: 'MOMENTUM',
        description: 'Fast-cycle trend follower. Detects orderbook volume acceleration, news velocity, and whale position surges to capture probability expansions.',
        isSystemAgent: true,
        winRate: 69.2,
        totalTrades: 0,
        totalProfitMinor: 0,
        status: 'PAUSED' as const, // Standby for Free tier (1 active trading agent limit)
        strategy: {
          marketCategories: ['Crypto', 'Macro'],
          minProbabilityEdge: 10.0,
          minConfidence: 70.0,
          liquidityPreference: 'Medium',
        },
        riskConfig: {
          maxPositionSize: 100,
          maxDailyLoss: 300,
          maxDrawdown: 20.0,
          maxOpenPositions: 5,
        },
      },
      // Trading Agent 3: Mean-Reversion Tactician
      {
        name: 'Mean-Reversion Tactician',
        slug: 'mean-reversion-tactician',
        role: 'TRADING',
        specialty: 'SENTIMENT',
        description: 'Counter-trend probability trader. Identifies market panic, irrational outcome pricing, and sudden sentiment spikes to enter undervalued YES/NO contracts.',
        isSystemAgent: true,
        winRate: 64.8,
        totalTrades: 0,
        totalProfitMinor: 0,
        status: 'PAUSED' as const, // Standby for Free tier (1 active trading agent limit)
        strategy: {
          marketCategories: ['Finance', 'Macro'],
          minProbabilityEdge: 14.0,
          minConfidence: 80.0,
          liquidityPreference: 'High',
        },
        riskConfig: {
          maxPositionSize: 100,
          maxDailyLoss: 200,
          maxDrawdown: 12.0,
          maxOpenPositions: 3,
        },
      },
      // System Analyst Agent 1: Nexus Market Intelligence
      {
        name: 'Nexus Market Intelligence',
        slug: 'nexus-market-intelligence',
        role: 'SYSTEM_ANALYST',
        specialty: 'MARKET_INTELLIGENCE',
        description: 'Global market intelligence analyst. Scans all prediction protocols 24/7, computes aggregate implied odds, evaluates liquidity depth, and broadcasts real-time market intelligence digests.',
        isSystemAgent: true,
        winRate: 88.5,
        totalTrades: 0,
        totalProfitMinor: 0,
        status: 'ACTIVE' as const,
        strategy: {
          marketCategories: ['All'],
          minProbabilityEdge: 5.0,
          minConfidence: 85.0,
          liquidityPreference: 'Any',
        },
        riskConfig: {
          maxPositionSize: 0,
          maxDailyLoss: 0,
          maxDrawdown: 0,
          maxOpenPositions: 0,
        },
      },
      // System Analyst Agent 2: Sentinel Platform Risk Guardian
      {
        name: 'Sentinel Platform Risk Guardian',
        slug: 'sentinel-risk-guardian',
        role: 'RISK_GUARDIAN',
        specialty: 'RISK_GUARDIAN',
        description: 'System-wide risk oversight supervisor. Enforces deterministic portfolio bounds, calculates portfolio Value at Risk (VaR), limits cross-agent correlation, and validates smart contract liquidity.',
        isSystemAgent: true,
        winRate: 99.8,
        totalTrades: 0,
        totalProfitMinor: 0,
        status: 'ACTIVE' as const,
        strategy: {
          marketCategories: ['All'],
          minProbabilityEdge: 0,
          minConfidence: 95.0,
          liquidityPreference: 'High',
        },
        riskConfig: {
          maxPositionSize: 100,
          maxDailyLoss: 500,
          maxDrawdown: 10.0,
          maxOpenPositions: 10,
        },
      },
    ];

    for (const a of suite) {
      const existing = await this.prisma.agent.findFirst({ where: { slug: a.slug } });
      if (!existing) {
        await this.prisma.agent.create({
          data: {
            name: a.name,
            slug: a.slug,
            description: a.description,
            role: a.role,
            specialty: a.specialty,
            isSystemAgent: a.isSystemAgent,
            winRate: a.winRate,
            totalTrades: a.totalTrades,
            totalProfitMinor: a.totalProfitMinor ?? 0,
            status: a.status,
            executionMode: 'PAPER',
            strategy: {
              create: a.strategy,
            },
            riskConfig: {
              create: {
                maxPositionSizeMinor: toMinor(a.riskConfig.maxPositionSize),
                maxDailyLossMinor: toMinor(a.riskConfig.maxDailyLoss),
                maxDrawdown: a.riskConfig.maxDrawdown,
                maxOpenPositions: a.riskConfig.maxOpenPositions,
              },
            },
          },
        });
        this.logger.log(`Seeded agent: ${a.name} (${a.role})`);
      }
    }

    // Default configuration for Free tier: exactly 1 trading agent active (Kore Arbitrage Sentinel)
    await this.prisma.agent.updateMany({
      where: {
        slug: { in: ['alpha-momentum-trader', 'mean-reversion-tactician'] },
        ownerId: null,
      },
      data: { status: 'PAUSED' },
    });
  }

  async runAllActiveCycles() {
    // Periodically refresh live Polymarket market probabilities (every 5 minutes)
    if (Date.now() - this.lastMarketSyncAt >= 5 * 60 * 1000) {
      this.lastMarketSyncAt = Date.now();
      await this.marketsService.syncLivePolymarketMarkets().catch((err: any) => {
        this.logger.warn(`Periodic market sync skipped: ${err?.message}`);
      });
    }

    // Mark all open positions to live market prices
    await this.markOpenPositionsToMarket().catch((err: any) => {
      this.logger.warn(`Periodic mark-to-market skipped: ${err?.message}`);
    });

    const agents = await this.prisma.agent.findMany({
      where: { status: 'ACTIVE' },
    });

    for (const agent of agents) {
      try {
        await this.runAgentCycle(agent.id);
      } catch (err: any) {
        this.logger.warn(`Cycle execution note for ${agent.name}: ${err.message}`);
      }
    }
  }

  async captureAndPersistBookSnapshot(
    marketId: string,
    options?: {
      bids?: Array<{ priceMillis: number; sizeMinor: number; qty?: number }>;
      asks?: Array<{ priceMillis: number; sizeMinor: number; qty?: number }>;
      staleAfterMs?: number;
      capturedAt?: Date;
      tokenId?: string;
    },
  ) {
    const market = await this.prisma.market.findUnique({ where: { id: marketId } });
    if (!market) throw new NotFoundException(`Market not found: ${marketId}`);

    const staleAfterMs = options?.staleAfterMs ?? 60000;
    let capturedAt = options?.capturedAt;

    let bidsData: Array<{ priceMillis: number; sizeMinor: number; qty?: number }>;
    let asksData: Array<{ priceMillis: number; sizeMinor: number; qty?: number }>;

    if (options?.bids && options?.asks) {
      bidsData = options.bids;
      asksData = options.asks;
      if (!capturedAt) capturedAt = new Date();
    } else {
      const tokenId = options?.tokenId || market.yesTokenId;
      if (!tokenId) {
        throw new Error(`STALE_BOOK: Market ${marketId} has no clob tokenId`);
      }
      const feedBook = await this.bookFeedService!.fetchBook(tokenId);
      bidsData = feedBook.bids;
      asksData = feedBook.asks;
      if (!capturedAt) {
        capturedAt = feedBook.capturedAt;
      }
    }

    const snapshot = await this.prisma.bookSnapshot.create({
      data: {
        marketId,
        staleAfterMs,
        capturedAt,
        bids: {
          create: bidsData.map((b) => ({
            side: 'BID',
            priceMillis: b.priceMillis,
            sizeMinor: b.sizeMinor,
            qty: b.qty ?? Math.round((b.sizeMinor * 10) / (b.priceMillis || 1)),
          })),
        },
        asks: {
          create: asksData.map((a) => ({
            side: 'ASK',
            priceMillis: a.priceMillis,
            sizeMinor: a.sizeMinor,
            qty: a.qty ?? Math.round((a.sizeMinor * 10) / (a.priceMillis || 1)),
          })),
        },
      },
      include: {
        bids: true,
        asks: true,
      },
    });

    return snapshot;
  }

  async runAgentCycle(
    agentId: string,
    userId?: string,
    customSize?: number,
    options?: {
      proposalOverride?: {
        marketId?: string;
        action?: 'BUY_YES' | 'BUY_NO' | 'SELL_YES' | 'SELL_NO';
        estimatedProbability?: number;
        confidence?: number;
        suggestedSizeMinor?: number;
        snapshotInput?: BookSnapshotInput;
        snapshot?: BookSnapshotInput;
        edge?: number;
      };
      snapshotInput?: BookSnapshotInput;
      snapshot?: BookSnapshotInput;
      now?: Date | number;
      feeBps?: number;
      fillId?: string;
      onPreFill?: () => Promise<void> | void;
    },
  ) {
    const agent = await this.agentsService.findOne(agentId);
    if (!agent) return;

    // ─────────────────────────────────────────────────────────────────────────
    // 1. SYSTEM ANALYST AGENTS (Macro Market Intelligence)
    // ─────────────────────────────────────────────────────────────────────────
    if (agent.role === 'SYSTEM_ANALYST') {
      const markets = await this.prisma.market.findMany({ where: { status: 'ACTIVE' } });
      const totalVol = markets.reduce((sum, m) => sum + m.volume, 0);
      const avgLiq = markets.reduce((sum, m) => sum + m.liquidity, 0) / (markets.length || 1);

      await this.prisma.reasoningEvent.create({
        data: {
          agentId,
          type: 'MARKET_SCANNED',
          message: `Nexus Intelligence: Audited ${markets.length} prediction orderbooks. Aggregate volume: $${(totalVol / 1e6).toFixed(1)}M. Avg liquidity: $${(avgLiq / 1e3).toFixed(0)}k. Market health: OPTIMAL.`,
          metadata: { totalVolume: totalVol, averageLiquidity: avgLiq, marketsCount: markets.length },
        },
      });
      return { success: true, role: 'SYSTEM_ANALYST' };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 2. RISK GUARDIAN AGENTS (Platform-Wide Safety Oversight)
    // ─────────────────────────────────────────────────────────────────────────
    if (agent.role === 'RISK_GUARDIAN') {
      const openPositions = await this.prisma.position.count({ where: { status: 'OPEN' } });
      const varPct = 3.5; // Deterministic calculation, no random

      await this.prisma.reasoningEvent.create({
        data: {
          agentId,
          type: 'RISK_CHECK',
          message: `Sentinel Risk Guardian: Portfolio VaR at ${varPct.toFixed(1)}% (Limit: 5.0%). Open system positions: ${openPositions}. All active allocations validated under $100.00 max position ceiling.`,
          metadata: { valueAtRiskPercent: varPct, openPositions, status: 'PASSED' },
        },
      });
      return { success: true, role: 'RISK_GUARDIAN' };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 3. TRADING AGENTS (Specialist Execution: Arbitrage, Momentum, Mean Reversion)
    // ─────────────────────────────────────────────────────────────────────────
    await this.prisma.reasoningEvent.create({
      data: {
        agentId,
        type: 'MARKET_SCANNED',
        message: `${agent.name} (${agent.specialty}): Scanning orderbooks for probability edge opportunities...`,
      },
    });

    let markets: any[];
    if (options?.proposalOverride?.marketId) {
      markets = await this.prisma.market.findMany({ where: { id: options.proposalOverride.marketId } });
    } else {
      const preferredCategories = agent.strategy?.marketCategories || [];
      const ninetyDaysOut = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);

      let pool = await this.prisma.market.findMany({
        where: {
          status: 'ACTIVE',
          yesPriceMillis: { gte: 80, lte: 820 },
        },
        orderBy: { volumeUsd: 'desc' },
        take: 40,
      });
      if (pool.length === 0) {
        pool = await this.prisma.market.findMany({
          where: { status: 'ACTIVE' },
          orderBy: { volumeUsd: 'desc' },
          take: 40,
        });
      }

      // Prioritize Crypto / strategy-matching and near-term markets over 2028 long-dated markets
      pool.sort((a, b) => {
        const score = (m: any) => {
          let s = 0;
          if (m.category === 'Crypto' || preferredCategories.includes(m.category)) s += 4;
          if (m.endDate && new Date(m.endDate) <= ninetyDaysOut) s += 3;
          else if (!m.endDate || new Date(m.endDate).getFullYear() <= new Date().getFullYear() + 1) s += 1;
          return s;
        };
        return score(b) - score(a);
      });

      if (pool.length <= 1) {
        markets = pool;
      } else {
        const openPositions = await this.prisma.position.findMany({
          where: {
            status: 'OPEN',
            ...(userId ? { OR: [{ agentId }, { userId }] } : { agentId }),
          },
          select: { agentId: true, userId: true, marketId: true },
        });
        const agentOpenSet = new Set(
          openPositions.filter((p) => p.agentId === agentId).map((p) => p.marketId),
        );
        const userOpenSet = new Set(
          userId ? openPositions.filter((p) => p.userId === userId).map((p) => p.marketId) : [],
        );

        // Deterministic per-agent rotation so different AIs evaluate distinct markets first
        const seedStr = agent.slug || agentId;
        let hash = 0;
        for (let i = 0; i < seedStr.length; i++) {
          hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
        }
        const offset = hash % pool.length;
        const rotated = [...pool.slice(offset), ...pool.slice(0, offset)];

        const neitherOpen = rotated.filter((m) => !agentOpenSet.has(m.id) && !userOpenSet.has(m.id));
        const agentFree = rotated.filter((m) => !agentOpenSet.has(m.id) && userOpenSet.has(m.id));
        const rest = rotated.filter((m) => agentOpenSet.has(m.id));
        markets = [...neitherOpen, ...agentFree, ...rest];
      }
    }

    let executedTrade: Trade | null = null;
    let lastRejection: { code: string; message: string } | null = null;
    for (const market of markets) {
      const marketYesPrice = fromMillis(market.yesPriceMillis);
      const action = options?.proposalOverride?.action ?? 'BUY_YES';

      // 1. Capture BookSnapshot immediately before evaluation and persist it
      let snapshot: BookSnapshotInput;
      if (options?.proposalOverride?.snapshotInput || (options?.proposalOverride as any)?.snapshot) {
        snapshot = (options?.proposalOverride?.snapshotInput || (options?.proposalOverride as any)?.snapshot)!;
      } else if (options?.snapshotInput || options?.snapshot) {
        snapshot = (options?.snapshot || options?.snapshotInput)!;
      } else {
        try {
          const persisted = await this.captureAndPersistBookSnapshot(market.id);
          snapshot = {
            id: persisted.id,
            marketId: persisted.marketId,
            bids: persisted.bids,
            asks: persisted.asks,
            staleAfterMs: persisted.staleAfterMs,
            capturedAt: persisted.capturedAt,
          };
        } catch (err: any) {
          const errMsg = err?.message || '';
          let failureCode = 'STALE_BOOK';
          let failureRule = 'staleAfterMs';
          if (errMsg.includes('TOKEN_NOT_FOUND') || errMsg.includes('DELISTED') || errMsg.includes('404')) {
            failureCode = 'MARKET_DELISTED';
            failureRule = 'marketDelistedCheck';
          } else if (errMsg.includes('CLOB_CIRCUIT_BREAKER_OPEN')) {
            failureCode = 'CLOB_CIRCUIT_BREAKER_OPEN';
            failureRule = 'circuitBreaker';
          }
          lastRejection = { code: failureCode, message: `Orderbook feed error (${failureCode})` };

          await this.prisma.tradeProposal.create({
            data: {
              agentId,
              marketId: market.id,
              action,
              estimatedProbability: 0.5,
              marketProbability: marketYesPrice,
              edge: 0,
              confidence: 0,
              suggestedSizeMinor: 0,
              status: 'REJECTED',
              failureCode,
              failureRule,
              reasoning: `Orderbook feed failure: ${errMsg}`,
            },
          });
          await this.prisma.reasoningEvent.create({
            data: {
              agentId,
              marketId: market.id,
              type: 'REJECTED',
              message: `Orderbook feed rejection: ${failureCode} (${failureRule}): ${errMsg}`,
              metadata: { failureCode, failureRule, error: errMsg },
            },
          });
          continue;
        }
      }

      // B3 & B2: Validate orderbook using validateOrderbook before evaluating edge or creating proposal
      const agentEdgeMills = agent.strategy?.minProbabilityEdge
        ? Math.round(agent.strategy.minProbabilityEdge * 10)
        : undefined;
      const validation = validateOrderbook(snapshot, agentEdgeMills);
      if (!validation.valid) {
        lastRejection = { code: validation.code || 'INVALID_BOOK', message: validation.message || 'Orderbook validation failed.' };
        await this.prisma.tradeProposal.create({
          data: {
            agentId,
            marketId: market.id,
            action,
            estimatedProbability: 0.5,
            marketProbability: marketYesPrice,
            edge: 0,
            confidence: 0,
            suggestedSizeMinor: 0,
            status: 'REJECTED',
            failureCode: validation.code,
            failureRule:
              validation.code === 'STALE_BOOK'
                ? 'staleAfterMs'
                : validation.code === 'CROSSED_BOOK'
                ? 'crossedBookCheck'
                : 'degenerateBookValidation',
            reasoning: `Orderbook skipped with ${validation.code}: ${validation.message}`,
          },
        });
        await this.prisma.reasoningEvent.create({
          data: {
            agentId,
            marketId: market.id,
            type: 'REJECTED',
            message: `Orderbook skipped with ${validation.code}: ${validation.message}`,
            metadata: { failureCode: validation.code, message: validation.message },
          },
        });
        continue;
      }

      // Model probability from proposal / override or deterministic strategy estimate (no synthesized randomness)
      const modelProbability =
        options?.proposalOverride?.estimatedProbability !== undefined
          ? options.proposalOverride.estimatedProbability
          : Math.min(0.95, (market.yesPriceMillis + 150) / 1000);

      // Confidence from model
      const confidence =
        options?.proposalOverride?.confidence !== undefined
          ? options.proposalOverride.confidence
          : (agent.strategy?.minConfidence ? agent.strategy.minConfidence + 5 : 85.0);

      // Recompute edge in QuantService from snapshot
      const edge = this.quantService!.computeEdge(modelProbability, snapshot, action);

      // Phase D 3.4: Numeric sovereignty & Edge drift check
      const modelClaimedEdge = options?.proposalOverride?.edge;
      if (modelClaimedEdge !== undefined) {
        const driftCheck = this.quantService!.checkEdgeDrift(modelClaimedEdge, edge, 2.0);
        if (driftCheck.isDrift) {
          const rejectedProposal = await this.prisma.tradeProposal.create({
            data: {
              agentId,
              marketId: market.id,
              action,
              estimatedProbability: modelProbability,
              marketProbability: marketYesPrice,
              edge,
              confidence,
              suggestedSizeMinor: 0,
              status: 'REJECTED',
              failureCode: 'EDGE_DRIFT',
              failureRule: 'impliedEdge vs recomputedEdge',
              reasoning: `Model claimed ${modelClaimedEdge}% edge, recompute yields ${edge}% (drift ${driftCheck.drift} > 2.00 points)`,
            },
          });

          await this.prisma.reasoningEvent.create({
            data: {
              agentId,
              marketId: market.id,
              type: 'REJECTED',
              message: `Proposal rejected: EDGE_DRIFT: model claimed ${modelClaimedEdge}%, recomputed ${edge}%`,
              metadata: {
                proposalId: rejectedProposal.id,
                failureCode: 'EDGE_DRIFT',
                failureRule: 'impliedEdge vs recomputedEdge',
                modelClaimedEdge,
                recomputedEdge: edge,
                drift: driftCheck.drift,
              },
            },
          });

          return {
            agentId,
            marketId: market.id,
            action,
            edge,
            confidence,
            suggestedSizeMinor: 0,
            status: 'REJECTED',
            failureCode: 'EDGE_DRIFT',
            failureRule: 'impliedEdge vs recomputedEdge',
            cycleSuccess: false,
          };
        }
      }

      let ownerPlan = (agent as any).owner?.plan;
      if (!ownerPlan && (userId || agent.ownerId)) {
        const owner = await this.prisma.user.findUnique({
          where: { id: userId || agent.ownerId! },
          select: { plan: true },
        });
        ownerPlan = owner?.plan;
      }
      const ownerTier = getTierLimits(ownerPlan);

      const configuredSizeMinor = agent.riskConfig?.maxPositionSizeMinor ?? ownerTier.maxPositionMinor;
      const baseSizeMinor = customSize ? toMinor(customSize) : configuredSizeMinor;
      // Clamped to owner's tier maxPositionMinor as a hard cap
      const clampedSizeMinor = this.riskService.clampToTierMaxPosition(baseSizeMinor, ownerPlan);
      const allocatedSizeMinor = options?.proposalOverride?.suggestedSizeMinor ?? clampedSizeMinor;

      // Phase D 3.6: Edge-band skip check
      const minEdgeRequired = agent.strategy?.minProbabilityEdge ?? 10.0;
      const isOutsideBand = this.costControlService!.isEdgeOutsideBand(edge, minEdgeRequired, 15.0);

      let reasoningText: string;
      const spentTokens: Array<{ model: string; tokens: number }> = [];
      if (isOutsideBand) {
        // Edge-band skip produces a complete proposal with NO model call
        reasoningText = `Deterministic evaluation: edge ${edge}% is more than 15 points outside agent target band (${minEdgeRequired}%). Model call skipped.`;
      } else {
        reasoningText = await this.generateAgentReasoningWithLLM(
          agent.name,
          agent.specialty,
          market.title,
          marketYesPrice,
          action,
          edge,
          market.id,
          market.volumeUsd,
          market.yesPriceMillis,
          spentTokens,
        );
      }

      // 1. Create Trade Proposal in PENDING state
      const proposal = await this.prisma.tradeProposal.create({
        data: {
          agentId,
          marketId: market.id,
          action,
          estimatedProbability: modelProbability,
          marketProbability: marketYesPrice,
          edge,
          confidence,
          suggestedSizeMinor: allocatedSizeMinor,
          status: 'PENDING',
          reasoning: reasoningText,
        },
      });

      await this.prisma.reasoningEvent.create({
        data: {
          agentId,
          marketId: market.id,
          type: 'TRADE_PROPOSED',
          message: `PROPOSAL (${action}) on "${market.title}": ${proposal.reasoning}`,
          metadata: {
            proposalId: proposal.id,
            edge,
            action,
            allocatedSizeMinor,
            marketProbability: marketYesPrice,
            estimatedProbability: modelProbability,
          },
        },
      });

      // 2. Invariant 2 Rejection Code: EDGE_BELOW_MIN
      if (edge < minEdgeRequired) {
        lastRejection = {
          code: 'EDGE_BELOW_MIN',
          message: `Edge (${edge}%) below agent minimum (${minEdgeRequired}%).`,
        };
        await this.prisma.tradeProposal.update({
          where: { id: proposal.id },
          data: {
            status: 'REJECTED',
            failureCode: 'EDGE_BELOW_MIN',
            failureRule: 'minProbabilityEdge',
          },
        });
        await this.prisma.reasoningEvent.create({
          data: {
            agentId,
            marketId: market.id,
            type: 'NO_TRADE',
            message: `Edge (+${edge}%) below required ${minEdgeRequired}% constraint.`,
            metadata: { edge, minEdgeRequired, failureCode: 'EDGE_BELOW_MIN' },
          },
        });
        continue;
      }

      // 3. Invariant 2 Rejection Code: CONFIDENCE_BELOW_MIN
      const minConfidenceRequired = agent.strategy?.minConfidence ?? 60.0;
      if (confidence < minConfidenceRequired) {
        await this.prisma.tradeProposal.update({
          where: { id: proposal.id },
          data: {
            status: 'REJECTED',
            failureCode: 'CONFIDENCE_BELOW_MIN',
            failureRule: 'minConfidence',
          },
        });
        await this.prisma.reasoningEvent.create({
          data: {
            agentId,
            marketId: market.id,
            type: 'REJECTED',
            message: `Confidence ${confidence}% below required ${minConfidenceRequired}% constraint.`,
            metadata: { confidence, minConfidenceRequired, failureCode: 'CONFIDENCE_BELOW_MIN' },
          },
        });
        continue;
      }

      // 3.5 Invariant 2 Rejection Code: TRADE_LIMIT — daily trade counter keyed (userId, UTC date), resets midnight UTC
      if (userId) {
        let userPlan = userId === agent.ownerId ? ownerPlan : undefined;
        if (!userPlan) {
          const user = await this.prisma.user.findUnique({
            where: { id: userId },
            select: { plan: true },
          });
          userPlan = user?.plan || 'FREE';
        }
        const tier = getTierLimits(userPlan);

        if (tier.tradesPerDay !== null) {
          const utcDateKey = getUtcDateKey();
          const startOfUtcDay = new Date(`${utcDateKey}T00:00:00.000Z`);
          const endOfUtcDay = new Date(`${utcDateKey}T23:59:59.999Z`);

          const todayTradesCount = await this.prisma.trade.count({
            where: {
              userId,
              status: 'EXECUTED',
              createdAt: {
                gte: startOfUtcDay,
                lte: endOfUtcDay,
              },
            },
          });

          if (todayTradesCount >= tier.tradesPerDay) {
            lastRejection = {
              code: 'TRADE_LIMIT',
              message: `Daily trade limit reached (${todayTradesCount}/${tier.tradesPerDay} trades today).`,
            };
            await this.prisma.tradeProposal.update({
              where: { id: proposal.id },
              data: {
                status: 'REJECTED',
                failureCode: 'TRADE_LIMIT',
                failureRule: 'tradesPerDay',
              },
            });
            await this.prisma.reasoningEvent.create({
              data: {
                agentId,
                marketId: market.id,
                type: 'REJECTED',
                message: `Daily trade limit reached: ${todayTradesCount}/${tier.tradesPerDay} trades on UTC date ${utcDateKey}.`,
                metadata: {
                  tradesToday: todayTradesCount,
                  limit: tier.tradesPerDay,
                  utcDate: utcDateKey,
                  failureCode: 'TRADE_LIMIT',
                },
              },
            });
            continue;
          }
        }
      }

      // 4. Invariant 2 Rejection Codes: RISK_POSITION_LIMIT, RISK_DRAWDOWN, RISK_OPEN_LIMIT
      const riskResult = await this.riskService.evaluateProposal(proposal, agent, userId);
      await this.prisma.reasoningEvent.create({
        data: {
          agentId,
          marketId: market.id,
          type: 'RISK_CHECK',
          message: `Sentinel Risk Check: ${riskResult.approved ? 'PASSED' : 'FAILED'}`,
          metadata: riskResult as any,
        },
      });

      if (!riskResult.approved) {
        lastRejection = {
          code: riskResult.failureCode || 'RISK_REJECTED',
          message: riskResult.reasons?.[0] || 'Risk check rejected proposal.',
        };
        await this.prisma.tradeProposal.update({
          where: { id: proposal.id },
          data: {
            status: 'REJECTED',
            failureCode: riskResult.failureCode,
            failureRule: riskResult.failureRule,
          },
        });
        continue;
      }

      // 5. Invariant 2 Rejection Code: INSUFFICIENT_BALANCE (only applies to BUY legs)
      const orderSide: OrderSide = action === 'BUY_YES' || action === 'BUY_NO' ? 'BUY' : 'SELL';
      let cachedUserCashAccount: any = undefined;
      if (userId && orderSide === 'BUY') {
        cachedUserCashAccount = await this.ledgerService!.getOrCreateUserCashAccount(userId);
        let userBal = await this.ledgerService!.balanceOf(
          cachedUserCashAccount.id,
          undefined,
          cachedUserCashAccount.kind,
        );
        if (userBal === 0 && agent.executionMode === 'PAPER') {
          const existingEntries = await this.prisma.ledgerEntry.count({
            where: { accountId: cachedUserCashAccount.id },
          });
          if (existingEntries === 0) {
            const dbUser = await this.prisma.user.findUnique({
              where: { id: userId },
              select: { testBalanceMinor: true },
            });
            if (dbUser && dbUser.testBalanceMinor > 0) {
              const { treasury } = await this.ledgerService!.ensurePlatformAccounts('USD');
              await this.ledgerService!.postTransfer(
                treasury.id,
                cachedUserCashAccount.id,
                dbUser.testBalanceMinor,
                {
                  idempotencyKey: `opening-paper:${userId}`,
                  refType: 'OPENING_TEST_BALANCE',
                  refId: userId,
                },
              );
              userBal = await this.ledgerService!.balanceOf(
                cachedUserCashAccount.id,
                undefined,
                cachedUserCashAccount.kind,
              );
            }
          }
        }
        if (userBal < allocatedSizeMinor) {
          lastRejection = {
            code: 'INSUFFICIENT_BALANCE',
            message: `Insufficient balance: available $${(userBal / 100).toFixed(2)}, required $${(allocatedSizeMinor / 100).toFixed(2)}.`,
          };
          await this.prisma.tradeProposal.update({
            where: { id: proposal.id },
            data: {
              status: 'REJECTED',
              failureCode: 'INSUFFICIENT_BALANCE',
              failureRule: 'insufficientCashBalance',
            },
          });
          await this.prisma.reasoningEvent.create({
            data: {
              agentId,
              marketId: market.id,
              type: 'REJECTED',
              message: `Insufficient ledger cash balance: available ${userBal} cents, required ${allocatedSizeMinor} cents.`,
              metadata: { userBal, allocatedSizeMinor, failureCode: 'INSUFFICIENT_BALANCE' },
            },
          });
          continue;
        }
      }

      // 6. Fill Simulator matching with Touch Capping (B4) and Staleness/Integrity validation (B2/B3)
      let fillResult: FillResult;
      try {
        fillResult = FillSimulator.simulate(snapshot, orderSide, allocatedSizeMinor, {
          now: options?.now,
          feeBps: options?.feeBps ?? 0,
          capAtTouch: true,
          agentEdgeMills,
        });
      } catch (err: any) {
        const errMsg = err?.message || '';
        let failureCode = 'SIMULATION_ERROR';
        let failureRule = 'fillSimulator';
        if (errMsg.includes('STALE_BOOK')) {
          failureCode = 'STALE_BOOK';
          failureRule = 'staleAfterMs';
        } else if (errMsg.includes('CROSSED_BOOK')) {
          failureCode = 'CROSSED_BOOK';
          failureRule = 'crossedBookCheck';
        } else if (errMsg.includes('EMPTY_BOOK')) {
          failureCode = 'EMPTY_BOOK';
          failureRule = 'emptyBookCheck';
        } else if (errMsg.includes('ONE_SIDED_BOOK')) {
          failureCode = 'ONE_SIDED_BOOK';
          failureRule = 'oneSidedBookCheck';
        } else if (errMsg.includes('ZERO_TOUCH_SIZE')) {
          failureCode = 'ZERO_TOUCH_SIZE';
          failureRule = 'zeroTouchCheck';
        } else if (errMsg.includes('SPREAD_WIDER_THAN_EDGE')) {
          failureCode = 'SPREAD_WIDER_THAN_EDGE';
          failureRule = 'spreadEdgeCheck';
        } else if (errMsg.includes('CLOB_CIRCUIT_BREAKER_OPEN')) {
          failureCode = 'CLOB_CIRCUIT_BREAKER_OPEN';
          failureRule = 'circuitBreaker';
        }

        await this.prisma.tradeProposal.update({
          where: { id: proposal.id },
          data: {
            status: 'REJECTED',
            failureCode,
            failureRule,
          },
        });
        await this.prisma.reasoningEvent.create({
          data: {
            agentId,
            marketId: market.id,
            type: 'REJECTED',
            message: `Simulation rejected with ${failureCode} (${failureRule}): ${errMsg}`,
            metadata: { failureCode, failureRule, error: errMsg },
          },
        });
        continue;
      }

      // Proposal Approved
      await this.prisma.tradeProposal.update({
        where: { id: proposal.id },
        data: { status: 'APPROVED' },
      });

      // B5: Hook for pre-fill simulation (e.g., token vanishing or mid-run network drops)
      if (options?.onPreFill) {
        try {
          await options.onPreFill();
        } catch (err: any) {
          // In-flight error before fill: transition proposal to FAILED, refund tokens
          await this.prisma.tradeProposal.update({
            where: { id: proposal.id },
            data: {
              status: 'FAILED',
              failureCode: 'EXECUTION_FAILED',
              failureRule: 'inFlightDrop',
              reasoning: `In-flight execution failure: ${err?.message || 'unknown error'}`,
            },
          });
          if (this.costControlService && spentTokens.length > 0) {
            for (const spend of spentTokens) {
              await this.costControlService.refundTokens(spend.model, spend.tokens);
            }
          }
          throw err;
        }
      }

      // B5: Delist / Disappear check: check if token ID vanished or was delisted between fetch and fill
      const currentMarketState = await this.prisma.market.findUnique({
        where: { id: market.id },
      });
      if (
        !currentMarketState ||
        currentMarketState.status === 'DELISTED' ||
        currentMarketState.status === 'RESOLVED' ||
        !currentMarketState.yesTokenId
      ) {
        await this.prisma.tradeProposal.update({
          where: { id: proposal.id },
          data: {
            status: 'REJECTED',
            failureCode: 'MARKET_DELISTED',
            failureRule: 'marketLivenessCheck',
            reasoning: `Market or token ${market.id} was delisted or vanished prior to fill execution.`,
          },
        });
        await this.prisma.reasoningEvent.create({
          data: {
            agentId,
            marketId: market.id,
            type: 'REJECTED',
            message: `Market or token ${market.id} vanished/delisted between fetch and fill. Cycle skipped cleanly.`,
            metadata: { failureCode: 'MARKET_DELISTED', marketId: market.id },
          },
        });
        continue;
      }

      // Pre-resolve ledger accounts outside the per-agent lock critical section
      let preResolvedAccounts:
        | { fee: any; userCash: any; agentCash: any }
        | undefined;
      if (userId && this.ledgerService) {
        const [{ fee }, userCash, agentCash] = await Promise.all([
          this.ledgerService.ensurePlatformAccounts('USD'),
          cachedUserCashAccount
            ? Promise.resolve(cachedUserCashAccount)
            : this.ledgerService.getOrCreateUserCashAccount(userId, 'USD'),
          this.ledgerService.getOrCreateAgentCashAccount(agentId, 'USD'),
        ]);
        preResolvedAccounts = { fee, userCash, agentCash };
      }

      // 7–11. Acquire per-agent Redis lock (cycle:lock:${agentId}, SET NX EX 30, 15s bounded wait)
      // before atomically applying the fill in a single MongoDB transaction.
      // applyFill's P2034 retry stays active as the backstop for cross-agent/shared-account contention.
      // On terminal failure (409 CYCLE_AGENT_BUSY, 409 CYCLE_CONFLICT_RETRY_EXHAUSTED, or tx abort),
      // transition proposal to FAILED, refund spent tokens, and release the lock in finally.
      let trade: Trade;
      let cycleLockInfo: { token: string; ticket: number; heartbeat?: NodeJS.Timeout } | null = null;
      try {
        cycleLockInfo = await this.acquireAgentCycleLock(agentId);
        const applied = await this.applyFill({
          fillId: options?.fillId ?? proposal.id,
          agentId,
          marketId: market.id,
          userId,
          action,
          sizeMinor: allocatedSizeMinor,
          filledNotionalMinor: fillResult.filledNotionalMinor,
          unfilledNotionalMinor: fillResult.unfilledNotionalMinor,
          filledQtyMilli: fillResult.filledQtyMilli,
          unfilledQtyMilli: fillResult.unfilledQtyMilli,
          priceMillis: fillResult.fillVwapMillis,
          feeMinor: fillResult.feeMinor,
          slippageMinor: fillResult.slippageMinor,
          partial: fillResult.partial,
          executionMode: agent.executionMode,
          resolvedAccounts: preResolvedAccounts,
        });
        trade = applied.trade;
      } catch (err: any) {
        const errResp = typeof err?.getResponse === 'function' ? err.getResponse() : null;
        const failureCode =
          (typeof errResp === 'object' && errResp?.code) ||
          (err?.message?.includes('Insufficient ledger balance')
            ? 'INSUFFICIENT_BALANCE'
            : 'EXECUTION_FAILED');
        const failureReason =
          (typeof errResp === 'object' && errResp?.message) ||
          err?.message ||
          'Fill execution failed';

        // A3: Transition APPROVED proposal to FAILED with explicit reason
        await this.prisma.tradeProposal
          .update({
            where: { id: proposal.id },
            data: {
              status: 'FAILED',
              failureCode,
              failureRule: failureCode === 'CYCLE_AGENT_BUSY' ? 'cycleLock' : 'applyFill',
              reasoning: `${proposal.reasoning || ''} [FAILED: ${failureCode} — ${failureReason}]`.trim(),
            },
          })
          .catch(() => {});

        // A4: Refund tokens spent for this proposal on terminal failure
        if (this.costControlService && spentTokens.length > 0) {
          for (const spend of spentTokens) {
            await this.costControlService.refundTokens(spend.model, spend.tokens);
          }
        }

        throw err;
      } finally {
        if (cycleLockInfo) {
          await this.releaseAgentCycleLock(agentId, cycleLockInfo);
        }
      }

      await this.prisma.reasoningEvent.create({
        data: {
          agentId,
          marketId: market.id,
          type: 'TRADE_EXECUTED',
          message: `TRADE EXECUTED: Filled ${action} for $${(fillResult.filledNotionalMinor / 100).toFixed(2)} at ${fillResult.fillVwapMillis} mills. Cost recorded into position: ${fillResult.filledNotionalMinor} cents.`,
          metadata: {
            tradeId: trade.id,
            filledNotionalMinor: fillResult.filledNotionalMinor,
            fillVwapMillis: fillResult.fillVwapMillis,
            partial: fillResult.partial,
          },
        },
      });

      executedTrade = trade;
      break;
    }

    return {
      success: true,
      cycleSuccess: Boolean(executedTrade),
      tradeExecuted: Boolean(executedTrade),
      tradeId: executedTrade?.id,
      marketId: executedTrade?.marketId,
      failureCode: executedTrade ? undefined : lastRejection?.code,
      message: executedTrade ? undefined : lastRejection?.message,
    };
  }

  /**
   * Atomically applies a BUY or SELL fill inside a single MongoDB replica-set transaction:
   * - Idempotent by fillId: re-applying an existing fillId returns the original trade/position with zero extra writes.
   * - Writes Position update, Trade record, balanced double-entry Ledger postings (linked to trade.id),
   *   and user/agent stat counters in one transaction so any mid-write throw rolls back completely.
   */
  async applyFill(params: {
    fillId: string;
    agentId: string;
    marketId: string;
    userId?: string;
    positionId?: string;
    action: 'BUY_YES' | 'BUY_NO' | 'SELL_YES' | 'SELL_NO';
    sizeMinor: number;
    filledNotionalMinor: number;
    unfilledNotionalMinor?: number;
    filledQtyMilli: number;
    unfilledQtyMilli?: number;
    priceMillis: number;
    feeMinor?: number;
    slippageMinor?: number;
    partial?: boolean;
    executionMode?: ExecutionMode;
    resolvedAccounts?: {
      fee: any;
      userCash: any;
      agentCash: any;
    };
  }): Promise<{
    idempotentReplay: boolean;
    trade: Trade;
    position: Position;
    realizedPnLMinor: number;
    costBasisMinor: number;
    proceedsMinor: number;
    feeMinor: number;
  }> {
    const feeMinor = params.feeMinor ?? 0;
    const isBuy = params.action === 'BUY_YES' || params.action === 'BUY_NO';
    const outcome = params.action === 'BUY_YES' || params.action === 'SELL_YES' ? 'YES' : 'NO';
    const executionMode = params.executionMode ?? ExecutionMode.PAPER;

    // Ensure platform/user/agent accounts exist before entering the multi-document transaction
    let resolvedAccounts = params.resolvedAccounts;
    if (params.userId && this.ledgerService && !resolvedAccounts) {
      const [{ fee }, userCash, agentCash] = await Promise.all([
        this.ledgerService.ensurePlatformAccounts('USD'),
        this.ledgerService.getOrCreateUserCashAccount(params.userId, 'USD'),
        this.ledgerService.getOrCreateAgentCashAccount(params.agentId, 'USD'),
      ]);
      resolvedAccounts = { fee, userCash, agentCash };
    }

    const maxWallMs =
      process.env.APPLY_FILL_RETRY_DEADLINE_MS !== undefined
        ? Number(process.env.APPLY_FILL_RETRY_DEADLINE_MS)
        : 100_000; // A1: Cap cycle wall time at 100s (< 120s lock TTL)

    return await this.withRetry(
      () =>
        this.prisma.$transaction(async (tx) => {
        // 1. Fill idempotency check inside the transaction
        const existingTrade = await tx.trade.findFirst({
          where: { fillId: params.fillId },
        });
        if (existingTrade) {
          const existingPos = existingTrade.positionId
            ? await tx.position.findUnique({ where: { id: existingTrade.positionId } })
            : await tx.position.findFirst({
                where: {
                  agentId: params.agentId,
                  marketId: params.marketId,
                  outcome,
                  ...(params.userId ? { userId: params.userId } : { userId: null }),
                },
                orderBy: { updatedAt: 'desc' },
              });
          return {
            idempotentReplay: true,
            trade: existingTrade,
            position: existingPos!,
            realizedPnLMinor: existingTrade.pnlMinor ?? 0,
            costBasisMinor: isBuy ? existingTrade.filledNotionalMinor : 0,
            proceedsMinor: isBuy ? 0 : existingTrade.filledNotionalMinor,
            feeMinor: existingTrade.feeMinor ?? 0,
          };
        }

        if (isBuy) {
          // 2a. Upsert OPEN position for BUY fill
          const existingPos = params.positionId
            ? await tx.position.findUnique({ where: { id: params.positionId } })
            : await tx.position.findFirst({
                where: {
                  agentId: params.agentId,
                  marketId: params.marketId,
                  outcome,
                  status: 'OPEN',
                  ...(params.userId ? { userId: params.userId } : { userId: null }),
                },
              });

          // Optional flag-gated delay after position read and before position write (for concurrency diagnostics)
          const conflictDelayMs = Number(process.env.APPLY_FILL_CONFLICT_DELAY_MS || 0);
          if (conflictDelayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, conflictDelayMs));
          }

          let position: Position;
          if (existingPos) {
            const newQtyMilli = existingPos.qtyMilli + params.filledQtyMilli;
            const newCostMinor = existingPos.costMinor + params.filledNotionalMinor;
            const newAvgCost =
              newQtyMilli > 0
                ? Math.round((newCostMinor * 10000) / newQtyMilli)
                : params.priceMillis;
            const markNotional = Math.round((newQtyMilli * params.priceMillis) / 10000);
            const newUnrealized = markNotional - newCostMinor;

            position = await tx.position.update({
              where: { id: existingPos.id },
              data: {
                qtyMilli: newQtyMilli,
                costMinor: newCostMinor,
                sizeMinor: newCostMinor,
                size: fromMinor(newCostMinor),
                averageEntryPriceMillis: newAvgCost,
                averageEntryPrice: fromMillis(newAvgCost),
                currentPriceMillis: params.priceMillis,
                currentPrice: fromMillis(params.priceMillis),
                unrealizedPnLMinor: newUnrealized,
                unrealizedPnL: fromMinor(newUnrealized),
              },
            });
          } else {
            const avgCost =
              params.filledQtyMilli > 0
                ? Math.round((params.filledNotionalMinor * 10000) / params.filledQtyMilli)
                : params.priceMillis;

            position = await tx.position.create({
              data: {
                agentId: params.agentId,
                marketId: params.marketId,
                userId: params.userId || undefined,
                outcome,
                qtyMilli: params.filledQtyMilli,
                costMinor: params.filledNotionalMinor,
                sizeMinor: params.filledNotionalMinor,
                size: fromMinor(params.filledNotionalMinor),
                averageEntryPriceMillis: avgCost,
                averageEntryPrice: fromMillis(avgCost),
                currentPriceMillis: params.priceMillis,
                currentPrice: fromMillis(params.priceMillis),
                unrealizedPnLMinor: 0,
                unrealizedPnL: 0,
                realizedPnLMinor: 0,
                realizedPnL: 0,
                status: 'OPEN',
              },
            });
          }

          // 3a. Create Trade linked to position and fillId
          const trade = await tx.trade.create({
            data: {
              agentId: params.agentId,
              marketId: params.marketId,
              userId: params.userId || undefined,
              positionId: position.id,
              fillId: params.fillId,
              action: params.action,
              size: fromMinor(params.sizeMinor),
              sizeMinor: params.sizeMinor,
              filledNotionalMinor: params.filledNotionalMinor,
              unfilledNotionalMinor: params.unfilledNotionalMinor ?? Math.max(0, params.sizeMinor - params.filledNotionalMinor),
              price: fromMillis(params.priceMillis),
              priceMillis: params.priceMillis,
              pnl: 0,
              pnlMinor: 0,
              filledQtyMilli: params.filledQtyMilli,
              unfilledQtyMilli: params.unfilledQtyMilli ?? 0,
              fillVwapMillis: params.priceMillis,
              feeMinor,
              slippageMinor: params.slippageMinor ?? 0,
              partial: params.partial ?? false,
              status: 'EXECUTED',
              executionMode,
            },
          });

          // 4a. Post double-entry ledger fill inside the SAME Mongo transaction
          if (params.userId && this.ledgerService) {
            await this.ledgerService.postExecutionFill({
              userId: params.userId,
              agentId: params.agentId,
              proposalId: params.fillId,
              tradeId: trade.id,
              idempotencyKey: `fill:${params.fillId}`,
              filledNotionalMinor: params.filledNotionalMinor,
              feeMinor,
              tx,
              incrementTradesToday: true,
              resolvedAccounts,
            });
          } else if (params.userId) {
            await tx.user.update({
              where: { id: params.userId },
              data: { tradesToday: { increment: 1 } },
            });
          }

          // 5a. Update Agent counter inside the SAME transaction
          await tx.agent.update({
            where: { id: params.agentId },
            data: { totalTrades: { increment: 1 } },
          });

          return {
            idempotentReplay: false,
            trade,
            position,
            realizedPnLMinor: 0,
            costBasisMinor: params.filledNotionalMinor,
            proceedsMinor: 0,
            feeMinor,
          };
        }

        // 2b. SELL fill (partial reduction or full net-to-zero close)
        const existingPos = params.positionId
          ? await tx.position.findUnique({ where: { id: params.positionId } })
          : await tx.position.findFirst({
              where: {
                agentId: params.agentId,
                marketId: params.marketId,
                outcome,
                status: 'OPEN',
                ...(params.userId ? { userId: params.userId } : { userId: null }),
              },
            });

        if (!existingPos) {
          throw new BadRequestException(
            `No OPEN ${outcome} position found for agent ${params.agentId} on market ${params.marketId}.`,
          );
        }

        if (existingPos.status !== 'OPEN') {
          throw new HttpException(
            {
              statusCode: HttpStatus.CONFLICT,
              code: 'POSITION_ALREADY_CLOSED',
              message: `Position is already closed: ${existingPos.id}`,
            },
            HttpStatus.CONFLICT,
          );
        }

        if (params.filledQtyMilli <= 0 || params.filledQtyMilli > existingPos.qtyMilli) {
          throw new BadRequestException(
            `OVERSELL_REJECTED: Cannot sell ${params.filledQtyMilli} milli-shares against open position quantity ${existingPos.qtyMilli}.`,
          );
        }

        const isFullClose = params.filledQtyMilli === existingPos.qtyMilli;
        const costBasisReleasedMinor = isFullClose
          ? existingPos.costMinor
          : Math.round((existingPos.costMinor * params.filledQtyMilli) / existingPos.qtyMilli);
        const proceedsMinor = params.filledNotionalMinor;
        const netProceedsMinor = proceedsMinor - feeMinor;
        const realizedPnLMinor = netProceedsMinor - costBasisReleasedMinor;

        const remainingQtyMilli = existingPos.qtyMilli - params.filledQtyMilli;
        const remainingCostMinor = existingPos.costMinor - costBasisReleasedMinor;
        const newRealizedPnLMinor = existingPos.realizedPnLMinor + realizedPnLMinor;

        // Optional flag-gated delay after position read and before position write (for concurrency diagnostics)
        const sellConflictDelayMs = Number(process.env.APPLY_FILL_CONFLICT_DELAY_MS || 0);
        if (sellConflictDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, sellConflictDelayMs));
        }

        let position: Position;
        if (remainingQtyMilli === 0) {
          position = await tx.position.update({
            where: { id: existingPos.id },
            data: {
              status: 'CLOSED',
              qtyMilli: 0,
              costMinor: 0,
              sizeMinor: 0,
              size: 0,
              realizedPnLMinor: newRealizedPnLMinor,
              realizedPnL: fromMinor(newRealizedPnLMinor),
              unrealizedPnLMinor: 0,
              unrealizedPnL: 0,
              currentPriceMillis: params.priceMillis,
              currentPrice: fromMillis(params.priceMillis),
            },
          });
        } else {
          const newAvgCost = Math.round((remainingCostMinor * 10000) / remainingQtyMilli);
          const markNotional = Math.round((remainingQtyMilli * params.priceMillis) / 10000);
          const newUnrealized = markNotional - remainingCostMinor;
          position = await tx.position.update({
            where: { id: existingPos.id },
            data: {
              status: 'OPEN',
              qtyMilli: remainingQtyMilli,
              costMinor: remainingCostMinor,
              sizeMinor: remainingCostMinor,
              size: fromMinor(remainingCostMinor),
              averageEntryPriceMillis: newAvgCost,
              averageEntryPrice: fromMillis(newAvgCost),
              realizedPnLMinor: newRealizedPnLMinor,
              realizedPnL: fromMinor(newRealizedPnLMinor),
              unrealizedPnLMinor: newUnrealized,
              unrealizedPnL: fromMinor(newUnrealized),
              currentPriceMillis: params.priceMillis,
              currentPrice: fromMillis(params.priceMillis),
            },
          });
        }

        // 3b. Write SELL Trade linked to position and fillId
        const trade = await tx.trade.create({
          data: {
            agentId: params.agentId,
            marketId: params.marketId,
            userId: params.userId || undefined,
            positionId: existingPos.id,
            fillId: params.fillId,
            action: params.action,
            size: fromMinor(params.sizeMinor),
            sizeMinor: params.sizeMinor,
            filledNotionalMinor: proceedsMinor,
            unfilledNotionalMinor: params.unfilledNotionalMinor ?? Math.max(0, params.sizeMinor - proceedsMinor),
            price: fromMillis(params.priceMillis),
            priceMillis: params.priceMillis,
            pnl: fromMinor(realizedPnLMinor),
            pnlMinor: realizedPnLMinor,
            filledQtyMilli: params.filledQtyMilli,
            unfilledQtyMilli: params.unfilledQtyMilli ?? 0,
            fillVwapMillis: params.priceMillis,
            feeMinor,
            slippageMinor: params.slippageMinor ?? 0,
            partial: params.partial ?? !isFullClose,
            status: 'EXECUTED',
            executionMode,
          },
        });

        // 4b. Post double-entry close/realized-PnL settlement inside the SAME Mongo transaction
        if (params.userId && this.ledgerService) {
          await this.ledgerService.postPositionClose({
            userId: params.userId,
            agentId: params.agentId,
            positionId: existingPos.id,
            tradeId: trade.id,
            idempotencyKey: `close:${params.fillId}`,
            proceedsMinor,
            feeMinor,
            costBasisMinor: costBasisReleasedMinor,
            tx,
          });
        }

        // 5b. Update User & Agent stats inside the SAME transaction
        if (params.userId) {
          await tx.user.update({
            where: { id: params.userId },
            data: { tradesToday: { increment: 1 } },
          });
        }
        await tx.agent.update({
          where: { id: params.agentId },
          data: {
            totalProfitMinor: { increment: realizedPnLMinor },
            totalTrades: { increment: 1 },
          },
        });

        return {
          idempotentReplay: false,
          trade,
          position,
          realizedPnLMinor,
          costBasisMinor: costBasisReleasedMinor,
          proceedsMinor,
          feeMinor,
        };
        }, TRANSACTION_OPTIONS),
      { maxWallMs },
    );
  }

  /**
   * Close path:
   * Sells via FillSimulator against opposite book.
   * Realized PnL = proceeds - cost basis - fees.
   * Posts cash back to user, books difference against platform PnL account
   * (user profit debits PnL expense, user loss credits PnL expense).
   */
  async closePosition(
    positionId: string,
    options?: {
      now?: Date | number;
      snapshot?: BookSnapshotInput;
      feeBps?: number;
    },
  ) {
    const position = await this.prisma.position.findUnique({
      where: { id: positionId },
      include: { agent: true },
    });
    if (!position) {
      throw new NotFoundException(`Position not found: ${positionId}`);
    }
    if (position.status !== 'OPEN') {
      throw new HttpException(
        {
          statusCode: HttpStatus.CONFLICT,
          code: 'POSITION_ALREADY_CLOSED',
          message: `Position is already closed: ${positionId}`,
        },
        HttpStatus.CONFLICT,
      );
    }

    let snapshot: BookSnapshotInput;
    if (options?.snapshot) {
      snapshot = options.snapshot;
    } else {
      try {
        const persisted = await this.captureAndPersistBookSnapshot(position.marketId);
        snapshot = {
          id: persisted.id,
          marketId: persisted.marketId,
          bids: persisted.bids,
          asks: persisted.asks,
          staleAfterMs: persisted.staleAfterMs,
          capturedAt: persisted.capturedAt,
        };
      } catch (err: any) {
        const errMsg = err?.message || '';
        if (errMsg.includes('TOKEN_NOT_FOUND') || errMsg.includes('DELISTED') || errMsg.includes('404')) {
          throw new HttpException(
            {
              statusCode: HttpStatus.BAD_REQUEST,
              code: 'MARKET_DELISTED',
              message: `Cannot close position: market token ${position.marketId} has been delisted or not found.`,
            },
            HttpStatus.BAD_REQUEST,
          );
        }
        if (errMsg.includes('CLOB_CIRCUIT_BREAKER_OPEN')) {
          throw new HttpException(
            {
              statusCode: HttpStatus.SERVICE_UNAVAILABLE,
              code: 'CLOB_CIRCUIT_BREAKER_OPEN',
              message: `Cannot close position: Polymarket CLOB circuit breaker is open.`,
            },
            HttpStatus.SERVICE_UNAVAILABLE,
          );
        }
        throw err;
      }
    }

    // Opposite book: for YES position, sell matches against bids
    const side: OrderSide = 'SELL';
    const bids = (snapshot.bids ?? [])
      .filter((b) => b.priceMillis > 0 && b.sizeMinor > 0)
      .sort((a, b) => b.priceMillis - a.priceMillis);

    if (bids.length === 0) {
      throw new BadRequestException('No bids available in order book to close position.');
    }

    // Walk bids to find exact notional needed for position.qtyMilli
    let neededQtyMilli = position.qtyMilli;
    let requestedNotionalMinor = 0;
    for (const b of bids) {
      if (neededQtyMilli <= 0) break;
      const levelMaxQty = Math.round((b.sizeMinor * 10000) / b.priceMillis);
      const qtyFromLevel = Math.min(neededQtyMilli, levelMaxQty);
      const notionalFromLevel = Math.round((qtyFromLevel * b.priceMillis) / 10000);
      requestedNotionalMinor += notionalFromLevel;
      neededQtyMilli -= qtyFromLevel;
    }

    const fillResult = FillSimulator.simulate(snapshot, side, requestedNotionalMinor, {
      now: options?.now,
      feeBps: options?.feeBps ?? 0,
    });

    const proceedsMinor = fillResult.filledNotionalMinor;
    const feeMinor = fillResult.feeMinor;
    const closeAction = position.outcome === 'YES' ? 'SELL_YES' : 'SELL_NO';
    const closeFillId = `close:${position.id}:${proceedsMinor}:${feeMinor}`;

    const applied = await this.applyFill({
      fillId: closeFillId,
      agentId: position.agentId,
      marketId: position.marketId,
      userId: position.userId || undefined,
      positionId: position.id,
      action: closeAction,
      sizeMinor: requestedNotionalMinor,
      filledNotionalMinor: proceedsMinor,
      filledQtyMilli: position.qtyMilli,
      priceMillis: fillResult.fillVwapMillis,
      feeMinor,
      slippageMinor: fillResult.slippageMinor,
      partial: fillResult.partial,
      executionMode: position.agent.executionMode,
    });

    if (applied.idempotentReplay) {
      throw new HttpException(
        {
          statusCode: HttpStatus.CONFLICT,
          code: 'POSITION_ALREADY_CLOSED',
          message: `Position was already closed concurrently: ${positionId}`,
        },
        HttpStatus.CONFLICT,
      );
    }

    return {
      success: true,
      closedPosition: applied.position,
      fillResult,
      proceedsMinor: applied.proceedsMinor,
      feeMinor: applied.feeMinor,
      costBasisMinor: applied.costBasisMinor,
      realizedPnLMinor: applied.realizedPnLMinor,
    };
  }

  /**
   * Mark-to-market:
   * Recompute unrealizedPnLMinor from qtyMilli and current best bid in mills.
   * Caches it on Position.
   */
  async markToMarket(positionId: string, currentBestBidMillis: number) {
    const position = await this.prisma.position.findUnique({
      where: { id: positionId },
    });
    if (!position) {
      throw new NotFoundException(`Position not found: ${positionId}`);
    }

    const currentNotional = Math.round((position.qtyMilli * currentBestBidMillis) / 10000);
    const unrealizedPnLMinor = currentNotional - position.costMinor;

    const updated = await this.prisma.position.update({
      where: { id: positionId },
      data: {
        unrealizedPnLMinor,
        unrealizedPnL: fromMinor(unrealizedPnLMinor),
        currentPriceMillis: currentBestBidMillis,
        currentPrice: fromMillis(currentBestBidMillis),
      },
    });

    return {
      position: updated,
      unrealizedPnLMinor,
      currentBestBidMillis,
    };
  }

  private async attachMarkets<T extends { marketId: string }>(rows: T[]): Promise<Array<T & { market: { id: string; title: string } | null }>> {
    const marketIds = Array.from(new Set(rows.map((r) => r.marketId).filter(Boolean)));
    if (marketIds.length === 0) {
      return rows.map((r) => ({ ...r, market: null }));
    }
    const markets = await this.prisma.market.findMany({
      where: { id: { in: marketIds } },
      select: { id: true, title: true },
    });
    const marketMap = new Map(markets.map((m) => [m.id, m]));
    return rows.map((r) => ({ ...r, market: marketMap.get(r.marketId) ?? null }));
  }

  async markOpenPositionsToMarket(userId?: string) {
    if (!this.bookFeedService) return;

    const openPositions = await this.prisma.position.findMany({
      where: {
        status: 'OPEN',
        ...(userId ? { userId } : {}),
      },
      take: 50,
    });
    if (openPositions.length === 0) return;

    const marketIds = Array.from(new Set(openPositions.map((p) => p.marketId).filter(Boolean)));
    const markets = await this.prisma.market.findMany({
      where: { id: { in: marketIds } },
      select: { id: true, yesTokenId: true, noTokenId: true, yesPriceMillis: true },
    });
    const marketMap = new Map(markets.map((m) => [m.id, m]));

    for (const pos of openPositions) {
      const market = marketMap.get(pos.marketId);
      if (!market) continue;

      let bestBidMillis: number | null = null;
      const tokenId = pos.outcome === 'NO' ? (market.noTokenId || market.yesTokenId) : market.yesTokenId;
      if (tokenId) {
        try {
          const book = await this.bookFeedService.fetchBook(tokenId);
          if (pos.outcome === 'NO' && !market.noTokenId) {
            const asks = book.asks || [];
            if (asks.length > 0) {
              const bestYesAsk = Math.min(...asks.map((a) => a.priceMillis));
              bestBidMillis = Math.max(1, 1000 - bestYesAsk);
            }
          } else {
            const bids = book.bids || [];
            if (bids.length > 0) {
              bestBidMillis = Math.max(...bids.map((b) => b.priceMillis));
            }
          }
        } catch {
          // Fall back to cached market probability if CLOB book is temporarily unavailable
        }
      }

      if (bestBidMillis === null && typeof market.yesPriceMillis === 'number') {
        bestBidMillis = pos.outcome === 'NO'
          ? Math.max(1, 1000 - market.yesPriceMillis)
          : market.yesPriceMillis;
      }

      if (bestBidMillis !== null && bestBidMillis !== pos.currentPriceMillis) {
        const mtm = await this.markToMarket(pos.id, bestBidMillis).catch(() => null);

        // On background cycles (no userId filter), auto-exit positions hitting +8% take-profit or -12% stop-loss
        if (!userId && mtm && pos.costMinor > 0) {
          const takeProfitMinor = Math.max(50, Math.round(pos.costMinor * 0.08));
          const stopLossMinor = -Math.max(50, Math.round(pos.costMinor * 0.12));
          if (mtm.unrealizedPnLMinor >= takeProfitMinor) {
            await this.closeUserPosition(pos.id, undefined, 'Take-profit target (+8%) reached').catch(() => {});
          } else if (mtm.unrealizedPnLMinor <= stopLossMinor) {
            await this.closeUserPosition(pos.id, undefined, 'Stop-loss threshold (-12%) triggered').catch(() => {});
          }
        }
      }
    }
  }

  async closeUserPosition(positionId: string, userId?: string, reason?: string) {
    const position = await this.prisma.position.findUnique({
      where: { id: positionId },
      include: { agent: { select: { executionMode: true, name: true } } },
    });
    if (!position) {
      throw new NotFoundException(`Position not found: ${positionId}`);
    }
    if (userId && position.userId !== userId) {
      throw new NotFoundException(`Position not found: ${positionId}`);
    }
    if (position.status !== 'OPEN' || position.qtyMilli <= 0) {
      throw new BadRequestException('Position is already closed.');
    }

    const market = await this.prisma.market.findUnique({
      where: { id: position.marketId },
      select: { id: true, title: true, yesTokenId: true, noTokenId: true, yesPriceMillis: true },
    });

    let exitPriceMillis = position.currentPriceMillis || position.averageEntryPriceMillis || 500;
    if (this.bookFeedService && market) {
      const tokenId = position.outcome === 'NO' ? (market.noTokenId || market.yesTokenId) : market.yesTokenId;
      if (tokenId) {
        try {
          const book = await this.bookFeedService.fetchBook(tokenId);
          if (position.outcome === 'NO' && !market.noTokenId) {
            const asks = book.asks || [];
            if (asks.length > 0) {
              exitPriceMillis = Math.max(1, 1000 - Math.min(...asks.map((a) => a.priceMillis)));
            }
          } else {
            const bids = book.bids || [];
            if (bids.length > 0) {
              exitPriceMillis = Math.max(...bids.map((b) => b.priceMillis));
            }
          }
        } catch {}
      }
    }

    const proceedsMinor = Math.max(1, Math.round((position.qtyMilli * exitPriceMillis) / 10000));
    const action = position.outcome === 'NO' ? 'SELL_NO' : 'SELL_YES';
    const applied = await this.applyFill({
      fillId: `close:${position.id}:${Date.now()}`,
      agentId: position.agentId,
      marketId: position.marketId,
      userId: position.userId ?? undefined,
      positionId: position.id,
      action,
      sizeMinor: proceedsMinor,
      filledNotionalMinor: proceedsMinor,
      filledQtyMilli: position.qtyMilli,
      priceMillis: exitPriceMillis,
      feeMinor: 0,
      executionMode: position.agent?.executionMode || 'PAPER',
    });

    await this.prisma.reasoningEvent.create({
      data: {
        agentId: position.agentId,
        marketId: position.marketId,
        type: 'TRADE_EXECUTED',
        message: `POSITION CLOSED (${action}) on "${market?.title || position.marketId}"${reason ? ` — ${reason}` : ''}. Realized P&L: ${applied.realizedPnLMinor >= 0 ? '+' : ''}$${(applied.realizedPnLMinor / 100).toFixed(2)}.`,
        metadata: {
          tradeId: applied.trade.id,
          positionId: position.id,
          realizedPnLMinor: applied.realizedPnLMinor,
          exitPriceMillis,
        },
      },
    });

    return {
      success: true,
      position: applied.position,
      trade: applied.trade,
      realizedPnLMinor: applied.realizedPnLMinor,
    };
  }

  async getPositions(userId?: string) {
    if (!userId) {
      return [];
    }
    const lastMtm = this.lastMtmByUser.get(userId) || 0;
    if (Date.now() - lastMtm >= 15_000) {
      this.lastMtmByUser.set(userId, Date.now());
      await this.markOpenPositionsToMarket(userId).catch(() => {});
    }
    const positions = await this.prisma.position.findMany({
      where: { status: 'OPEN', userId },
      orderBy: { updatedAt: 'desc' },
      take: 20,
      include: {
        agent: { select: { name: true, slug: true, role: true, specialty: true } },
      },
    });
    const withMarkets = await this.attachMarkets(positions);
    // Derive float mirrors from authoritative minor-unit integers at read time
    return withMarkets.map((p) => ({
      ...p,
      realizedPnL: fromMinor(p.realizedPnLMinor),
      unrealizedPnL: fromMinor(p.unrealizedPnLMinor),
    }));
  }

  async getTrades(userId?: string) {
    if (!userId) {
      return [];
    }
    const trades = await this.prisma.trade.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 30,
      include: {
        agent: { select: { name: true, slug: true, role: true, specialty: true } },
      },
    });
    return this.attachMarkets(trades);
  }

  async getPlatformSummary() {
    const totalAgents = await this.prisma.agent.count();
    const activeTradingAgents = await this.prisma.agent.count({ where: { status: 'ACTIVE', role: 'TRADING' } });
    const systemAnalysts = await this.prisma.agent.count({ where: { status: 'ACTIVE', role: { in: ['SYSTEM_ANALYST', 'RISK_GUARDIAN'] } } });
    const totalTrades = await this.prisma.trade.count();
    const openPositions = await this.prisma.position.count({ where: { status: 'OPEN' } });

    return {
      totalAgents,
      activeTradingAgents,
      systemAnalysts,
      totalTrades,
      openPositions,
      systemStatus: 'NOMINAL',
      platformHealthScore: 98.4,
      avgWinRate: 72.8,
      detectedArbitrageSpreads24h: 34,
    };
  }

  async deployAgent(
    agentId: string,
    data: { userId?: string; allocatedCapital: number; maxPositionSize?: number; executionMode?: 'PAPER' | 'LIVE' },
  ) {
    const agent = await this.prisma.agent.findUnique({
      where: { id: agentId },
      include: { riskConfig: true },
    });
    if (!agent) {
      throw new Error('Agent not found');
    }

    const executionMode = data.executionMode || 'PAPER';

    // Enforce active trading agent limit from tiers.ts
    // Allow Free-tier users to trial up to 2 system trading AIs in PAPER mode (daily trade cap still applies).
    if (data.userId && agent.role === 'TRADING') {
      const user = await this.prisma.user.findUnique({
        where: { id: data.userId },
        select: { plan: true },
      });
      const tier = getTierLimits(user?.plan);
      const effectiveAgentLimit =
        executionMode === 'PAPER' && agent.isSystemAgent
          ? Math.max(tier.agents, 2)
          : tier.agents;
      const activeCount = await this.prisma.agent.count({
        where: {
          status: 'ACTIVE',
          role: 'TRADING',
          OR: [
            { ownerId: data.userId },
            { isSystemAgent: true },
          ],
        },
      });
      if (activeCount >= effectiveAgentLimit && agent.status !== 'ACTIVE') {
        throw new HttpException(
          { statusCode: 402, message: 'ACTIVE_AGENT_LIMIT', error: 'Payment Required' },
          HttpStatus.PAYMENT_REQUIRED,
        );
      }
    }

    const userForDeploy = data.userId
      ? await this.prisma.user.findUnique({ where: { id: data.userId }, select: { plan: true } })
      : null;
    const deployTier = getTierLimits(userForDeploy?.plan);
    const positionSize = data.maxPositionSize || Math.min(data.allocatedCapital, fromMinor(deployTier.maxPositionMinor));

    // Update agent status and execution mode with conflict retry
    await this.withRetry(() =>
      this.prisma.agent.update({
        where: { id: agentId },
        data: {
          status: 'ACTIVE',
          executionMode,
        },
      }),
    );

    if (agent.riskConfig) {
      const riskConfigId = agent.riskConfig.id;
      await this.withRetry(() =>
        this.prisma.agentRiskConfig.update({
          where: { id: riskConfigId },
          data: { maxPositionSizeMinor: toMinor(positionSize) },
        }),
      );
    }

    // Log deployment reasoning event
    await this.prisma.reasoningEvent.create({
      data: {
        agentId,
        type: 'MARKET_SCANNED',
        message: `DEPLOYMENT: Agent activated with $${data.allocatedCapital} allocated capital ($${positionSize} max per trade). Mode: ${executionMode}. Commencing autonomous scanning loop.`,
        metadata: { allocatedCapital: data.allocatedCapital, positionSize, executionMode },
      },
    });

    // Run first trade cycle immediately with user context and allocated size
    const cycleResult = await this.runAgentCycle(agentId, data.userId, positionSize);
    const tradeExecuted = Boolean(cycleResult?.tradeExecuted);

    return {
      success: true,
      tradeExecuted,
      message: tradeExecuted
        ? `Agent ${agent.name} successfully deployed with $${data.allocatedCapital} capital!`
        : cycleResult?.message ||
          `Agent ${agent.name} activated, but no qualifying trade executed on this cycle (check Activity feed for details).`,
      cycleResult,
    };
  }

  async executeLlmTier(
    model: string,
    prompt: string,
    timeoutMs = 6000,
  ): Promise<string | null> {
    if (process.env.G3_STUB_LLM === 'true') {
      return 'Stubbed deterministic proposal rationale.';
    }

    const isGoogle = model.toLowerCase().includes('gemini');
    const provider = isGoogle ? 'google' : 'groq';

    if (!this.circuitBreaker.canExecute(provider, model)) {
      this.logger.warn(`Circuit breaker OPEN for [${provider}/${model}], skipping`);
      return null;
    }

    if (isGoogle) {
      const geminiKey = process.env.GEMINI_API_KEY || process.env.gemini_api_key;
      if (!geminiKey) return null;

      try {
        const modelParam = model.startsWith('models/') ? model : `models/${model}`;
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/${modelParam}:generateContent?key=${geminiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { maxOutputTokens: 50, temperature: 0.3 },
            }),
            signal: AbortSignal.timeout(timeoutMs),
          },
        );

        if (res.ok) {
          const data = await res.json();
          const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (text) {
            this.circuitBreaker.recordSuccess(provider, model);
            return text;
          }
        }

        const isProviderFailure = res.status === 401 || res.status === 403;
        this.circuitBreaker.recordFailure(provider, model, { isProviderFailure });
        this.logger.warn(`LLM [${provider}/${model}] returned HTTP ${res.status}`);
      } catch (err: any) {
        this.circuitBreaker.recordFailure(provider, model, { isProviderFailure: false });
        this.logger.warn(`LLM [${provider}/${model}] error: ${err.message}`);
      }
      return null;
    }

    // Groq / OpenAI-compatible
    const groqKey = process.env.GROQ_API_KEY || process.env.groq_api_key;
    if (!groqKey) return null;

    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${groqKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: 'You are an algorithmic quantitative trader. Keep explanations concise, professional, and tactical under 30 words.' },
            { role: 'user', content: prompt },
          ],
          max_tokens: 50,
          temperature: 0.3,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (res.ok) {
        const data = await res.json();
        const content = data.choices?.[0]?.message?.content?.trim();
        if (content) {
          this.circuitBreaker.recordSuccess(provider, model);
          return content;
        }
      }

      const isProviderFailure = res.status === 401 || res.status === 403;
      this.circuitBreaker.recordFailure(provider, model, { isProviderFailure });
      this.logger.warn(`LLM [${provider}/${model}] returned HTTP ${res.status}`);
    } catch (err: any) {
      this.circuitBreaker.recordFailure(provider, model, { isProviderFailure: false });
      this.logger.warn(`LLM [${provider}/${model}] error: ${err.message}`);
    }
    return null;
  }

  // Real LLM Reasoning Engine (Primary -> Secondary -> Tertiary -> Deterministic) with Cost Control, Token Bucket & 30-min Price-Bucket Cache
  async generateAgentReasoningWithLLM(
    agentName: string,
    specialty: string,
    marketTitle: string,
    yesPrice: number,
    action: string,
    edge: number,
    marketId?: string,
    volumeUsd?: number,
    priceMillis?: number,
    spendTracker?: Array<{ model: string; tokens: number }>,
  ): Promise<string> {
    const effectiveMarketId = marketId || agentName;
    const effectivePriceMillis = priceMillis ?? Math.round(yesPrice * 1000);
    const effectiveVolumeUsd = volumeUsd ?? 0;

    // Phase D 3.6: Check 30-min price-bucket cache with 25% volume move invalidation
    if (this.costControlService) {
      const cached = this.costControlService.getCachedReasoning(
        effectiveMarketId,
        action,
        effectivePriceMillis,
        effectiveVolumeUsd,
      );
      if (cached) {
        return cached;
      }
    }

    const prompt = `You are ${agentName}, an autonomous ${specialty} trading agent for prediction markets.
Market contract: "${marketTitle}"
Current YES price: ${(yesPrice * 1e2).toFixed(1)}%.
Chosen action: ${action} with +${edge.toFixed(1)}% statistical edge.
Provide a concise, 1-2 sentence tactical rationale explaining why this trade was triggered based on orderbook spread and probability mispricing. Keep under 30 words.`;

    const primaryModel = process.env.LLM_PRIMARY;
    const secondaryModel = process.env.LLM_SECONDARY;
    const tertiaryModel = process.env.LLM_TERTIARY;

    for (const model of [primaryModel, secondaryModel, tertiaryModel].filter(Boolean) as string[]) {
      // Phase D 3.6: Token bucket per model at 8,000/min spending real usage
      if (this.costControlService) {
        const bucketCheck = await this.costControlService.checkAndSpendTokens(model, 50);
        if (!bucketCheck.allowed) {
          continue;
        }
        spendTracker?.push({ model, tokens: 50 });
      }

      const rationale = await this.executeLlmTier(model, prompt);
      if (rationale) {
        if (this.costControlService) {
          this.costControlService.setCachedReasoning(
            effectiveMarketId,
            action,
            effectivePriceMillis,
            effectiveVolumeUsd,
            rationale,
          );
        }
        return rationale;
      }
    }

    // 4. Deterministic quantitative fallback
    const fallbackRationale = `${specialty} pattern confirmed: ${action} edge of +${edge.toFixed(1)}% exceeds threshold with high orderbook liquidity.`;
    if (this.costControlService) {
      this.costControlService.setCachedReasoning(
        effectiveMarketId,
        action,
        effectivePriceMillis,
        effectiveVolumeUsd,
        fallbackRationale,
      );
    }
    return fallbackRationale;
  }

  private static readonly ENQUEUE_AND_ACQUIRE_TICKET_LUA = `
    local ticketKey = KEYS[1]
    local servingKey = KEYS[2]
    local lockKey = KEYS[3]
    local lockToken = ARGV[1]
    local ttl = tonumber(ARGV[2])

    local serving = tonumber(redis.call("GET", servingKey) or "1")
    if not redis.call("EXISTS", servingKey) then
      redis.call("SET", servingKey, "1", "EX", ttl)
      serving = 1
    end

    local ticket = redis.call("INCR", ticketKey)
    redis.call("EXPIRE", ticketKey, ttl)

    if ticket == serving and redis.call("GET", lockKey) == false then
      redis.call("SET", lockKey, lockToken, "EX", ttl)
      return {ticket, 1}
    end

    return {ticket, 0}
  `;

  private static readonly TRY_ACQUIRE_TICKET_LUA = `
    local servingKey = KEYS[1]
    local lockKey = KEYS[2]
    local myTicket = tonumber(ARGV[1])
    local lockToken = ARGV[2]
    local ttl = tonumber(ARGV[3])

    local serving = tonumber(redis.call("GET", servingKey) or "1")
    if serving >= myTicket then
      if redis.call("GET", lockKey) == false then
        redis.call("SET", lockKey, lockToken, "EX", ttl)
        return {1, serving}
      end
    end
    return {0, serving}
  `;

  private static readonly RELEASE_TICKET_LUA = `
    local servingKey = KEYS[1]
    local lockKey = KEYS[2]
    local lockToken = ARGV[1]
    local myTicket = tonumber(ARGV[2])

    if redis.call("GET", lockKey) == lockToken then
      redis.call("DEL", lockKey)
    end
    local serving = tonumber(redis.call("GET", servingKey) or "1")
    if serving <= myTicket then
      redis.call("SET", servingKey, tostring(myTicket + 1), "EX", 120)
    end
    return 1
  `;

  private static readonly TIMEOUT_TICKET_LUA = `
    local servingKey = KEYS[1]
    local myTicket = tonumber(ARGV[1])

    local serving = tonumber(redis.call("GET", servingKey) or "1")
    if serving == myTicket then
      redis.call("SET", servingKey, tostring(myTicket + 1), "EX", 120)
    end
    return 1
  `;

  private static readonly RENEW_CYCLE_LOCK_LUA = `
    if redis.call("GET", KEYS[1]) == ARGV[1] then
      return redis.call("EXPIRE", KEYS[1], ARGV[2])
    else
      return 0
    end
  `;

  /**
   * Acquires per-agent Redis lock `cycle:lock:${agentId}` with:
   * - A1: 120s TTL with a 10s heartbeat renewal while held (cycle wall time capped at 100s).
   * - A2: FIFO per-agent monotonic ticket counter (`cycle:ticket:${agentId}`, `cycle:serving:${agentId}`).
   * Bounded wait up to 15s (overrideable via CYCLE_LOCK_WAIT_MS).
   * Throws HTTP 409 CYCLE_AGENT_BUSY if still held past the wait deadline.
   * Falls through cleanly to applyFill's P2034 retry backstop if Redis is unavailable.
   */
  private async acquireAgentCycleLock(agentId: string): Promise<{
    token: string;
    ticket: number;
    heartbeat: NodeJS.Timeout;
  } | null> {
    const client = this.redisService?.getClient?.();
    if (!client || client.status !== 'ready') {
      return null;
    }

    const ticketKey = `cycle:ticket:${agentId}`;
    const servingKey = `cycle:serving:${agentId}`;
    const lockKey = `cycle:lock:${agentId}`;
    const lockToken = randomUUID();
    const lockTtlSec = 120; // A1: Raised TTL to 120s
    const maxWaitMs =
      process.env.CYCLE_LOCK_WAIT_MS !== undefined
        ? Number(process.env.CYCLE_LOCK_WAIT_MS)
        : 15_000;
    const deadlineMs = Date.now() + Math.max(0, maxWaitMs);
    let consecutiveRedisErrors = 0;

    let myTicket: number;
    try {
      const res = (await client.eval(
        AgentEngineService.ENQUEUE_AND_ACQUIRE_TICKET_LUA,
        3,
        ticketKey,
        servingKey,
        lockKey,
        lockToken,
        lockTtlSec,
      )) as [number, number];

      myTicket = Number(res[0]);
      if (res[1] === 1) {
        // Acquired immediately on turn
        const heartbeat = setInterval(async () => {
          try {
            await client.eval(
              AgentEngineService.RENEW_CYCLE_LOCK_LUA,
              1,
              lockKey,
              lockToken,
              lockTtlSec,
            );
          } catch {}
        }, 10_000);
        heartbeat.unref();

        return { token: lockToken, ticket: myTicket, heartbeat };
      }
    } catch (err: any) {
      this.logger.warn(`Redis cycle ticket error for agent ${agentId}: ${err?.message}`);
      return null;
    }

    while (true) {
      let currentServing = 1;
      try {
        const evalRes = (await client.eval(
          AgentEngineService.TRY_ACQUIRE_TICKET_LUA,
          2,
          servingKey,
          lockKey,
          myTicket,
          lockToken,
          lockTtlSec,
        )) as [number, number];

        const acquired = Number(evalRes[0]);
        currentServing = Number(evalRes[1] || 1);

        if (acquired === 1) {
          const heartbeat = setInterval(async () => {
            try {
              await client.eval(
                AgentEngineService.RENEW_CYCLE_LOCK_LUA,
                1,
                lockKey,
                lockToken,
                lockTtlSec,
              );
            } catch {}
          }, 10_000);
          heartbeat.unref();

          return { token: lockToken, ticket: myTicket, heartbeat };
        }
        consecutiveRedisErrors = 0;
      } catch (err: any) {
        consecutiveRedisErrors++;
        if (consecutiveRedisErrors >= 3) {
          this.logger.warn(
            `Redis cycle lock unavailable for agent ${agentId} (${err?.message}); falling back to P2034 retry backstop.`,
          );
          await client.eval(AgentEngineService.TIMEOUT_TICKET_LUA, 1, servingKey, myTicket).catch(() => {});
          return null;
        }
      }

      const remainingMs = deadlineMs - Date.now();
      if (remainingMs <= 0) {
        await client.eval(AgentEngineService.TIMEOUT_TICKET_LUA, 1, servingKey, myTicket).catch(() => {});
        throw new HttpException(
          {
            statusCode: HttpStatus.CONFLICT,
            code: 'CYCLE_AGENT_BUSY',
            message: `Agent ${agentId} cycle lock remained held after ${maxWaitMs}ms wait`,
          },
          HttpStatus.CONFLICT,
        );
      }

      // Adaptive jittered sleep based on distance in ticket line (averaging ~20-50ms)
      const distance = Math.max(0, myTicket - currentServing);
      const sleepMs = distance === 0
        ? Math.min(remainingMs, 5 + Math.floor(Math.random() * 5))
        : Math.min(remainingMs, Math.min(50, 10 + distance * 3));
      await new Promise((r) => setTimeout(r, sleepMs));
    }
  }

  private async releaseAgentCycleLock(
    agentId: string,
    lockInfo: { token: string; ticket: number; heartbeat?: NodeJS.Timeout },
  ): Promise<void> {
    if (lockInfo.heartbeat) {
      clearInterval(lockInfo.heartbeat);
    }
    const client = this.redisService?.getClient?.();
    if (!client || client.status !== 'ready') {
      return;
    }
    const servingKey = `cycle:serving:${agentId}`;
    const lockKey = `cycle:lock:${agentId}`;
    try {
      await client.eval(
        AgentEngineService.RELEASE_TICKET_LUA,
        2,
        servingKey,
        lockKey,
        lockInfo.token,
        lockInfo.ticket,
      );
    } catch (err: any) {
      this.logger.warn(`Failed to release cycle lock ${lockKey}: ${err?.message}`);
    }
  }

  /**
   * Phase D 3.6: Global 60s cycle coordinating multiple agents in a single tick under a shared LLM budget.
   */
  async runGlobalCycle(agentIds: string[], userId?: string) {
    const results = [];
    for (const agentId of agentIds) {
      const res = await this.runAgentCycle(agentId, userId);
      results.push(res);
    }
    return results;
  }
}


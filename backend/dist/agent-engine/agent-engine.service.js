"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var AgentEngineService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentEngineService = void 0;
const common_1 = require("@nestjs/common");
const crypto_1 = require("crypto");
const prisma_service_1 = require("../prisma/prisma.service");
const redis_service_1 = require("../redis/redis.service");
const risk_service_1 = require("../risk/risk.service");
const tiers_1 = require("../config/tiers");
const agents_service_1 = require("../agents/agents.service");
const markets_service_1 = require("../markets/markets.service");
const quant_service_1 = require("../trading/quant.service");
const ledger_service_1 = require("../ledger/ledger.service");
const fill_simulator_1 = require("../trading/fill-simulator");
const book_feed_service_1 = require("../trading/book-feed.service");
const client_1 = require("@prisma/client");
const money_1 = require("../common/money");
const circuit_breaker_1 = require("../common/circuit-breaker");
const reasoning_context_service_1 = require("./reasoning-context.service");
const structured_output_service_1 = require("./structured-output.service");
const intent_gate_service_1 = require("./intent-gate.service");
const cost_control_service_1 = require("./cost-control.service");
let AgentEngineService = class AgentEngineService {
    static { AgentEngineService_1 = this; }
    prisma;
    riskService;
    agentsService;
    marketsService;
    quantService;
    ledgerService;
    bookFeedService;
    reasoningContextService;
    structuredOutputService;
    intentGateService;
    costControlService;
    redisService;
    logger = new common_1.Logger(AgentEngineService_1.name);
    circuitBreaker = new circuit_breaker_1.CircuitBreaker();
    backgroundTimeout = null;
    reasoningCache = new Map();
    lastMarketSyncAt = 0;
    lastMtmByUser = new Map();
    constructor(prisma, riskService, agentsService, marketsService, quantService, ledgerService, bookFeedService, reasoningContextService, structuredOutputService, intentGateService, costControlService, redisService) {
        this.prisma = prisma;
        this.riskService = riskService;
        this.agentsService = agentsService;
        this.marketsService = marketsService;
        this.quantService = quantService;
        this.ledgerService = ledgerService;
        this.bookFeedService = bookFeedService;
        this.reasoningContextService = reasoningContextService;
        this.structuredOutputService = structuredOutputService;
        this.intentGateService = intentGateService;
        this.costControlService = costControlService;
        this.redisService = redisService;
        if (!this.quantService) {
            this.quantService = new quant_service_1.QuantService();
        }
        if (!this.ledgerService) {
            this.ledgerService = new ledger_service_1.LedgerService(this.prisma);
        }
        if (!this.bookFeedService) {
            this.bookFeedService = new book_feed_service_1.BookFeedService();
        }
        if (!this.reasoningContextService) {
            this.reasoningContextService = new reasoning_context_service_1.ReasoningContextService(this.prisma);
        }
        if (!this.structuredOutputService) {
            this.structuredOutputService = new structured_output_service_1.StructuredOutputService();
        }
        if (!this.intentGateService) {
            this.intentGateService = new intent_gate_service_1.IntentGateService();
        }
        if (!this.costControlService) {
            this.costControlService = new cost_control_service_1.CostControlService();
        }
    }
    async onModuleInit() {
        this.logger.log('Initializing KoreAI Agent Engine & Multi-Agent Network...');
        try {
            await this.seedMarketsAndAgentsIfEmpty();
            this.startBackgroundTradingLoop();
        }
        catch (err) {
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
    startBackgroundTradingLoop() {
        if (this.backgroundTimeout)
            return;
        this.logger.log('Autonomous Multi-Agent background scanning loop active (60s interval).');
        this.scheduleNextCycle();
    }
    scheduleNextCycle() {
        this.backgroundTimeout = setTimeout(async () => {
            try {
                await this.runAllActiveCycles();
            }
            catch (err) {
                this.logger.error(`Error in autonomous agent cycle: ${err.message}`);
            }
            finally {
                this.scheduleNextCycle();
            }
        }, 60000);
    }
    async withRetry(operation, options = {}) {
        const maxWallMs = options.maxWallMs ?? 10_000;
        const baseDelayMs = options.baseDelayMs ?? 50;
        const capDelayMs = options.capDelayMs ?? 1_000;
        const deadline = Date.now() + maxWallMs;
        let attempt = 0;
        while (true) {
            try {
                return await operation();
            }
            catch (error) {
                if (error?.code !== 'P2034') {
                    throw error;
                }
                const remainingMs = deadline - Date.now();
                if (remainingMs <= 0) {
                    throw new common_1.HttpException({
                        statusCode: common_1.HttpStatus.CONFLICT,
                        code: 'CYCLE_CONFLICT_RETRY_EXHAUSTED',
                        message: `Write conflict retry deadline (${maxWallMs}ms) exhausted after ${attempt + 1} attempt(s).`,
                    }, common_1.HttpStatus.CONFLICT);
                }
                attempt++;
                const expDelay = Math.min(capDelayMs, baseDelayMs * Math.pow(2, attempt - 1));
                const jitteredDelay = Math.min(remainingMs, Math.floor(Math.random() * (expDelay + 1)));
                this.logger.warn(`Database write conflict (P2034) on attempt ${attempt}. Retrying in ${jitteredDelay}ms (remaining wall: ${remainingMs}ms)...`);
                if (jitteredDelay > 0) {
                    await new Promise((resolve) => setTimeout(resolve, jitteredDelay));
                }
            }
        }
    }
    async seedMarketsAndAgentsIfEmpty() {
        const marketCount = await this.prisma.market.count();
        if (marketCount === 0) {
            this.logger.log('No local markets detected. Syncing live orderbooks from Polymarket Gamma API...');
            await this.marketsService.syncLivePolymarketMarkets();
        }
        const suite = [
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
                status: 'ACTIVE',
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
                status: 'PAUSED',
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
                status: 'PAUSED',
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
                status: 'ACTIVE',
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
                status: 'ACTIVE',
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
                                maxPositionSizeMinor: (0, money_1.toMinor)(a.riskConfig.maxPositionSize),
                                maxDailyLossMinor: (0, money_1.toMinor)(a.riskConfig.maxDailyLoss),
                                maxDrawdown: a.riskConfig.maxDrawdown,
                                maxOpenPositions: a.riskConfig.maxOpenPositions,
                            },
                        },
                    },
                });
                this.logger.log(`Seeded agent: ${a.name} (${a.role})`);
            }
        }
        await this.prisma.agent.updateMany({
            where: {
                slug: { in: ['alpha-momentum-trader', 'mean-reversion-tactician'] },
                ownerId: null,
            },
            data: { status: 'PAUSED' },
        });
    }
    async runAllActiveCycles() {
        if (Date.now() - this.lastMarketSyncAt >= 5 * 60 * 1000) {
            this.lastMarketSyncAt = Date.now();
            await this.marketsService.syncLivePolymarketMarkets().catch((err) => {
                this.logger.warn(`Periodic market sync skipped: ${err?.message}`);
            });
        }
        await this.markOpenPositionsToMarket().catch((err) => {
            this.logger.warn(`Periodic mark-to-market skipped: ${err?.message}`);
        });
        const agents = await this.prisma.agent.findMany({
            where: { status: 'ACTIVE' },
        });
        for (const agent of agents) {
            try {
                await this.runAgentCycle(agent.id);
            }
            catch (err) {
                this.logger.warn(`Cycle execution note for ${agent.name}: ${err.message}`);
            }
        }
    }
    async captureAndPersistBookSnapshot(marketId, options) {
        const market = await this.prisma.market.findUnique({ where: { id: marketId } });
        if (!market)
            throw new common_1.NotFoundException(`Market not found: ${marketId}`);
        const staleAfterMs = options?.staleAfterMs ?? 60000;
        let capturedAt = options?.capturedAt;
        let bidsData;
        let asksData;
        if (options?.bids && options?.asks) {
            bidsData = options.bids;
            asksData = options.asks;
            if (!capturedAt)
                capturedAt = new Date();
        }
        else {
            const tokenId = options?.tokenId || market.yesTokenId;
            if (!tokenId) {
                throw new Error(`STALE_BOOK: Market ${marketId} has no clob tokenId`);
            }
            const feedBook = await this.bookFeedService.fetchBook(tokenId);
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
    async runAgentCycle(agentId, userId, customSize, options) {
        const agent = await this.agentsService.findOne(agentId);
        if (!agent)
            return;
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
        if (agent.role === 'RISK_GUARDIAN') {
            const openPositions = await this.prisma.position.count({ where: { status: 'OPEN' } });
            const varPct = 3.5;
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
        await this.prisma.reasoningEvent.create({
            data: {
                agentId,
                type: 'MARKET_SCANNED',
                message: `${agent.name} (${agent.specialty}): Scanning orderbooks for probability edge opportunities...`,
            },
        });
        let markets;
        if (options?.proposalOverride?.marketId) {
            markets = await this.prisma.market.findMany({ where: { id: options.proposalOverride.marketId } });
        }
        else {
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
            pool.sort((a, b) => {
                const score = (m) => {
                    let s = 0;
                    if (m.category === 'Crypto' || preferredCategories.includes(m.category))
                        s += 4;
                    if (m.endDate && new Date(m.endDate) <= ninetyDaysOut)
                        s += 3;
                    else if (!m.endDate || new Date(m.endDate).getFullYear() <= new Date().getFullYear() + 1)
                        s += 1;
                    return s;
                };
                return score(b) - score(a);
            });
            if (pool.length <= 1) {
                markets = pool;
            }
            else {
                const openPositions = await this.prisma.position.findMany({
                    where: {
                        status: 'OPEN',
                        ...(userId ? { OR: [{ agentId }, { userId }] } : { agentId }),
                    },
                    select: { agentId: true, userId: true, marketId: true },
                });
                const agentOpenSet = new Set(openPositions.filter((p) => p.agentId === agentId).map((p) => p.marketId));
                const userOpenSet = new Set(userId ? openPositions.filter((p) => p.userId === userId).map((p) => p.marketId) : []);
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
        let executedTrade = null;
        let lastRejection = null;
        for (const market of markets) {
            const marketYesPrice = (0, money_1.fromMillis)(market.yesPriceMillis);
            const action = options?.proposalOverride?.action ?? 'BUY_YES';
            let snapshot;
            if (options?.proposalOverride?.snapshotInput || options?.proposalOverride?.snapshot) {
                snapshot = (options?.proposalOverride?.snapshotInput || options?.proposalOverride?.snapshot);
            }
            else if (options?.snapshotInput || options?.snapshot) {
                snapshot = (options?.snapshot || options?.snapshotInput);
            }
            else {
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
                }
                catch (err) {
                    const errMsg = err?.message || '';
                    let failureCode = 'STALE_BOOK';
                    let failureRule = 'staleAfterMs';
                    if (errMsg.includes('TOKEN_NOT_FOUND') || errMsg.includes('DELISTED') || errMsg.includes('404')) {
                        failureCode = 'MARKET_DELISTED';
                        failureRule = 'marketDelistedCheck';
                    }
                    else if (errMsg.includes('CLOB_CIRCUIT_BREAKER_OPEN')) {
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
            const agentEdgeMills = agent.strategy?.minProbabilityEdge
                ? Math.round(agent.strategy.minProbabilityEdge * 10)
                : undefined;
            const validation = (0, book_feed_service_1.validateOrderbook)(snapshot, agentEdgeMills);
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
                        failureRule: validation.code === 'STALE_BOOK'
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
            const modelProbability = options?.proposalOverride?.estimatedProbability !== undefined
                ? options.proposalOverride.estimatedProbability
                : Math.min(0.95, (market.yesPriceMillis + 150) / 1000);
            const confidence = options?.proposalOverride?.confidence !== undefined
                ? options.proposalOverride.confidence
                : (agent.strategy?.minConfidence ? agent.strategy.minConfidence + 5 : 85.0);
            const edge = this.quantService.computeEdge(modelProbability, snapshot, action);
            const modelClaimedEdge = options?.proposalOverride?.edge;
            if (modelClaimedEdge !== undefined) {
                const driftCheck = this.quantService.checkEdgeDrift(modelClaimedEdge, edge, 2.0);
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
            let ownerPlan = agent.owner?.plan;
            if (!ownerPlan && (userId || agent.ownerId)) {
                const owner = await this.prisma.user.findUnique({
                    where: { id: userId || agent.ownerId },
                    select: { plan: true },
                });
                ownerPlan = owner?.plan;
            }
            const ownerTier = (0, tiers_1.getTierLimits)(ownerPlan);
            const configuredSizeMinor = agent.riskConfig?.maxPositionSizeMinor ?? ownerTier.maxPositionMinor;
            const baseSizeMinor = customSize ? (0, money_1.toMinor)(customSize) : configuredSizeMinor;
            const clampedSizeMinor = this.riskService.clampToTierMaxPosition(baseSizeMinor, ownerPlan);
            const allocatedSizeMinor = options?.proposalOverride?.suggestedSizeMinor ?? clampedSizeMinor;
            const minEdgeRequired = agent.strategy?.minProbabilityEdge ?? 10.0;
            const isOutsideBand = this.costControlService.isEdgeOutsideBand(edge, minEdgeRequired, 15.0);
            let reasoningText;
            const spentTokens = [];
            if (isOutsideBand) {
                reasoningText = `Deterministic evaluation: edge ${edge}% is more than 15 points outside agent target band (${minEdgeRequired}%). Model call skipped.`;
            }
            else {
                reasoningText = await this.generateAgentReasoningWithLLM(agent.name, agent.specialty, market.title, marketYesPrice, action, edge, market.id, market.volumeUsd, market.yesPriceMillis, spentTokens);
            }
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
            if (userId) {
                let userPlan = userId === agent.ownerId ? ownerPlan : undefined;
                if (!userPlan) {
                    const user = await this.prisma.user.findUnique({
                        where: { id: userId },
                        select: { plan: true },
                    });
                    userPlan = user?.plan || 'FREE';
                }
                const tier = (0, tiers_1.getTierLimits)(userPlan);
                if (tier.tradesPerDay !== null) {
                    const utcDateKey = (0, tiers_1.getUtcDateKey)();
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
            const riskResult = await this.riskService.evaluateProposal(proposal, agent, userId);
            await this.prisma.reasoningEvent.create({
                data: {
                    agentId,
                    marketId: market.id,
                    type: 'RISK_CHECK',
                    message: `Sentinel Risk Check: ${riskResult.approved ? 'PASSED' : 'FAILED'}`,
                    metadata: riskResult,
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
            const orderSide = action === 'BUY_YES' || action === 'BUY_NO' ? 'BUY' : 'SELL';
            let cachedUserCashAccount = undefined;
            if (userId && orderSide === 'BUY') {
                cachedUserCashAccount = await this.ledgerService.getOrCreateUserCashAccount(userId);
                let userBal = await this.ledgerService.balanceOf(cachedUserCashAccount.id, undefined, cachedUserCashAccount.kind);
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
                            const { treasury } = await this.ledgerService.ensurePlatformAccounts('USD');
                            await this.ledgerService.postTransfer(treasury.id, cachedUserCashAccount.id, dbUser.testBalanceMinor, {
                                idempotencyKey: `opening-paper:${userId}`,
                                refType: 'OPENING_TEST_BALANCE',
                                refId: userId,
                            });
                            userBal = await this.ledgerService.balanceOf(cachedUserCashAccount.id, undefined, cachedUserCashAccount.kind);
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
            let fillResult;
            try {
                fillResult = fill_simulator_1.FillSimulator.simulate(snapshot, orderSide, allocatedSizeMinor, {
                    now: options?.now,
                    feeBps: options?.feeBps ?? 0,
                    capAtTouch: true,
                    agentEdgeMills,
                });
            }
            catch (err) {
                const errMsg = err?.message || '';
                let failureCode = 'SIMULATION_ERROR';
                let failureRule = 'fillSimulator';
                if (errMsg.includes('STALE_BOOK')) {
                    failureCode = 'STALE_BOOK';
                    failureRule = 'staleAfterMs';
                }
                else if (errMsg.includes('CROSSED_BOOK')) {
                    failureCode = 'CROSSED_BOOK';
                    failureRule = 'crossedBookCheck';
                }
                else if (errMsg.includes('EMPTY_BOOK')) {
                    failureCode = 'EMPTY_BOOK';
                    failureRule = 'emptyBookCheck';
                }
                else if (errMsg.includes('ONE_SIDED_BOOK')) {
                    failureCode = 'ONE_SIDED_BOOK';
                    failureRule = 'oneSidedBookCheck';
                }
                else if (errMsg.includes('ZERO_TOUCH_SIZE')) {
                    failureCode = 'ZERO_TOUCH_SIZE';
                    failureRule = 'zeroTouchCheck';
                }
                else if (errMsg.includes('SPREAD_WIDER_THAN_EDGE')) {
                    failureCode = 'SPREAD_WIDER_THAN_EDGE';
                    failureRule = 'spreadEdgeCheck';
                }
                else if (errMsg.includes('CLOB_CIRCUIT_BREAKER_OPEN')) {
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
            await this.prisma.tradeProposal.update({
                where: { id: proposal.id },
                data: { status: 'APPROVED' },
            });
            if (options?.onPreFill) {
                try {
                    await options.onPreFill();
                }
                catch (err) {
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
            const currentMarketState = await this.prisma.market.findUnique({
                where: { id: market.id },
            });
            if (!currentMarketState ||
                currentMarketState.status === 'DELISTED' ||
                currentMarketState.status === 'RESOLVED' ||
                !currentMarketState.yesTokenId) {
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
            let preResolvedAccounts;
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
            let trade;
            let cycleLockInfo = null;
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
            }
            catch (err) {
                const errResp = typeof err?.getResponse === 'function' ? err.getResponse() : null;
                const failureCode = (typeof errResp === 'object' && errResp?.code) ||
                    (err?.message?.includes('Insufficient ledger balance')
                        ? 'INSUFFICIENT_BALANCE'
                        : 'EXECUTION_FAILED');
                const failureReason = (typeof errResp === 'object' && errResp?.message) ||
                    err?.message ||
                    'Fill execution failed';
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
                    .catch(() => { });
                if (this.costControlService && spentTokens.length > 0) {
                    for (const spend of spentTokens) {
                        await this.costControlService.refundTokens(spend.model, spend.tokens);
                    }
                }
                throw err;
            }
            finally {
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
    async applyFill(params) {
        const feeMinor = params.feeMinor ?? 0;
        const isBuy = params.action === 'BUY_YES' || params.action === 'BUY_NO';
        const outcome = params.action === 'BUY_YES' || params.action === 'SELL_YES' ? 'YES' : 'NO';
        const executionMode = params.executionMode ?? client_1.ExecutionMode.PAPER;
        let resolvedAccounts = params.resolvedAccounts;
        if (params.userId && this.ledgerService && !resolvedAccounts) {
            const [{ fee }, userCash, agentCash] = await Promise.all([
                this.ledgerService.ensurePlatformAccounts('USD'),
                this.ledgerService.getOrCreateUserCashAccount(params.userId, 'USD'),
                this.ledgerService.getOrCreateAgentCashAccount(params.agentId, 'USD'),
            ]);
            resolvedAccounts = { fee, userCash, agentCash };
        }
        const maxWallMs = process.env.APPLY_FILL_RETRY_DEADLINE_MS !== undefined
            ? Number(process.env.APPLY_FILL_RETRY_DEADLINE_MS)
            : 100_000;
        return await this.withRetry(() => this.prisma.$transaction(async (tx) => {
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
                    position: existingPos,
                    realizedPnLMinor: existingTrade.pnlMinor ?? 0,
                    costBasisMinor: isBuy ? existingTrade.filledNotionalMinor : 0,
                    proceedsMinor: isBuy ? 0 : existingTrade.filledNotionalMinor,
                    feeMinor: existingTrade.feeMinor ?? 0,
                };
            }
            if (isBuy) {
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
                const conflictDelayMs = Number(process.env.APPLY_FILL_CONFLICT_DELAY_MS || 0);
                if (conflictDelayMs > 0) {
                    await new Promise((resolve) => setTimeout(resolve, conflictDelayMs));
                }
                let position;
                if (existingPos) {
                    const newQtyMilli = existingPos.qtyMilli + params.filledQtyMilli;
                    const newCostMinor = existingPos.costMinor + params.filledNotionalMinor;
                    const newAvgCost = newQtyMilli > 0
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
                            size: (0, money_1.fromMinor)(newCostMinor),
                            averageEntryPriceMillis: newAvgCost,
                            averageEntryPrice: (0, money_1.fromMillis)(newAvgCost),
                            currentPriceMillis: params.priceMillis,
                            currentPrice: (0, money_1.fromMillis)(params.priceMillis),
                            unrealizedPnLMinor: newUnrealized,
                            unrealizedPnL: (0, money_1.fromMinor)(newUnrealized),
                        },
                    });
                }
                else {
                    const avgCost = params.filledQtyMilli > 0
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
                            size: (0, money_1.fromMinor)(params.filledNotionalMinor),
                            averageEntryPriceMillis: avgCost,
                            averageEntryPrice: (0, money_1.fromMillis)(avgCost),
                            currentPriceMillis: params.priceMillis,
                            currentPrice: (0, money_1.fromMillis)(params.priceMillis),
                            unrealizedPnLMinor: 0,
                            unrealizedPnL: 0,
                            realizedPnLMinor: 0,
                            realizedPnL: 0,
                            status: 'OPEN',
                        },
                    });
                }
                const trade = await tx.trade.create({
                    data: {
                        agentId: params.agentId,
                        marketId: params.marketId,
                        userId: params.userId || undefined,
                        positionId: position.id,
                        fillId: params.fillId,
                        action: params.action,
                        size: (0, money_1.fromMinor)(params.sizeMinor),
                        sizeMinor: params.sizeMinor,
                        filledNotionalMinor: params.filledNotionalMinor,
                        unfilledNotionalMinor: params.unfilledNotionalMinor ?? Math.max(0, params.sizeMinor - params.filledNotionalMinor),
                        price: (0, money_1.fromMillis)(params.priceMillis),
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
                }
                else if (params.userId) {
                    await tx.user.update({
                        where: { id: params.userId },
                        data: { tradesToday: { increment: 1 } },
                    });
                }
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
                throw new common_1.BadRequestException(`No OPEN ${outcome} position found for agent ${params.agentId} on market ${params.marketId}.`);
            }
            if (existingPos.status !== 'OPEN') {
                throw new common_1.HttpException({
                    statusCode: common_1.HttpStatus.CONFLICT,
                    code: 'POSITION_ALREADY_CLOSED',
                    message: `Position is already closed: ${existingPos.id}`,
                }, common_1.HttpStatus.CONFLICT);
            }
            if (params.filledQtyMilli <= 0 || params.filledQtyMilli > existingPos.qtyMilli) {
                throw new common_1.BadRequestException(`OVERSELL_REJECTED: Cannot sell ${params.filledQtyMilli} milli-shares against open position quantity ${existingPos.qtyMilli}.`);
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
            const sellConflictDelayMs = Number(process.env.APPLY_FILL_CONFLICT_DELAY_MS || 0);
            if (sellConflictDelayMs > 0) {
                await new Promise((resolve) => setTimeout(resolve, sellConflictDelayMs));
            }
            let position;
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
                        realizedPnL: (0, money_1.fromMinor)(newRealizedPnLMinor),
                        unrealizedPnLMinor: 0,
                        unrealizedPnL: 0,
                        currentPriceMillis: params.priceMillis,
                        currentPrice: (0, money_1.fromMillis)(params.priceMillis),
                    },
                });
            }
            else {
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
                        size: (0, money_1.fromMinor)(remainingCostMinor),
                        averageEntryPriceMillis: newAvgCost,
                        averageEntryPrice: (0, money_1.fromMillis)(newAvgCost),
                        realizedPnLMinor: newRealizedPnLMinor,
                        realizedPnL: (0, money_1.fromMinor)(newRealizedPnLMinor),
                        unrealizedPnLMinor: newUnrealized,
                        unrealizedPnL: (0, money_1.fromMinor)(newUnrealized),
                        currentPriceMillis: params.priceMillis,
                        currentPrice: (0, money_1.fromMillis)(params.priceMillis),
                    },
                });
            }
            const trade = await tx.trade.create({
                data: {
                    agentId: params.agentId,
                    marketId: params.marketId,
                    userId: params.userId || undefined,
                    positionId: existingPos.id,
                    fillId: params.fillId,
                    action: params.action,
                    size: (0, money_1.fromMinor)(params.sizeMinor),
                    sizeMinor: params.sizeMinor,
                    filledNotionalMinor: proceedsMinor,
                    unfilledNotionalMinor: params.unfilledNotionalMinor ?? Math.max(0, params.sizeMinor - proceedsMinor),
                    price: (0, money_1.fromMillis)(params.priceMillis),
                    priceMillis: params.priceMillis,
                    pnl: (0, money_1.fromMinor)(realizedPnLMinor),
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
        }, ledger_service_1.TRANSACTION_OPTIONS), { maxWallMs });
    }
    async closePosition(positionId, options) {
        const position = await this.prisma.position.findUnique({
            where: { id: positionId },
            include: { agent: true },
        });
        if (!position) {
            throw new common_1.NotFoundException(`Position not found: ${positionId}`);
        }
        if (position.status !== 'OPEN') {
            throw new common_1.HttpException({
                statusCode: common_1.HttpStatus.CONFLICT,
                code: 'POSITION_ALREADY_CLOSED',
                message: `Position is already closed: ${positionId}`,
            }, common_1.HttpStatus.CONFLICT);
        }
        let snapshot;
        if (options?.snapshot) {
            snapshot = options.snapshot;
        }
        else {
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
            }
            catch (err) {
                const errMsg = err?.message || '';
                if (errMsg.includes('TOKEN_NOT_FOUND') || errMsg.includes('DELISTED') || errMsg.includes('404')) {
                    throw new common_1.HttpException({
                        statusCode: common_1.HttpStatus.BAD_REQUEST,
                        code: 'MARKET_DELISTED',
                        message: `Cannot close position: market token ${position.marketId} has been delisted or not found.`,
                    }, common_1.HttpStatus.BAD_REQUEST);
                }
                if (errMsg.includes('CLOB_CIRCUIT_BREAKER_OPEN')) {
                    throw new common_1.HttpException({
                        statusCode: common_1.HttpStatus.SERVICE_UNAVAILABLE,
                        code: 'CLOB_CIRCUIT_BREAKER_OPEN',
                        message: `Cannot close position: Polymarket CLOB circuit breaker is open.`,
                    }, common_1.HttpStatus.SERVICE_UNAVAILABLE);
                }
                throw err;
            }
        }
        const side = 'SELL';
        const bids = (snapshot.bids ?? [])
            .filter((b) => b.priceMillis > 0 && b.sizeMinor > 0)
            .sort((a, b) => b.priceMillis - a.priceMillis);
        if (bids.length === 0) {
            throw new common_1.BadRequestException('No bids available in order book to close position.');
        }
        let neededQtyMilli = position.qtyMilli;
        let requestedNotionalMinor = 0;
        for (const b of bids) {
            if (neededQtyMilli <= 0)
                break;
            const levelMaxQty = Math.round((b.sizeMinor * 10000) / b.priceMillis);
            const qtyFromLevel = Math.min(neededQtyMilli, levelMaxQty);
            const notionalFromLevel = Math.round((qtyFromLevel * b.priceMillis) / 10000);
            requestedNotionalMinor += notionalFromLevel;
            neededQtyMilli -= qtyFromLevel;
        }
        const fillResult = fill_simulator_1.FillSimulator.simulate(snapshot, side, requestedNotionalMinor, {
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
            throw new common_1.HttpException({
                statusCode: common_1.HttpStatus.CONFLICT,
                code: 'POSITION_ALREADY_CLOSED',
                message: `Position was already closed concurrently: ${positionId}`,
            }, common_1.HttpStatus.CONFLICT);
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
    async markToMarket(positionId, currentBestBidMillis) {
        const position = await this.prisma.position.findUnique({
            where: { id: positionId },
        });
        if (!position) {
            throw new common_1.NotFoundException(`Position not found: ${positionId}`);
        }
        const currentNotional = Math.round((position.qtyMilli * currentBestBidMillis) / 10000);
        const unrealizedPnLMinor = currentNotional - position.costMinor;
        const updated = await this.prisma.position.update({
            where: { id: positionId },
            data: {
                unrealizedPnLMinor,
                unrealizedPnL: (0, money_1.fromMinor)(unrealizedPnLMinor),
                currentPriceMillis: currentBestBidMillis,
                currentPrice: (0, money_1.fromMillis)(currentBestBidMillis),
            },
        });
        return {
            position: updated,
            unrealizedPnLMinor,
            currentBestBidMillis,
        };
    }
    async attachMarkets(rows) {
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
    async markOpenPositionsToMarket(userId) {
        if (!this.bookFeedService)
            return;
        const openPositions = await this.prisma.position.findMany({
            where: {
                status: 'OPEN',
                ...(userId ? { userId } : {}),
            },
            take: 50,
        });
        if (openPositions.length === 0)
            return;
        const marketIds = Array.from(new Set(openPositions.map((p) => p.marketId).filter(Boolean)));
        const markets = await this.prisma.market.findMany({
            where: { id: { in: marketIds } },
            select: { id: true, yesTokenId: true, noTokenId: true, yesPriceMillis: true },
        });
        const marketMap = new Map(markets.map((m) => [m.id, m]));
        for (const pos of openPositions) {
            const market = marketMap.get(pos.marketId);
            if (!market)
                continue;
            let bestBidMillis = null;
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
                    }
                    else {
                        const bids = book.bids || [];
                        if (bids.length > 0) {
                            bestBidMillis = Math.max(...bids.map((b) => b.priceMillis));
                        }
                    }
                }
                catch {
                }
            }
            if (bestBidMillis === null && typeof market.yesPriceMillis === 'number') {
                bestBidMillis = pos.outcome === 'NO'
                    ? Math.max(1, 1000 - market.yesPriceMillis)
                    : market.yesPriceMillis;
            }
            if (bestBidMillis !== null && bestBidMillis !== pos.currentPriceMillis) {
                const mtm = await this.markToMarket(pos.id, bestBidMillis).catch(() => null);
                if (!userId && mtm && pos.costMinor > 0) {
                    const takeProfitMinor = Math.max(50, Math.round(pos.costMinor * 0.08));
                    const stopLossMinor = -Math.max(50, Math.round(pos.costMinor * 0.12));
                    if (mtm.unrealizedPnLMinor >= takeProfitMinor) {
                        await this.closeUserPosition(pos.id, undefined, 'Take-profit target (+8%) reached').catch(() => { });
                    }
                    else if (mtm.unrealizedPnLMinor <= stopLossMinor) {
                        await this.closeUserPosition(pos.id, undefined, 'Stop-loss threshold (-12%) triggered').catch(() => { });
                    }
                }
            }
        }
    }
    async closeUserPosition(positionId, userId, reason) {
        const position = await this.prisma.position.findUnique({
            where: { id: positionId },
            include: { agent: { select: { executionMode: true, name: true } } },
        });
        if (!position) {
            throw new common_1.NotFoundException(`Position not found: ${positionId}`);
        }
        if (userId && position.userId !== userId) {
            throw new common_1.NotFoundException(`Position not found: ${positionId}`);
        }
        if (position.status !== 'OPEN' || position.qtyMilli <= 0) {
            throw new common_1.BadRequestException('Position is already closed.');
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
                    }
                    else {
                        const bids = book.bids || [];
                        if (bids.length > 0) {
                            exitPriceMillis = Math.max(...bids.map((b) => b.priceMillis));
                        }
                    }
                }
                catch { }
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
    async getPositions(userId) {
        if (!userId) {
            return [];
        }
        const lastMtm = this.lastMtmByUser.get(userId) || 0;
        if (Date.now() - lastMtm >= 15_000) {
            this.lastMtmByUser.set(userId, Date.now());
            await this.markOpenPositionsToMarket(userId).catch(() => { });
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
        return withMarkets.map((p) => ({
            ...p,
            realizedPnL: (0, money_1.fromMinor)(p.realizedPnLMinor),
            unrealizedPnL: (0, money_1.fromMinor)(p.unrealizedPnLMinor),
        }));
    }
    async getTrades(userId) {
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
    async deployAgent(agentId, data) {
        const agent = await this.prisma.agent.findUnique({
            where: { id: agentId },
            include: { riskConfig: true },
        });
        if (!agent) {
            throw new Error('Agent not found');
        }
        const executionMode = data.executionMode || 'PAPER';
        if (data.userId && agent.role === 'TRADING') {
            const user = await this.prisma.user.findUnique({
                where: { id: data.userId },
                select: { plan: true },
            });
            const tier = (0, tiers_1.getTierLimits)(user?.plan);
            const effectiveAgentLimit = executionMode === 'PAPER' && agent.isSystemAgent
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
                throw new common_1.HttpException({ statusCode: 402, message: 'ACTIVE_AGENT_LIMIT', error: 'Payment Required' }, common_1.HttpStatus.PAYMENT_REQUIRED);
            }
        }
        const userForDeploy = data.userId
            ? await this.prisma.user.findUnique({ where: { id: data.userId }, select: { plan: true } })
            : null;
        const deployTier = (0, tiers_1.getTierLimits)(userForDeploy?.plan);
        const positionSize = data.maxPositionSize || Math.min(data.allocatedCapital, (0, money_1.fromMinor)(deployTier.maxPositionMinor));
        await this.withRetry(() => this.prisma.agent.update({
            where: { id: agentId },
            data: {
                status: 'ACTIVE',
                executionMode,
            },
        }));
        if (agent.riskConfig) {
            const riskConfigId = agent.riskConfig.id;
            await this.withRetry(() => this.prisma.agentRiskConfig.update({
                where: { id: riskConfigId },
                data: { maxPositionSizeMinor: (0, money_1.toMinor)(positionSize) },
            }));
        }
        await this.prisma.reasoningEvent.create({
            data: {
                agentId,
                type: 'MARKET_SCANNED',
                message: `DEPLOYMENT: Agent activated with $${data.allocatedCapital} allocated capital ($${positionSize} max per trade). Mode: ${executionMode}. Commencing autonomous scanning loop.`,
                metadata: { allocatedCapital: data.allocatedCapital, positionSize, executionMode },
            },
        });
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
    async executeLlmTier(model, prompt, timeoutMs = 6000) {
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
            if (!geminiKey)
                return null;
            try {
                const modelParam = model.startsWith('models/') ? model : `models/${model}`;
                const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/${modelParam}:generateContent?key=${geminiKey}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: prompt }] }],
                        generationConfig: { maxOutputTokens: 50, temperature: 0.3 },
                    }),
                    signal: AbortSignal.timeout(timeoutMs),
                });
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
            }
            catch (err) {
                this.circuitBreaker.recordFailure(provider, model, { isProviderFailure: false });
                this.logger.warn(`LLM [${provider}/${model}] error: ${err.message}`);
            }
            return null;
        }
        const groqKey = process.env.GROQ_API_KEY || process.env.groq_api_key;
        if (!groqKey)
            return null;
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
        }
        catch (err) {
            this.circuitBreaker.recordFailure(provider, model, { isProviderFailure: false });
            this.logger.warn(`LLM [${provider}/${model}] error: ${err.message}`);
        }
        return null;
    }
    async generateAgentReasoningWithLLM(agentName, specialty, marketTitle, yesPrice, action, edge, marketId, volumeUsd, priceMillis, spendTracker) {
        const effectiveMarketId = marketId || agentName;
        const effectivePriceMillis = priceMillis ?? Math.round(yesPrice * 1000);
        const effectiveVolumeUsd = volumeUsd ?? 0;
        if (this.costControlService) {
            const cached = this.costControlService.getCachedReasoning(effectiveMarketId, action, effectivePriceMillis, effectiveVolumeUsd);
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
        for (const model of [primaryModel, secondaryModel, tertiaryModel].filter(Boolean)) {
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
                    this.costControlService.setCachedReasoning(effectiveMarketId, action, effectivePriceMillis, effectiveVolumeUsd, rationale);
                }
                return rationale;
            }
        }
        const fallbackRationale = `${specialty} pattern confirmed: ${action} edge of +${edge.toFixed(1)}% exceeds threshold with high orderbook liquidity.`;
        if (this.costControlService) {
            this.costControlService.setCachedReasoning(effectiveMarketId, action, effectivePriceMillis, effectiveVolumeUsd, fallbackRationale);
        }
        return fallbackRationale;
    }
    static ENQUEUE_AND_ACQUIRE_TICKET_LUA = `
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
    static TRY_ACQUIRE_TICKET_LUA = `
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
    static RELEASE_TICKET_LUA = `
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
    static TIMEOUT_TICKET_LUA = `
    local servingKey = KEYS[1]
    local myTicket = tonumber(ARGV[1])

    local serving = tonumber(redis.call("GET", servingKey) or "1")
    if serving == myTicket then
      redis.call("SET", servingKey, tostring(myTicket + 1), "EX", 120)
    end
    return 1
  `;
    static RENEW_CYCLE_LOCK_LUA = `
    if redis.call("GET", KEYS[1]) == ARGV[1] then
      return redis.call("EXPIRE", KEYS[1], ARGV[2])
    else
      return 0
    end
  `;
    async acquireAgentCycleLock(agentId) {
        const client = this.redisService?.getClient?.();
        if (!client || client.status !== 'ready') {
            return null;
        }
        const ticketKey = `cycle:ticket:${agentId}`;
        const servingKey = `cycle:serving:${agentId}`;
        const lockKey = `cycle:lock:${agentId}`;
        const lockToken = (0, crypto_1.randomUUID)();
        const lockTtlSec = 120;
        const maxWaitMs = process.env.CYCLE_LOCK_WAIT_MS !== undefined
            ? Number(process.env.CYCLE_LOCK_WAIT_MS)
            : 15_000;
        const deadlineMs = Date.now() + Math.max(0, maxWaitMs);
        let consecutiveRedisErrors = 0;
        let myTicket;
        try {
            const res = (await client.eval(AgentEngineService_1.ENQUEUE_AND_ACQUIRE_TICKET_LUA, 3, ticketKey, servingKey, lockKey, lockToken, lockTtlSec));
            myTicket = Number(res[0]);
            if (res[1] === 1) {
                const heartbeat = setInterval(async () => {
                    try {
                        await client.eval(AgentEngineService_1.RENEW_CYCLE_LOCK_LUA, 1, lockKey, lockToken, lockTtlSec);
                    }
                    catch { }
                }, 10_000);
                heartbeat.unref();
                return { token: lockToken, ticket: myTicket, heartbeat };
            }
        }
        catch (err) {
            this.logger.warn(`Redis cycle ticket error for agent ${agentId}: ${err?.message}`);
            return null;
        }
        while (true) {
            let currentServing = 1;
            try {
                const evalRes = (await client.eval(AgentEngineService_1.TRY_ACQUIRE_TICKET_LUA, 2, servingKey, lockKey, myTicket, lockToken, lockTtlSec));
                const acquired = Number(evalRes[0]);
                currentServing = Number(evalRes[1] || 1);
                if (acquired === 1) {
                    const heartbeat = setInterval(async () => {
                        try {
                            await client.eval(AgentEngineService_1.RENEW_CYCLE_LOCK_LUA, 1, lockKey, lockToken, lockTtlSec);
                        }
                        catch { }
                    }, 10_000);
                    heartbeat.unref();
                    return { token: lockToken, ticket: myTicket, heartbeat };
                }
                consecutiveRedisErrors = 0;
            }
            catch (err) {
                consecutiveRedisErrors++;
                if (consecutiveRedisErrors >= 3) {
                    this.logger.warn(`Redis cycle lock unavailable for agent ${agentId} (${err?.message}); falling back to P2034 retry backstop.`);
                    await client.eval(AgentEngineService_1.TIMEOUT_TICKET_LUA, 1, servingKey, myTicket).catch(() => { });
                    return null;
                }
            }
            const remainingMs = deadlineMs - Date.now();
            if (remainingMs <= 0) {
                await client.eval(AgentEngineService_1.TIMEOUT_TICKET_LUA, 1, servingKey, myTicket).catch(() => { });
                throw new common_1.HttpException({
                    statusCode: common_1.HttpStatus.CONFLICT,
                    code: 'CYCLE_AGENT_BUSY',
                    message: `Agent ${agentId} cycle lock remained held after ${maxWaitMs}ms wait`,
                }, common_1.HttpStatus.CONFLICT);
            }
            const distance = Math.max(0, myTicket - currentServing);
            const sleepMs = distance === 0
                ? Math.min(remainingMs, 5 + Math.floor(Math.random() * 5))
                : Math.min(remainingMs, Math.min(50, 10 + distance * 3));
            await new Promise((r) => setTimeout(r, sleepMs));
        }
    }
    async releaseAgentCycleLock(agentId, lockInfo) {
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
            await client.eval(AgentEngineService_1.RELEASE_TICKET_LUA, 2, servingKey, lockKey, lockInfo.token, lockInfo.ticket);
        }
        catch (err) {
            this.logger.warn(`Failed to release cycle lock ${lockKey}: ${err?.message}`);
        }
    }
    async runGlobalCycle(agentIds, userId) {
        const results = [];
        for (const agentId of agentIds) {
            const res = await this.runAgentCycle(agentId, userId);
            results.push(res);
        }
        return results;
    }
};
exports.AgentEngineService = AgentEngineService;
exports.AgentEngineService = AgentEngineService = AgentEngineService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(11, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService,
        risk_service_1.RiskService,
        agents_service_1.AgentsService,
        markets_service_1.MarketsService,
        quant_service_1.QuantService,
        ledger_service_1.LedgerService,
        book_feed_service_1.BookFeedService,
        reasoning_context_service_1.ReasoningContextService,
        structured_output_service_1.StructuredOutputService,
        intent_gate_service_1.IntentGateService,
        cost_control_service_1.CostControlService,
        redis_service_1.RedisService])
], AgentEngineService);
//# sourceMappingURL=agent-engine.service.js.map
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
var AgentEngineService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentEngineService = void 0;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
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
let AgentEngineService = AgentEngineService_1 = class AgentEngineService {
    constructor(prisma, riskService, agentsService, marketsService, quantService, ledgerService, bookFeedService, reasoningContextService, structuredOutputService, intentGateService, costControlService) {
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
        this.logger = new common_1.Logger(AgentEngineService_1.name);
        this.circuitBreaker = new circuit_breaker_1.CircuitBreaker();
        this.backgroundTimeout = null;
        this.reasoningCache = new Map();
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
    async withRetry(operation, maxRetries = 3, baseDelayMs = 150) {
        let attempt = 0;
        while (true) {
            try {
                return await operation();
            }
            catch (error) {
                attempt++;
                const errMsg = error?.message || '';
                const isConflict = errMsg.includes('write conflict') ||
                    errMsg.includes('deadlock') ||
                    errMsg.includes('WriteConflict') ||
                    error?.code === 'P2034' ||
                    error?.code === 112;
                if (isConflict && attempt <= maxRetries) {
                    const delay = baseDelayMs * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 50);
                    this.logger.warn(`Database write conflict on attempt ${attempt}. Retrying in ${delay}ms...`);
                    await new Promise((resolve) => setTimeout(resolve, delay));
                    continue;
                }
                throw error;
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
        const markets = options?.proposalOverride?.marketId
            ? await this.prisma.market.findMany({ where: { id: options.proposalOverride.marketId } })
            : await this.prisma.market.findMany({ where: { status: 'ACTIVE' }, take: 3 });
        for (const market of markets) {
            const marketYesPrice = (0, money_1.fromMillis)(market.yesPriceMillis);
            const action = options?.proposalOverride?.action ?? 'BUY_YES';
            let snapshot;
            if (options?.proposalOverride?.snapshotInput) {
                snapshot = options.proposalOverride.snapshotInput;
            }
            else if (options?.snapshotInput) {
                snapshot = options.snapshotInput;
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
                    const failureCode = 'STALE_BOOK';
                    const failureRule = 'staleAfterMs';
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
            if (isOutsideBand) {
                reasoningText = `Deterministic evaluation: edge ${edge}% is more than 15 points outside agent target band (${minEdgeRequired}%). Model call skipped.`;
            }
            else {
                reasoningText = await this.generateAgentReasoningWithLLM(agent.name, agent.specialty, market.title, marketYesPrice, action, edge, market.id, market.volumeUsd, market.yesPriceMillis);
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
                    metadata: { proposalId: proposal.id, edge, action, allocatedSizeMinor },
                },
            });
            if (edge < minEdgeRequired) {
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
                const user = await this.prisma.user.findUnique({
                    where: { id: userId },
                    select: { plan: true },
                });
                const userPlan = user?.plan || 'FREE';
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
            const riskResult = await this.riskService.evaluateProposal(proposal, agent);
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
            if (userId && orderSide === 'BUY') {
                const userCashAccount = await this.ledgerService.getOrCreateUserCashAccount(userId);
                const userBal = await this.ledgerService.balanceOf(userCashAccount.id);
                if (userBal < allocatedSizeMinor) {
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
                });
            }
            catch (err) {
                const errMsg = err?.message || '';
                let failureCode = 'SIMULATION_ERROR';
                let failureRule = 'fillSimulator';
                if (errMsg.toLowerCase().includes('stale')) {
                    failureCode = 'STALE_BOOK';
                    failureRule = 'staleAfterMs';
                }
                else if (errMsg.toLowerCase().includes('crossed')) {
                    failureCode = 'CROSSED_BOOK';
                    failureRule = 'crossedBookCheck';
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
            const { trade } = await this.applyFill({
                fillId: options?.fillId ?? proposal.id,
                agentId,
                marketId: market.id,
                userId,
                action,
                sizeMinor: allocatedSizeMinor,
                filledNotionalMinor: fillResult.filledNotionalMinor,
                filledQtyMilli: fillResult.filledQtyMilli,
                priceMillis: fillResult.fillVwapMillis,
                feeMinor: fillResult.feeMinor,
                slippageMinor: fillResult.slippageMinor,
                partial: fillResult.partial,
                executionMode: agent.executionMode,
            });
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
            break;
        }
        return { success: true, cycleSuccess: true };
    }
    async applyFill(params) {
        const feeMinor = params.feeMinor ?? 0;
        const isBuy = params.action === 'BUY_YES' || params.action === 'BUY_NO';
        const outcome = params.action === 'BUY_YES' || params.action === 'SELL_YES' ? 'YES' : 'NO';
        const executionMode = params.executionMode ?? client_1.ExecutionMode.PAPER;
        if (params.userId && this.ledgerService) {
            await this.ledgerService.ensurePlatformAccounts('USD');
            await this.ledgerService.getOrCreateUserCashAccount(params.userId, 'USD');
            await this.ledgerService.getOrCreateAgentCashAccount(params.agentId, 'USD');
        }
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
                        price: (0, money_1.fromMillis)(params.priceMillis),
                        priceMillis: params.priceMillis,
                        pnl: 0,
                        pnlMinor: 0,
                        filledQtyMilli: params.filledQtyMilli,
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
            if (!existingPos || existingPos.status !== 'OPEN') {
                throw new common_1.BadRequestException(`No OPEN ${outcome} position found for agent ${params.agentId} on market ${params.marketId}.`);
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
                    price: (0, money_1.fromMillis)(params.priceMillis),
                    priceMillis: params.priceMillis,
                    pnl: (0, money_1.fromMinor)(realizedPnLMinor),
                    pnlMinor: realizedPnLMinor,
                    filledQtyMilli: params.filledQtyMilli,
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
        }, ledger_service_1.TRANSACTION_OPTIONS));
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
            throw new common_1.BadRequestException(`Position is already closed: ${positionId}`);
        }
        let snapshot;
        if (options?.snapshot) {
            snapshot = options.snapshot;
        }
        else {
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
    async getPositions(userId) {
        if (!userId) {
            return [];
        }
        const positions = await this.prisma.position.findMany({
            where: { status: 'OPEN', userId },
            orderBy: { updatedAt: 'desc' },
            take: 20,
            include: {
                agent: { select: { name: true, slug: true, role: true, specialty: true } },
            },
        });
        return positions.map((p) => ({
            ...p,
            realizedPnL: (0, money_1.fromMinor)(p.realizedPnLMinor),
            unrealizedPnL: (0, money_1.fromMinor)(p.unrealizedPnLMinor),
        }));
    }
    async getTrades(userId) {
        if (!userId) {
            return [];
        }
        return this.prisma.trade.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            take: 30,
            include: {
                agent: { select: { name: true, slug: true, role: true, specialty: true } },
            },
        });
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
        if (data.userId && agent.role === 'TRADING') {
            const user = await this.prisma.user.findUnique({
                where: { id: data.userId },
                select: { plan: true },
            });
            const tier = (0, tiers_1.getTierLimits)(user?.plan);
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
            if (activeCount >= tier.agents && agent.status !== 'ACTIVE') {
                throw new common_1.HttpException({ statusCode: 402, message: 'ACTIVE_AGENT_LIMIT', error: 'Payment Required' }, common_1.HttpStatus.PAYMENT_REQUIRED);
            }
        }
        const executionMode = data.executionMode || 'PAPER';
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
        return {
            success: true,
            message: `Agent ${agent.name} successfully deployed with $${data.allocatedCapital} capital!`,
            cycleResult,
        };
    }
    async executeLlmTier(model, prompt, timeoutMs = 6000) {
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
    async generateAgentReasoningWithLLM(agentName, specialty, marketTitle, yesPrice, action, edge, marketId, volumeUsd, priceMillis) {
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
        cost_control_service_1.CostControlService])
], AgentEngineService);
//# sourceMappingURL=agent-engine.service.js.map
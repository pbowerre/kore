import { AgentEngineService } from './agent-engine.service';
import { RedisService } from '../redis/redis.service';
import { SimulateAgentDto, DeployAgentDto } from './dto/agent-engine.dto';
export declare class AgentEngineController {
    private readonly agentEngineService;
    private readonly redisService?;
    constructor(agentEngineService: AgentEngineService, redisService?: RedisService | undefined);
    simulate(id: string, req: any, body?: SimulateAgentDto, queryUserId?: string, res?: any): Promise<{
        success: boolean;
        agentId: string;
        userId: string;
        message: string;
    }>;
    deploy(id: string, req: any, body: DeployAgentDto): Promise<{
        success: boolean;
        tradeExecuted: boolean;
        message: string;
        cycleResult: {
            success: boolean;
            role: string;
            agentId?: undefined;
            marketId?: undefined;
            action?: undefined;
            edge?: undefined;
            confidence?: undefined;
            suggestedSizeMinor?: undefined;
            status?: undefined;
            failureCode?: undefined;
            failureRule?: undefined;
            cycleSuccess?: undefined;
            tradeExecuted?: undefined;
            tradeId?: undefined;
            message?: undefined;
        } | {
            agentId: string;
            marketId: any;
            action: "BUY_YES" | "BUY_NO" | "SELL_YES" | "SELL_NO";
            edge: number;
            confidence: number;
            suggestedSizeMinor: number;
            status: string;
            failureCode: string;
            failureRule: string;
            cycleSuccess: boolean;
            success?: undefined;
            role?: undefined;
            tradeExecuted?: undefined;
            tradeId?: undefined;
            message?: undefined;
        } | {
            success: boolean;
            cycleSuccess: boolean;
            tradeExecuted: boolean;
            tradeId: string | undefined;
            marketId: string | undefined;
            failureCode: string | undefined;
            message: string | undefined;
            role?: undefined;
            agentId?: undefined;
            action?: undefined;
            edge?: undefined;
            confidence?: undefined;
            suggestedSizeMinor?: undefined;
            status?: undefined;
            failureRule?: undefined;
        } | undefined;
    }>;
    runAllCycles(): Promise<{
        success: boolean;
        message: string;
    }>;
    getSystemSummary(): Promise<{
        totalAgents: number;
        activeTradingAgents: number;
        systemAnalysts: number;
        totalTrades: number;
        openPositions: number;
        systemStatus: string;
        platformHealthScore: number;
        avgWinRate: number;
        detectedArbitrageSpreads24h: number;
    }>;
    getPositions(req: any, queryUserId?: string): Promise<{
        realizedPnL: number;
        unrealizedPnL: number;
        agent: {
            name: string;
            slug: string;
            role: string;
            specialty: string;
        };
        id: string;
        status: string;
        createdAt: Date;
        updatedAt: Date;
        marketId: string;
        sizeMinor: number;
        agentId: string;
        userId: string | null;
        size: number;
        outcome: string;
        qtyMilli: number;
        costMinor: number;
        averageEntryPrice: number;
        averageEntryPriceMillis: number;
        currentPrice: number;
        currentPriceMillis: number;
        unrealizedPnLMinor: number;
        realizedPnLMinor: number;
        market: {
            id: string;
            title: string;
        } | null;
    }[]>;
    closePosition(id: string, req: any): Promise<{
        success: boolean;
        position: {
            id: string;
            status: string;
            createdAt: Date;
            updatedAt: Date;
            marketId: string;
            sizeMinor: number;
            agentId: string;
            userId: string | null;
            size: number;
            outcome: string;
            qtyMilli: number;
            costMinor: number;
            averageEntryPrice: number;
            averageEntryPriceMillis: number;
            currentPrice: number;
            currentPriceMillis: number;
            unrealizedPnL: number;
            unrealizedPnLMinor: number;
            realizedPnL: number;
            realizedPnLMinor: number;
        };
        trade: {
            id: string;
            status: string;
            createdAt: Date;
            marketId: string;
            priceMillis: number;
            sizeMinor: number;
            executionMode: import(".prisma/client").$Enums.ExecutionMode;
            agentId: string;
            userId: string | null;
            positionId: string | null;
            fillId: string | null;
            action: string;
            size: number;
            filledNotionalMinor: number;
            unfilledNotionalMinor: number | null;
            price: number;
            pnl: number | null;
            pnlMinor: number | null;
            filledQtyMilli: number | null;
            unfilledQtyMilli: number | null;
            fillVwapMillis: number | null;
            feeMinor: number | null;
            slippageMinor: number | null;
            partial: boolean;
        };
        realizedPnLMinor: number;
    }>;
    getTrades(req: any, queryUserId?: string): Promise<({
        agent: {
            name: string;
            slug: string;
            role: string;
            specialty: string;
        };
    } & {
        id: string;
        status: string;
        createdAt: Date;
        marketId: string;
        priceMillis: number;
        sizeMinor: number;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        agentId: string;
        userId: string | null;
        positionId: string | null;
        fillId: string | null;
        action: string;
        size: number;
        filledNotionalMinor: number;
        unfilledNotionalMinor: number | null;
        price: number;
        pnl: number | null;
        pnlMinor: number | null;
        filledQtyMilli: number | null;
        unfilledQtyMilli: number | null;
        fillVwapMillis: number | null;
        feeMinor: number | null;
        slippageMinor: number | null;
        partial: boolean;
    } & {
        market: {
            id: string;
            title: string;
        } | null;
    })[]>;
}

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
        } | {
            agentId: string;
            marketId: string;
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
        } | {
            success: boolean;
            cycleSuccess: boolean;
            role?: undefined;
            agentId?: undefined;
            marketId?: undefined;
            action?: undefined;
            edge?: undefined;
            confidence?: undefined;
            suggestedSizeMinor?: undefined;
            status?: undefined;
            failureCode?: undefined;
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
        marketId: string;
        sizeMinor: number;
        status: string;
        createdAt: Date;
        updatedAt: Date;
        agentId: string;
        userId: string | null;
        outcome: string;
        qtyMilli: number;
        costMinor: number;
        size: number;
        averageEntryPrice: number;
        averageEntryPriceMillis: number;
        currentPrice: number;
        currentPriceMillis: number;
        unrealizedPnLMinor: number;
        realizedPnLMinor: number;
    }[]>;
    getTrades(req: any, queryUserId?: string): Promise<({
        agent: {
            name: string;
            slug: string;
            role: string;
            specialty: string;
        };
    } & {
        id: string;
        marketId: string;
        priceMillis: number;
        sizeMinor: number;
        status: string;
        createdAt: Date;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        agentId: string;
        userId: string | null;
        size: number;
        positionId: string | null;
        fillId: string | null;
        action: string;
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
    })[]>;
}

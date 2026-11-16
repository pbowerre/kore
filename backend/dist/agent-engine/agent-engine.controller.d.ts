import { AgentEngineService } from './agent-engine.service';
import { RedisService } from '../redis/redis.service';
import { SimulateAgentDto, DeployAgentDto } from './dto/agent-engine.dto';
export declare class AgentEngineController {
    private readonly agentEngineService;
    private readonly redisService?;
    constructor(agentEngineService: AgentEngineService, redisService?: RedisService | undefined);
    simulate(id: string, req: any, res: any, body?: SimulateAgentDto, queryUserId?: string): Promise<{
        success: boolean;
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
            action: "BUY_YES" | "BUY_NO";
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
    getPositions(req: any, queryUserId?: string): Promise<({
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
        updatedAt: Date;
        marketId: string;
        agentId: string;
        userId: string | null;
        outcome: string;
        qtyMilli: number;
        costMinor: number;
        size: number;
        sizeMinor: number;
        averageEntryPrice: number;
        averageEntryPriceMillis: number;
        currentPrice: number;
        currentPriceMillis: number;
        unrealizedPnL: number;
        unrealizedPnLMinor: number;
        realizedPnL: number;
        realizedPnLMinor: number;
    })[]>;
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
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        createdAt: Date;
        marketId: string;
        agentId: string;
        userId: string | null;
        size: number;
        sizeMinor: number;
        action: string;
        filledNotionalMinor: number;
        price: number;
        priceMillis: number;
        pnl: number | null;
        pnlMinor: number | null;
        filledQtyMilli: number | null;
        fillVwapMillis: number | null;
        feeMinor: number | null;
        slippageMinor: number | null;
        partial: boolean;
    })[]>;
}

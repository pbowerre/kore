import { AgentsService } from './agents.service';
export declare class AgentsController {
    private readonly agentsService;
    constructor(agentsService: AgentsService);
    create(body: any): Promise<{
        strategy: {
            marketCategories: string[];
            minProbabilityEdge: number;
            minConfidence: number;
            liquidityPreference: string;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            agentId: string;
        } | null;
        riskConfig: {
            maxPositionSize: number;
            maxDailyLoss: number;
            maxDrawdown: number;
            maxOpenPositions: number;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            maxPositionSizeMinor: number | null;
            maxDailyLossMinor: number | null;
            agentId: string;
        } | null;
    } & {
        name: string;
        slug: string;
        description: string;
        role: string;
        specialty: string;
        id: string;
        isSystemAgent: boolean;
        winRate: number;
        totalTrades: number;
        totalProfit: number;
        totalProfitMinor: number | null;
        status: import(".prisma/client").$Enums.AgentStatus;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        createdAt: Date;
        updatedAt: Date;
        ownerId: string | null;
    }>;
    findAll(role?: string): Promise<({
        strategy: {
            marketCategories: string[];
            minProbabilityEdge: number;
            minConfidence: number;
            liquidityPreference: string;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            agentId: string;
        } | null;
        riskConfig: {
            maxPositionSize: number;
            maxDailyLoss: number;
            maxDrawdown: number;
            maxOpenPositions: number;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            maxPositionSizeMinor: number | null;
            maxDailyLossMinor: number | null;
            agentId: string;
        } | null;
    } & {
        name: string;
        slug: string;
        description: string;
        role: string;
        specialty: string;
        id: string;
        isSystemAgent: boolean;
        winRate: number;
        totalTrades: number;
        totalProfit: number;
        totalProfitMinor: number | null;
        status: import(".prisma/client").$Enums.AgentStatus;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        createdAt: Date;
        updatedAt: Date;
        ownerId: string | null;
    })[]>;
    getGlobalReasoningFeed(): Promise<({
        agent: {
            name: string;
            slug: string;
            role: string;
            specialty: string;
        };
    } & {
        id: string;
        createdAt: Date;
        agentId: string;
        marketId: string | null;
        type: string;
        message: string;
        metadata: import("@prisma/client/runtime/library").JsonValue | null;
    })[]>;
    findOne(id: string): Promise<{
        strategy: {
            marketCategories: string[];
            minProbabilityEdge: number;
            minConfidence: number;
            liquidityPreference: string;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            agentId: string;
        } | null;
        riskConfig: {
            maxPositionSize: number;
            maxDailyLoss: number;
            maxDrawdown: number;
            maxOpenPositions: number;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            maxPositionSizeMinor: number | null;
            maxDailyLossMinor: number | null;
            agentId: string;
        } | null;
    } & {
        name: string;
        slug: string;
        description: string;
        role: string;
        specialty: string;
        id: string;
        isSystemAgent: boolean;
        winRate: number;
        totalTrades: number;
        totalProfit: number;
        totalProfitMinor: number | null;
        status: import(".prisma/client").$Enums.AgentStatus;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        createdAt: Date;
        updatedAt: Date;
        ownerId: string | null;
    }>;
    getReasoningFeed(id: string): Promise<({
        agent: {
            name: string;
            slug: string;
            role: string;
            specialty: string;
        };
    } & {
        id: string;
        createdAt: Date;
        agentId: string;
        marketId: string | null;
        type: string;
        message: string;
        metadata: import("@prisma/client/runtime/library").JsonValue | null;
    })[]>;
    resume(id: string): Promise<{
        name: string;
        slug: string;
        description: string;
        role: string;
        specialty: string;
        id: string;
        isSystemAgent: boolean;
        winRate: number;
        totalTrades: number;
        totalProfit: number;
        totalProfitMinor: number | null;
        status: import(".prisma/client").$Enums.AgentStatus;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        createdAt: Date;
        updatedAt: Date;
        ownerId: string | null;
    }>;
    pause(id: string): Promise<{
        name: string;
        slug: string;
        description: string;
        role: string;
        specialty: string;
        id: string;
        isSystemAgent: boolean;
        winRate: number;
        totalTrades: number;
        totalProfit: number;
        totalProfitMinor: number | null;
        status: import(".prisma/client").$Enums.AgentStatus;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        createdAt: Date;
        updatedAt: Date;
        ownerId: string | null;
    }>;
    stop(id: string): Promise<{
        name: string;
        slug: string;
        description: string;
        role: string;
        specialty: string;
        id: string;
        isSystemAgent: boolean;
        winRate: number;
        totalTrades: number;
        totalProfit: number;
        totalProfitMinor: number | null;
        status: import(".prisma/client").$Enums.AgentStatus;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        createdAt: Date;
        updatedAt: Date;
        ownerId: string | null;
    }>;
}

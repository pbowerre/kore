import { PrismaService } from '../prisma/prisma.service';
export declare class AgentsService {
    private prisma;
    private readonly logger;
    constructor(prisma: PrismaService);
    create(createAgentDto: any, userId?: string): Promise<{
        strategy: {
            id: string;
            agentId: string;
            createdAt: Date;
            updatedAt: Date;
            marketCategories: string[];
            minProbabilityEdge: number;
            minConfidence: number;
            liquidityPreference: string;
        } | null;
        riskConfig: {
            id: string;
            agentId: string;
            createdAt: Date;
            updatedAt: Date;
            maxPositionSize: number;
            maxPositionSizeMinor: number;
            maxDailyLoss: number;
            maxDailyLossMinor: number;
            maxDrawdown: number;
            maxOpenPositions: number;
        } | null;
    } & {
        name: string;
        id: string;
        status: import(".prisma/client").$Enums.AgentStatus;
        createdAt: Date;
        slug: string;
        description: string;
        ownerId: string | null;
        role: string;
        specialty: string;
        isSystemAgent: boolean;
        isPlatform: boolean;
        winRate: number;
        totalTrades: number;
        totalProfit: number;
        totalProfitMinor: number;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        updatedAt: Date;
    }>;
    findAll(role?: string): Promise<({
        strategy: {
            id: string;
            agentId: string;
            createdAt: Date;
            updatedAt: Date;
            marketCategories: string[];
            minProbabilityEdge: number;
            minConfidence: number;
            liquidityPreference: string;
        } | null;
        riskConfig: {
            id: string;
            agentId: string;
            createdAt: Date;
            updatedAt: Date;
            maxPositionSize: number;
            maxPositionSizeMinor: number;
            maxDailyLoss: number;
            maxDailyLossMinor: number;
            maxDrawdown: number;
            maxOpenPositions: number;
        } | null;
    } & {
        name: string;
        id: string;
        status: import(".prisma/client").$Enums.AgentStatus;
        createdAt: Date;
        slug: string;
        description: string;
        ownerId: string | null;
        role: string;
        specialty: string;
        isSystemAgent: boolean;
        isPlatform: boolean;
        winRate: number;
        totalTrades: number;
        totalProfit: number;
        totalProfitMinor: number;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        updatedAt: Date;
    })[]>;
    findOne(id: string): Promise<{
        strategy: {
            id: string;
            agentId: string;
            createdAt: Date;
            updatedAt: Date;
            marketCategories: string[];
            minProbabilityEdge: number;
            minConfidence: number;
            liquidityPreference: string;
        } | null;
        riskConfig: {
            id: string;
            agentId: string;
            createdAt: Date;
            updatedAt: Date;
            maxPositionSize: number;
            maxPositionSizeMinor: number;
            maxDailyLoss: number;
            maxDailyLossMinor: number;
            maxDrawdown: number;
            maxOpenPositions: number;
        } | null;
    } & {
        name: string;
        id: string;
        status: import(".prisma/client").$Enums.AgentStatus;
        createdAt: Date;
        slug: string;
        description: string;
        ownerId: string | null;
        role: string;
        specialty: string;
        isSystemAgent: boolean;
        isPlatform: boolean;
        winRate: number;
        totalTrades: number;
        totalProfit: number;
        totalProfitMinor: number;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        updatedAt: Date;
    }>;
    updateStatus(id: string, status: any): Promise<{
        name: string;
        id: string;
        status: import(".prisma/client").$Enums.AgentStatus;
        createdAt: Date;
        slug: string;
        description: string;
        ownerId: string | null;
        role: string;
        specialty: string;
        isSystemAgent: boolean;
        isPlatform: boolean;
        winRate: number;
        totalTrades: number;
        totalProfit: number;
        totalProfitMinor: number;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        updatedAt: Date;
    }>;
    getReasoningFeed(id: string): Promise<({
        agent: {
            name: string;
            slug: string;
            role: string;
            specialty: string;
        };
    } & {
        message: string;
        type: string;
        id: string;
        marketId: string | null;
        agentId: string;
        createdAt: Date;
        metadata: import("@prisma/client/runtime/library").JsonValue | null;
    })[]>;
    getGlobalReasoningFeed(): Promise<({
        agent: {
            name: string;
            slug: string;
            role: string;
            specialty: string;
        };
    } & {
        message: string;
        type: string;
        id: string;
        marketId: string | null;
        agentId: string;
        createdAt: Date;
        metadata: import("@prisma/client/runtime/library").JsonValue | null;
    })[]>;
}

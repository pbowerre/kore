import { AgentsService } from './agents.service';
import { CreateAgentDto } from './dto/create-agent.dto';
export declare class AgentsController {
    private readonly agentsService;
    constructor(agentsService: AgentsService);
    create(req: any, body: CreateAgentDto): Promise<{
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
    resume(id: string): Promise<{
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
    pause(id: string): Promise<{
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
    stop(id: string): Promise<{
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
}

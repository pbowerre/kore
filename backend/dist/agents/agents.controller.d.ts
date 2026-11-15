import { AgentsService } from './agents.service';
import { CreateAgentDto } from './dto/create-agent.dto';
export declare class AgentsController {
    private readonly agentsService;
    constructor(agentsService: AgentsService);
    create(req: any, body: CreateAgentDto): Promise<{
        strategy: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            agentId: string;
            marketCategories: string[];
            minProbabilityEdge: number;
            minConfidence: number;
            liquidityPreference: string;
        } | null;
        riskConfig: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            agentId: string;
            maxPositionSize: number;
            maxPositionSizeMinor: number;
            maxDailyLoss: number;
            maxDailyLossMinor: number;
            maxDrawdown: number;
            maxOpenPositions: number;
        } | null;
    } & {
        id: string;
        description: string;
        status: import(".prisma/client").$Enums.AgentStatus;
        createdAt: Date;
        updatedAt: Date;
        name: string;
        slug: string;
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
    }>;
    findAll(role?: string): Promise<({
        strategy: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            agentId: string;
            marketCategories: string[];
            minProbabilityEdge: number;
            minConfidence: number;
            liquidityPreference: string;
        } | null;
        riskConfig: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            agentId: string;
            maxPositionSize: number;
            maxPositionSizeMinor: number;
            maxDailyLoss: number;
            maxDailyLossMinor: number;
            maxDrawdown: number;
            maxOpenPositions: number;
        } | null;
    } & {
        id: string;
        description: string;
        status: import(".prisma/client").$Enums.AgentStatus;
        createdAt: Date;
        updatedAt: Date;
        name: string;
        slug: string;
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
        type: string;
        metadata: import("@prisma/client/runtime/library").JsonValue | null;
        message: string;
        createdAt: Date;
        marketId: string | null;
        agentId: string;
    })[]>;
    findOne(id: string): Promise<{
        strategy: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            agentId: string;
            marketCategories: string[];
            minProbabilityEdge: number;
            minConfidence: number;
            liquidityPreference: string;
        } | null;
        riskConfig: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            agentId: string;
            maxPositionSize: number;
            maxPositionSizeMinor: number;
            maxDailyLoss: number;
            maxDailyLossMinor: number;
            maxDrawdown: number;
            maxOpenPositions: number;
        } | null;
    } & {
        id: string;
        description: string;
        status: import(".prisma/client").$Enums.AgentStatus;
        createdAt: Date;
        updatedAt: Date;
        name: string;
        slug: string;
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
        type: string;
        metadata: import("@prisma/client/runtime/library").JsonValue | null;
        message: string;
        createdAt: Date;
        marketId: string | null;
        agentId: string;
    })[]>;
    resume(id: string): Promise<{
        id: string;
        description: string;
        status: import(".prisma/client").$Enums.AgentStatus;
        createdAt: Date;
        updatedAt: Date;
        name: string;
        slug: string;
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
    }>;
    pause(id: string): Promise<{
        id: string;
        description: string;
        status: import(".prisma/client").$Enums.AgentStatus;
        createdAt: Date;
        updatedAt: Date;
        name: string;
        slug: string;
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
    }>;
    stop(id: string): Promise<{
        id: string;
        description: string;
        status: import(".prisma/client").$Enums.AgentStatus;
        createdAt: Date;
        updatedAt: Date;
        name: string;
        slug: string;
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
    }>;
}

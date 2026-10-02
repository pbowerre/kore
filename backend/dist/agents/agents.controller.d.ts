import { AgentsService } from './agents.service';
import { CreateAgentDto } from './dto/create-agent.dto';
export declare class AgentsController {
    private readonly agentsService;
    constructor(agentsService: AgentsService);
    create(createAgentDto: CreateAgentDto): Promise<{
        strategy: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            marketCategories: string[];
            minProbabilityEdge: number;
            minConfidence: number;
            liquidityPreference: string;
            agentId: string;
        } | null;
        riskConfig: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            maxPositionSize: number;
            maxDailyLoss: number;
            maxDrawdown: number;
            maxOpenPositions: number;
            agentId: string;
        } | null;
    } & {
        id: string;
        name: string;
        slug: string;
        description: string;
        status: import(".prisma/client").$Enums.AgentStatus;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        createdAt: Date;
        updatedAt: Date;
        ownerId: string;
    }>;
    findAll(): Promise<({
        strategy: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            marketCategories: string[];
            minProbabilityEdge: number;
            minConfidence: number;
            liquidityPreference: string;
            agentId: string;
        } | null;
        riskConfig: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            maxPositionSize: number;
            maxDailyLoss: number;
            maxDrawdown: number;
            maxOpenPositions: number;
            agentId: string;
        } | null;
    } & {
        id: string;
        name: string;
        slug: string;
        description: string;
        status: import(".prisma/client").$Enums.AgentStatus;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        createdAt: Date;
        updatedAt: Date;
        ownerId: string;
    })[]>;
    getGlobalReasoningFeed(): Promise<({
        agent: {
            name: string;
            slug: string;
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
            id: string;
            createdAt: Date;
            updatedAt: Date;
            marketCategories: string[];
            minProbabilityEdge: number;
            minConfidence: number;
            liquidityPreference: string;
            agentId: string;
        } | null;
        riskConfig: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            maxPositionSize: number;
            maxDailyLoss: number;
            maxDrawdown: number;
            maxOpenPositions: number;
            agentId: string;
        } | null;
    } & {
        id: string;
        name: string;
        slug: string;
        description: string;
        status: import(".prisma/client").$Enums.AgentStatus;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        createdAt: Date;
        updatedAt: Date;
        ownerId: string;
    }>;
    getReasoningFeed(id: string): Promise<({
        agent: {
            name: string;
            slug: string;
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
    pause(id: string): Promise<{
        id: string;
        name: string;
        slug: string;
        description: string;
        status: import(".prisma/client").$Enums.AgentStatus;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        createdAt: Date;
        updatedAt: Date;
        ownerId: string;
    }>;
    stop(id: string): Promise<{
        id: string;
        name: string;
        slug: string;
        description: string;
        status: import(".prisma/client").$Enums.AgentStatus;
        executionMode: import(".prisma/client").$Enums.ExecutionMode;
        createdAt: Date;
        updatedAt: Date;
        ownerId: string;
    }>;
}

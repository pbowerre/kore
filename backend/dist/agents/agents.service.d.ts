import { PrismaService } from '../prisma/prisma.service';
import { CreateAgentDto } from './dto/create-agent.dto';
export declare class AgentsService {
    private prisma;
    constructor(prisma: PrismaService);
    create(createAgentDto: CreateAgentDto, userId: string): Promise<{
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
    updateStatus(id: string, status: any): Promise<{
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
}

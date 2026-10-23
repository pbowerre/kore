import { AuthService } from './auth.service';
export declare class AuthController {
    private readonly authService;
    constructor(authService: AuthService);
    signup(body: {
        name: string;
        email: string;
        password?: string;
        plan?: string;
    }): Promise<{
        success: boolean;
        user: {
            id: string;
            name: string;
            email: string;
            plan: string;
            mode: string;
            testBalance: number;
            liveBalance: number;
            tradesToday: number;
            creatorEarnings: number;
            createdAt: Date;
            walletAddress: string;
        };
    }>;
    login(body: {
        email: string;
        password?: string;
    }): Promise<{
        success: boolean;
        user: {
            id: string;
            name: string;
            email: string;
            plan: string;
            mode: string;
            testBalance: number;
            liveBalance: number;
            tradesToday: number;
            creatorEarnings: number;
            createdAt: Date;
            walletAddress: string;
        };
    }>;
    updateMode(id: string, body: {
        mode: 'TEST' | 'LIVE';
    }): Promise<{
        success: boolean;
        mode: string;
    }>;
    upgradePlan(id: string, body: {
        plan: string;
        txHash?: string;
    }): Promise<{
        success: boolean;
        message: string;
        plan: string;
        txHash: string;
    }>;
    deposit(id: string, body: {
        amount: number;
        mode: 'TEST' | 'LIVE';
        txHash?: string;
    }): Promise<{
        success: boolean;
        mode: "TEST" | "LIVE";
        amount: number;
        txHash: string;
        testBalance: number;
        liveBalance: number;
        walletBalance: number;
    }>;
    getAllUsers(secret: string): Promise<{
        total: number;
        users: ({
            wallets: {
                id: string;
                createdAt: Date;
                updatedAt: Date;
                address: string;
                balance: number;
                userId: string;
            }[];
            agents: {
                id: string;
                name: string;
                createdAt: Date;
                updatedAt: Date;
                slug: string;
                description: string;
                ownerId: string | null;
                role: string;
                specialty: string;
                isSystemAgent: boolean;
                winRate: number;
                totalTrades: number;
                totalProfit: number;
                status: import(".prisma/client").$Enums.AgentStatus;
                executionMode: import(".prisma/client").$Enums.ExecutionMode;
            }[];
        } & {
            id: string;
            email: string;
            name: string;
            password: string | null;
            plan: string;
            mode: string;
            testBalance: number;
            liveBalance: number;
            tradesToday: number;
            creatorEarnings: number;
            createdAt: Date;
            updatedAt: Date;
        })[];
    }>;
    getUserDetails(id: string, secret: string): Promise<{
        wallets: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            address: string;
            balance: number;
            userId: string;
        }[];
        agents: ({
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
                maxDailyLoss: number;
                maxDrawdown: number;
                maxOpenPositions: number;
            } | null;
            positions: {
                id: string;
                createdAt: Date;
                updatedAt: Date;
                userId: string | null;
                status: string;
                agentId: string;
                marketId: string;
                outcome: string;
                size: number;
                averageEntryPrice: number;
                currentPrice: number;
                unrealizedPnL: number;
                realizedPnL: number;
            }[];
            trades: {
                id: string;
                createdAt: Date;
                userId: string | null;
                status: string;
                executionMode: import(".prisma/client").$Enums.ExecutionMode;
                agentId: string;
                marketId: string;
                size: number;
                action: string;
                price: number;
                pnl: number | null;
            }[];
        } & {
            id: string;
            name: string;
            createdAt: Date;
            updatedAt: Date;
            slug: string;
            description: string;
            ownerId: string | null;
            role: string;
            specialty: string;
            isSystemAgent: boolean;
            winRate: number;
            totalTrades: number;
            totalProfit: number;
            status: import(".prisma/client").$Enums.AgentStatus;
            executionMode: import(".prisma/client").$Enums.ExecutionMode;
        })[];
    } & {
        id: string;
        email: string;
        name: string;
        password: string | null;
        plan: string;
        mode: string;
        testBalance: number;
        liveBalance: number;
        tradesToday: number;
        creatorEarnings: number;
        createdAt: Date;
        updatedAt: Date;
    }>;
    updateUser(id: string, secret: string, body: {
        plan?: string;
        mode?: 'TEST' | 'LIVE';
        testBalance?: number;
        liveBalance?: number;
    }): Promise<{
        id: string;
        email: string;
        name: string;
        password: string | null;
        plan: string;
        mode: string;
        testBalance: number;
        liveBalance: number;
        tradesToday: number;
        creatorEarnings: number;
        createdAt: Date;
        updatedAt: Date;
    }>;
}

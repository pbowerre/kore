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
        mode: "LIVE" | "TEST";
        amount: number;
        txHash: string;
        testBalance: number;
        liveBalance: number;
        walletBalance: number;
    }>;
    getAllUsers(secret: string): Promise<{
        total: number;
        users: ({
            agents: {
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
            }[];
            wallets: {
                id: string;
                createdAt: Date;
                updatedAt: Date;
                userId: string;
                address: string;
                balance: number;
                balanceMinor: number | null;
            }[];
        } & {
            name: string;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            email: string;
            password: string | null;
            plan: string;
            mode: string;
            testBalance: number;
            testBalanceMinor: number | null;
            liveBalance: number;
            liveBalanceMinor: number | null;
            tradesToday: number;
            creatorEarnings: number;
            creatorEarningsMinor: number | null;
        })[];
    }>;
    getUserDetails(id: string, secret: string): Promise<{
        agents: ({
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
            positions: {
                id: string;
                status: string;
                createdAt: Date;
                updatedAt: Date;
                agentId: string;
                marketId: string;
                userId: string | null;
                size: number;
                sizeMinor: number | null;
                outcome: string;
                averageEntryPrice: number;
                averageEntryPriceMinor: number | null;
                currentPrice: number;
                currentPriceMinor: number | null;
                unrealizedPnL: number;
                unrealizedPnLMinor: number | null;
                realizedPnL: number;
                realizedPnLMinor: number | null;
            }[];
            trades: {
                id: string;
                status: string;
                executionMode: import(".prisma/client").$Enums.ExecutionMode;
                createdAt: Date;
                agentId: string;
                marketId: string;
                action: string;
                userId: string | null;
                size: number;
                sizeMinor: number | null;
                price: number;
                priceMinor: number | null;
                pnl: number | null;
                pnlMinor: number | null;
            }[];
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
        })[];
        wallets: {
            id: string;
            createdAt: Date;
            updatedAt: Date;
            userId: string;
            address: string;
            balance: number;
            balanceMinor: number | null;
        }[];
    } & {
        name: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        email: string;
        password: string | null;
        plan: string;
        mode: string;
        testBalance: number;
        testBalanceMinor: number | null;
        liveBalance: number;
        liveBalanceMinor: number | null;
        tradesToday: number;
        creatorEarnings: number;
        creatorEarningsMinor: number | null;
    }>;
    updateUser(id: string, secret: string, body: {
        plan?: string;
        mode?: 'TEST' | 'LIVE';
        testBalance?: number;
        liveBalance?: number;
    }): Promise<{
        name: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        email: string;
        password: string | null;
        plan: string;
        mode: string;
        testBalance: number;
        testBalanceMinor: number | null;
        liveBalance: number;
        liveBalanceMinor: number | null;
        tradesToday: number;
        creatorEarnings: number;
        creatorEarningsMinor: number | null;
    }>;
}

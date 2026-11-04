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
            testBalanceMinor: number;
            liveBalanceMinor: number;
            tradesToday: number;
            creatorEarnings: number;
            creatorEarningsMinor: number;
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
            testBalanceMinor: number;
            liveBalanceMinor: number;
            tradesToday: number;
            creatorEarnings: number;
            creatorEarningsMinor: number;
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
        mode: "LIVE";
        amount: number;
        amountMinor: number;
        txHash: string;
        testBalance: number;
        liveBalance: number;
        walletBalance: number;
        testBalanceMinor: number;
        liveBalanceMinor: number;
    } | {
        success: boolean;
        mode: "TEST";
        amount: number;
        amountMinor: number;
        txHash: string;
        testBalance: number;
        liveBalance: number;
        walletBalance: number;
        testBalanceMinor: number;
        liveBalanceMinor: number;
    }>;
    withdraw(id: string, body: {
        amount: number;
        mode?: 'TEST' | 'LIVE';
    }): Promise<{
        success: boolean;
        mode: "LIVE";
        amount: number;
        amountMinor: number;
        testBalance: number;
        liveBalance: number;
        walletBalance: number;
        testBalanceMinor: number;
        liveBalanceMinor: number;
    } | {
        success: boolean;
        mode: "TEST";
        amount: number;
        amountMinor: number;
        testBalance: number;
        liveBalance: number;
        walletBalance: number;
        testBalanceMinor: number;
        liveBalanceMinor: number;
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
                balanceMinor: number;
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
                totalProfitMinor: number;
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
            testBalanceMinor: number;
            liveBalance: number;
            liveBalanceMinor: number;
            tradesToday: number;
            creatorEarnings: number;
            creatorEarningsMinor: number;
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
            balanceMinor: number;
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
                maxPositionSizeMinor: number;
                maxDailyLoss: number;
                maxDailyLossMinor: number;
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
                qtyMilli: number;
                costMinor: number;
                size: number;
                sizeMinor: number;
                averageEntryPrice: number;
                averageEntryPriceMinor: number;
                currentPrice: number;
                currentPriceMinor: number;
                unrealizedPnL: number;
                unrealizedPnLMinor: number;
                realizedPnL: number;
                realizedPnLMinor: number;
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
                sizeMinor: number;
                action: string;
                filledNotionalMinor: number;
                price: number;
                priceMinor: number;
                pnl: number | null;
                pnlMinor: number | null;
                filledQtyMilli: number | null;
                fillVwapMinor: number | null;
                feeMinor: number | null;
                slippageMinor: number | null;
                partial: boolean;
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
            totalProfitMinor: number;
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
        testBalanceMinor: number;
        liveBalance: number;
        liveBalanceMinor: number;
        tradesToday: number;
        creatorEarnings: number;
        creatorEarningsMinor: number;
        createdAt: Date;
        updatedAt: Date;
    }>;
    updateUser(id: string, secret: string, body: {
        plan?: string;
        mode?: 'TEST' | 'LIVE';
        testBalance?: number;
        liveBalance?: number;
        testBalanceMinor?: number;
        liveBalanceMinor?: number;
        reason?: string;
    }): Promise<{
        id: string;
        email: string;
        name: string;
        password: string | null;
        plan: string;
        mode: string;
        testBalance: number;
        testBalanceMinor: number;
        liveBalance: number;
        liveBalanceMinor: number;
        tradesToday: number;
        creatorEarnings: number;
        creatorEarningsMinor: number;
        createdAt: Date;
        updatedAt: Date;
    }>;
}

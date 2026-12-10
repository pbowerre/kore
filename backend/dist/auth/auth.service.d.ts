import { OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import { TokenService } from './token.service';
import { WalletDerivationService } from '../wallet/wallet-derivation.service';
import { PolygonChainService } from '../chain/polygon-chain.service';
import { RedisService } from '../redis/redis.service';
export declare const DEPOSIT_DAILY_CAP_MINOR: number;
export declare const TEST_MODE_LIFETIME_CAP_MINOR: number;
export declare class AuthService implements OnModuleInit {
    private prisma;
    private readonly redisService?;
    private readonly logger;
    private static depositMutexMap;
    private redisClient;
    private readonly fallbackLockouts;
    private ledger;
    private tokenService;
    private walletDerivation;
    private polygonChainService?;
    constructor(prisma: PrismaService, tokenService?: TokenService, ledgerService?: LedgerService, walletDerivation?: WalletDerivationService, polygonChainService?: PolygonChainService, redisService?: RedisService | undefined);
    onModuleInit(): void;
    checkWithdrawalPasswordBypassConfig(): boolean;
    isWithdrawalPasswordBypassed(): boolean;
    setRedisClient(client: any): void;
    private getRedis;
    getFailedWithdrawalAttempts(userId: string): Promise<number>;
    getLockoutRemainingTtlSec(userId: string): Promise<number>;
    recordFailedWithdrawalAttempt(userId: string): Promise<number>;
    resetFailedWithdrawalAttempts(userId: string): Promise<void>;
    sanitizeUser(user: any): any;
    signup(name: string, email: string, password?: string, _requestedPlan?: string): Promise<{
        success: boolean;
        accessToken: string;
        refreshToken: string;
        user: any;
    }>;
    login(email: string, password?: string): Promise<{
        success: boolean;
        accessToken: string;
        refreshToken: string;
        user: any;
    }>;
    me(userId: string): Promise<{
        success: boolean;
        user: any;
    }>;
    refresh(refreshToken: string): Promise<{
        success: boolean;
        accessToken: string;
        refreshToken: string;
        user: any;
    }>;
    logout(refreshToken?: string): Promise<{
        success: boolean;
        message: string;
    }>;
    upgradePlan(userId: string, plan: string, txHash?: string): Promise<{
        success: boolean;
        message: string;
        user: any;
    }>;
    updateMode(userId: string, mode: 'TEST' | 'LIVE'): Promise<{
        success: boolean;
        mode: string;
        user: any;
    }>;
    updateWallet(userId: string, address: string): Promise<{
        success: boolean;
        walletAddress: string;
        user: any;
    }>;
    rotateWallet(userId: string): Promise<{
        success: boolean;
        walletAddress: string;
        walletStatus: string;
        isUnrecoverable: boolean;
        user: any;
    }>;
    deposit(userId: string, amount: number, mode?: 'TEST' | 'LIVE', txHash?: string, idempotencyKey?: string): Promise<{
        success: boolean;
        mode: "LIVE" | "TEST";
        amount: number;
        amountMinor: number;
        testBalance: number;
        liveBalance: number;
        walletBalance: number;
        testBalanceMinor: number;
        liveBalanceMinor: number;
    }>;
    private atomicDepositInternal;
    withdraw(userId: string, amount: number, mode?: 'TEST' | 'LIVE'): Promise<{
        success: boolean;
        mode: "LIVE" | "TEST";
        amount: number;
        amountMinor: number;
        testBalance: number;
        liveBalance: number;
        walletBalance: number;
        testBalanceMinor: number;
        liveBalanceMinor: number;
    }>;
    createWithdrawal(userId: string, params: {
        amount: number;
        destinationAddress?: string;
        idempotencyKey?: string;
        mode?: 'TEST' | 'LIVE';
        password?: string;
        fee?: any;
        feeMinor?: any;
        net?: any;
        netMinor?: any;
    }): Promise<{
        success: boolean;
        mode: "LIVE" | "TEST";
        withdrawal: {
            id: string;
            status: import(".prisma/client").$Enums.WithdrawalStatus;
            createdAt: Date;
            userId: string;
            amountMinor: number;
            idempotencyKey: string;
            feeMinor: number;
            netMinor: number;
            destinationAddress: string;
            failureReason: string | null;
            txHash: string | null;
            rawSignedTx: string | null;
            nonce: number | null;
            blockNumber: number | null;
            attempts: number;
            reorgedAt: Date | null;
            initialMaxFeePerGas: string | null;
            initialMaxPriorityFeePerGas: string | null;
            settledAt: Date | null;
        };
        amount: number;
        amountMinor: number;
        feeMinor: number;
        netMinor: number;
        testBalance: number;
        liveBalance: number;
        walletBalance: number;
        testBalanceMinor: number;
        liveBalanceMinor: number;
    }>;
    getAllUsers(): Promise<{
        total: number;
        users: any[];
    }>;
    getUserDetails(userId: string): Promise<any>;
    updateUser(userId: string, data: Partial<{
        plan: string;
        mode: 'TEST' | 'LIVE';
        testBalance: number;
        liveBalance: number;
        testBalanceMinor: number;
        liveBalanceMinor: number;
        reason: string;
    }>, _adminSecret?: string): Promise<any>;
}

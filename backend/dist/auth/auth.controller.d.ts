import { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { PolygonChainService } from '../chain/polygon-chain.service';
import { PrismaService } from '../prisma/prisma.service';
import { SignupDto, LoginDto, RefreshDto, LogoutDto, UpdateModeDto, UpdatePlanDto, DepositDto, WithdrawDto, AdminUpdateUserDto, ConnectWalletDto } from './dto/auth.dto';
export declare class AuthController {
    private readonly authService;
    private readonly polygonChainService;
    private readonly prisma;
    constructor(authService: AuthService, polygonChainService: PolygonChainService, prisma: PrismaService);
    signup(body: SignupDto, res: Response): Promise<{
        success: boolean;
        accessToken: string;
        user: any;
    }>;
    login(body: LoginDto, res: Response): Promise<{
        success: boolean;
        accessToken: string;
        user: any;
    }>;
    refresh(req: Request, res: Response, body?: RefreshDto): Promise<{
        success: boolean;
        accessToken: string;
        user: any;
    }>;
    logout(req: Request, res: Response, body?: LogoutDto): Promise<{
        success: boolean;
        message: string;
    }>;
    private assertOwnership;
    me(req: any): Promise<{
        success: boolean;
        user: any;
    }>;
    updateMode(id: string, body: UpdateModeDto, req?: any): Promise<{
        success: boolean;
        mode: string;
        user: any;
    }>;
    patchAuthWallet(req: any, body: ConnectWalletDto): Promise<{
        success: boolean;
        walletAddress: string;
        user: any;
    }>;
    updateWallet(id: string, body: ConnectWalletDto, req?: any): Promise<{
        success: boolean;
        walletAddress: string;
        user: any;
    }>;
    connectWallet(id: string, body: ConnectWalletDto, req?: any): Promise<{
        success: boolean;
        walletAddress: string;
        user: any;
    }>;
    upgradePlan(id: string, body: UpdatePlanDto, req?: any): Promise<{
        success: boolean;
        message: string;
        user: any;
    }>;
    deposit(id: string, body: DepositDto, idempotencyKeyHeader?: string, req?: any): Promise<{
        success: boolean;
        mode: "TEST" | "LIVE";
        amount: number;
        amountMinor: number;
        testBalance: number;
        liveBalance: number;
        walletBalance: number;
        testBalanceMinor: number;
        liveBalanceMinor: number;
    }>;
    withdraw(id: string, body: WithdrawDto, idempotencyKeyHeader?: string, req?: any): Promise<{
        success: boolean;
        mode: "TEST" | "LIVE";
        withdrawal: {
            nonce: number | null;
            id: string;
            blockNumber: number | null;
            status: import(".prisma/client").$Enums.WithdrawalStatus;
            userId: string;
            idempotencyKey: string;
            amountMinor: number;
            feeMinor: number;
            netMinor: number;
            destinationAddress: string;
            failureReason: string | null;
            txHash: string | null;
            rawSignedTx: string | null;
            attempts: number;
            reorgedAt: Date | null;
            initialMaxFeePerGas: string | null;
            initialMaxPriorityFeePerGas: string | null;
            createdAt: Date;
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
    getUserDetails(id: string): Promise<any>;
    updateUser(id: string, body: AdminUpdateUserDto): Promise<any>;
    rotateWallet(req: any): Promise<{
        success: boolean;
        walletAddress: string;
        walletStatus: string;
        isUnrecoverable: boolean;
        user: any;
    }>;
    getUserWithdrawals(req: any): Promise<{
        withdrawals: {
            nonce: number | null;
            id: string;
            blockNumber: number | null;
            status: import(".prisma/client").$Enums.WithdrawalStatus;
            userId: string;
            idempotencyKey: string;
            amountMinor: number;
            feeMinor: number;
            netMinor: number;
            destinationAddress: string;
            failureReason: string | null;
            txHash: string | null;
            rawSignedTx: string | null;
            attempts: number;
            reorgedAt: Date | null;
            initialMaxFeePerGas: string | null;
            initialMaxPriorityFeePerGas: string | null;
            createdAt: Date;
            settledAt: Date | null;
        }[];
    }>;
    getUserDeposits(req: any): Promise<{
        deposits: {
            id: string;
            blockNumber: number | null;
            mode: string;
            status: string;
            logIndex: number | null;
            userId: string;
            idempotencyKey: string;
            amountMinor: number;
            txHash: string | null;
            createdAt: Date;
            amountUnits: bigint | null;
            creditedMinor: number;
        }[];
    }>;
    getTreasuryGas(): Promise<{
        balanceWei: bigint;
        balanceMatic: string;
        sufficient: boolean;
    }>;
    broadcastPayout(id: string): Promise<{
        txHash: string;
        withdrawal: import(".prisma/client").Withdrawal;
    }>;
    resubmitWithdrawal(id: string): Promise<{
        txHash: string;
        withdrawal: import(".prisma/client").Withdrawal;
    }>;
    reconcileWithdrawals(): Promise<import("../chain/polygon-chain.service").ReconciliationReport>;
}

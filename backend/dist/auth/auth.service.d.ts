import { PrismaService } from '../prisma/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import { TokenService } from './token.service';
import { WalletDerivationService } from '../wallet/wallet-derivation.service';
export declare class AuthService {
    private prisma;
    private ledger;
    private tokenService;
    private walletDerivation;
    constructor(prisma: PrismaService, tokenService?: TokenService, ledgerService?: LedgerService, walletDerivation?: WalletDerivationService);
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
    deposit(userId: string, amount: number, mode?: 'TEST' | 'LIVE', txHash?: string): Promise<{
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

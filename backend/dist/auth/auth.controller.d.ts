import { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { SignupDto, LoginDto, RefreshDto, LogoutDto, UpdateModeDto, UpdatePlanDto, DepositDto, WithdrawDto, AdminUpdateUserDto, ConnectWalletDto } from './dto/auth.dto';
export declare class AuthController {
    private readonly authService;
    constructor(authService: AuthService);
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
    me(req: any): Promise<{
        success: boolean;
        user: any;
    }>;
    updateMode(id: string, body: UpdateModeDto): Promise<{
        success: boolean;
        mode: string;
        user: any;
    }>;
    updateWallet(id: string, body: ConnectWalletDto): Promise<{
        success: boolean;
        walletAddress: string;
        user: any;
    }>;
    connectWallet(id: string, body: ConnectWalletDto): Promise<{
        success: boolean;
        walletAddress: string;
        user: any;
    }>;
    upgradePlan(id: string, body: UpdatePlanDto): Promise<{
        success: boolean;
        message: string;
        user: any;
    }>;
    deposit(id: string, body: DepositDto): Promise<{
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
    withdraw(id: string, body: WithdrawDto): Promise<{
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
    getUserDetails(id: string): Promise<any>;
    updateUser(id: string, body: AdminUpdateUserDto): Promise<any>;
}

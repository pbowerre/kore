import { OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { LedgerAccount, LedgerTransaction, LedgerEntry, Prisma } from '@prisma/client';
export interface PostEntryDto {
    accountId: string;
    direction: 'DEBIT' | 'CREDIT';
    amountMinor: number;
}
export interface PostTransactionDto {
    idempotencyKey: string;
    entries: PostEntryDto[];
    currency?: string;
    refType?: string;
    refId?: string;
    cacheUpdater?: (tx: Prisma.TransactionClient) => Promise<void>;
}
export interface ReconcileMismatch {
    userId: string;
    accountId: string;
    cachedBalanceMinor: number;
    ledgerBalanceMinor: number;
    deltaMinor: number;
}
export interface PositionCostMismatch {
    agentId: string;
    totalOpenPositionsCostMinor: number;
    agentCashLedgerBalanceMinor: number;
    deltaMinor: number;
}
export interface ReconcileReport {
    totalUsersChecked: number;
    mismatchCount: number;
    mismatches: ReconcileMismatch[];
    positionMismatches?: PositionCostMismatch[];
}
export declare const PLATFORM_TREASURY_ID = "treasury";
export declare const FEE_ACCOUNT_ID = "fee";
export declare const PLATFORM_PNL_ID = "pnl";
export declare const DEFAULT_CURRENCY = "USD";
export declare const MAX_SINGLE_DEPOSIT_MINOR: number;
export declare const TRANSACTION_OPTIONS: {
    timeout: number;
    maxWait: number;
};
export declare class LedgerService implements OnModuleInit {
    private prisma;
    constructor(prisma: PrismaService);
    onModuleInit(): Promise<void>;
    ensurePlatformAccounts(currency?: string): Promise<{
        treasury: LedgerAccount;
        fee: LedgerAccount;
        pnl: LedgerAccount;
    }>;
    getOrCreateUserCashAccount(userId: string, currency?: string, tx?: Prisma.TransactionClient): Promise<LedgerAccount>;
    getOrCreateAgentAccount(agentId: string, currency?: string, tx?: Prisma.TransactionClient): Promise<LedgerAccount>;
    getOrCreateAgentCashAccount(agentId: string, currency?: string, tx?: Prisma.TransactionClient): Promise<LedgerAccount>;
    balanceOf(accountId: string, tx?: Prisma.TransactionClient): Promise<number>;
    sumAllBalances(tx?: Prisma.TransactionClient): Promise<number>;
    totalUserLiability(currency?: string, tx?: Prisma.TransactionClient): Promise<number>;
    post(params: PostTransactionDto): Promise<LedgerTransaction & {
        entries: LedgerEntry[];
    }>;
    postTransfer(fromAccountId: string, toAccountId: string, amountMinor: number, ref?: {
        idempotencyKey?: string;
        refType?: string;
        refId?: string;
        currency?: string;
        cacheUpdater?: (tx: Prisma.TransactionClient) => Promise<void>;
    }): Promise<LedgerTransaction & {
        entries: LedgerEntry[];
    }>;
    postExecutionFill(params: {
        userId: string;
        agentId: string;
        proposalId: string;
        filledNotionalMinor: number;
        feeMinor: number;
        currency?: string;
    }): Promise<LedgerTransaction & {
        entries: LedgerEntry[];
    }>;
    postPositionClose(params: {
        userId: string;
        agentId: string;
        positionId: string;
        proceedsMinor: number;
        feeMinor: number;
        costBasisMinor: number;
        currency?: string;
    }): Promise<{
        transaction: LedgerTransaction & {
            entries: LedgerEntry[];
        };
        realizedPnLMinor: number;
        netProceedsMinor: number;
    }>;
    deposit(userId: string, amountMinor: number, idempotencyKey?: string, refId?: string): Promise<{
        transaction: LedgerTransaction;
        newBalanceMinor: number;
    }>;
    withdraw(userId: string, amountMinor: number, idempotencyKey?: string, refId?: string): Promise<{
        transaction: LedgerTransaction;
        newBalanceMinor: number;
    }>;
    adminAdjustBalance(userId: string, deltaMinor: number, reason: string, idempotencyKey?: string): Promise<{
        transaction: LedgerTransaction;
        newBalanceMinor: number;
    }>;
    reconcile(): Promise<ReconcileReport>;
    postCorrection(userId: string, deltaMinor: number, reason: string): Promise<LedgerTransaction & {
        entries: LedgerEntry[];
    }>;
}

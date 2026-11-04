export interface MigrationSummary {
    applied: boolean;
    usersProcessed: number;
    totalMinorOpened: number;
    mismatches: Array<{
        userId: string;
        cachedMinor: number;
        ledgerMinor: number;
    }>;
}
export declare function runOpeningBalancesMigration(force?: boolean, forceReason?: string): Promise<MigrationSummary>;
export declare function verifyOpeningBalances(): Promise<{
    totalChecked: number;
    mismatches: Array<{
        userId: string;
        cachedMinor: number;
        ledgerMinor: number;
    }>;
}>;

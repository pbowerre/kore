import { OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
export declare class PrismaService extends PrismaClient implements OnModuleInit {
    queryCount: number;
    private countingEnabled;
    enableQueryCounting(force?: boolean): void;
    isQueryCountingEnabled(): boolean;
    constructor(databaseUrl?: string);
    onModuleInit(): Promise<void>;
}

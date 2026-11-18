import { PrismaService } from '../prisma/prisma.service';
export declare class MarketsService {
    private prisma;
    private readonly logger;
    private lastLoggedColdStartMs;
    private readonly coldStartCooldownMs;
    constructor(prisma: PrismaService);
    private logColdStartBreakerOpen;
    findAll(): Promise<{
        id: string;
        status: string;
        createdAt: Date;
        description: string | null;
        updatedAt: Date;
        title: string;
        category: string;
        yesPrice: number;
        yesPriceMillis: number;
        noPrice: number;
        noPriceMillis: number;
        volume: number;
        volumeUsd: number;
        liquidity: number;
        liquidityUsd: number;
        endDate: Date | null;
        source: string;
        yesTokenId: string | null;
        noTokenId: string | null;
    }[]>;
    findOne(id: string): Promise<{
        snapshots: {
            id: string;
            marketId: string;
            yesPrice: number;
            yesPriceMillis: number;
            noPrice: number;
            noPriceMillis: number;
            volume: number;
            volumeUsd: number;
            liquidity: number;
            liquidityUsd: number;
            timestamp: Date;
        }[];
    } & {
        id: string;
        status: string;
        createdAt: Date;
        description: string | null;
        updatedAt: Date;
        title: string;
        category: string;
        yesPrice: number;
        yesPriceMillis: number;
        noPrice: number;
        noPriceMillis: number;
        volume: number;
        volumeUsd: number;
        liquidity: number;
        liquidityUsd: number;
        endDate: Date | null;
        source: string;
        yesTokenId: string | null;
        noTokenId: string | null;
    }>;
    syncLivePolymarketMarkets(): Promise<{
        count: number;
        message: string;
        error?: undefined;
    } | {
        count: number;
        error: any;
        message?: undefined;
    }>;
    sync(): Promise<{
        count: number;
        message: string;
        error?: undefined;
    } | {
        count: number;
        error: any;
        message?: undefined;
    }>;
    seedMockMarkets(): Promise<{
        count: number;
        message: string;
        error?: undefined;
    } | {
        count: number;
        error: any;
        message?: undefined;
    }>;
}

import { PrismaService } from '../prisma/prisma.service';
export declare class MarketsService {
    private prisma;
    private readonly logger;
    constructor(prisma: PrismaService);
    findAll(): Promise<{
        id: string;
        createdAt: Date;
        updatedAt: Date;
        description: string | null;
        status: string;
        title: string;
        category: string;
        yesPrice: number;
        yesPriceMinor: number;
        noPrice: number;
        noPriceMinor: number;
        volume: number;
        volumeUsd: number;
        liquidity: number;
        liquidityUsd: number;
        endDate: Date | null;
        source: string;
    }[]>;
    findOne(id: string): Promise<{
        snapshots: {
            id: string;
            marketId: string;
            yesPrice: number;
            yesPriceMinor: number;
            noPrice: number;
            noPriceMinor: number;
            volume: number;
            volumeUsd: number;
            liquidity: number;
            liquidityUsd: number;
            timestamp: Date;
        }[];
    } & {
        id: string;
        createdAt: Date;
        updatedAt: Date;
        description: string | null;
        status: string;
        title: string;
        category: string;
        yesPrice: number;
        yesPriceMinor: number;
        noPrice: number;
        noPriceMinor: number;
        volume: number;
        volumeUsd: number;
        liquidity: number;
        liquidityUsd: number;
        endDate: Date | null;
        source: string;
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

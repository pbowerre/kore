import { MarketsService } from './markets.service';
export declare class MarketsController {
    private readonly marketsService;
    constructor(marketsService: MarketsService);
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
    seed(): Promise<{
        count: number;
        message: string;
        error?: undefined;
    } | {
        count: number;
        error: any;
        message?: undefined;
    }>;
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
}

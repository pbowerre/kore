import { MarketsService } from './markets.service';
export declare class MarketsController {
    private readonly marketsService;
    constructor(marketsService: MarketsService);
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
}

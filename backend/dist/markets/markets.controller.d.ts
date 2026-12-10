import { MarketsService } from './markets.service';
export declare class MarketsController {
    private readonly marketsService;
    constructor(marketsService: MarketsService);
    findAll(): Promise<{
        id: string;
        title: string;
        description: string | null;
        category: string;
        status: string;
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
        createdAt: Date;
        updatedAt: Date;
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
            yesPrice: number;
            yesPriceMillis: number;
            noPrice: number;
            noPriceMillis: number;
            volume: number;
            volumeUsd: number;
            liquidity: number;
            liquidityUsd: number;
            timestamp: Date;
            marketId: string;
        }[];
    } & {
        id: string;
        title: string;
        description: string | null;
        category: string;
        status: string;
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
        createdAt: Date;
        updatedAt: Date;
    }>;
}

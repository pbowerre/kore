import { MarketsService } from './markets.service';
export declare class MarketsController {
    private readonly marketsService;
    constructor(marketsService: MarketsService);
    findAll(): Promise<{
        description: string | null;
        id: string;
        status: string;
        createdAt: Date;
        updatedAt: Date;
        title: string;
        category: string;
        yesPrice: number;
        yesPriceMinor: number | null;
        noPrice: number;
        noPriceMinor: number | null;
        volume: number;
        volumeMinor: number | null;
        liquidity: number;
        liquidityMinor: number | null;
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
            yesPriceMinor: number | null;
            noPrice: number;
            noPriceMinor: number | null;
            volume: number;
            volumeMinor: number | null;
            liquidity: number;
            liquidityMinor: number | null;
            timestamp: Date;
        }[];
    } & {
        description: string | null;
        id: string;
        status: string;
        createdAt: Date;
        updatedAt: Date;
        title: string;
        category: string;
        yesPrice: number;
        yesPriceMinor: number | null;
        noPrice: number;
        noPriceMinor: number | null;
        volume: number;
        volumeMinor: number | null;
        liquidity: number;
        liquidityMinor: number | null;
        endDate: Date | null;
        source: string;
    }>;
}

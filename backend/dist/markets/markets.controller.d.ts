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
        noPrice: number;
        volume: number;
        liquidity: number;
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
            noPrice: number;
            volume: number;
            liquidity: number;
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
        noPrice: number;
        volume: number;
        liquidity: number;
        endDate: Date | null;
        source: string;
    }>;
}

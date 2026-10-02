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
        noPrice: number;
        volume: number;
        liquidity: number;
        endDate: Date | null;
        source: string;
        createdAt: Date;
        updatedAt: Date;
    }[]>;
    seed(): Promise<{
        message: string;
    }>;
    findOne(id: string): Promise<{
        snapshots: {
            id: string;
            yesPrice: number;
            noPrice: number;
            volume: number;
            liquidity: number;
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
        noPrice: number;
        volume: number;
        liquidity: number;
        endDate: Date | null;
        source: string;
        createdAt: Date;
        updatedAt: Date;
    }>;
}

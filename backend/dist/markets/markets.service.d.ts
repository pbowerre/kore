import { PrismaService } from '../prisma/prisma.service';
export declare class MarketsService {
    private prisma;
    constructor(prisma: PrismaService);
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
    seedMockMarkets(): Promise<{
        message: string;
    }>;
}

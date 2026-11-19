import { PrismaService } from '../prisma/prisma.service';
export declare class WaitlistService {
    private prisma;
    constructor(prisma: PrismaService);
    private generateReferralCode;
    join(name: string, email: string, referredBy?: string): Promise<{
        id: string;
        name: string;
        email: string;
        referralCode: string;
        position: number;
        totalCount: number;
    }>;
    getCount(): Promise<{
        count: number;
    }>;
    getAll(): Promise<{
        total: number;
        entries: {
            id: string;
            name: string;
            createdAt: Date;
            email: string;
            referralCode: string;
            referredBy: string | null;
        }[];
    }>;
}

import { WaitlistService } from './waitlist.service';
export declare class WaitlistController {
    private readonly waitlistService;
    constructor(waitlistService: WaitlistService);
    join(body: {
        name: string;
        email: string;
        referredBy?: string;
    }): Promise<{
        id: string;
        name: string;
        email: string;
        referralCode: string;
        position: number;
        totalCount: number;
    }>;
    count(): Promise<{
        count: number;
    }>;
    admin(secret: string): Promise<{
        total: number;
        entries: {
            id: string;
            email: string;
            name: string;
            createdAt: Date;
            referralCode: string;
            referredBy: string | null;
        }[];
    }>;
}

import { WaitlistService } from './waitlist.service';
import { JoinWaitlistDto } from './dto/waitlist.dto';
export declare class WaitlistController {
    private readonly waitlistService;
    constructor(waitlistService: WaitlistService);
    join(body: JoinWaitlistDto): Promise<{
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
    admin(): Promise<{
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

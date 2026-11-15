import { AppService } from './app.service';
import { PrismaService } from './prisma/prisma.service';
import { RedisService } from './redis/redis.service';
import { CycleQueueService } from './agent-engine/cycle-queue.service';
export declare class AppController {
    private readonly appService;
    private readonly prisma;
    private readonly redisService;
    private readonly cycleQueueService?;
    constructor(appService: AppService, prisma: PrismaService, redisService: RedisService, cycleQueueService?: CycleQueueService | undefined);
    getHello(): string;
    getHealthz(): Promise<{
        status: string;
        db: "up";
        redis: "up";
        queueDepth: number;
        breakers: Record<string, {
            isOpen: boolean;
            failures: number;
            openedAt?: number;
        }>;
    }>;
}

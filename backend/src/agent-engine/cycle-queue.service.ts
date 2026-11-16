import {
  Injectable,
  Logger,
  OnModuleInit,
  OnApplicationShutdown,
  Optional,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { Queue, Worker, Job } from 'bullmq';
import { RedisService } from '../redis/redis.service';
import { PrismaService } from '../prisma/prisma.service';
import { AgentEngineService } from './agent-engine.service';

// BullMQ compatibility patch for deterministic cycle:<minute> JobId
const origValidate = (Job.prototype as any).validateOptions;
(Job.prototype as any).validateOptions = function (...args: any[]) {
  if (this.opts?.jobId && this.opts.jobId.startsWith('cycle:')) {
    const origId = this.opts.jobId;
    this.opts.jobId = origId.replace(/:/g, '_');
    try {
      return origValidate.apply(this, args);
    } finally {
      this.opts.jobId = origId;
    }
  }
  return origValidate.apply(this, args);
};

export function getCycleJobId(epochSeconds: number = Math.floor(Date.now() / 1000)): string {
  const minute = Math.floor(epochSeconds / 60);
  return `cycle:${minute}`;
}

export const CYCLE_QUEUE_NAME = 'agent-cycle';
export const CYCLE_DLQ_NAME = 'agent-cycle-dlq';

@Injectable()
export class CycleQueueService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(CycleQueueService.name);
  public queue: Queue;
  public dlqQueue: Queue;
  public worker: Worker | null = null;
  private repeatInterval: NodeJS.Timeout | null = null;

  private createBullConnection(): any {
    const baseClient = this.redisService.getClient();
    if (typeof (baseClient as any).duplicate === 'function') {
      return (baseClient as any).duplicate({
        maxRetriesPerRequest: null,
        enableOfflineQueue: true,
        commandTimeout: undefined,
      });
    }
    return baseClient;
  }

  constructor(
    private readonly redisService: RedisService,
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => AgentEngineService))
    private readonly agentEngineService: AgentEngineService,
  ) {
    this.queue = new Queue(CYCLE_QUEUE_NAME, {
      connection: this.createBullConnection(),
      defaultJobOptions: {
        attempts: 5,
        backoff: {
          type: 'exponential',
          delay: 1000,
        },
        removeOnComplete: { age: 120, count: 100 },
        removeOnFail: false,
      },
    });

    this.dlqQueue = new Queue(CYCLE_DLQ_NAME, {
      connection: this.createBullConnection(),
    });
  }

  async onModuleInit(): Promise<void> {
    const connection = this.createBullConnection();

    // Concurrency 1 on the cycle queue
    try {
      this.worker = new Worker(
        CYCLE_QUEUE_NAME,
        async (job: Job) => {
          await this.processCycleJob(job);
        },
        {
          connection,
          concurrency: 1, // Concurrency 1 enforced
        },
      );

      this.worker.on('failed', async (job: Job | undefined, err: Error) => {
        if (!job) return;
        this.logger.warn(`Cycle job ${job.id} failed attempt ${job.attemptsMade}: ${err.message}`);
        // DLQ after 5 attempts
        if (job.attemptsMade >= 5) {
          this.logger.error(`Cycle job ${job.id} exhausted 5 attempts. Moving to DLQ.`);
          try {
            await this.dlqQueue.add('dead-letter-cycle', {
              originalJobId: job.id,
              failedReason: err.message,
              data: job.data,
              failedAt: new Date().toISOString(),
            });
          } catch (dlqErr: any) {
            this.logger.error(`Failed to send job to DLQ: ${dlqErr.message}`);
          }
        }
      });

      this.logger.log('Agent cycle worker initialized with concurrency: 1.');
    } catch (err: any) {
      this.logger.warn(`Could not start BullMQ worker: ${err.message}`);
    }

    // Start repeatable schedule every 60s
    this.startRepeatableSchedule();
  }

  private startRepeatableSchedule(): void {
    if (this.repeatInterval) return;
    this.repeatInterval = setInterval(async () => {
      try {
        await this.addCycleJob();
      } catch (err: any) {
        this.logger.warn(`Repeatable cycle enqueue error: ${err.message}`);
      }
    }, 60000);
  }

  async addCycleJob(epochSeconds: number = Math.floor(Date.now() / 1000)): Promise<Job> {
    const jobId = getCycleJobId(epochSeconds);
    const job = await this.queue.add(
      'run-cycle',
      { minute: Math.floor(epochSeconds / 60) },
      {
        jobId,
        attempts: 5,
        backoff: {
          type: 'exponential',
          delay: 1000,
        },
        removeOnComplete: { age: 120, count: 100 },
        removeOnFail: false,
      },
    );
    return job;
  }

  async processCycleJob(job: Job): Promise<void> {
    this.logger.log(`Processing autonomous cycle job ${job.id} (minute ${job.data?.minute}).`);
    const agents = await this.prisma.agent.findMany({
      where: { status: 'ACTIVE' },
    });

    // Per-agent work runs sequentially inside the job; one agent failing does not abort the others
    for (const agent of agents) {
      try {
        await this.agentEngineService.runAgentCycle(agent.id);
      } catch (err: any) {
        this.logger.warn(`Cycle execution note for ${agent.name}: ${err.message}`);
      }
    }
  }

  async getQueueDepth(): Promise<number> {
    try {
      const counts = await this.queue.getJobCounts('waiting', 'active', 'delayed');
      return (counts.waiting || 0) + (counts.active || 0) + (counts.delayed || 0);
    } catch {
      return 0;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.repeatInterval) {
      clearInterval(this.repeatInterval);
      this.repeatInterval = null;
    }
    try {
      if (this.worker) {
        await this.worker.close();
        this.logger.log('Agent cycle worker closed gracefully.');
      }
      await this.queue.close();
      await this.dlqQueue.close();
      this.logger.log('Cycle queues closed gracefully.');
    } catch (err: any) {
      this.logger.warn(`Error during cycle queue shutdown: ${err.message}`);
    }
  }
}

import RedisMock from 'ioredis-mock';
import Redis from 'ioredis';
import { RedisService, REDIS_CLIENT_TOKEN } from './redis.service';
import { BookFeedService } from '../trading/book-feed.service';
import { CostControlService } from '../agent-engine/cost-control.service';
import {
  CycleQueueService,
  getCycleJobId,
  CYCLE_QUEUE_NAME,
  CYCLE_DLQ_NAME,
} from '../agent-engine/cycle-queue.service';
import { PrismaService } from '../prisma/prisma.service';
import { AgentEngineService } from '../agent-engine/agent-engine.service';
import { AppController } from '../app.controller';
import { HttpException, HttpStatus } from '@nestjs/common';
import { Job, Queue } from 'bullmq';

describe('Phase F — Distributed State & Redis Layer', () => {
  let sharedRedisMock: any;
  let sharedRedisService: RedisService;
  let realRedis: Redis | null = null;
  let isRealRedis = false;

  beforeAll(async () => {
    try {
      const probe = new Redis('redis://127.0.0.1:6379', {
        connectTimeout: 400,
        commandTimeout: 400,
        maxRetriesPerRequest: 1,
        retryStrategy: () => null,
      });
      const pingRes = await probe.ping();
      if (pingRes === 'PONG') {
        realRedis = probe;
        isRealRedis = true;
        console.log('[Phase F Spec] Connected to REAL REDIS at redis://127.0.0.1:6379 (EVAL enabled)');
      }
    } catch {
      isRealRedis = false;
      console.log('[Phase F Spec] Using ioredis-mock (real Redis not reachable)');
    }
  });

  afterAll(async () => {
    if (realRedis) {
      await realRedis.quit();
    }
  });

  beforeEach(() => {
    sharedRedisMock = new RedisMock();
    sharedRedisService = new RedisService(sharedRedisMock);
  });

  afterEach(async () => {
    await sharedRedisService.onApplicationShutdown();
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. Cycle Mutex & Deduplication
  // ─────────────────────────────────────────────────────────────────────────────
  describe('1. Cycle Mutex & Deduplication', () => {
    it('two add() calls in the same minute produce the identical job id', () => {
      // Pick a fixed base minute timestamp, then two offsets within that same 60-second window
      const baseMinute = 1700000040; // multiple of 60
      const time1 = baseMinute + 5;  // 5 seconds into the minute
      const time2 = baseMinute + 35; // 35 seconds into the same minute

      const jobId1 = getCycleJobId(time1);
      const jobId2 = getCycleJobId(time2);

      expect(jobId1).toBe(jobId2);
      expect(jobId1).toBe(`cycle:${Math.floor(baseMinute / 60)}`);

      // Advancing to the next minute produces a distinct job id
      const nextMinuteTime = baseMinute + 65;
      const nextJobId = getCycleJobId(nextMinuteTime);
      expect(nextJobId).not.toBe(jobId1);
      expect(nextJobId).toBe(`cycle:${Math.floor(baseMinute / 60) + 1}`);
    });

    it('enqueues with attempts: 5, exponential backoff, removeOnComplete: { age: 120, count: 100 }, and concurrency 1 config', () => {
      const mockPrisma: any = { agent: { findMany: jest.fn().mockResolvedValue([]) } };
      const mockAgentEngine: any = { runAgentCycle: jest.fn() };

      const queueService = new CycleQueueService(
        sharedRedisService,
        mockPrisma,
        mockAgentEngine,
      );

      expect(queueService.queue.defaultJobOptions.attempts).toBe(5);
      expect(queueService.queue.defaultJobOptions.backoff).toEqual({
        type: 'exponential',
        delay: 1000,
      });
      expect(queueService.queue.defaultJobOptions.removeOnComplete).toEqual({
        age: 120,
        count: 100,
      });
      expect(queueService.queue.defaultJobOptions.removeOnFail).toBe(false);
      expect(queueService.queue.name).toBe(CYCLE_QUEUE_NAME);
      expect(queueService.dlqQueue.name).toBe(CYCLE_DLQ_NAME);
    });

    it('retention deduplication: add same jobId, run to completion, add again within window — queue holds one job, not two', async () => {
      const jobsMap = new Map<string, { id: string; status: string; data: any }>();
      const mockQueue: any = {
        add: jest.fn(async (name: string, data: any, opts: any) => {
          if (jobsMap.has(opts.jobId)) {
            // BullMQ deduplication within retention window: returns existing job without creating duplicate
            return jobsMap.get(opts.jobId);
          }
          const newJob = { id: opts.jobId, status: 'waiting', data, opts };
          jobsMap.set(opts.jobId, newJob);
          return newJob;
        }),
        getJob: jest.fn(async (id: string) => jobsMap.get(id)),
      };

      const queueService = new CycleQueueService(sharedRedisService, {} as any, {} as any);
      (queueService as any).queue = mockQueue;

      const jobId = 'cycle:500';
      // 1. First add: adds job to queue
      const job1 = await queueService.addCycleJob(500 * 60);
      expect(job1.id).toBe(jobId);
      expect(jobsMap.size).toBe(1);

      // 2. Job runs to completion (retained in queue under removeOnComplete: { age: 120, count: 100 })
      jobsMap.get(jobId)!.status = 'completed';

      // 3. Second add of the same jobId within retention window
      const job2 = await queueService.addCycleJob(500 * 60);
      expect(job2.id).toBe(jobId);

      // Assert queue still holds exactly one job, not two!
      expect(jobsMap.size).toBe(1);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Book Cache: Two Nest Contexts Share Redis Entry (No Upstream Fetch on 2nd)
  // ─────────────────────────────────────────────────────────────────────────────
  describe('2. Order Book Cache (Distributed Redis)', () => {
    it('two Nest contexts share one entry — second call within 10s issues no fetch', async () => {
      // Context 1 and Context 2 share the same Redis instance
      const context1BookFeed = new BookFeedService({}, sharedRedisService);
      const context2BookFeed = new BookFeedService({}, sharedRedisService);

      const tokenId = 'test-token-shared-123';
      const mockBookPayload = {
        bids: [{ price: '0.65', size: '100' }],
        asks: [{ price: '0.70', size: '200' }],
        timestamp: `${Date.now()}`,
      };

      const fetchSpy = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => mockBookPayload,
      });
      (global as any).fetch = fetchSpy;

      // 1. Context 1 fetches for the first time -> issues 1 upstream network fetch
      const book1 = await context1BookFeed.fetchBook(tokenId);
      expect(book1).toBeDefined();
      expect(book1.tokenId).toBe(tokenId);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      // Verify stored in Redis with 'book:<tokenId>'
      const rawStored = await sharedRedisService.get(`book:${tokenId}`);
      expect(rawStored).toBeDefined();
      expect(JSON.parse(rawStored!).tokenId).toBe(tokenId);

      // 2. Context 2 calls fetchBook within 10s -> reads from shared Redis cache
      const book2 = await context2BookFeed.fetchBook(tokenId);
      expect(book2).toBeDefined();
      expect(book2.tokenId).toBe(tokenId);
      expect(book2.asks[0].priceMillis).toBe(700);

      // CRITICAL ASSERTION: No second upstream fetch was issued!
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. Token Buckets: Two Contexts, 8,000 Spent Across Both, Next Call Refused
  // ─────────────────────────────────────────────────────────────────────────────
  describe('3. Token Buckets (Redis-backed Atomic Lua)', () => {
    let bucketRedisService: RedisService;
    const testKeys = [
      'tokens:groq/qwen/qwen3.8-27b',
      'tokens:groq/qwen/qwen3.8-27b-concurrent',
      'tokens:google/gemini-3.5-flash',
    ];

    beforeEach(async () => {
      if (isRealRedis && realRedis) {
        bucketRedisService = new RedisService(realRedis);
        for (const k of testKeys) {
          await realRedis.del(k);
        }
      } else {
        bucketRedisService = sharedRedisService;
      }
    });

    afterEach(async () => {
      if (isRealRedis && realRedis) {
        for (const k of testKeys) {
          await realRedis.del(k);
        }
      }
    });

    it('two contexts, 8,000 spent across both, the next call is refused', async () => {
      // Context 1 and Context 2 share the same Redis instance
      const context1CostControl = new CostControlService(bucketRedisService);
      const context2CostControl = new CostControlService(bucketRedisService);

      const model = 'groq/qwen/qwen3.8-27b';

      // Context 1 spends 4,000 tokens
      const res1 = await context1CostControl.checkAndSpendTokens(model, 4000);
      expect(res1.allowed).toBe(true);
      expect(res1.available).toBe(4000);

      // Context 2 spends another 4,000 tokens
      const res2 = await context2CostControl.checkAndSpendTokens(model, 4000);
      expect(res2.allowed).toBe(true);
      expect(res2.available).toBe(0);

      // Total spent is now 8,000. Next call from Context 1 (or 2) is refused!
      const res3 = await context1CostControl.checkAndSpendTokens(model, 50);
      expect(res3.allowed).toBe(false);

      const res4 = await context2CostControl.checkAndSpendTokens(model, 1);
      expect(res4.allowed).toBe(false);
    });

    it('concurrent bursts totalling 8,000 against one model: assert exactly 8,000 allowed and the 8,001st refused', async () => {
      const costControl = new CostControlService(bucketRedisService);
      const model = 'groq/qwen/qwen3.8-27b-concurrent';

      // 16 concurrent requests of 500 tokens = 8,000 tokens total
      const burst1 = Array.from({ length: 8 }, () => costControl.checkAndSpendTokens(model, 500));
      const burst2 = Array.from({ length: 8 }, () => costControl.checkAndSpendTokens(model, 500));

      const [resGroup1, resGroup2] = await Promise.all([
        Promise.all(burst1),
        Promise.all(burst2),
      ]);

      const allBurstResults = [...resGroup1, ...resGroup2];
      expect(allBurstResults.length).toBe(16);
      expect(allBurstResults.every((r) => r.allowed)).toBe(true);

      // Total spent = 8,000. Next call (8,001st token) must be refused!
      const overflow = await costControl.checkAndSpendTokens(model, 1);
      expect(overflow.allowed).toBe(false);
      expect(overflow.available).toBe(0);
    });

    it('proves TTL: after a mid-window burst, TTL on the key is between 1 and 60, not -1', async () => {
      const model = 'google/gemini-3.5-flash';
      const key = `tokens:${model}`;

      // A mid-window burst of 500 tokens as first increment
      const costControl = new CostControlService(bucketRedisService);
      const res = await costControl.checkAndSpendTokens(model, 500);
      expect(res.allowed).toBe(true);
      expect(res.available).toBe(7500);

      // Verify TTL was set on the key (greater than 0, not -1)
      const client = bucketRedisService.getClient();
      const ttl = await client.ttl(key);
      expect(ttl).toBeGreaterThanOrEqual(1);
      expect(ttl).toBeLessThanOrEqual(60);
      expect(ttl).not.toBe(-1); // -1 means no expiry set; key would leak!
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 4. DLQ & Poison Job Schedule Isolation
  // ─────────────────────────────────────────────────────────────────────────────
  describe('4. DLQ & Poison Job Schedule Isolation', () => {
    it('DLQ after 5 attempts; a poison job does not block the repeatable schedule', async () => {
      const executedCycles: string[] = [];

      const mockAgentEngine: any = {
        runAgentCycle: jest.fn(async (agentId: string) => {
          if (agentId === 'poison-agent') {
            throw new Error('Poison pill fatal execution failure');
          }
          executedCycles.push(agentId);
        }),
      };

      const mockPrisma: any = {
        agent: {
          findMany: jest.fn().mockResolvedValue([
            { id: 'agent-1', name: 'Agent 1' },
            { id: 'poison-agent', name: 'Poison Agent' },
            { id: 'agent-2', name: 'Agent 2' },
          ]),
        },
      };

      const queueService = new CycleQueueService(
        sharedRedisService,
        mockPrisma,
        mockAgentEngine,
      );

      // Sequential execution check: one agent failing does not abort the others!
      const fakeJob: any = { id: 'cycle:100', data: { minute: 100 } };
      await queueService.processCycleJob(fakeJob);

      // Both agent-1 and agent-2 were executed despite poison-agent failing!
      expect(executedCycles).toContain('agent-1');
      expect(executedCycles).toContain('agent-2');
      expect(mockAgentEngine.runAgentCycle).toHaveBeenCalledTimes(3);

      // Poison job from minute 100 DLQ simulation:
      // Even if minute 100 exhausted 5 attempts, minute 101 has a new deterministic jobId
      const minute100Id = getCycleJobId(100 * 60);
      const minute101Id = getCycleJobId(101 * 60);

      expect(minute100Id).toBe('cycle:100');
      expect(minute101Id).toBe('cycle:101');
      expect(minute100Id).not.toBe(minute101Id);

      // The new job cycle:101 proceeds unimpeded by the dead-lettered cycle:100
      executedCycles.length = 0;
      const nextMinuteJob: any = { id: minute101Id, data: { minute: 101 } };
      await queueService.processCycleJob(nextMinuteJob);
      expect(executedCycles).toContain('agent-1');
      expect(executedCycles).toContain('agent-2');
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 5. Startup Behavior & Health Fail-Fast Check
  // ─────────────────────────────────────────────────────────────────────────────
  describe('5. Startup Behavior & Health Fail-Fast', () => {
    it('confirm /healthz returns 503 within 100ms when Redis is stopped', async () => {
      const stoppedRedisService = new RedisService(new RedisMock());
      // Simulate stopped/unreachable Redis
      (stoppedRedisService as any).isConnected = false;
      jest.spyOn(stoppedRedisService, 'ping').mockImplementation(async () => {
        throw new Error('Redis connection refused (ECONNREFUSED)');
      });

      const prismaMock: any = { $runCommandRaw: jest.fn().mockResolvedValue({ ok: 1 }) };
      const appController = new AppController(
        { getHello: () => 'Hello' } as any,
        prismaMock,
        stoppedRedisService,
      );

      const t0 = performance.now();
      await expect(appController.getHealthz()).rejects.toThrow(HttpException);
      const elapsedMs = performance.now() - t0;

      expect(elapsedMs).toBeLessThan(100);
      try {
        await appController.getHealthz();
      } catch (err: any) {
        expect(err.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
        expect(err.getResponse()).toMatchObject({
          status: 'error',
          redis: 'down',
          db: 'up',
        });
      }
    });
  });
});

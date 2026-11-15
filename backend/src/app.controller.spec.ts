import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaService } from './prisma/prisma.service';
import { RedisService } from './redis/redis.service';
import { CycleQueueService } from './agent-engine/cycle-queue.service';
import { HttpException, HttpStatus } from '@nestjs/common';

describe('AppController', () => {
  let appController: AppController;
  let prismaMock: { $runCommandRaw: jest.Mock };
  let redisMock: { ping: jest.Mock };
  let cycleQueueMock: { getQueueDepth: jest.Mock };

  beforeEach(async () => {
    prismaMock = {
      $runCommandRaw: jest.fn().mockResolvedValue({ ok: 1 }),
    };

    redisMock = {
      ping: jest.fn().mockResolvedValue('PONG'),
    };

    cycleQueueMock = {
      getQueueDepth: jest.fn().mockResolvedValue(3),
    };

    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
        {
          provide: RedisService,
          useValue: redisMock,
        },
        {
          provide: CycleQueueService,
          useValue: cycleQueueMock,
        },
      ],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(appController.getHello()).toBe('Hello World!');
    });
  });

  describe('GET /healthz', () => {
    it('returns 200 with db up, redis up, and queue depth when both succeed', async () => {
      const result = await appController.getHealthz();
      expect(result.status).toBe('ok');
      expect(result.db).toBe('up');
      expect(result.redis).toBe('up');
      expect(result.queueDepth).toBe(3);
      expect(result.breakers).toBeDefined();
      expect(prismaMock.$runCommandRaw).toHaveBeenCalledWith({ ping: 1 });
      expect(redisMock.ping).toHaveBeenCalled();
    });

    it('throws 503 SERVICE_UNAVAILABLE with db down when database ping throws', async () => {
      prismaMock.$runCommandRaw.mockRejectedValue(new Error('Connection lost'));

      await expect(appController.getHealthz()).rejects.toThrow(HttpException);
      try {
        await appController.getHealthz();
      } catch (err: any) {
        expect(err.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
        expect(err.getResponse()).toMatchObject({
          status: 'error',
          db: 'down',
          redis: 'up',
        });
      }
    });

    it('throws 503 SERVICE_UNAVAILABLE with redis down when redis ping fails', async () => {
      redisMock.ping.mockRejectedValue(new Error('Redis connection refused'));

      await expect(appController.getHealthz()).rejects.toThrow(HttpException);
      try {
        await appController.getHealthz();
      } catch (err: any) {
        expect(err.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
        expect(err.getResponse()).toMatchObject({
          status: 'error',
          db: 'up',
          redis: 'down',
        });
      }
    });
  });
});

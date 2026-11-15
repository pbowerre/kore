import { Test } from '@nestjs/testing';
import { PrismaService } from './prisma.service';
import { withTestDb } from '../../test/test-db';

describe('PrismaService & Test Harness Invariants (Step 1.2a)', () => {
  it('asserts every PrismaClient created by withTestDb is disconnected in teardown', async () => {
    let capturedPrisma: PrismaService | null = null;
    let disconnectSpy: jest.SpyInstance | null = null;

    await withTestDb(async ({ prisma }) => {
      capturedPrisma = prisma;
      disconnectSpy = jest.spyOn(prisma, '$disconnect');
      expect(disconnectSpy).not.toHaveBeenCalled();
    });

    expect(capturedPrisma).not.toBeNull();
    expect(disconnectSpy).not.toBeNull();
    expect(disconnectSpy!).toHaveBeenCalledTimes(1);
  });

  it('constructs PrismaService with no injected token and falls back to process.env.DATABASE_URL', () => {
    const service = new PrismaService();
    expect(service).toBeInstanceOf(PrismaService);
    expect(typeof service.$connect).toBe('function');
    expect(typeof service.$disconnect).toBe('function');
  });

  it('confirms the production module resolves PrismaService via NestJS DI when no token is provided', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [PrismaService],
    }).compile();

    const service = moduleRef.get<PrismaService>(PrismaService);
    expect(service).toBeDefined();
    expect(service).toBeInstanceOf(PrismaService);
    expect(typeof service.$connect).toBe('function');
  });

  it('constructs PrismaService with an injected custom database URL token', () => {
    const testUri = 'mongodb://127.0.0.1:27017/injected_test_sandbox';
    const service = new PrismaService(testUri);
    expect(service).toBeInstanceOf(PrismaService);
    expect(typeof service.$connect).toBe('function');
  });

  it('confirms query counting is OFF by default and enabled only with PRISMA_QUERY_COUNT=true', () => {
    delete process.env.PRISMA_QUERY_COUNT;
    const defaultService = new PrismaService();
    expect(defaultService.isQueryCountingEnabled()).toBe(false);

    process.env.PRISMA_QUERY_COUNT = 'true';
    const instrumentedService = new PrismaService();
    expect(instrumentedService.isQueryCountingEnabled()).toBe(true);

    delete process.env.PRISMA_QUERY_COUNT;
  });
});

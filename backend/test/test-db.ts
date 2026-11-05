import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { PrismaService } from '../src/prisma/prisma.service';
import { assertTestDatabaseUri } from './safety-guard';
import { setupOfflineFetchMock } from './offline-fetch';

let fallbackReplSet: MongoMemoryReplSet | null = null;

/**
 * Returns the base URI from globalSetup or starts a fallback replica set if run outside globalSetup.
 */
export async function getBaseMongoUri(): Promise<string> {
  if (process.env.__TEST_MONGO_URI__) {
    return process.env.__TEST_MONGO_URI__;
  }
  if (!fallbackReplSet) {
    fallbackReplSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, name: 'rs0' },
    });
  }
  return fallbackReplSet.getUri();
}

/**
 * Stops fallback instance if created.
 */
export async function stopSharedMongoServer(): Promise<void> {
  if (fallbackReplSet) {
    await fallbackReplSet.stop();
    fallbackReplSet = null;
  }
}

export interface TestDbContext {
  prisma: PrismaService;
  uri: string;
  dbName: string;
  cleanup: () => Promise<void>;
}

/**
 * Creates an isolated test database with a unique name off the shared in-memory MongoDB replica set,
 * validates against the safety guard, stubs offline fetch, runs optional seed, and provides
 * an automatic teardown hook that drops the database and disconnects PrismaClient.
 */
export async function createTestDb(
  seedFn?: (prisma: PrismaService) => Promise<void>,
): Promise<TestDbContext> {
  // Ensure offline harness is active
  setupOfflineFetchMock();

  const baseUri = await getBaseMongoUri();
  const dbName = `test_suite_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  // Construct isolated database URI preserving replicaSet query params
  const [hostPart, queryPart] = baseUri.split('?');
  const cleanHost = hostPart.endsWith('/') ? hostPart : `${hostPart}/`;
  const uri = `${cleanHost}${dbName}?${queryPart || 'replicaSet=rs0'}`;

  // SAFETY GUARD: Throws immediately if URI does not contain "test"
  assertTestDatabaseUri(uri);

  const prisma = new PrismaService(uri);
  await prisma.$connect();

  if (seedFn) {
    await seedFn(prisma);
  }

  const cleanup = async () => {
    try {
      await prisma.$runCommandRaw({ dropDatabase: 1 });
    } catch {
      // In-memory drop cleanup
    } finally {
      await prisma.$disconnect();
    }
  };

  return {
    prisma,
    uri,
    dbName,
    cleanup,
  };
}

/**
 * Executes a test block within an isolated in-memory test database,
 * automatically tearing down, dropping the database, and disconnecting the client when finished.
 */
export async function withTestDb<T>(
  callback: (ctx: TestDbContext) => Promise<T>,
  seedFn?: (prisma: PrismaService) => Promise<void>,
): Promise<T> {
  const ctx = await createTestDb(seedFn);
  try {
    return await callback(ctx);
  } finally {
    try {
      const { LedgerService } = await import('../src/ledger/ledger.service');
      LedgerService.clearCache();
    } catch {
      // Ignore if not loaded
    }
    await ctx.cleanup();
  }
}

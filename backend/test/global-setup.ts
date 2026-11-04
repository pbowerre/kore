import { MongoMemoryReplSet } from 'mongodb-memory-server';

export default async function globalSetup(): Promise<void> {
  const replSet = await MongoMemoryReplSet.create({
    instanceOpts: [
      {
        launchTimeout: 60000,
      },
    ],
    replSet: {
      count: 1,
      name: 'rs0',
    },
  });

  (globalThis as any).__MONGO_REPL_SET__ = replSet;
  const uri = replSet.getUri();
  process.env.__TEST_MONGO_URI__ = uri;
  process.env.DATABASE_URL = replSet.getUri('koremarkets_test_global');
}

import { MongoMemoryReplSet } from 'mongodb-memory-server';

export default async function globalTeardown(): Promise<void> {
  const replSet = (globalThis as any).__MONGO_REPL_SET__ as MongoMemoryReplSet | undefined;
  if (replSet) {
    await replSet.stop();
  }
}

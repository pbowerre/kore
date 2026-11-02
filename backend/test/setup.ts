import { setupOfflineFetchMock } from './offline-fetch';
import { assertTestDatabaseUri } from './safety-guard';
import { stopSharedMongoServer } from './test-db';

// 1. Enforce global offline fetch harness
setupOfflineFetchMock();

// 2. Safety guard: Override process.env.DATABASE_URL to safe test placeholder to prevent accidental dev connections
process.env.DATABASE_URL = 'mongodb://127.0.0.1:27017/koremarkets_test_sandbox';
assertTestDatabaseUri(process.env.DATABASE_URL);

// 3. Graceful teardown of shared in-memory MongoDB
afterAll(async () => {
  await stopSharedMongoServer();
});

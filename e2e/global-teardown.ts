import Redis from 'ioredis';

export default async function globalTeardown() {
  if (process.env.ACQUIRED_E2E_LOCK !== 'true') {
    return;
  }
  const redis = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6379');
  try {
    const holder = await redis.get('e2e:suite:lock');
    if (holder === `pid:${process.pid}`) {
      await redis.del('e2e:suite:lock');
      console.log('[E2E Global Teardown] Released e2e:suite:lock');
    }
  } catch (err) {
    console.error('[E2E Global Teardown] Error releasing e2e:suite:lock:', err);
  } finally {
    await redis.quit();
  }
}

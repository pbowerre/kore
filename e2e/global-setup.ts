import Redis from 'ioredis';

const SUITE_LOCK_KEY = 'e2e:suite:lock';
const SUITE_LOCK_TTL_SECONDS = 900;

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: any) {
    // EPERM indicates the process exists under another user/permission boundary
    if (err?.code === 'EPERM') return true;
    return false;
  }
}

export default async function globalSetup() {
  // Acquire Redis suite lock (TTL 900s) with stale-PID escape so a SIGKILLed run never wedges the next run
  const redis = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6379');
  const myHolder = `pid:${process.pid}`;
  let acquired = await redis.set(SUITE_LOCK_KEY, myHolder, 'EX', SUITE_LOCK_TTL_SECONDS, 'NX');

  if (!acquired) {
    const holder = await redis.get(SUITE_LOCK_KEY);
    const ttl = await redis.ttl(SUITE_LOCK_KEY);
    const match = holder?.match(/^pid:(\d+)$/);
    const holderPid = match ? Number(match[1]) : NaN;

    if (holder && Number.isInteger(holderPid) && !isPidAlive(holderPid)) {
      const stealScript = `
        if redis.call("GET", KEYS[1]) == ARGV[1] then
          redis.call("SET", KEYS[1], ARGV[2], "EX", tonumber(ARGV[3]))
          return 1
        end
        return 0
      `;
      const stolen = await redis.eval(
        stealScript,
        1,
        SUITE_LOCK_KEY,
        holder,
        myHolder,
        String(SUITE_LOCK_TTL_SECONDS),
      );
      if (stolen === 1) {
        console.warn(
          `[E2E Global Setup] Stale lock detected (dead holder ${holder}, TTL ${ttl}s). Stole ${SUITE_LOCK_KEY} for ${myHolder} (TTL ${SUITE_LOCK_TTL_SECONDS}s).`,
        );
        acquired = 'OK';
      }
    }
  }

  if (!acquired) {
    const holder = await redis.get(SUITE_LOCK_KEY);
    const ttl = await redis.ttl(SUITE_LOCK_KEY);
    await redis.quit();
    console.warn(`[E2E Global Setup] Suite lock held by active run (holder: ${holder}, TTL: ${ttl}s). Aborting concurrent run cleanly.`);
    throw new Error(`CONCURRENT_E2E_BLOCKED: Another suite is running on koremarkets_e2e (holder: ${holder}, TTL: ${ttl}s)`);
  }

  process.env.ACQUIRED_E2E_LOCK = 'true';
  await redis.quit();

  const healthUrls = [
    process.env.E2E_BASE_URL ? `${process.env.E2E_BASE_URL}/healthz` : 'http://127.0.0.1:5173/healthz',
    'http://127.0.0.1:3500/healthz'
  ];

  const startTime = Date.now();
  const timeoutMs = 30000;
  let healthy = false;

  console.log('[E2E Global Setup] Probing backend health...');
  while (Date.now() - startTime < timeoutMs) {
    for (const url of healthUrls) {
      try {
        const res = await fetch(url);
        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (data && data.status === 'ok') {
            console.log(`[E2E Global Setup] Health check passed at ${url}: status=${data.status}`);
            healthy = true;
            break;
          }
        }
      } catch {
        // Retry
      }
    }
    if (healthy) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  if (!healthy) {
    throw new Error(`[E2E Global Setup] Timeout waiting for backend healthz at ${healthUrls.join(', ')}`);
  }
}

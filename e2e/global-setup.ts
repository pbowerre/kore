export default async function globalSetup() {
  const healthUrls = [
    process.env.E2E_BASE_URL ? `${process.env.E2E_BASE_URL}/healthz` : 'http://localhost:5173/healthz',
    'http://localhost:3500/healthz'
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

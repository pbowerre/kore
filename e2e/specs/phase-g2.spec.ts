import { test, expect } from '@playwright/test';
import { execSync } from 'child_process';
import path from 'path';
import { PrismaClient } from '../../backend/node_modules/@prisma/client/index.js';
import Redis from 'ioredis';
import {
  USER_A_CREDENTIALS,
  USER_B_CREDENTIALS,
  seedSuite,
  seedBookCache,
  teardownSuite,
  SeededEntities,
} from '../fixtures/seed.js';
import { loginUserA, loginUserB, invalidateUserACache } from '../fixtures/auth.js';

test.describe('Phase G2 — End-to-End Frontend & API Integration', () => {
  test.describe.configure({ mode: 'serial' });
  let prisma: PrismaClient;
  let redis: Redis;
  let entities: SeededEntities;

  const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
  const primaryModel = process.env.LLM_PRIMARY || 'groq/qwen/qwen3.8-27b';
  const tokenKey = `tokens:${primaryModel}`;

  test.beforeAll(async () => {
    prisma = new PrismaClient();
    redis = new Redis(redisUrl);
    entities = await seedSuite(prisma, redis);
  });

  test.afterAll(async () => {
    try {
      // Validate real live E2E ledger residue immediately BEFORE teardown
      const backendDir = path.resolve(import.meta.dirname, '../../backend');
      try {
        const checkerOut = execSync('npx ts-node scripts/assert-ledger-invariants.ts', {
          cwd: backendDir,
          encoding: 'utf-8',
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        console.log('[E2E Pre-Teardown Invariant Check]\n' + checkerOut.trim());
      } catch (err: any) {
        const details = [err?.stdout, err?.stderr].filter(Boolean).join('\n');
        throw new Error(`Pre-teardown invariant check failed:\n${details || err.message}`);
      }
    } finally {
      try {
        await teardownSuite(prisma, redis);
      } finally {
        await prisma.$disconnect();
        redis.disconnect();
      }
    }
  });

  // ──────────────────────────────────────────────────────────────────────────
  // P0 — Gate 1: SIGNUP
  // ──────────────────────────────────────────────────────────────────────────
  test('P0-1: SIGNUP — UI form submission, 201 response, DB row, Set-Cookie headers, redirect', async ({
    page,
    baseURL,
  }) => {
    const signupData = {
      name: 'E2E Signup User',
      email: 'e2e-signup-user@kore.test',
      password: 'Password123!@#Test',
    };

    // Clean up if previous run left the user
    await prisma.user.deleteMany({ where: { email: signupData.email } });

    await page.goto('/sign-up');

    // Capture the API response from POST /auth/signup
    const responsePromise = page.waitForResponse(
      (resp) => resp.url().includes('/auth/signup') || resp.url().includes('/auth/register'),
    );

    await page.locator('input[placeholder="Alex Morgan"]').fill(signupData.name);
    await page.locator('input[type="email"]').fill(signupData.email);
    await page.locator('input[type="password"]').fill(signupData.password);

    // Submit registration
    await page.locator('button[type="submit"]').click();

    const response = await responsePromise;
    expect(response.status()).toBe(201);

    // Assert Set-Cookie header directly
    const setCookie = (await response.allHeaders())['set-cookie'] || (await response.headerValue('set-cookie')) || '';
    expect(setCookie).toBeTruthy();
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toMatch(/SameSite=Strict/i);
    expect(setCookie).toContain('Path=/auth');
    expect(setCookie).not.toContain('Path=/;');

    // Assert user row exists in the database
    const userRow = await prisma.user.findUnique({
      where: { email: signupData.email },
    });
    expect(userRow).toBeTruthy();
    expect(userRow?.name).toBe(signupData.name);

    // Assert redirect to authenticated surface (/dashboard)
    await expect(page).toHaveURL(/.*dashboard.*/, { timeout: 10000 });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // P0 — Gate 2: REFRESH ROTATION + REPLAY DETECTION
  // ──────────────────────────────────────────────────────────────────────────
  test('P0-2: REFRESH ROTATION + REPLAY DETECTION — 200 on refresh, 401 on replay of original token', async ({
    request,
    baseURL,
  }) => {
    // 1. Authenticate User A to get initial token pair
    const loginRes = await request.post('/auth/login', {
      data: {
        email: USER_A_CREDENTIALS.email,
        password: USER_A_CREDENTIALS.password,
      },
    });
    expect(loginRes.status()).toBe(200);
    const initialCookie = loginRes.headers()['set-cookie'] || '';
    expect(initialCookie).toContain('refreshToken=');

    // Extract raw cookie string for subsequent requests
    const cookiePart = initialCookie.split(';')[0]; // e.g. refreshToken=abc...

    // 2. Call /auth/refresh with the original cookie
    const refreshRes1 = await request.post('/auth/refresh', {
      headers: {
        Cookie: cookiePart,
      },
    });
    expect(refreshRes1.status()).toBe(200);
    const data1 = await refreshRes1.json();
    expect(data1.accessToken).toBeTruthy();

    const successorCookie = refreshRes1.headers()['set-cookie'] || '';
    expect(successorCookie).toContain('refreshToken=');

    // 3. Mark the original consumed token as outside the grace window in the database
    await prisma.refreshToken.updateMany({
      where: { userId: entities.userA.id, consumed: true },
      data: { consumedAt: new Date(Date.now() - 15000) },
    });

    // 4. Replay the ORIGINAL refresh cookie
    const replayRes = await request.post('/auth/refresh', {
      headers: {
        Cookie: cookiePart,
      },
    });

    // Assert: 401 Unauthorized — replay detection triggers!
    expect(replayRes.status()).toBe(401);
  });

  // ──────────────────────────────────────────────────────────────────────────
  // P0 — Gate 3: LOGOUT
  // ──────────────────────────────────────────────────────────────────────────
  test('P0-3: LOGOUT — cookie cleared, subsequent refresh returns 401, protected route bounces to login', async ({
    page,
    request,
    context,
    baseURL,
  }) => {
    // Authenticate User A
    await loginUserA(context, baseURL!);

    await page.goto('/dashboard');
    await expect(page).toHaveURL(/.*dashboard.*/);

    // Click logout in sidebar
    const logoutBtn = page.locator('button:has-text("Sign Out"), button:has-text("Log Out")').first();
    await logoutBtn.waitFor({ state: 'visible', timeout: 10000 });
    await logoutBtn.click();

    // Assert: redirected to /sign-in or /login
    await expect(page).toHaveURL(/.*(sign-in|login).*/, { timeout: 10000 });

    // Assert: subsequent /auth/refresh returns 401
    const postLogoutRefresh = await page.request.post('/auth/refresh');
    expect(postLogoutRefresh.status()).toBe(401);

    // Assert: protected route bounces to sign-in
    await page.goto('/portfolio');
    await expect(page).toHaveURL(/.*(sign-in|login).*/, { timeout: 10000 });

    invalidateUserACache();
  });

  // ──────────────────────────────────────────────────────────────────────────
  // P0 — Gate 4: WALLET MIRROR
  // ──────────────────────────────────────────────────────────────────────────
  test('P0-4: WALLET MIRROR — persists address, survives reload, renders on profile, rejects malformed with 400', async ({
    page,
    context,
    baseURL,
    request,
  }) => {
    const { accessToken, user } = await loginUserA(context, baseURL!);

    // 1. Server-side validation: Assert malformed address is rejected with 400
    const malformedRes = await request.patch(`/users/${user.id}/wallet`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: { address: '0xinvalid123' },
    });
    expect(malformedRes.status()).toBe(400);

    // Bad checksum casing is also rejected with 400
    const badChecksumRes = await request.patch(`/users/${user.id}/wallet`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      data: { address: '0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed' },
    });
    expect(badChecksumRes.status()).toBe(400);

    // 2. Connect a valid checksummed wallet address through the UI
    const validChecksumAddr = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
    await page.goto('/profile');

    // Toggle connect wallet form
    await page.locator('#btn-toggle-connect-wallet').click();
    await page.locator('#input-wallet-address').fill(validChecksumAddr);
    await page.locator('#btn-submit-wallet').click();

    // Assert renders on profile
    await expect(page.locator('#user-wallet-address')).toContainText(validChecksumAddr, {
      timeout: 15000,
    });

    // 3. Survives a full page reload
    await page.reload();
    await expect(page.locator('#user-wallet-address')).toContainText(validChecksumAddr, {
      timeout: 15000,
    });

    // 4. Assert address persists in database
    const dbWallet = await prisma.wallet.findFirst({
      where: { userId: user.id },
    });
    expect(dbWallet?.address).toBe(validChecksumAddr);
  });

  // ──────────────────────────────────────────────────────────────────────────
  // P0 — Gate 5: AGENT CREATION
  // ──────────────────────────────────────────────────────────────────────────
  test('P0-5: AGENT CREATION — 201 response, agent in list, userId matches caller', async ({
    page,
    context,
    baseURL,
  }) => {
    const { user } = await loginUserA(context, baseURL!);

    await page.goto('/agents/create');

    const agentName = `Delta Sentinel E2E ${Date.now()}`;

    // Fill Step 0 (Describe)
    await page.locator('textarea').fill('Trade crypto prediction markets. Only enter when estimated probability differs from the market by at least 15%. Never risk more than $50 per market. Stop trading if I lose 20%...');
    await page.locator('button:has-text("Generate Configuration")').click();

    // Step 1 (Strategy) -> fill name and proceed
    await page.locator('input[placeholder="e.g. AlphaHunter"]').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('input[placeholder="e.g. AlphaHunter"]').fill(agentName);
    await page.locator('button:has-text("Risk Configuration")').click();

    // Step 2 (Risk) -> click Run Simulation
    await page.locator('button:has-text("Run Simulation")').click();

    // Step 3 (Simulation) -> click Review & Create
    await page.locator('button:has-text("Review & Create")').click();

    // Step 4 (Review) -> click Create Agent
    const createPromise = page.waitForResponse(
      (resp) => resp.url().endsWith('/agents') && resp.request().method() === 'POST',
    );
    await page.locator('button:has-text("Create Agent")').click();

    const createResp = await createPromise;
    expect(createResp.status()).toBe(201);
    const createdAgent = await createResp.json();

    // Assert: agent.userId (ownerId) matches caller
    expect(createdAgent.ownerId).toBe(user.id);

    // Assert: redirected to /agents and agent appears in list
    await expect(page).toHaveURL(/.*agents.*/);
    await expect(page.locator(`text=${agentName}`)).toBeVisible({ timeout: 10000 });

    // Cross-check DB
    const dbAgent = await prisma.agent.findUnique({
      where: { id: createdAgent.id },
    });
    expect(dbAgent).toBeTruthy();
    expect(dbAgent?.ownerId).toBe(user.id);

    // Ensure created agents are set to PAPER_TRADING so background crons do not run them
    await prisma.agent.updateMany({
      where: { ownerId: user.id },
      data: { status: 'PAPER_TRADING' },
    });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // P0 — Gate 6: CYCLE EXECUTION
  // ──────────────────────────────────────────────────────────────────────────
  test('P0-6: CYCLE EXECUTION — proposals, trades, reasoning events, exact bucket decrement, idempotency on double-submit', async ({
    request,
    context,
    baseURL,
  }) => {
    const { accessToken, user } = await loginUserA(context, baseURL!);
    const agentId = entities.agentA.id;

    // Ensure all agents are set to PAPER_TRADING so background crons do not consume tokens
    await prisma.agent.updateMany({ data: { status: 'PAPER_TRADING' } });

    // Clean prior proposals/reasoning events (preserve ledger-backed seed trade so ledger invariants stay intact)
    await prisma.tradeProposal.deleteMany({ where: { agentId } });
    await prisma.reasoningEvent.deleteMany({ where: { agentId } });
    const tradesBefore = await prisma.trade.count({ where: { agentId } });

    // Invalidate reasoning cache by updating market volume (>25% move) and refresh book cache
    await prisma.market.update({
      where: { id: entities.market.id },
      data: { volumeUsd: 8000000 },
    });
    await seedBookCache(redis);

    // Item 4: Set non-zero baseline 1000 to verify exact delta without stale read
    await redis.set(tokenKey, '1000');
    const beforeSpent = Number((await redis.get(tokenKey)) || 0);
    expect(beforeSpent).toBe(1000);

    const idempotencyKey = `e2e-cycle-${Date.now()}`;

    // Trigger cycle with explicit idempotency key
    const cycleRes1 = await request.post(`/agents/${agentId}/simulate`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Idempotency-Key': idempotencyKey,
      },
    });
    expect([200, 201]).toContain(cycleRes1.status());

    // Assert: proposals, trades, and reasoning events written
    const proposals = await prisma.tradeProposal.findMany({ where: { agentId } });
    const trades = await prisma.trade.findMany({ where: { agentId } });
    const reasoningEvents = await prisma.reasoningEvent.findMany({ where: { agentId } });

    expect(proposals.length).toBeGreaterThanOrEqual(1);
    expect(trades.length).toBeGreaterThanOrEqual(tradesBefore + 1);
    expect(reasoningEvents.length).toBeGreaterThanOrEqual(1);

    // Assert: Redis token-bucket spent increases by EXACTLY one cycle's cost (50 tokens) from 1000 -> 1050
    const afterSpent = Number((await redis.get(tokenKey)) || 0);
    expect(afterSpent - beforeSpent).toBe(50);

    // Item 3 & 4: Double-submit with same Idempotency-Key returns 409 Conflict with first result
    const cycleRes2 = await request.post(`/agents/${agentId}/simulate`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Idempotency-Key': idempotencyKey,
      },
    });
    expect(cycleRes2.status()).toBe(409);
    const cycle2Body = await cycleRes2.json();
    expect(cycle2Body.success).toBe(true);

    // Assert: no duplicate trades and no second bucket decrement
    const tradesAfterDoubleSubmit = await prisma.trade.findMany({ where: { agentId } });
    expect(tradesAfterDoubleSubmit.length).toBe(trades.length);

    const afterDoubleSubmitSpent = Number((await redis.get(tokenKey)) || 0);
    expect(afterDoubleSubmitSpent).toBe(afterSpent);

    // Item 2 & 4: No-header double-submit test using 15s user-scoped synthesized key
    // Avoid straddling a 15s window boundary so Submit 1 and Submit 2 share one bucket
    const msUntilNextWindow = 15000 - (Date.now() % 15000);
    if (msUntilNextWindow < 5000) {
      await new Promise((r) => setTimeout(r, msUntilNextWindow + 200));
    }
    const synthLockKey = `idempotency:cycle:${entities.userA.id}:${agentId}:${Math.floor(Date.now() / 15000)}`;
    await redis.del(synthLockKey);
    await prisma.market.update({
      where: { id: entities.market.id },
      data: { volumeUsd: 12000000 },
    });

    // Submit 1 (no header): acquires lock, runs cycle, decrements 50 tokens
    const noHeaderRes1 = await request.post(`/agents/${agentId}/simulate`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    expect([200, 201]).toContain(noHeaderRes1.status());
    const afterNoHeader1Spent = Number((await redis.get(tokenKey)) || 0);
    expect(afterNoHeader1Spent - afterDoubleSubmitSpent).toBe(50);

    // Submit 2 (no header, same 15s window): collides on synthesized key, returns 409 without second decrement
    const noHeaderRes2 = await request.post(`/agents/${agentId}/simulate`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    expect(noHeaderRes2.status()).toBe(409);
    const noHeader2Body = await noHeaderRes2.json();
    expect(noHeader2Body.success).toBe(true);

    const afterNoHeader2Spent = Number((await redis.get(tokenKey)) || 0);
    expect(afterNoHeader2Spent).toBe(afterNoHeader1Spent);
  });

  // ──────────────────────────────────────────────────────────────────────────
  // P0 — Gate 7: PORTFOLIO VIEW
  // ──────────────────────────────────────────────────────────────────────────
  test('P0-7: PORTFOLIO VIEW — positions & PnL render from real DB rows, cross-checked with query', async ({
    page,
    context,
    baseURL,
  }) => {
    await loginUserA(context, baseURL!);

    // Query DB directly for open position
    const position = await prisma.position.findFirst({
      where: { agentId: entities.agentA.id },
      include: { agent: true },
    });
    expect(position).toBeTruthy();

    await page.goto('/portfolio');

    // Assert open positions table is visible
    await expect(page.locator('h1:has-text("Portfolio & Trading Ledger")')).toBeVisible({
      timeout: 10000,
    });

    // Cross-check: title of contract rendered on the page
    const marketTitle = position!.market ? (position as any).market.title : 'Prediction Contract';
    await expect(page.locator(`text=${marketTitle}`).first()).toBeVisible({ timeout: 10000 });

    // Cross-check agent name rendered
    await expect(page.locator(`text=${entities.agentA.name}`).first()).toBeVisible();
  });

  // ──────────────────────────────────────────────────────────────────────────
  // P0 — Gate 8: TENANT ISOLATION
  // ──────────────────────────────────────────────────────────────────────────
  test('P0-8: TENANT ISOLATION — User B requesting User A agent or portfolio returns 403 or 404', async ({
    request,
    context,
    baseURL,
  }) => {
    const { accessToken: tokenB } = await loginUserB(context, baseURL!);
    const userAId = entities.userA.id;
    const agentAId = entities.agentA.id;

    // User B requests User A's private agent ID
    const agentRes = await request.get(`/agents/${agentAId}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect([403, 404]).toContain(agentRes.status());

    // User B requests User A's portfolio positions
    const posRes = await request.get(`/portfolio/positions?userId=${userAId}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect([403, 404]).toContain(posRes.status());

    // User B requests User A's portfolio trades
    const tradesRes = await request.get(`/portfolio/trades?userId=${userAId}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    expect([403, 404]).toContain(tradesRes.status());
  });

  // ──────────────────────────────────────────────────────────────────────────
  // P1 — Item 9: RATE LIMIT SURFACE
  // ──────────────────────────────────────────────────────────────────────────
  test('P1-9: RATE LIMIT SURFACE — bucket exhaustion yields 429 and Retry-After header', async ({
    request,
    context,
    baseURL,
  }) => {
    const { accessToken } = await loginUserA(context, baseURL!);
    const agentId = entities.agentA.id;

    // Exhaust the token bucket in Redis
    await redis.set(tokenKey, '8000', 'EX', 60);

    const rlKey = `e2e-ratelimit-${Date.now()}`;
    const res = await request.post(`/agents/${agentId}/simulate`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Idempotency-Key': rlKey,
      },
    });

    expect(res.status()).toBe(429);
    const retryAfter = res.headers()['retry-after'];
    expect(retryAfter).toBeTruthy();
    expect(Number(retryAfter)).toBeGreaterThan(0);

    // Verify lock was released on failure so immediate retry after reset can succeed
    expect(await redis.get(`idempotency:cycle:${entities.userA.id}:${rlKey}`)).toBeNull();

    // Reset bucket
    await redis.del(tokenKey);
  });

  // ──────────────────────────────────────────────────────────────────────────
  // P1 — Item 10: SESSION EXPIRY
  // ──────────────────────────────────────────────────────────────────────────
  test('P1-10: SESSION EXPIRY — expired access token triggers silent refresh without bounce to login', async ({
    page,
    context,
    baseURL,
  }) => {
    await loginUserA(context, baseURL!);

    await page.goto('/portfolio');
    await expect(page).toHaveURL(/.*portfolio.*/);
    await expect(page.locator('h1:has-text("Portfolio & Trading Ledger")')).toBeVisible({ timeout: 10000 });

    // Invalidate the in-memory access token in the browser client
    await page.evaluate(() => {
      if ((window as any).setAccessToken) {
        (window as any).setAccessToken('expired.token.jwt');
      }
    });

    // Trigger an API fetch through authFetch
    const refreshTriggerPromise = page.waitForResponse((resp) => resp.url().includes('/auth/refresh'));
    await page.evaluate(async () => {
      if ((window as any).authFetch) {
        const res = await (window as any).authFetch('/portfolio/positions');
        return res.status;
      }
      return 200;
    });
    const refreshResp = await refreshTriggerPromise;
    expect([200, 201]).toContain(refreshResp.status());

    // Confirm user remained on /portfolio without login bounce
    await expect(page).toHaveURL(/.*portfolio.*/);

    invalidateUserACache();
  });

  // ──────────────────────────────────────────────────────────────────────────
  // P1 — Item 11: DEEP-LINK REFRESH
  // ──────────────────────────────────────────────────────────────────────────
  test('P1-11: DEEP-LINK REFRESH — navigating directly to /portfolio loads without login flash', async ({
    page,
    context,
    baseURL,
  }) => {
    await loginUserA(context, baseURL!);

    // Direct navigation to /portfolio
    await page.goto('/portfolio');

    // Assert: loads portfolio directly, does NOT redirect to /sign-in
    await expect(page).toHaveURL(/.*portfolio.*/);
    await expect(page.locator('h1:has-text("Portfolio & Trading Ledger")')).toBeVisible({
      timeout: 10000,
    });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // P1 — Item 12: CYCLE WITH NO MARKET DATA
  // ──────────────────────────────────────────────────────────────────────────
  test('P1-12: CYCLE WITH NO MARKET DATA — graceful empty state, no 500', async ({
    request,
    context,
    baseURL,
  }) => {
    const { accessToken } = await loginUserA(context, baseURL!);
    const agentId = entities.agentA.id;

    // Temporarily pause/inactivate active markets
    await prisma.market.updateMany({
      where: { status: 'ACTIVE' },
      data: { status: 'INACTIVE' },
    });

    try {
      const res = await request.post(`/agents/${agentId}/simulate`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Idempotency-Key': `e2e-nomarket-${Date.now()}`,
        },
      });

      // Assert: graceful completion, not a 500 server crash
      expect([200, 201]).toContain(res.status());
      const data = await res.json();
      expect(data.success).toBe(true);
    } finally {
      // Restore markets to ACTIVE
      await prisma.market.updateMany({
        where: { title: 'Will BTC exceed $100,000 before year end?' },
        data: { status: 'ACTIVE' },
      });
    }
  });
});

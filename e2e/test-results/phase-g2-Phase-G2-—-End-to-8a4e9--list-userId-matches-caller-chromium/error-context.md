# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: phase-g2.spec.ts >> Phase G2 — End-to-End Frontend & API Integration >> P0-5: AGENT CREATION — 201 response, agent in list, userId matches caller
- Location: specs\phase-g2.spec.ts:235:3

# Error details

```
Test timeout of 30000ms exceeded.
```

```
Error: locator.fill: Test timeout of 30000ms exceeded.
Call log:
  - waiting for locator('textarea')

```

# Test source

```ts
  147 |     request,
  148 |     context,
  149 |     baseURL,
  150 |   }) => {
  151 |     // Authenticate User A
  152 |     await loginUserA(context, baseURL!);
  153 | 
  154 |     await page.goto('/dashboard');
  155 |     await expect(page).toHaveURL(/.*dashboard.*/);
  156 | 
  157 |     // Click logout in sidebar
  158 |     const logoutBtn = page.locator('button:has-text("Sign Out"), button:has-text("Log Out")').first();
  159 |     await logoutBtn.waitFor({ state: 'visible', timeout: 10000 });
  160 |     await logoutBtn.click();
  161 | 
  162 |     // Assert: redirected to /sign-in or /login
  163 |     await expect(page).toHaveURL(/.*(sign-in|login).*/, { timeout: 10000 });
  164 | 
  165 |     // Assert: subsequent /auth/refresh returns 401
  166 |     const postLogoutRefresh = await page.request.post('/auth/refresh');
  167 |     expect(postLogoutRefresh.status()).toBe(401);
  168 | 
  169 |     // Assert: protected route bounces to sign-in
  170 |     await page.goto('/portfolio');
  171 |     await expect(page).toHaveURL(/.*(sign-in|login).*/, { timeout: 10000 });
  172 | 
  173 |     invalidateUserACache();
  174 |   });
  175 | 
  176 |   // ──────────────────────────────────────────────────────────────────────────
  177 |   // P0 — Gate 4: WALLET MIRROR
  178 |   // ──────────────────────────────────────────────────────────────────────────
  179 |   test('P0-4: WALLET MIRROR — persists address, survives reload, renders on profile, rejects malformed with 400', async ({
  180 |     page,
  181 |     context,
  182 |     baseURL,
  183 |     request,
  184 |   }) => {
  185 |     const { accessToken, user } = await loginUserA(context, baseURL!);
  186 | 
  187 |     // 1. Server-side validation: Assert malformed address is rejected with 400
  188 |     const malformedRes = await request.patch(`/users/${user.id}/wallet`, {
  189 |       headers: {
  190 |         Authorization: `Bearer ${accessToken}`,
  191 |       },
  192 |       data: { address: '0xinvalid123' },
  193 |     });
  194 |     expect(malformedRes.status()).toBe(400);
  195 | 
  196 |     // Bad checksum casing is also rejected with 400
  197 |     const badChecksumRes = await request.patch(`/users/${user.id}/wallet`, {
  198 |       headers: {
  199 |         Authorization: `Bearer ${accessToken}`,
  200 |       },
  201 |       data: { address: '0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed' },
  202 |     });
  203 |     expect(badChecksumRes.status()).toBe(400);
  204 | 
  205 |     // 2. Connect a valid checksummed wallet address through the UI
  206 |     const validChecksumAddr = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
  207 |     await page.goto('/profile');
  208 | 
  209 |     // Toggle connect wallet form
  210 |     await page.locator('#btn-toggle-connect-wallet').click();
  211 |     await page.locator('#input-wallet-address').fill(validChecksumAddr);
  212 |     await page.locator('#btn-submit-wallet').click();
  213 | 
  214 |     // Assert renders on profile
  215 |     await expect(page.locator('#user-wallet-address')).toContainText(validChecksumAddr, {
  216 |       timeout: 5000,
  217 |     });
  218 | 
  219 |     // 3. Survives a full page reload
  220 |     await page.reload();
  221 |     await expect(page.locator('#user-wallet-address')).toContainText(validChecksumAddr, {
  222 |       timeout: 5000,
  223 |     });
  224 | 
  225 |     // 4. Assert address persists in database
  226 |     const dbWallet = await prisma.wallet.findFirst({
  227 |       where: { userId: user.id },
  228 |     });
  229 |     expect(dbWallet?.address).toBe(validChecksumAddr);
  230 |   });
  231 | 
  232 |   // ──────────────────────────────────────────────────────────────────────────
  233 |   // P0 — Gate 5: AGENT CREATION
  234 |   // ──────────────────────────────────────────────────────────────────────────
  235 |   test('P0-5: AGENT CREATION — 201 response, agent in list, userId matches caller', async ({
  236 |     page,
  237 |     context,
  238 |     baseURL,
  239 |   }) => {
  240 |     const { user } = await loginUserA(context, baseURL!);
  241 | 
  242 |     await page.goto('/agents/create');
  243 | 
  244 |     const agentName = `Delta Sentinel E2E ${Date.now()}`;
  245 | 
  246 |     // Fill Step 0 (Describe)
> 247 |     await page.locator('textarea').fill('Trade crypto prediction markets. Only enter when estimated probability differs from the market by at least 15%. Never risk more than $50 per market. Stop trading if I lose 20%...');
      |                                    ^ Error: locator.fill: Test timeout of 30000ms exceeded.
  248 |     await page.locator('button:has-text("Generate Configuration")').click();
  249 | 
  250 |     // Step 1 (Strategy) -> fill name and proceed
  251 |     await page.locator('input[placeholder="e.g. AlphaHunter"]').waitFor({ state: 'visible', timeout: 10000 });
  252 |     await page.locator('input[placeholder="e.g. AlphaHunter"]').fill(agentName);
  253 |     await page.locator('button:has-text("Risk Configuration")').click();
  254 | 
  255 |     // Step 2 (Risk) -> click Run Simulation
  256 |     await page.locator('button:has-text("Run Simulation")').click();
  257 | 
  258 |     // Step 3 (Simulation) -> click Review & Create
  259 |     await page.locator('button:has-text("Review & Create")').click();
  260 | 
  261 |     // Step 4 (Review) -> click Create Agent
  262 |     const createPromise = page.waitForResponse(
  263 |       (resp) => resp.url().endsWith('/agents') && resp.request().method() === 'POST',
  264 |     );
  265 |     await page.locator('button:has-text("Create Agent")').click();
  266 | 
  267 |     const createResp = await createPromise;
  268 |     expect(createResp.status()).toBe(201);
  269 |     const createdAgent = await createResp.json();
  270 | 
  271 |     // Assert: agent.userId (ownerId) matches caller
  272 |     expect(createdAgent.ownerId).toBe(user.id);
  273 | 
  274 |     // Assert: redirected to /agents and agent appears in list
  275 |     await expect(page).toHaveURL(/.*agents.*/);
  276 |     await expect(page.locator(`text=${agentName}`)).toBeVisible({ timeout: 10000 });
  277 | 
  278 |     // Cross-check DB
  279 |     const dbAgent = await prisma.agent.findUnique({
  280 |       where: { id: createdAgent.id },
  281 |     });
  282 |     expect(dbAgent).toBeTruthy();
  283 |     expect(dbAgent?.ownerId).toBe(user.id);
  284 | 
  285 |     // Ensure created agents are set to PAPER_TRADING so background crons do not run them
  286 |     await prisma.agent.updateMany({
  287 |       where: { ownerId: user.id },
  288 |       data: { status: 'PAPER_TRADING' },
  289 |     });
  290 |   });
  291 | 
  292 |   // ──────────────────────────────────────────────────────────────────────────
  293 |   // P0 — Gate 6: CYCLE EXECUTION
  294 |   // ──────────────────────────────────────────────────────────────────────────
  295 |   test('P0-6: CYCLE EXECUTION — proposals, trades, reasoning events, exact bucket decrement, idempotency on double-submit', async ({
  296 |     request,
  297 |     context,
  298 |     baseURL,
  299 |   }) => {
  300 |     const { accessToken, user } = await loginUserA(context, baseURL!);
  301 |     const agentId = entities.agentA.id;
  302 | 
  303 |     // Ensure all agents are set to PAPER_TRADING so background crons do not consume tokens
  304 |     await prisma.agent.updateMany({ data: { status: 'PAPER_TRADING' } });
  305 | 
  306 |     // Clean prior trades/proposals for agentId if any from prior tests
  307 |     await prisma.tradeProposal.deleteMany({ where: { agentId } });
  308 |     await prisma.trade.deleteMany({ where: { agentId } });
  309 |     await prisma.reasoningEvent.deleteMany({ where: { agentId } });
  310 | 
  311 |     // Invalidate reasoning cache by updating market volume (>25% move) and refresh book cache
  312 |     await prisma.market.update({
  313 |       where: { id: entities.market.id },
  314 |       data: { volumeUsd: 8000000 },
  315 |     });
  316 |     await seedBookCache(redis);
  317 | 
  318 |     // Reset Redis token key to clean baseline
  319 |     await redis.set(tokenKey, '0');
  320 |     const beforeSpent = Number((await redis.get(tokenKey)) || 0);
  321 | 
  322 |     const idempotencyKey = `e2e-cycle-${Date.now()}`;
  323 | 
  324 |     // Trigger cycle
  325 |     const cycleRes1 = await request.post(`/agents/${agentId}/simulate`, {
  326 |       headers: {
  327 |         Authorization: `Bearer ${accessToken}`,
  328 |         'Idempotency-Key': idempotencyKey,
  329 |       },
  330 |     });
  331 |     expect([200, 201]).toContain(cycleRes1.status());
  332 | 
  333 |     // Assert: proposals, trades, and reasoning events written
  334 |     const proposals = await prisma.tradeProposal.findMany({ where: { agentId } });
  335 |     const trades = await prisma.trade.findMany({ where: { agentId } });
  336 |     const reasoningEvents = await prisma.reasoningEvent.findMany({ where: { agentId } });
  337 | 
  338 |     expect(proposals.length).toBeGreaterThanOrEqual(1);
  339 |     expect(trades.length).toBeGreaterThanOrEqual(1);
  340 |     expect(reasoningEvents.length).toBeGreaterThanOrEqual(1);
  341 | 
  342 |     // Assert: Redis token-bucket key decrements by EXACTLY one cycle's cost (50 tokens)
  343 |     const afterSpent = Number((await redis.get(tokenKey)) || 0);
  344 |     expect(afterSpent - beforeSpent).toBe(50);
  345 | 
  346 |     // Double-submit the same cycle request with same Idempotency-Key
  347 |     const cycleRes2 = await request.post(`/agents/${agentId}/simulate`, {
```
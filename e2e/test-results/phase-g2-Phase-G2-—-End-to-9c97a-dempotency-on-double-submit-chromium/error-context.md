# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: phase-g2.spec.ts >> Phase G2 — End-to-End Frontend & API Integration >> P0-6: CYCLE EXECUTION — proposals, trades, reasoning events, exact bucket decrement, idempotency on double-submit
- Location: specs\phase-g2.spec.ts:288:3

# Error details

```
Error: expect(received).toBeGreaterThanOrEqual(expected)

Expected: >= 1
Received:    0
```

# Test source

```ts
  217 | 
  218 |     // 3. Survives a full page reload
  219 |     await page.reload();
  220 |     await expect(page.locator('#user-wallet-address')).toContainText(validChecksumAddr, {
  221 |       timeout: 5000,
  222 |     });
  223 | 
  224 |     // 4. Assert address persists in database
  225 |     const dbWallet = await prisma.wallet.findFirst({
  226 |       where: { userId: user.id },
  227 |     });
  228 |     expect(dbWallet?.address).toBe(validChecksumAddr);
  229 |   });
  230 | 
  231 |   // ──────────────────────────────────────────────────────────────────────────
  232 |   // P0 — Gate 5: AGENT CREATION
  233 |   // ──────────────────────────────────────────────────────────────────────────
  234 |   test('P0-5: AGENT CREATION — 201 response, agent in list, userId matches caller', async ({
  235 |     page,
  236 |     context,
  237 |     baseURL,
  238 |   }) => {
  239 |     const { user } = await loginUserA(context, baseURL!);
  240 | 
  241 |     await page.goto('/agents/create');
  242 | 
  243 |     const agentName = `Delta Sentinel E2E ${Date.now()}`;
  244 | 
  245 |     // Fill Step 0 (Describe)
  246 |     await page.locator('textarea').fill('Trade crypto prediction markets. Only enter when estimated probability differs from the market by at least 15%. Never risk more than $50 per market. Stop trading if I lose 20%...');
  247 |     await page.locator('button:has-text("Generate Configuration")').click();
  248 | 
  249 |     // Step 1 (Strategy) -> fill name and proceed
  250 |     await page.locator('input[placeholder="e.g. AlphaHunter"]').waitFor({ state: 'visible', timeout: 10000 });
  251 |     await page.locator('input[placeholder="e.g. AlphaHunter"]').fill(agentName);
  252 |     await page.locator('button:has-text("Risk Configuration")').click();
  253 | 
  254 |     // Step 2 (Risk) -> click Run Simulation
  255 |     await page.locator('button:has-text("Run Simulation")').click();
  256 | 
  257 |     // Step 3 (Simulation) -> click Review & Create
  258 |     await page.locator('button:has-text("Review & Create")').click();
  259 | 
  260 |     // Step 4 (Review) -> click Create Agent
  261 |     const createPromise = page.waitForResponse(
  262 |       (resp) => resp.url().endsWith('/agents') && resp.request().method() === 'POST',
  263 |     );
  264 |     await page.locator('button:has-text("Create Agent")').click();
  265 | 
  266 |     const createResp = await createPromise;
  267 |     expect(createResp.status()).toBe(201);
  268 |     const createdAgent = await createResp.json();
  269 | 
  270 |     // Assert: agent.userId (ownerId) matches caller
  271 |     expect(createdAgent.ownerId).toBe(user.id);
  272 | 
  273 |     // Assert: redirected to /agents and agent appears in list
  274 |     await expect(page).toHaveURL(/.*agents.*/);
  275 |     await expect(page.locator(`text=${agentName}`)).toBeVisible({ timeout: 10000 });
  276 | 
  277 |     // Cross-check DB
  278 |     const dbAgent = await prisma.agent.findUnique({
  279 |       where: { id: createdAgent.id },
  280 |     });
  281 |     expect(dbAgent).toBeTruthy();
  282 |     expect(dbAgent?.ownerId).toBe(user.id);
  283 |   });
  284 | 
  285 |   // ──────────────────────────────────────────────────────────────────────────
  286 |   // P0 — Gate 6: CYCLE EXECUTION
  287 |   // ──────────────────────────────────────────────────────────────────────────
  288 |   test('P0-6: CYCLE EXECUTION — proposals, trades, reasoning events, exact bucket decrement, idempotency on double-submit', async ({
  289 |     request,
  290 |     context,
  291 |     baseURL,
  292 |   }) => {
  293 |     const { accessToken, user } = await loginUserA(context, baseURL!);
  294 |     const agentId = entities.agentA.id;
  295 | 
  296 |     // Reset Redis token key to clean baseline
  297 |     await redis.set(tokenKey, '0');
  298 |     const beforeSpent = Number((await redis.get(tokenKey)) || 0);
  299 | 
  300 |     const idempotencyKey = `e2e-cycle-${Date.now()}`;
  301 | 
  302 |     // Trigger cycle
  303 |     const cycleRes1 = await request.post(`/agents/${agentId}/simulate`, {
  304 |       headers: {
  305 |         Authorization: `Bearer ${accessToken}`,
  306 |         'Idempotency-Key': idempotencyKey,
  307 |       },
  308 |     });
  309 |     expect([200, 201]).toContain(cycleRes1.status());
  310 | 
  311 |     // Assert: proposals, trades, and reasoning events written
  312 |     const proposals = await prisma.tradeProposal.findMany({ where: { agentId } });
  313 |     const trades = await prisma.trade.findMany({ where: { agentId } });
  314 |     const reasoningEvents = await prisma.reasoningEvent.findMany({ where: { agentId } });
  315 | 
  316 |     expect(proposals.length).toBeGreaterThanOrEqual(1);
> 317 |     expect(trades.length).toBeGreaterThanOrEqual(1);
      |                           ^ Error: expect(received).toBeGreaterThanOrEqual(expected)
  318 |     expect(reasoningEvents.length).toBeGreaterThanOrEqual(1);
  319 | 
  320 |     // Assert: Redis token-bucket key decrements by EXACTLY one cycle's cost (50 tokens)
  321 |     const afterSpent = Number((await redis.get(tokenKey)) || 0);
  322 |     expect(afterSpent - beforeSpent).toBe(50);
  323 | 
  324 |     // Double-submit the same cycle request with same Idempotency-Key
  325 |     const cycleRes2 = await request.post(`/agents/${agentId}/simulate`, {
  326 |       headers: {
  327 |         Authorization: `Bearer ${accessToken}`,
  328 |         'Idempotency-Key': idempotencyKey,
  329 |       },
  330 |     });
  331 |     expect([200, 201]).toContain(cycleRes2.status());
  332 | 
  333 |     // Assert: no duplicate trades and no second bucket decrement
  334 |     const tradesAfterDoubleSubmit = await prisma.trade.findMany({ where: { agentId } });
  335 |     expect(tradesAfterDoubleSubmit.length).toBe(trades.length);
  336 | 
  337 |     const afterDoubleSubmitSpent = Number((await redis.get(tokenKey)) || 0);
  338 |     expect(afterDoubleSubmitSpent).toBe(afterSpent);
  339 |   });
  340 | 
  341 |   // ──────────────────────────────────────────────────────────────────────────
  342 |   // P0 — Gate 7: PORTFOLIO VIEW
  343 |   // ──────────────────────────────────────────────────────────────────────────
  344 |   test('P0-7: PORTFOLIO VIEW — positions & PnL render from real DB rows, cross-checked with query', async ({
  345 |     page,
  346 |     context,
  347 |     baseURL,
  348 |   }) => {
  349 |     await loginUserA(context, baseURL!);
  350 | 
  351 |     // Query DB directly for open position
  352 |     const position = await prisma.position.findFirst({
  353 |       where: { agentId: entities.agentA.id },
  354 |       include: { agent: true, market: true },
  355 |     });
  356 |     expect(position).toBeTruthy();
  357 | 
  358 |     await page.goto('/portfolio');
  359 | 
  360 |     // Assert open positions table is visible
  361 |     await expect(page.locator('h1:has-text("Portfolio & Trading Ledger")')).toBeVisible({
  362 |       timeout: 10000,
  363 |     });
  364 | 
  365 |     // Cross-check: title of contract rendered on the page
  366 |     const marketTitle = position!.market ? (position as any).market.title : 'Prediction Contract';
  367 |     await expect(page.locator(`text=${marketTitle}`).first()).toBeVisible({ timeout: 10000 });
  368 | 
  369 |     // Cross-check agent name rendered
  370 |     await expect(page.locator(`text=${entities.agentA.name}`).first()).toBeVisible();
  371 |   });
  372 | 
  373 |   // ──────────────────────────────────────────────────────────────────────────
  374 |   // P0 — Gate 8: TENANT ISOLATION
  375 |   // ──────────────────────────────────────────────────────────────────────────
  376 |   test('P0-8: TENANT ISOLATION — User B requesting User A agent or portfolio returns 403 or 404', async ({
  377 |     request,
  378 |     context,
  379 |     baseURL,
  380 |   }) => {
  381 |     const { accessToken: tokenB } = await loginUserB(context, baseURL!);
  382 |     const userAId = entities.userA.id;
  383 |     const agentAId = entities.agentA.id;
  384 | 
  385 |     // User B requests User A's private agent ID
  386 |     const agentRes = await request.get(`/agents/${agentAId}`, {
  387 |       headers: { Authorization: `Bearer ${tokenB}` },
  388 |     });
  389 |     expect([403, 404]).toContain(agentRes.status());
  390 | 
  391 |     // User B requests User A's portfolio positions
  392 |     const posRes = await request.get(`/portfolio/positions?userId=${userAId}`, {
  393 |       headers: { Authorization: `Bearer ${tokenB}` },
  394 |     });
  395 |     expect([403, 404]).toContain(posRes.status());
  396 | 
  397 |     // User B requests User A's portfolio trades
  398 |     const tradesRes = await request.get(`/portfolio/trades?userId=${userAId}`, {
  399 |       headers: { Authorization: `Bearer ${tokenB}` },
  400 |     });
  401 |     expect([403, 404]).toContain(tradesRes.status());
  402 |   });
  403 | 
  404 |   // ──────────────────────────────────────────────────────────────────────────
  405 |   // P1 — Item 9: RATE LIMIT SURFACE
  406 |   // ──────────────────────────────────────────────────────────────────────────
  407 |   test('P1-9: RATE LIMIT SURFACE — bucket exhaustion yields 429 and Retry-After header', async ({
  408 |     request,
  409 |     context,
  410 |     baseURL,
  411 |   }) => {
  412 |     const { accessToken } = await loginUserA(context, baseURL!);
  413 |     const agentId = entities.agentA.id;
  414 | 
  415 |     // Exhaust the token bucket in Redis
  416 |     await redis.set(tokenKey, '8000', 'EX', 60);
  417 | 
```
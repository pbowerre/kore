# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: phase-g2.spec.ts >> Phase G2 — End-to-End Frontend & API Integration >> P0-3: LOGOUT — cookie cleared, subsequent refresh returns 401, protected route bounces to login
- Location: specs\phase-g2.spec.ts:146:3

# Error details

```
TimeoutError: locator.waitFor: Timeout 10000ms exceeded.
Call log:
  - waiting for locator('button:has-text("Sign Out"), button:has-text("Log Out")').first() to be visible

```

# Test source

```ts
  60  |       (resp) => resp.url().includes('/auth/signup') || resp.url().includes('/auth/register'),
  61  |     );
  62  | 
  63  |     await page.locator('input[placeholder="Alex Morgan"]').fill(signupData.name);
  64  |     await page.locator('input[type="email"]').fill(signupData.email);
  65  |     await page.locator('input[type="password"]').fill(signupData.password);
  66  | 
  67  |     // Submit registration
  68  |     await page.locator('button[type="submit"]').click();
  69  | 
  70  |     const response = await responsePromise;
  71  |     expect(response.status()).toBe(201);
  72  | 
  73  |     // Assert Set-Cookie header directly
  74  |     const setCookie = (await response.allHeaders())['set-cookie'] || (await response.headerValue('set-cookie')) || '';
  75  |     expect(setCookie).toBeTruthy();
  76  |     expect(setCookie).toContain('HttpOnly');
  77  |     expect(setCookie).toMatch(/SameSite=Strict/i);
  78  |     expect(setCookie).toContain('Path=/auth');
  79  |     expect(setCookie).not.toContain('Path=/;');
  80  | 
  81  |     // Assert user row exists in the database
  82  |     const userRow = await prisma.user.findUnique({
  83  |       where: { email: signupData.email },
  84  |     });
  85  |     expect(userRow).toBeTruthy();
  86  |     expect(userRow?.name).toBe(signupData.name);
  87  | 
  88  |     // Assert redirect to authenticated surface (/dashboard)
  89  |     await expect(page).toHaveURL(/.*dashboard.*/, { timeout: 10000 });
  90  |   });
  91  | 
  92  |   // ──────────────────────────────────────────────────────────────────────────
  93  |   // P0 — Gate 2: REFRESH ROTATION + REPLAY DETECTION
  94  |   // ──────────────────────────────────────────────────────────────────────────
  95  |   test('P0-2: REFRESH ROTATION + REPLAY DETECTION — 200 on refresh, 401 on replay of original token', async ({
  96  |     request,
  97  |     baseURL,
  98  |   }) => {
  99  |     // 1. Authenticate User A to get initial token pair
  100 |     const loginRes = await request.post('/auth/login', {
  101 |       data: {
  102 |         email: USER_A_CREDENTIALS.email,
  103 |         password: USER_A_CREDENTIALS.password,
  104 |       },
  105 |     });
  106 |     expect(loginRes.status()).toBe(200);
  107 |     const initialCookie = loginRes.headers()['set-cookie'] || '';
  108 |     expect(initialCookie).toContain('refreshToken=');
  109 | 
  110 |     // Extract raw cookie string for subsequent requests
  111 |     const cookiePart = initialCookie.split(';')[0]; // e.g. refreshToken=abc...
  112 | 
  113 |     // 2. Call /auth/refresh with the original cookie
  114 |     const refreshRes1 = await request.post('/auth/refresh', {
  115 |       headers: {
  116 |         Cookie: cookiePart,
  117 |       },
  118 |     });
  119 |     expect(refreshRes1.status()).toBe(200);
  120 |     const data1 = await refreshRes1.json();
  121 |     expect(data1.accessToken).toBeTruthy();
  122 | 
  123 |     const successorCookie = refreshRes1.headers()['set-cookie'] || '';
  124 |     expect(successorCookie).toContain('refreshToken=');
  125 | 
  126 |     // 3. Mark the original consumed token as outside the grace window in the database
  127 |     await prisma.refreshToken.updateMany({
  128 |       where: { userId: entities.userA.id, consumed: true },
  129 |       data: { consumedAt: new Date(Date.now() - 15000) },
  130 |     });
  131 | 
  132 |     // 4. Replay the ORIGINAL refresh cookie
  133 |     const replayRes = await request.post('/auth/refresh', {
  134 |       headers: {
  135 |         Cookie: cookiePart,
  136 |       },
  137 |     });
  138 | 
  139 |     // Assert: 401 Unauthorized — replay detection triggers!
  140 |     expect(replayRes.status()).toBe(401);
  141 |   });
  142 | 
  143 |   // ──────────────────────────────────────────────────────────────────────────
  144 |   // P0 — Gate 3: LOGOUT
  145 |   // ──────────────────────────────────────────────────────────────────────────
  146 |   test('P0-3: LOGOUT — cookie cleared, subsequent refresh returns 401, protected route bounces to login', async ({
  147 |     page,
  148 |     request,
  149 |     context,
  150 |     baseURL,
  151 |   }) => {
  152 |     // Authenticate User A
  153 |     await loginUserA(context, baseURL!);
  154 | 
  155 |     await page.goto('/dashboard');
  156 |     await expect(page).toHaveURL(/.*dashboard.*/);
  157 | 
  158 |     // Click logout in sidebar
  159 |     const logoutBtn = page.locator('button:has-text("Sign Out"), button:has-text("Log Out")').first();
> 160 |     await logoutBtn.waitFor({ state: 'visible', timeout: 10000 });
      |                     ^ TimeoutError: locator.waitFor: Timeout 10000ms exceeded.
  161 |     await logoutBtn.click();
  162 | 
  163 |     // Assert: redirected to /sign-in or /login
  164 |     await expect(page).toHaveURL(/.*(sign-in|login).*/, { timeout: 10000 });
  165 | 
  166 |     // Assert: subsequent /auth/refresh returns 401
  167 |     const postLogoutRefresh = await page.request.post('/auth/refresh');
  168 |     expect(postLogoutRefresh.status()).toBe(401);
  169 | 
  170 |     // Assert: protected route bounces to sign-in
  171 |     await page.goto('/portfolio');
  172 |     await expect(page).toHaveURL(/.*(sign-in|login).*/, { timeout: 10000 });
  173 |   });
  174 | 
  175 |   // ──────────────────────────────────────────────────────────────────────────
  176 |   // P0 — Gate 4: WALLET MIRROR
  177 |   // ──────────────────────────────────────────────────────────────────────────
  178 |   test('P0-4: WALLET MIRROR — persists address, survives reload, renders on profile, rejects malformed with 400', async ({
  179 |     page,
  180 |     context,
  181 |     baseURL,
  182 |     request,
  183 |   }) => {
  184 |     const { accessToken, user } = await loginUserA(context, baseURL!);
  185 | 
  186 |     // 1. Server-side validation: Assert malformed address is rejected with 400
  187 |     const malformedRes = await request.patch(`/users/${user.id}/wallet`, {
  188 |       headers: {
  189 |         Authorization: `Bearer ${accessToken}`,
  190 |       },
  191 |       data: { address: '0xinvalid123' },
  192 |     });
  193 |     expect(malformedRes.status()).toBe(400);
  194 | 
  195 |     // Bad checksum casing is also rejected with 400
  196 |     const badChecksumRes = await request.patch(`/users/${user.id}/wallet`, {
  197 |       headers: {
  198 |         Authorization: `Bearer ${accessToken}`,
  199 |       },
  200 |       data: { address: '0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed' },
  201 |     });
  202 |     expect(badChecksumRes.status()).toBe(400);
  203 | 
  204 |     // 2. Connect a valid checksummed wallet address through the UI
  205 |     const validChecksumAddr = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
  206 |     await page.goto('/profile');
  207 | 
  208 |     // Toggle connect wallet form
  209 |     await page.locator('#btn-toggle-connect-wallet').click();
  210 |     await page.locator('#input-wallet-address').fill(validChecksumAddr);
  211 |     await page.locator('#btn-submit-wallet').click();
  212 | 
  213 |     // Assert renders on profile
  214 |     await expect(page.locator('#user-wallet-address')).toContainText(validChecksumAddr, {
  215 |       timeout: 5000,
  216 |     });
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
```
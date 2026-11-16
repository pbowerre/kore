# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: phase-g2.spec.ts >> Phase G2 — End-to-End Frontend & API Integration >> P0-3: LOGOUT — cookie cleared, subsequent refresh returns 401, protected route bounces to login
- Location: specs\phase-g2.spec.ts:146:3

# Error details

```
Test timeout of 30000ms exceeded.
```

```
Error: locator.click: Test timeout of 30000ms exceeded.
Call log:
  - waiting for locator('button:has-text("Sign Out"), button:has-text("Log Out")').first()

```

# Test source

```ts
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
  159 |     const logoutBtn = page.locator('button:has-text("Sign Out"), button:has-text("Log Out"), a:has-text("Sign Out")').first();
  160 |     if (await logoutBtn.isVisible()) {
  161 |       await logoutBtn.click();
  162 |     } else {
  163 |       // Navigate to profile and log out
  164 |       await page.goto('/profile');
> 165 |       await page.locator('button:has-text("Sign Out"), button:has-text("Log Out")').first().click();
      |                                                                                             ^ Error: locator.click: Test timeout of 30000ms exceeded.
  166 |     }
  167 | 
  168 |     // Assert: redirected to /sign-in or /login
  169 |     await expect(page).toHaveURL(/.*(sign-in|login).*/, { timeout: 10000 });
  170 | 
  171 |     // Assert: subsequent /auth/refresh returns 401
  172 |     const postLogoutRefresh = await page.request.post('/auth/refresh');
  173 |     expect(postLogoutRefresh.status()).toBe(401);
  174 | 
  175 |     // Assert: protected route bounces to sign-in
  176 |     await page.goto('/portfolio');
  177 |     await expect(page).toHaveURL(/.*(sign-in|login).*/, { timeout: 10000 });
  178 |   });
  179 | 
  180 |   // ──────────────────────────────────────────────────────────────────────────
  181 |   // P0 — Gate 4: WALLET MIRROR
  182 |   // ──────────────────────────────────────────────────────────────────────────
  183 |   test('P0-4: WALLET MIRROR — persists address, survives reload, renders on profile, rejects malformed with 400', async ({
  184 |     page,
  185 |     context,
  186 |     baseURL,
  187 |     request,
  188 |   }) => {
  189 |     const { accessToken, user } = await loginUserA(context, baseURL!);
  190 | 
  191 |     // 1. Server-side validation: Assert malformed address is rejected with 400
  192 |     const malformedRes = await request.patch(`/users/${user.id}/wallet`, {
  193 |       headers: {
  194 |         Authorization: `Bearer ${accessToken}`,
  195 |       },
  196 |       data: { address: '0xinvalid123' },
  197 |     });
  198 |     expect(malformedRes.status()).toBe(400);
  199 | 
  200 |     // Bad checksum casing is also rejected with 400
  201 |     const badChecksumRes = await request.patch(`/users/${user.id}/wallet`, {
  202 |       headers: {
  203 |         Authorization: `Bearer ${accessToken}`,
  204 |       },
  205 |       data: { address: '0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed' },
  206 |     });
  207 |     expect(badChecksumRes.status()).toBe(400);
  208 | 
  209 |     // 2. Connect a valid checksummed wallet address through the UI
  210 |     const validChecksumAddr = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
  211 |     await page.goto('/profile');
  212 | 
  213 |     // Toggle connect wallet form
  214 |     await page.locator('#btn-toggle-connect-wallet').click();
  215 |     await page.locator('#input-wallet-address').fill(validChecksumAddr);
  216 |     await page.locator('#btn-submit-wallet').click();
  217 | 
  218 |     // Assert renders on profile
  219 |     await expect(page.locator('#user-wallet-address')).toContainText(validChecksumAddr, {
  220 |       timeout: 5000,
  221 |     });
  222 | 
  223 |     // 3. Survives a full page reload
  224 |     await page.reload();
  225 |     await expect(page.locator('#user-wallet-address')).toContainText(validChecksumAddr, {
  226 |       timeout: 5000,
  227 |     });
  228 | 
  229 |     // 4. Assert address persists in database
  230 |     const dbWallet = await prisma.wallet.findFirst({
  231 |       where: { userId: user.id },
  232 |     });
  233 |     expect(dbWallet?.address).toBe(validChecksumAddr);
  234 |   });
  235 | 
  236 |   // ──────────────────────────────────────────────────────────────────────────
  237 |   // P0 — Gate 5: AGENT CREATION
  238 |   // ──────────────────────────────────────────────────────────────────────────
  239 |   test('P0-5: AGENT CREATION — 201 response, agent in list, userId matches caller', async ({
  240 |     page,
  241 |     context,
  242 |     baseURL,
  243 |   }) => {
  244 |     const { user } = await loginUserA(context, baseURL!);
  245 | 
  246 |     await page.goto('/agents/new');
  247 | 
  248 |     const agentName = `Delta Sentinel E2E ${Date.now()}`;
  249 | 
  250 |     // Fill Step 0 (Describe)
  251 |     await page.locator('input[placeholder*="Momentum"]').fill(agentName);
  252 |     await page.locator('textarea').fill('Algorithmic edge detection agent for prediction markets.');
  253 |     await page.locator('button:has-text("Next: Strategy")').click();
  254 | 
  255 |     // Step 1 (Strategy) -> click Next
  256 |     await page.locator('button:has-text("Next: Risk Rules")').click();
  257 | 
  258 |     // Step 2 (Risk) -> click Next
  259 |     await page.locator('button:has-text("Next: Simulation")').click();
  260 | 
  261 |     // Step 3 (Simulation) -> click Next
  262 |     await page.locator('button:has-text("Next: Review")').click();
  263 | 
  264 |     // Step 4 (Review) -> click Create Agent
  265 |     const createPromise = page.waitForResponse(
```
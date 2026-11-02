# KoreMarkets — Baseline Audit Report (Phase 0)

**Date:** 2026-11-02  
**Status:** Baseline Completed  
**Scope:** Full codebase audit covering `backend` (NestJS, Prisma, MongoDB), `frontend` (React, TypeScript, Vite), and configuration invariants.

---

## 1. Build and Test Suite Baseline Status

| Component | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| **Backend Build** | `npm run build` | **PASS** | `nest build` completed with exit code 0 (`dist/` generated cleanly). |
| **Backend Test Suite** | `npm test` | **PASS** | 1 test suite, 1 test passed (`src/app.controller.spec.ts`). |
| **Frontend Build** | `npm run build` | **PASS** | `tsc -b && vite build` completed with exit code 0 in 3.26s. |

---

## 2. Occurrences of `Math.random()` Influencing Balance, Position, Price, or PnL

The following locations use `Math.random()` to simulate, fabricate, or manipulate financial metrics, orderbook probabilities, risk limits, or transactions:

| File Path | Line Number | Code Snippet | Impact & Destination |
| :--- | :--- | :--- | :--- |
| [`backend/src/agent-engine/agent-engine.service.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.service.ts#L311) | Line 311 | `const varPct = 3.2 + Math.random() * 1.5;` | **Risk Limit Fabrication**: Synthesizes portfolio Value-at-Risk percentage (3.2% - 4.7%) in `Sentinel Risk Guardian`, written to `ReasoningEvent.metadata.valueAtRiskPercent`. |
| [`backend/src/agent-engine/agent-engine.service.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.service.ts#L339) | Line 339 | `const noise = (Math.random() * 0.32) - 0.16;` | **Price & Edge Fabrication**: Generates random statistical deviation (-16% to +16%) added to market price to derive `modelProbability`. This directly determines `edge`, trade direction (`BUY_YES` vs `BUY_NO`), and triggers or bypasses execution. |
| [`backend/src/agent-engine/agent-engine.service.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.service.ts#L362) | Line 362 | `const confidence = 75 + Math.random() * 18;` | **Confidence Fabrication**: Simulates 75% to 93% confidence, persisted to `TradeProposal.confidence`. |
| [`backend/src/agent-engine/agent-engine.service.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.service.ts#L423) | Line 423 | `const simulatedGain = (allocatedSize * 0.12) + (Math.random() * 15.0);` | **Direct PnL & Balance Manipulation**: Generates +$12 to +$27 fake profit per trade. Mutates: <br>• `Trade.pnl` (L434)<br>• `Position.unrealizedPnL` (L451, L468)<br>• `Agent.totalProfit` (L482)<br>• `User.testBalance` (L494). |
| [`backend/src/auth/auth.service.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/auth/auth.service.ts#L197) | Line 197 | `txHash: txHash \|\| \`0x\${Math.random().toString(16).substring(2, 42)}\`` | **Pseudo-Transaction Hash**: Fabricates mock on-chain transaction hash for user deposits when none is supplied. |
| [`frontend/src/pages/Checkout.tsx`](file:///c:/Users/HP/Desktop/koremarkets/frontend/src/pages/Checkout.tsx#L52) | Line 52 | `'0x' + Array.from({ length: 40 }, () => Math.floor(Math.random() * 16).toString(16)).join('')` | **Mock Hash Generation**: Generates simulated crypto payment transaction hash on client checkout. |
| [`backend/src/agent-engine/agent-engine.service.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.service.ts#L74) | Line 74 | `const delay = baseDelayMs * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 50);` | Jitter calculation for MongoDB write-conflict retry (non-monetary). |

---

## 3. Password Storage, Reading, Writing, and Comparison

### 3.1 Storage Format
* **Model Schema:** [`backend/prisma/schema.prisma`](file:///c:/Users/HP/Desktop/koremarkets/backend/prisma/schema.prisma#L14) Line 14:
  ```prisma
  model User {
    id        String   @id @default(auto()) @map("_id") @db.ObjectId
    email     String   @unique
    name      String
    password  String?  // Stored as unhashed plaintext
    ...
  }
  ```
* **Current Storage Format:** **Raw unhashed plaintext string.**
  * No cryptographic hash (Argon2id, bcrypt, PBKDF2).
  * No cryptographic salt.
  * No algorithm tag (`passwordAlgo`).
  * No password strength/length validation (passwords of 1 character or empty strings are accepted).

### 3.2 Where Password is Written
1. [`backend/src/auth/auth.service.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/auth/auth.service.ts#L23) Line 23 (`signup`):
   ```typescript
   password: password || '',
   ```
   Stored in MongoDB without hashing.
2. [`backend/src/auth/auth.service.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/auth/auth.service.ts#L90) Line 90 (`login` auto-registration):
   ```typescript
   password: password || '',
   ```
   If user does not exist on login, account is auto-created with raw plaintext password.

### 3.3 Where Password is Read and Compared
1. [`backend/src/auth/auth.service.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/auth/auth.service.ts#L106) Line 106 (`login` verification):
   ```typescript
   else if (user.password && password && user.password !== password) {
     throw new UnauthorizedException('Invalid email or password.');
   }
   ```
   Compared using bare JavaScript strict inequality `!==`.

### 3.4 Ingestion and Client-Side Storage
1. [`backend/src/auth/auth.controller.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/auth/auth.controller.ts#L11) Line 11 & Line 19: Handlers accept cleartext password directly from request body.
2. [`frontend/src/context/AuthContext.tsx`](file:///c:/Users/HP/Desktop/koremarkets/frontend/src/context/AuthContext.tsx#L334) Lines 334 & 370: Complete user object is serialized to unencrypted browser `localStorage` (`localStorage.setItem('koreai_user', JSON.stringify(userData))`).

---

## 4. Comprehensive Endpoint Inventory

| # | HTTP Method & Route | Controller Handler | Authentication | Input Validation | Rate Limiting | Notes / Risk |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | `GET /` | `AppController.getHello` (`app.controller.ts:8`) | ❌ None | ❌ None | ❌ None | Public root check |
| **2** | `POST /waitlist` | `WaitlistController.join` (`waitlist.controller.ts:12`) | ❌ None | ❌ None (inline TS type) | ❌ None | Public signup |
| **3** | `GET /waitlist/count` | `WaitlistController.count` (`waitlist.controller.ts:21`) | ❌ None | ❌ None | ❌ None | Public counter |
| **4** | `GET /waitlist/admin` | `WaitlistController.admin` (`waitlist.controller.ts:27`) | ⚠️ `?secret=` query token | ❌ None | ❌ None | Hardcoded secret `koreai-admin-secret-2026` |
| **5** | `GET /markets` | `MarketsController.findAll` (`markets.controller.ts:8`) | ❌ None | ❌ None | ❌ None | Triggers sync if empty |
| **6** | `POST /markets/seed` | `MarketsController.seed` (`markets.controller.ts:13`) | ❌ None | ❌ None | ❌ None | Publicly triggers Polymarket ingestion |
| **7** | `GET /markets/:id` | `MarketsController.findOne` (`markets.controller.ts:18`) | ❌ None | ❌ None (no ObjectId check) | ❌ None | Public market detail |
| **8** | `POST /auth/signup` | `AuthController.signup` (`auth.controller.ts:8`) | ❌ None | ❌ None (inline TS type) | ❌ None | Accepts arbitrary cleartext |
| **9** | `POST /auth/login` | `AuthController.login` (`auth.controller.ts:16`) | ❌ None | ❌ None (inline TS type) | ❌ None | Auto-registers if missing |
| **10** | `PATCH /users/:id/mode` | `AuthController.updateMode` (`auth.controller.ts:24`) | ❌ None | ❌ None (inline TS type) | ❌ None | **IDOR**: Caller can flip mode of any user |
| **11** | `PATCH /users/:id/plan` | `AuthController.upgradePlan` (`auth.controller.ts:32`) | ❌ None | ⚠️ String array check in service | ❌ None | **Privilege Escalation**: Free upgrade to PREMIUM_PLUS |
| **12** | `POST /users/:id/deposit` | `AuthController.deposit` (`auth.controller.ts:40`) | ❌ None | ⚠️ `amount > 0` check in service | ❌ None | **Financial Exploit**: Arbitrary balance credits |
| **13** | `GET /admin/users` | `AuthController.getAllUsers` (`auth.controller.ts:48`) | ⚠️ `?secret=` query token | ❌ None | ❌ None | Hardcoded secret; dumps all users |
| **14** | `GET /admin/users/:id` | `AuthController.getUserDetails` (`auth.controller.ts:53`) | ⚠️ `?secret=` query token | ❌ None | ❌ None | Hardcoded secret; dumps user & trades |
| **15** | `PATCH /admin/users/:id` | `AuthController.updateUser` (`auth.controller.ts:58`) | ⚠️ `?secret=` query token | ❌ None | ❌ None | Hardcoded secret; mutates balances |
| **16** | `POST /agents` | `AgentsController.create` (`agents.controller.ts:9`) | ❌ None | ❌ None (`body: any`, DTO unused) | ❌ None | Can create agent for any `ownerId` |
| **17** | `GET /agents` | `AgentsController.findAll` (`agents.controller.ts:15`) | ❌ None | ❌ None | ❌ None | Public agent list |
| **18** | `GET /agents/feed/global` | `AgentsController.getGlobalReasoningFeed` (`agents.controller.ts:20`) | ❌ None | ❌ None | ❌ None | Public live reasoning stream |
| **19** | `GET /agents/:id` | `AgentsController.findOne` (`agents.controller.ts:25`) | ❌ None | ❌ None | ❌ None | Public agent detail |
| **20** | `GET /agents/:id/reasoning`| `AgentsController.getReasoningFeed` (`agents.controller.ts:30`) | ❌ None | ❌ None | ❌ None | Public reasoning history |
| **21** | `POST /agents/:id/resume`| `AgentsController.resume` (`agents.controller.ts:35`) | ❌ None | ❌ None | ❌ None | Anyone can activate any agent |
| **22** | `POST /agents/:id/pause` | `AgentsController.pause` (`agents.controller.ts:40`) | ❌ None | ❌ None | ❌ None | Anyone can pause any agent |
| **23** | `POST /agents/:id/stop` | `AgentsController.stop` (`agents.controller.ts:45`) | ❌ None | ❌ None | ❌ None | Anyone can stop any agent |
| **24** | `POST /agents/:id/simulate` | `AgentEngineController.simulate` (`agent-engine.controller.ts:8`) | ❌ None | ❌ None | ❌ None | Anyone can trigger trade execution |
| **25** | `POST /agents/:id/deploy` | `AgentEngineController.deploy` (`agent-engine.controller.ts:14`) | ❌ None | ❌ None | ❌ None | Anyone can deploy agent in `LIVE` mode |
| **26** | `POST /agents/run-cycle` | `AgentEngineController.runAllCycles` (`agent-engine.controller.ts:22`) | ❌ None | ❌ None | ❌ None | Anyone can trigger global trade cycle |
| **27** | `GET /system/summary` | `AgentEngineController.getSystemSummary` (`agent-engine.controller.ts:28`) | ❌ None | ❌ None | ❌ None | Public stats |
| **28** | `GET /portfolio/positions` | `AgentEngineController.getPositions` (`agent-engine.controller.ts:33`) | ❌ None | ❌ None | ❌ None | **Data Leak**: `userId` query param ignored; returns ALL positions system-wide |
| **29** | `GET /portfolio/trades` | `AgentEngineController.getTrades` (`agent-engine.controller.ts:38`) | ❌ None | ❌ None | ❌ None | **Data Leak**: `userId` query param ignored; returns ALL trades system-wide |

---

## 5. LLM Call Sites and Validation Inventory

| Call Site | File & Line | Target Provider & Model | Input Context | Output Validation | Circuit Breaker & Retry |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Site 1** | [`agent-engine.service.ts:665`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.service.ts#L665) | **Groq API**<br>`qwen/qwen3.8-27b` | Agent name, specialty, contract title, yesPrice, action, synthetic edge | ❌ **None**. Raw text from `data.choices?.[0]?.message?.content` written directly to `TradeProposal.reasoning` & `ReasoningEvent.message`. | Timeout only (6000ms). No exponential backoff retry. No circuit breaker. |
| **Site 2** | [`agent-engine.service.ts:698`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.service.ts#L698) | **Google Generative Language API**<br>`gemini-3.8-flash` | Same text prompt | ❌ **None**. Raw text from `data.candidates?.[0]?.content?.parts?.[0]?.text` written directly without schema or bounds check. | Timeout only (6000ms). No retry. No circuit breaker. |

---

## 6. Plan-Gate Checks and Numeric Limits

### 6.1 Backend Plan Gates
* **Active Trading Agent Limit on Free Plan:**
  * **Location:** [`backend/src/agent-engine/agent-engine.service.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.service.ts#L575-L589) Lines 575–589.
  * **Check:** If `user.plan === 'FREE'`, counts active trading agents:
    ```typescript
    if (activeCount >= 1 && agent.status !== 'ACTIVE') {
      throw new Error('Free plan includes 1 active trading agent. Upgrade to Premium to deploy up to 3 agents simultaneously.');
    }
    ```
  * **Numeric Limit:** `1` hardcoded on line 586.
* **Allowed Plan Names:**
  * **Location:** [`backend/src/auth/auth.service.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/auth/auth.service.ts#L143) Line 143:
    `['FREE', 'PREMIUM', 'PREMIUM_PLUS']`.

### 6.2 Backend Missing Plan Gates
* **Daily Trade Limit (`tradesToday`):** Never validated before executing trades in `AgentEngineService.runAgentCycle`. It is only incremented at Line 493.
* **Position Size Tier Limit:** Never checked against tier in backend; accepts user-provided sizes up to 250 in `deployAgent`.
* **Agent Creation Limit:** `AgentsController.create` has no plan check; a Free user can create unlimited custom agents.
* **Monetization Limit:** No backend checks exist for monetized agents or fee sharing.

### 6.3 Frontend Hardcoded Plan Configs & Pricing Discrepancies
* **Primary Config:** [`frontend/src/context/AuthContext.tsx`](file:///c:/Users/HP/Desktop/koremarkets/frontend/src/context/AuthContext.tsx#L21-L60) Lines 21–60:
  * `FREE`: `$0`, `maxCustomAgents: 0`, `maxPlatformAgents: 1`, `dailyTradesLimit: 2`, `maxPosition: $100.00`
  * `PREMIUM`: `$10/mo`, `maxCustomAgents: 3`, `maxPlatformAgents: 3`, `dailyTradesLimit: 'UNLIMITED'`, `maxPosition: $250.00`
  * `PREMIUM_PLUS`: `$20/mo`, `maxCustomAgents: 5`, `maxPlatformAgents: 5`, `dailyTradesLimit: 2`, `maxPosition: $1000.00`
  * ⚠️ **Severe Inversion Bug:** `PREMIUM_PLUS` has `dailyTradesLimit: 2` (capped at 2 trades/day), while `PREMIUM` has `dailyTradesLimit: 'UNLIMITED'`.
* **Hardcoded Old Pricing ($10 / $20) Across UI:**
  * `frontend/src/pages/Landing.tsx` (Lines 684, 720)
  * `frontend/src/pages/Dashboard.tsx` (Lines 169, 284, 374, 1007, 1047)
  * `frontend/src/pages/Checkout.tsx` (Lines 144, 161)
  * `frontend/src/pages/Auth.tsx` (Lines 66, 184, 192)
  * `frontend/src/pages/Profile.tsx` (Lines 219, 223)
  * `frontend/src/pages/agents/CreateAgent.tsx` (Lines 67, 76, 83)
  * `frontend/src/pages/AdminDashboard.tsx` (Lines 46, 53)

---

## 7. Direct Contradictions of Section 0 Invariants

| Invariant | Requirement | Current Status | Specific Violation Location |
| :--- | :--- | :--- | :--- |
| **Invariant 1** | *The AI never writes to the ledger.* | ❌ **VIOLATED** | No ledger exists. Trade execution path in `agent-engine.service.ts:445-498` directly mutates positions and user balances with random numbers (`simulatedGain = (allocatedSize * 0.12) + (Math.random() * 15.0)`). |
| **Invariant 2** | *Every proposed trade that is rejected is persisted to audit trail with failing rule identified.* | ❌ **VIOLATED** | When edge is below minimum threshold (`agent-engine.service.ts:345`), a `NO_TRADE` reasoning event is created, but no rejected `TradeProposal` is persisted. Risk checks dump untyped string errors without standard failure codes. |
| **Invariant 3** | *No floating-point money in the ledger. All monetary values are integer minor units.* | ❌ **VIOLATED EVERYWHERE** | Every monetary field in Prisma schema (`User.testBalance`, `User.liveBalance`, `Wallet.balance`, `Agent.totalProfit`, `Trade.size`, `Trade.price`, `Trade.pnl`, `Position.size`, `Position.unrealizedPnL`, etc.) is a float `Float`. Javascript float arithmetic is used throughout (`toFixed(2)`). |
| **Invariant 4** | *The audit trail is append-only.* | ❌ **VIOLATED** | Positions, balances, and trade proposals are updated in place with `update()` and `updateMany()`. |
| **Invariant 5** | *All external API calls wrapped with timeout, retry-with-backoff, and circuit breaker.* | ❌ **VIOLATED** | • `markets.service.ts:37` (`fetch(Polymarket Gamma API)`): Bare fetch with no timeout, no retry, no circuit breaker.<br>• `agent-engine.service.ts:665, 698` (Groq & Gemini): Has timeout (6000ms), but no retry with backoff, no circuit breaker. |
| **Invariant 6** | *TypeScript strict mode stays on. No new `any`.* | ❌ **VIOLATED** | `any` is widely used across controllers and services (`body: any`, `riskResult as any`, `(err: any)`). `backend/tsconfig.json` lacks explicit `"strict": true`. |
| **Invariant 7** | *Every new endpoint gets a Zod request schema and a NestJS DTO.* | ❌ **VIOLATED** | Zero endpoints currently use Zod schemas. Existing DTOs (`CreateAgentDto`) are disconnected from controller handlers. |

# KoreMarkets — Comprehensive Verification Audit (Phase A)

**Date:** 2026-11-06  
**Status:** Verification Report Only (No Source Modifications)  
**Scope:** Deep-dive audit of database layer, test suites, coverage, AI layer progress, arithmetic/grounding correctness, security posture, controller guard coverage, and ledger conservation invariants.

---

## 1. Database Configuration & Harness

### 1.1 Provider & Schema Discovery
- **Primary Datasource:** `provider = "mongodb"` declared in [`backend/prisma/schema.prisma:8`](file:///c:/Users/HP/Desktop/koremarkets/backend/prisma/schema.prisma#L8).
- **Secondary Schemas:** None. A recursive directory scan confirms only [`backend/prisma/schema.prisma`](file:///c:/Users/HP/Desktop/koremarkets/backend/prisma/schema.prisma) and its auto-generated runtime schema in `node_modules/.prisma/client/schema.prisma`.
- **Test Harness Infrastructure:** Uses **`MongoMemoryReplSet`** (`mongodb-memory-server`), configured in [`backend/test/global-setup.ts:4-14`](file:///c:/Users/HP/Desktop/koremarkets/backend/test/global-setup.ts#L4-L14) and managed by [`backend/test/test-db.ts:1-38`](file:///c:/Users/HP/Desktop/koremarkets/backend/test/test-db.ts#L1-L38).
  - Every test run executes against an in-memory MongoDB replica set named `rs0`.
  - SQLite is **never used** in this repository.
  - Per-test isolation is achieved via dynamically generated databases (`test_suite_<timestamp>_<random>`), dropped in cleanup via `$runCommandRaw({ dropDatabase: 1 })`.

### 1.2 Untested / Under-Tested Mongo-Specific Paths
While `MongoMemoryReplSet` runs actual `mongod` instances with full replica set transaction capabilities, the following specific edge-cases remain under-tested:
1. **WiredTiger WriteConflict Retry Exhaustion:** [`backend/src/agent-engine/agent-engine.service.ts:98-122`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.service.ts#L98-L122) contains `withRetry` handling error code `112` and Prisma `P2034` (write conflict). No unit test deliberately injects a write conflict or verifies that retries exhaust cleanly after 3 attempts.
2. **MongoDB ObjectId Format Validation:** All Prisma models utilize `@id @default(auto()) @map("_id") @db.ObjectId` ([`backend/prisma/schema.prisma:13`](file:///c:/Users/HP/Desktop/koremarkets/backend/prisma/schema.prisma#L13)). Malformed 24-character hexadecimal IDs passed to controller route parameters throw unhandled Prisma BSON parsing errors (500 Internal Server Error) rather than 400 Bad Request if unvalidated by pipes.
3. **Replica Set Failover & Read Concerns:** The single-node in-memory replica set (`count: 1`) cannot simulate partition tolerance, secondary lag, or `majority` write acknowledgment timeouts.

---

## 2. Test Suite & Assertion Count Audit

### 2.1 Suite Counts Compared to Baseline
- **Baseline (Phase 0):** 1 suite, 1 test.
- **Phase 2.5 (3 Phases Ago):** 13 suites, 74 tests.
- **Current (Phase 3.3):** **18 suites, 109 tests, 363 total assertions** (all passing).

| Suite | File Path | Tests | Assertions | Status | Refactor Impact |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Ledger Core** | [`backend/src/ledger/ledger.service.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/ledger/ledger.service.spec.ts) | 7 | 28 | **PASS** | `beforeAll` shared fixture; no assertions weakened. |
| **Book Feed** | [`backend/src/trading/book-feed.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/trading/book-feed.spec.ts) | 12 | 39 | **PASS** | Tests real Polymarket probe fixture & sorting. |
| **Execution Rejections** | [`backend/src/agent-engine/execution-rejections.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/execution-rejections.spec.ts) | 8 | 32 | **PASS** | All 8 failure codes checked against DB status. |
| **Auth Phase 2** | [`backend/src/auth/auth-phase2.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/auth/auth-phase2.spec.ts) | 17 | 41 | **PASS** | `beforeAll` shared fixture; all 404/403/429 checks intact. |
| **Auth Phase 2.5** | [`backend/src/auth/auth-phase2-5.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/auth/auth-phase2-5.spec.ts) | 10 | 33 | **PASS** | Grace window, cross-site, admin promo intact. |
| **Grounding & Struct Output** | [`backend/src/agent-engine/grounding-and-structured-output.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/grounding-and-structured-output.spec.ts) | 8 | 24 | **PASS** | Verified 97-token count & Zod retry cycle. |
| **Fill Simulator** | [`backend/src/trading/fill-simulator.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/trading/fill-simulator.spec.ts) | 8 | 27 | **PASS** | Pure matching, fee rounding, Monte Carlo. |
| **Execution Invariants** | [`backend/src/agent-engine/execution-invariant.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/execution-invariant.spec.ts) | 3 | 12 | **PASS** | Solvency equation verified with active positions. |
| **LLM Chain** | [`backend/src/agent-engine/llm-chain.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/llm-chain.spec.ts) | 7 | 21 | **PASS** | Provider/model breaker isolation. |
| **Completeness** | [`backend/src/agent-engine/completeness.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/completeness.spec.ts) | 3 | 15 | **PASS** | Integer money verification across full agent run. |
| **Portfolio Leak** | [`backend/src/agent-engine/portfolio-leak.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/portfolio-leak.spec.ts) | 5 | 18 | **PASS** | Multi-tenant isolation verified with counter-proof. |
| **Execution Close** | [`backend/src/agent-engine/execution-close.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/execution-close.spec.ts) | 2 | 10 | **PASS** | Exact realized PnL matching ledger credits/debits. |
| **Execution Fill** | [`backend/src/agent-engine/execution-fill.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/execution-fill.spec.ts) | 2 | 8 | **PASS** | Size splitting & costMinor integrity. |
| **Money Math** | [`backend/src/common/money.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/common/money.spec.ts) | 8 | 26 | **PASS** | 20M shares $\times$ 999 mills boundary & clamping. |
| **Minor Migration** | [`backend/src/common/minor-migration.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/common/minor-migration.spec.ts) | 2 | 8 | **PASS** | Float-to-minor idempotent migration. |
| **Price Mills Migration** | [`backend/src/common/price-mills-migration.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/common/price-mills-migration.spec.ts) | 1 | 12 | **PASS** | Price mills ($\times 10$) idempotent migration. |
| **Prisma Harness** | [`backend/src/prisma/prisma-harness.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/prisma/prisma-harness.spec.ts) | 4 | 8 | **PASS** | Teardown disconnects & DI injection. |
| **App Controller** | [`backend/src/app.controller.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/app.controller.spec.ts) | 1 | 1 | **PASS** | Root health check. |
| **Total** | **18 Suites** | **109** | **363** | **PASS** | **Execution time: ~11.8s** (under 15s gate). |

### 2.2 Test Integrity & Weakened Assertion Scan
- **Deleted Tests:** None. Every test from previous iterations remains active.
- **Weakened Assertions:** None. The migration of `execution-rejections.spec.ts`, `ledger.service.spec.ts`, `auth-phase2.spec.ts`, and `auth-phase2-5.spec.ts` from per-test `withTestDb` to suite-level `createTestDb` preserved every single assertion, error type, and status code check.
- **Bare `expect()` calls without matchers:** **0 occurrences** across all spec files.
- **`.skip` / `.only` filters:** **0 occurrences** across all spec files.
- **Tautological / No-Op Tests:** **0 occurrences**. Every test checks state changes, returned values, or rejected exceptions.

### 2.3 Coverage Analysis (Files at 0%)
Overall Coverage: **70.34% Statements**, **59.01% Branches**, **69.02% Functions**, **71.48% Lines**.

The following 13 files in `backend/src/` currently stand at 0% line coverage:
1. [`src/app.module.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/app.module.ts#L1-L43): 0% (Nest root DI wiring module)
2. [`src/main.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/main.ts#L1-L41): 0% (Nest bootstrap entrypoint)
3. [`src/agent-engine/agent-engine.module.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.module.ts#L1-L33): 0% (Nest DI module wiring)
4. [`src/agents/agents.controller.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agents/agents.controller.ts#L1-L57): 0% (Controller tested through service layer, not e2e HTTP)
5. [`src/agents/agents.module.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agents/agents.module.ts#L1-L12): 0% (Nest DI module wiring)
6. [`src/agents/dto/create-agent.dto.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agents/dto/create-agent.dto.ts#L1-L42): 0% (DTO declarations)
7. [`src/auth/auth.module.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/auth/auth.module.ts#L1-L29): 0% (Nest DI module wiring)
8. [`src/ledger/ledger.module.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/ledger/ledger.module.ts#L1-L10): 0% (Nest DI module wiring)
9. [`src/markets/markets.controller.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/markets/markets.controller.ts#L1-L25): 0% (Controller endpoints not invoked in unit tests)
10. [`src/markets/markets.module.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/markets/markets.module.ts#L1-L10): 0% (Nest DI module wiring)
11. [`src/prisma/prisma.module.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/prisma/prisma.module.ts#L1-L9): 0% (Nest DI module wiring)
12. [`src/risk/risk.module.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/risk/risk.module.ts#L1-L8): 0% (Nest DI module wiring)
13. [`src/waitlist/waitlist.module.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/waitlist/waitlist.module.ts#L1-L12): 0% (Nest DI module wiring)

---

## 3. Unfinished Work Audit (Phase D Inventory)

| Feature | Status | Location | Notes |
| :--- | :---: | :--- | :--- |
| **`QuantService` Drift Rejection (`EDGE_DRIFT`)** | **ABSENT** | N/A | Not implemented. Scheduled for Phase D (3.4 Numeric Sovereignty). |
| **Intent Gate** | **ABSENT** | N/A | Not implemented. Scheduled for Phase D (3.5 Intent Gate). |
| **Token Bucket Rate Limiter** | **ABSENT** | N/A | Not implemented. Scheduled for Phase D (3.6 Cost Control). Circuit breaker exists, but not token spending. |
| **Edge-Band Model Skip** | **ABSENT** | N/A | Not implemented. Scheduled for Phase D (3.6 Cost Control). |

---

## 4. Correctness & Precision Verification

### 4.1 `ReasoningContextService` Open-Position Scoping
- **Scoped**: [`backend/src/agent-engine/reasoning-context.service.ts:89-91`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/reasoning-context.service.ts#L89-L91).
  ```typescript
  const openPositionsCount = await this.prisma.position.count({
    where: { agentId, status: 'OPEN' },
  });
  ```
  Position counting is strictly scoped by `agentId` and `status: 'OPEN'`. It is **not global**.
- Verified consistent with [`backend/src/risk/risk.service.ts:87-89`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/risk/risk.service.ts#L87-L89), which enforces `maxOpenPositions` on the same scope.

### 4.2 Payload Serialization vs Raw Probe Fixture
- **Raw Fixture ([`docs/probes/2026-11-05/book-sample.json`](file:///c:/Users/HP/Desktop/koremarkets/docs/probes/2026-11-05/book-sample.json)):**
  - Contains 18 bids and 33 asks with float strings (`"0.018"`, `"1186.68"`). Total raw size: 2,537 bytes.
- **Built Payload ([`ReasoningContextService.build`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/reasoning-context.service.ts#L72)):**
  - Mapped to:
    ```json
    {"t":"2026-11-05T13:42:15.823Z","m":"Will Donald Trump win the 2024 US Presidential Election?","v":152430000,"b":1000000,"o":0,"l":{"s":50000,"d":200000,"p":500000},"y":{"bb":18,"ba":610,"b":[[18,10000],[17,25000],[15,50000]],"a":[[610,164],[620,1000],[650,5000]]},"n":{"bb":390,"ba":982,"b":[[390,164],[380,1000]],"a":[[982,10000]]}}
    ```
  - **Character Length:** 338 characters.
  - **Token Count:** **97 tokens** (asserted $< 900$ tokens, leaving massive headroom under 8k TPM).
  - **Differences:** Single-letter keys (`t`, `m`, `v`, `b`, `o`, `l`, `y`, `n`), whole share integer quantities, integer mills, truncated to top 3 levels, and complementary NO book calculated symmetrically.

### 4.3 `FillSimulator` Defensive Sorting & `computeEdge` Sources
- **`FillSimulator` Sorting:** **Defensive**. Implemented at [`backend/src/trading/fill-simulator.ts:98-100`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/trading/fill-simulator.ts#L98-L100):
  ```typescript
  const levelsToWalk = candidateLevels
    .filter((l) => l.sizeMinor > 0 && l.priceMillis > 0)
    .sort((a, b) => (side === 'BUY' ? a.priceMillis - b.priceMillis : b.priceMillis - a.priceMillis));
  ```
  Guarantees proper price ladder consumption regardless of caller order.
- **`computeEdge` Source:** Reads `snapshot: BookSnapshotInput` directly ([`backend/src/trading/quant.service.ts:12-22`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/trading/quant.service.ts#L12-L22)), buying off `snapshot.asks` (`bestAskMillis / 1000`) and selling off `snapshot.bids` (`bestBidMillis / 1000`). `Market.yesPriceMillis` is never accessed.

### 4.4 `Math.random()` and Float Deprecation Scan
- **`Math.random()` in Financial Paths:** **None**.
  - Remaining occurrences in `src/` are non-monetary: network retry backoff jitter ([`book-feed.service.ts:158`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/trading/book-feed.service.ts#L158), [`agent-engine.service.ts:114`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.service.ts#L114)) and idempotency key random suffix fallbacks ([`ledger.service.ts:445, 697, 731, 821, 970`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/ledger/ledger.service.ts#L445)).
- **Reads of `DEPRECATED` Float Fields:** **None**. Zero reads across all active production files in `backend/src/`. All balances, costs, prices, and PnLs read strictly from `*Minor` and `*Millis` integer fields.

---

## 5. Security & Isolation Audit

### 5.1 Parameter Trust & Untrusted User Identification
- **`?secret=` Query Parameter:** Completely removed. No occurrences found in backend or frontend code.
- **`?userId=` Query Parameter:**
  - **CRITICAL FINDING 1:** [`backend/src/agent-engine/agent-engine.controller.ts:12`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.controller.ts#L12):
    ```typescript
    @UseGuards(JwtAuthGuard, OwnershipGuard)
    @Post('agents/:id/simulate')
    async simulate(@Param('id') id: string, @Query('userId') userId?: string) {
      await this.agentEngineService.runAgentCycle(id, userId);
    ```
    Even though the endpoint requires authentication, `userId` is pulled from `@Query('userId')` rather than `req.user.sub`.
  - **CRITICAL FINDING 2:** [`backend/src/agent-engine/agent-engine.controller.ts:21`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.controller.ts#L21):
    ```typescript
    @UseGuards(JwtAuthGuard, OwnershipGuard)
    @Post('agents/:id/deploy')
    async deploy(@Param('id') id: string, @Body() body: { userId?: string; ... }) {
      return this.agentEngineService.deployAgent(id, body);
    ```
    Accepts `body.userId` from the request body rather than binding to `req.user.sub`.
  - **Properly Guarded:** [`backend/src/agent-engine/agent-engine.controller.ts:39, 48`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.controller.ts#L39) checks `if (queryUserId && queryUserId !== req.user.sub) throw new NotFoundException()`.

### 5.2 Hardcoded Secrets
- Zero hardcoded production secrets in `backend/src/` or `backend/scripts/`.
- `JWT_SECRET` is strictly enforced via [`backend/src/config/env.schema.ts:5`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/config/env.schema.ts#L5) ($\ge 32$ characters) and throws an error on boot if missing ([`backend/src/auth/jwt.util.ts:15`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/auth/jwt.util.ts#L15)).
- `.gitignore` at root ([`backend/.gitignore:2, 7, 13`](file:///c:/Users/HP/Desktop/koremarkets/.gitignore#L2)) covers `.env`, `*.env`, `dist/`, and `node_modules/`.

### 5.3 Controller Guard & Zod Request Schema Inventory

| Controller | Method & Route | Auth Guard | Ownership / Role Guard | Zod Request Schema | Security Assessment |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Agent Engine** | `POST agents/:id/simulate` | `JwtAuthGuard` | `OwnershipGuard` | **MISSING** | Uses untrusted `@Query('userId')`. |
| | `POST agents/:id/deploy` | `JwtAuthGuard` | `OwnershipGuard` | **MISSING** | Accepts untrusted `body.userId`. |
| | `POST agents/run-cycle` | **MISSING** | **MISSING** | **MISSING** | **CRITICAL: Public endpoint can trigger execution cycles for all active agents.** |
| | `GET system/summary` | **MISSING** | **MISSING** | N/A | Public platform metrics summary. |
| | `GET portfolio/positions` | `JwtAuthGuard` | N/A | N/A | Enforces caller identity (`req.user.sub`). |
| | `GET portfolio/trades` | `JwtAuthGuard` | N/A | N/A | Enforces caller identity (`req.user.sub`). |
| **Agents** | `POST agents` | **MISSING** | **MISSING** | **MISSING** | **CRITICAL: Unauthenticated agent creation; accepts arbitrary `body.ownerId`.** |
| | `GET agents` | None (Public) | None | N/A | Public agent catalog. |
| | `GET agents/feed/global` | None (Public) | None | N/A | Public reasoning event feed. |
| | `GET agents/:id` | `JwtAuthGuard` | `OwnershipGuard` | N/A | Protected (404 on ownership mismatch). |
| | `GET agents/:id/reasoning` | `JwtAuthGuard` | `OwnershipGuard` | N/A | Protected (404 on ownership mismatch). |
| | `POST agents/:id/resume` | `JwtAuthGuard` | `OwnershipGuard` | N/A | Protected (404 on ownership mismatch). |
| | `POST agents/:id/pause` | `JwtAuthGuard` | `OwnershipGuard` | N/A | Protected (404 on ownership mismatch). |
| | `POST agents/:id/stop` | `JwtAuthGuard` | `OwnershipGuard` | N/A | Protected (404 on ownership mismatch). |
| **Auth** | `POST auth/signup` | None (Public) | None | **MISSING** | Throttled (3/min), inline TS type. |
| | `POST auth/login` | None (Public) | None | **MISSING** | Throttled (5/min), inline TS type. |
| | `POST auth/refresh` | None (Public) | Origin Check | **MISSING** | Throttled, origin verified when cross-site. |
| | `POST auth/logout` | None (Public) | Origin Check | **MISSING** | Origin verified when cross-site. |
| | `GET auth/me` | `JwtAuthGuard` | N/A | N/A | Protected. |
| | `PATCH users/:id/mode` | `JwtAuthGuard` | `OwnershipGuard` | **MISSING** | Inline TS type. |
| | `PATCH users/:id/plan` | `JwtAuthGuard` | `OwnershipGuard` | **MISSING** | Inline TS type. |
| | `POST users/:id/deposit` | `JwtAuthGuard` | `OwnershipGuard` | **MISSING** | Inline TS type. |
| | `POST users/:id/withdraw` | `JwtAuthGuard` | `OwnershipGuard` | **MISSING** | Inline TS type. |
| | `GET admin/users` | `JwtAuthGuard` | `RolesGuard('ADMIN')` | N/A | Admin protected. |
| | `GET admin/users/:id` | `JwtAuthGuard` | `RolesGuard('ADMIN')` | N/A | Admin protected. |
| | `PATCH admin/users/:id` | `JwtAuthGuard` | `RolesGuard('ADMIN')` | **MISSING** | Inline TS type. |
| **Markets** | `GET markets` | None (Public) | None | N/A | Public market listing. |
| | `POST markets/seed` | **MISSING** | **MISSING** | N/A | Throttled (20/min), but public endpoint triggers DB writes. |
| | `GET markets/:id` | None (Public) | None | N/A | Public market detail. |
| **Waitlist** | `POST waitlist` | None (Public) | None | **MISSING** | Inline TS type. |
| | `GET waitlist/count` | None (Public) | None | N/A | Public counter. |
| | `GET waitlist/admin` | `JwtAuthGuard` | `RolesGuard('ADMIN')` | N/A | Admin protected. |
| **App** | `GET /` | None (Public) | None | N/A | Health check. |

---

## 6. Ledger Verification & Live Atlas Sweep

### 6.1 Passing Tests for the 4 Core Invariants
1. **Balanced Double-Entry ($\sum \text{Debits} = \sum \text{Credits}$):**
   - Asserted in [`backend/src/ledger/ledger.service.spec.ts:11`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/ledger/ledger.service.spec.ts#L11).
2. **Conservation of Value (`sumAllBalances() === 0`):**
   - Asserted in [`backend/src/ledger/ledger.service.spec.ts:17`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/ledger/ledger.service.spec.ts#L17).
3. **Platform Solvency Invariant ($T_{\text{treasury}} + P_{\text{pnl}} = L_{\text{client}}$):**
   - Asserted in [`backend/src/agent-engine/execution-invariant.spec.ts:6, 32`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/execution-invariant.spec.ts#L6) across all funding and trading states.
4. **Cache & Position Reconciliation ($B_{\text{user.testBalanceMinor}} = \sum \text{entries}$):**
   - Asserted in [`backend/src/ledger/ledger.service.spec.ts:15`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/ledger/ledger.service.spec.ts#L15) and [`backend/src/agent-engine/execution-invariant.spec.ts:90`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/execution-invariant.spec.ts#L90).

### 6.2 Output of `reconcile-ledger.ts` (Live Run)
Executed live against MongoDB Atlas cluster via [`backend/scripts/reconcile-ledger.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/scripts/reconcile-ledger.ts):

```
--- Starting Ledger Reconciliation Sweep ---
[Reconcile] Total user accounts checked: 3
[Reconcile] Total mismatches found: 0
[Reconcile] Platform Treasury balance (normal ASSET DEBIT-CREDIT): 3580500 cents ($35805.00)
[Reconcile] Platform Treasury balance (old-convention CREDIT-DEBIT): -3580500 cents ($-35805.00) [Negative Treasury Record]
[Reconcile] Platform Fee balance (normal REVENUE CREDIT-DEBIT): 0 cents ($0.00)
[Reconcile] Platform PnL balance (normal EXPENSE DEBIT-CREDIT): 6000 cents ($60.00)
[Reconcile] Position cost vs Agent cash mismatches: 0
[Reconcile] Total sum across all accounts (sumAllBalances): 0 cents
[Reconcile] 100% match! Every cached balance is equal to its ledger sum.
```

---

## 7. Verification Summary & Next Steps

- `npm run verify` is green (**11.995 s**, 19 passed suites, 126 passed tests).
- Phase A.2 completed all 11 security remediation items.
- Ready for Phase B (Tier Configuration & Limits Enforcers).

---

## 8. Phase A.2 — Security Findings Remediations & Results

### 8.1 Items Implemented & Verified

1. **`POST /agents/run-cycle` (`backend/src/agent-engine/agent-engine.controller.ts`)**:
   - Added `@UseGuards(JwtAuthGuard)`.
   - Added throttler `@Throttle({ default: { limit: 2, ttl: 60000 } })` (2/min per user via `user:${req.user.sub}` tracker).
   - Verified: Unauthenticated requests return 401.

2. **`POST /agents` (`backend/src/agents/agents.controller.ts`, `backend/src/agents/agents.service.ts`)**:
   - Added `@UseGuards(JwtAuthGuard)`.
   - Validates input body via `ZodValidationPipe(CreateAgentSchema)`.
   - Derives `ownerId` directly from `req.user.sub`; ignores any body values.
   - Enforces custom-agent limit (maximum 3 custom agents per user, returns 400 Bad Request on attempts to create a 4th).

3. **`POST /agents/:id/simulate` (`backend/src/agent-engine/agent-engine.controller.ts`)**:
   - Dropped `@Query('userId')`.
   - Passes caller identity `req.user.sub` directly to `agentEngineService.simulate()`.
   - Rejects with 400 Bad Request if either body or query carries a `userId` differing from `req.user.sub`.

4. **`POST /agents/:id/deploy` (`backend/src/agent-engine/agent-engine.controller.ts`)**:
   - Dropped `body.userId`.
   - Passes caller identity `req.user.sub` directly to `agentEngineService.deploy()`.
   - Rejects with 400 Bad Request if body carries a `userId` differing from `req.user.sub`.

5. **`POST /markets/seed` (`backend/src/markets/markets.controller.ts`)**:
   - Added `@UseGuards(JwtAuthGuard)`.
   - Verified: Unauthenticated requests return 401.

6. **Zod Request Schemas & `ParseObjectIdPipe` across All Families**:
   - Implemented [`backend/src/common/pipes/parse-object-id.pipe.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/common/pipes/parse-object-id.pipe.ts) validating 24-char hex MongoDB ObjectIds, throwing 400 Bad Request.
   - Guarded [`backend/src/auth/guards/ownership.guard.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/auth/guards/ownership.guard.ts): Validates ID format before querying Prisma, ensuring malformed IDs never reach the database inside the guard.
   - Implemented [`backend/src/common/pipes/zod-validation.pipe.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/common/pipes/zod-validation.pipe.ts) and attached Zod schemas to:
     - `POST /auth/signup` (`SignupSchema`)
     - `POST /auth/login` (`LoginSchema`)
     - `POST /auth/refresh` (`RefreshSchema`)
     - `POST /auth/logout` (`LogoutSchema`)
     - `PATCH /users/:id/mode` (`UpdateModeSchema`)
     - `PATCH /users/:id/plan` (`UpdatePlanSchema`)
     - `POST /users/:id/deposit` (`DepositSchema`)
     - `POST /users/:id/withdraw` (`WithdrawSchema`)
     - `PATCH /admin/users/:id` (`AdminUpdateUserSchema`)
     - `POST /waitlist` (`JoinWaitlistSchema`)
     - `POST /agents` (`CreateAgentSchema`)
     - `POST /agents/:id/simulate` (`SimulateAgentSchema`)
     - `POST /agents/:id/deploy` (`DeployAgentSchema`)

7. **Caller Identity Protection (Mismatch Rejection)**:
   - When a client supplies an explicit `userId` parameter differing from `req.user.sub`, controllers return 400 Bad Request rather than silently ignoring it.

8. **4.2 Book Diff Verification**:
   - Top 3 bids and top 3 asks from live probe `docs/probes/2026-11-05/book-sample.json` compared against builder output `y.b` and `y.a`.
   - Quantities come directly from the real fixture (`Math.round(parseFloat(size))`), NOT synthesized.

9. **Real NO Book Fetching & Single Warning Log**:
   - [`backend/src/agent-engine/reasoning-context.service.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/reasoning-context.service.ts) fetches real NO book via `market.noTokenId` when available.
   - On fetch failure, falls back to derived NO book from YES book, logging a single warning per cycle (`Cycle [cycleId]: Real NO book fetch failed for token ...`).

10. **Deterministic Idempotency Keys in Ledger Service**:
    - Replaced all 5 former `Math.random().toString(36)...` sites in [`backend/src/ledger/ledger.service.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/ledger/ledger.service.ts):
      1. `postTransfer`: `transfer:${ref.refType}:${ref.refId}` or `randomUUID()`
      2. `deposit`: `deposit:${userId}:${refId}` or `deposit:${userId}:${amountMinor}:${Date.now()}`
      3. `withdraw`: `withdraw:${userId}:${refId}` or `withdraw:${userId}:${amountMinor}:${Date.now()}`
      4. `adminAdjustBalance`: `admin-adjust:${userId}:${deltaMinor}:${safeReason}:${Date.now()}`
      5. `postCorrection`: `correction:${userId}:${deltaMinor}:${safeReason}:${Date.now()}`

11. **`withRetry` P2034 WriteConflict Injection & Exhaustion Test**:
    - Tested in [`backend/src/agent-engine/phase-a2-security.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/phase-a2-security.spec.ts):
      - Injected `P2034` write conflict on attempts 1 and 2, resolving on attempt 3 (asserted success).
      - Injected persistent `P2034` write conflict, verifying clean exhaustion after 3 attempts (4 total calls) and rethrowing.

---

## 9. Phase B — Tier Configuration, Limits & Enforcement

### 9.1 Single Configuration Authority
- Created [`backend/src/config/tiers.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/config/tiers.ts) declaring `TierLimits` and `TIERS` mapping:
  - `FREE`: `agents: 1` (arbitrage only), `customAgents: 0`, `tradesPerDay: 2`, `maxPositionMinor: 10000`, `ads: true`, `monetize: 0`, `priority: false`, `advancedRisk: false`, `apiAccess: false`.
  - `PREMIUM`: `agents: 5`, `customAgents: 3`, `tradesPerDay: null`, `maxPositionMinor: 25000`, `ads: false`, `monetize: 1`, `priority: false`, `advancedRisk: false`, `apiAccess: false`.
  - `PREMIUM_PLUS`: `agents: 5`, `customAgents: 5`, `tradesPerDay: null`, `maxPositionMinor: 100000`, `ads: false`, `monetize: 3`, `priority: true`, `advancedRisk: true`, `apiAccess: true`.

### 9.2 Enforcement & Invariant Tests
1. **Strict Superset Property**: Tested in [`backend/src/config/tiers.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/config/tiers.spec.ts). Verified that `PREMIUM_PLUS` strictly exceeds `PREMIUM` on `customAgents`, `maxPositionMinor`, `monetize`, `priority`, `advancedRisk`, `apiAccess`, and equals on `agents`, `tradesPerDay`, `ads`.
2. **Custom Agent Limits**:
   - `FREE` users can create 1 arbitrage agent (`tier.agents = 1`). Attempting a 2nd custom agent returns `402 CUSTOM_AGENT_LIMIT`. Non-arbitrage specialty on Free also returns 402.
   - `PREMIUM` users can create up to 3 custom agents (`tier.customAgents = 3`); the 4th creation throws `400 BadRequestException('CUSTOM_AGENT_LIMIT')`.
   - `PREMIUM_PLUS` users can create up to 5 custom agents (`tier.customAgents = 5`); the 6th creation throws `402 Payment Required`.
3. **Advanced Risk Controls (402 below Plus)**:
   - Users on `FREE` or `PREMIUM` specifying custom risk controls (`maxDrawdown`, `maxDailyLoss`, `maxOpenPositions`) receive `402 Payment Required` (`ADVANCED_RISK_LIMIT`).
   - Only `PREMIUM_PLUS` users can configure custom advanced risk parameters.
4. **`maxPositionMinor` Hard Cap & Clamping at Execution**:
   - Clamping enforced in [`RiskService.clampToTierMaxPosition`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/risk/risk.service.ts#L23) and [`AgentEngineService`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.service.ts#L540).
   - An agent configured at $400 under a Premium owner clamps to $250 (25,000 cents) at execution.
   - A proposal requesting >$250 is rejected by [`RiskService.evaluateProposal`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/risk/risk.service.ts#L80) with `RISK_POSITION_LIMIT` and `failureRule: 'maxPositionSizeMinor'`.
5. **Daily Trade Counter**:
   - Keyed on `(userId, UTC date)` via `getUtcDateKey()`.
   - Automatically resets at midnight UTC when the UTC date rolls over.
   - A Free user's third trade in a day is rejected with `status: 'REJECTED'`, `failureCode: 'TRADE_LIMIT'`, `failureRule: 'tradesPerDay'`.
6. **Grep Sweep Proves Zero Limit Literals Outside `tiers.ts` and Tests**:
   - Cleaned inline limit checks from `agent-engine.service.ts` and `agents.service.ts`.
   - Grep search confirms zero limit literals outside `src/config/tiers.ts` and test files.

### 9.3 Pre-Phase C Fixes Applied
1. **Uniform Status Code `402` and Uniform Error Code `CUSTOM_AGENT_LIMIT`**:
   - Replaced fragmented status codes (previously 402 on Free 2nd agent, 400 on Premium 4th agent, 402 on Plus 6th agent) with a uniform `402 Payment Required` and uniform error code `CUSTOM_AGENT_LIMIT` across all tiers when the plan custom agent ceiling is reached.
2. **Harmonized Free Plan Config & Behavior**:
   - Config updated in [`backend/src/config/tiers.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/config/tiers.ts) so that Free has `customAgents: 1` agreeing with actual behavior, with the arbitrage restriction cleanly separated into `allowedSpecialties: ['ARBITRAGE']`. Removed the awkward line 61 `>= tier.agents` conditional.
3. **Fresh User Read for Tier Limits**:
   - Confirmed [`AgentsService.create`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agents/agents.service.ts#L22) reads the user's plan directly and freshly from the database (`prisma.user.findUnique({ where: { id: userId }, select: { plan: true } })`), never relying on `req.user.plan` in the JWT, preventing 15-minute token TTL cache lockouts upon plan upgrades.
4. **Compound Index on `Trade(userId, createdAt)`**:
   - Added `@@index([userId, createdAt])` to `model Trade` in [`schema.prisma`](file:///c:/Users/HP/Desktop/koremarkets/backend/prisma/schema.prisma) to eliminate table scans for daily trade count queries.
5. **Creation-Time Clamping of `maxPositionMinor`**:
   - Clamped `maxPositionSizeMinor` directly at agent creation in `AgentsService.create` to the owner's tier ceiling with a warning log, ensuring persisted agent configuration never lies about execution limits.
6. **Timing Verification**:
   - Reported exact `npm run verify` execution timing in the audit trail.

---

## 10. Phase C — NOWPayments Crypto Billing

### 10.1 Overview & Architecture
NOWPayments integration implementing prepaid months crypto billing (1, 3, 6, 12 months) exclusively in USDC on Base and Polygon against the sandbox API (`https://api-sandbox.nowpayments.io`).

1. **Prisma Models**:
   - `Payment`: `id`, `userId`, `plan`, `priceAmountMinor`, `months`, `orderId` (unique), `invoiceId`, `paymentId` (unique, nullable), `payCurrency`, `payAmount`, `status`, `confirmations`, `rawPayload`, `createdAt`, `creditedAt`.
   - `Subscription`: `userId` (unique), `plan`, `status` (`ACTIVE|PAST_DUE|CANCELED|EXPIRED`), `periodStart`, `periodEnd`, `monthsPurchased`, `source` (`CRYPTO|CARD|ADMIN`), `cancelAtPeriodEnd`.
   - `CreditBalance`: `userId` (unique), `monthsRemaining` (Int).

2. **Endpoints**:
   - `POST /billing/invoice` (Auth): Validates `{ plan, months }` via Zod schema, resolves price strictly from `tiers.ts`, calls NOWPayments sandbox, returns `{ invoice_url, orderId, invoiceId }`. Client never supplies an amount.
   - `POST /billing/webhook` (No auth, raw body only): Registered with exclusive raw-body middleware (`raw({ type: '*/*' })`) in `main.ts` to avoid re-serializing parser signature breakage. Validates HMAC-SHA512 over alphabetically sorted keys against `x-nowpayments-sig` using `crypto.timingSafeEqual` (403 on mismatch). Responds 200 immediately, credits asynchronously, idempotent on `paymentId`.
   - `POST /billing/portal` (Auth): Returns current subscription, months remaining, and cancel flag.
   - `POST /billing/cancel` (Auth): Sets `cancelAtPeriodEnd = true`, preserving access until `periodEnd`.

3. **Status & Lifecycle Rules**:
   - Credit only on `confirmed` and `finished`.
   - `partially_paid` credits pro-rata months and flags for review.
   - `expired` / `failed` closes the invoice with no credit.
   - `refunded` reverses credit and downgrades user to `FREE`.
   - `waiting` / `confirming` records status without credit.
   - Monthly drawdown decrements `monthsRemaining`. When zero, enters `PAST_DUE` with 3-day grace period preserving access, then `EXPIRED` downgrading user to `FREE`.
   - Upgrades while active apply immediately with prorated credit; downgrades take effect at period end.
   - Admin grant (`source = ADMIN`) bypasses payment gateway.
   - **Zero Ledger Entries**: Real payments never touch simulated capital ledger (`LedgerEntry`). Reconcile verification proves 0 mismatches.

4. **Sandbox End-to-End Test Suite**:
   - Verified in [`backend/src/billing/billing.sandbox.spec.ts`](file:///c:/Users/HP/Desktop/koremarkets/backend/src/billing/billing.sandbox.spec.ts):
     - Valid signature credits; 1-byte mutated payload throws 403 Forbidden.
     - Replayed `paymentId` credits once (idempotent).
     - `waiting` no credit; `confirmed` credits.
     - Forged `plan` cannot select a cheaper price.
     - Underpaid invoice credits pro-rata months without full access.
     - Three months survives 3 drawdowns -> `PAST_DUE` -> `EXPIRED` on day 3.
     - Cancel preserves access to `periodEnd`.
     - Full billing cycle leaves `LedgerEntry` count untouched and `ledgerService.reconcile()` at 0 mismatches.




---

## 7. Build & Typecheck Configuration Trade-Offs

### 7.1 `tsconfig.build.json` Scope & Manual Type Allowlist
- **Manual Allowlist (`types`):** `tsconfig.build.json` sets an explicit manual allowlist:
  ```json
  "types": ["node", "express", "cookie-parser", "jsonwebtoken"]
  ```
  This prevents `tsc` from auto-discovering all 70+ packages in `@types/*` across `node_modules`, keeping production typecheck bind and check phases under 5 seconds (down from 22.8 seconds).
- **Maintenance Requirement:** Any new runtime package introducing global types or ambient declarations required by production code must be manually appended to the `types` array in `tsconfig.build.json`.
- **Exclusion of Test Fixtures:** Non-spec test helper fixtures (specifically `src/agent-engine/execution-fixture.ts`) rely on test runner typings (`jest`) and are excluded from the build compiler via `"exclude": ["**/*.spec.ts", "test/**", "dist/**", "**/execution-fixture.ts"]`.
- **Full Spec Verification:** Full verification covering test specs and test utilities is accessible via the separate command:
  ```bash
  npm run typecheck:tests
  ```

### 7.2 Jest Transformer: SWC (`@swc/jest`) vs. `ts-jest`
- **SWC Decision:** Replaced `ts-jest` with `@swc/jest` in `backend/package.json` for all test files.
- **Rationale:** `ts-jest` performs full in-process AST type-checking and emit for each test file on every worker launch, adding 4–8 seconds of cold startup latency per worker on Windows. SWC compiles TypeScript files via Rust native bindings in sub-millisecond time.
- **Worker Optimization:** Tuned Jest worker pool to `--maxWorkers=4` matching the 4 physical CPU cores of the AMD Ryzen 3 PRO 4450U host, avoiding hyperthread oversubscription and disk I/O thrashing with `mongodb-memory-server`.
- **Type-Aware Exception:** `ts-jest` remains available if a test suite strictly requires type-aware transformation (e.g. `const enum` inlining without emit); however, zero suites currently require this and all 19 test suites run cleanly under `@swc/jest`.

### 7.3 UTC Cron Execution & Shared Key Standardization
- **Timezone Pinning:** All `@Cron` scheduled jobs (`BillingService.drawdownMonthlyCredit`, `SchedulerService.resetDailyTrades`) are explicitly configured with `{ timeZone: 'UTC' }`.
- **Reflection Testing:** Cron options are verified via Reflect metadata (`SCHEDULE_CRON_OPTIONS`) to ensure timezone configuration survives refactors.
- **Shared Date Keying:** Subscription drawdown idempotency (`lastDrawdownDate`) and trade counter rollover both strictly utilize `getUtcDateKey()` (`YYYY-MM-DD`, UTC) from `src/config/tiers.ts` to ensure synchronized midnight cutoffs regardless of server host locale.

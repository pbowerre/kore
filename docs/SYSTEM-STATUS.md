# Full System Status Report — KoreMarkets

**Date:** 2026-11-07  
**Repository:** `koremarkets`  
**Report Type:** System Status & Exhaustive Audit (No Code Changes)

---

## 1. Architecture as built

### Backend Modules (`backend/src/`)

- **`AppModule` (`backend/src/app.module.ts:1-46`)**: Root application DI container configuring global rate limiting (`CustomThrottlerGuard` limit: 60/min) and importing all feature modules; imported by Nest bootstrap entrypoint (`backend/src/main.ts:6`); wired directly into application root.
- **`AgentEngineModule` (`backend/src/agent-engine/agent-engine.module.ts:1-39`)**: Orchestrates agent evaluation cycles, orderbook matching, reasoning context, LLM structured calls, and position lifecycle; called by `AgentEngineController` and autonomous background loop; wired into `AppModule` (`backend/src/app.module.ts:30`).
- **`AgentsModule` (`backend/src/agents/agents.module.ts:1-12`)**: Manages agent CRUD, tier constraints, risk profile persistence, and agent lifecycle state transitions; called by `AgentsController` and `AgentEngineService`; wired into `AppModule` (`backend/src/app.module.ts:27`).
- **`AuthModule` (`backend/src/auth/auth.module.ts:1-29`)**: Handles user authentication, argon2id hashing, access token signing, refresh token rotation with family reuse detection, and balance adjustments; called by `AuthController` and guards; wired into `AppModule` (`backend/src/app.module.ts:32`).
- **`BillingModule` (`backend/src/billing/billing.module.ts:1-13`)**: Manages NOWPayments crypto invoice creation, IPN webhook signature verification, subscription lifecycle, and credit balances; called by `BillingController`; wired into `AppModule` (`backend/src/app.module.ts:34`).
- **`LedgerModule` (`backend/src/ledger/ledger.module.ts:1-10`)**: Implements double-entry append-only balance accounting (Asset/Liability/Revenue/Expense) and reconciliation; called by `AuthService`, `AgentEngineService`, and maintenance scripts; wired into `AppModule` (`backend/src/app.module.ts:33`).
- **`MarketsModule` (`backend/src/markets/markets.module.ts:1-10`)**: Ingests live prediction markets from Polymarket Gamma API and persists market snapshots; called by `MarketsController` and `AgentEngineService`; wired into `AppModule` (`backend/src/app.module.ts:28`).
- **`PrismaModule` (`backend/src/prisma/prisma.module.ts:1-9`)**: Exports singleton `PrismaService` maintaining database connections and lifecycle hooks; imported by every feature module; wired into `AppModule` (`backend/src/app.module.ts:26`).
- **`RiskModule` (`backend/src/risk/risk.module.ts:1-8`)**: Evaluates trade proposals against agent risk controls and user tier hard caps; called by `AgentEngineService`; wired into `AppModule` (`backend/src/app.module.ts:29`).
- **`WaitlistModule` (`backend/src/waitlist/waitlist.module.ts:1-12`)**: Collects early access waitlist registrations with referral codes; called by `WaitlistController`; wired into `AppModule` (`backend/src/app.module.ts:31`).
- **`trading/` (`backend/src/trading/`)**: Non-module directory providing `BookFeedService`, `QuantService`, and `FillSimulator`; instantiated and exported via `AgentEngineModule` (`backend/src/agent-engine/agent-engine.module.ts:8-37`).
- **`common/` (`backend/src/common/`)**: Shared pipes (`ParseObjectIdPipe`, `ZodValidationPipe`), monetary utilities (`money.ts`), and body parsing config (`middleware.config.ts`); imported directly across controllers and main bootstrap; not a Nest module.
- **`config/` (`backend/src/config/`)**: Environment validation schema (`env.schema.ts`) and subscription tier configurations (`tiers.ts`); imported directly across services and `main.ts`; not a Nest module.
- **Orphaned / Unreachable Code**: 
  - `backend/src/agent-engine/execution-fixture.ts:1-140` resides in `src/agent-engine/` instead of `test/`; it is imported exclusively by unit tests (`execution-close.spec.ts:2`, `execution-fill.spec.ts:2`, `execution-invariant.spec.ts:2`, etc.) and has zero production callers.
  - `BillingService.drawdownMonthlyCredit` (`backend/src/billing/billing.service.ts:517-565`): Method is orphaned with no scheduled cron or background worker invoking it in production.

### Frontend Directories (`frontend/src/`)

- **`frontend/src/assets`**: Holds static media assets (`kore-logo.jpg`); imported by `frontend/src/App.tsx:22` and rendered in the application sidebar and landing pages.
- **`frontend/src/components`**: Holds global application modal components (`DeployAgentModal.tsx`, `FundWalletModal.tsx`); imported and rendered inside `AppShell` in `frontend/src/App.tsx:20-21, 302-303`.
- **`frontend/src/context`**: Provides `AuthContext.tsx` managing user JWT authentication state, active trading mode (`TEST` / `LIVE`), plan configs, and local storage tokens; wrapped around all routes in `frontend/src/App.tsx:23, 316`.
- **`frontend/src/pages`**: Contains primary view components (`Landing.tsx`, `About.tsx`, `Waitlist.tsx`, `AdminDashboard.tsx`, `Auth.tsx`, `Checkout.tsx`, `Dashboard.tsx`, `Markets.tsx`, `Portfolio.tsx`, `Profile.tsx`, `ActivityFeed.tsx`); all routed directly in `frontend/src/App.tsx:319-337`.
- **`frontend/src/pages/agents`**: Contains agent views (`AgentsList.tsx` routed at `/agents`, `CreateAgent.tsx` routed at `/agents/create`); routed in `frontend/src/App.tsx:332-333`.
- **`frontend/src/utils`**: Contains frontend monetary math and formatting helpers (`money.ts`); imported and used across `Dashboard.tsx`, `Markets.tsx`, and `Portfolio.tsx`.
- **Orphaned / Unreachable Directories**: None in frontend. Every file in `frontend/src/pages` is mapped to an active route in `App.tsx`.

---

## 2. Schema inventory

All models defined in `backend/prisma/schema.prisma:1-472` under datasource provider `mongodb`:

| Model | Purpose | Index Coverage | Written By | Unwritten / Unread Fields |
| :--- | :--- | :--- | :--- | :--- |
| **`User`** (`schema.prisma:12-41`) | Core user entity holding plan tier, credentials, cached balances | `id` (_id), `email` (@unique) | Production code (`auth.service.ts`, `billing.service.ts`, `agent-engine.service.ts`) | **Unwritten**: `tradesToday` is never incremented on trade execution; `testBalance`, `liveBalance`, `creatorEarnings` are deprecated floats with no production writers. |
| **`Wallet`** (`schema.prisma:43-55`) | External on-chain EVM address associated with user | `id` (_id), `address` (@unique) | Production code (`auth.service.ts:71`) | **Unwritten**: `balance` is deprecated float; `balanceMinor` is initialized to 0 and has no production writer (on-chain sync stubbed). |
| **`Agent`** (`schema.prisma:57-85`) | Autonomous trading bot configuration and runtime status | `id` (_id), `slug` (@unique). **Missing index on `ownerId`** | Production code (`agents.service.ts:100`, `agent-engine.service.ts:1104`) | **Unwritten**: `totalProfit` deprecated float. |
| **`AgentStrategy`** (`schema.prisma:103-115`) | Trading parameters (edge threshold, confidence, categories) | `id` (_id), `agentId` (@unique) | Production code (`agents.service.ts:111`) | None. All fields written during agent creation and read during cycle evaluation. |
| **`AgentRiskConfig`** (`schema.prisma:117-133`) | Agent risk constraints (position size, daily loss, drawdown) | `id` (_id), `agentId` (@unique) | Production code (`agents.service.ts:119`) | **Unwritten**: `maxPositionSize`, `maxDailyLoss` deprecated floats. |
| **`Market`** (`schema.prisma:135-164`) | Prediction market metadata and resolution token IDs | `id` (_id). **Missing index on `status`, `category`** | Production code (`markets.service.ts:99, 113`) | **Unwritten**: `yesPrice`, `noPrice`, `volume`, `liquidity` deprecated floats. |
| **`MarketSnapshot`** (`schema.prisma:166-184`) | Historical market price and liquidity snapshots | `id` (_id). **Missing index on `marketId`** | Production code (`markets.service.ts:24` reads; migration written) | **Unwritten in production**: `markets.service.ts` queries snapshots but never creates them in `syncLivePolymarketMarkets` (only tests and migration create). |
| **`TradeProposal`** (`schema.prisma:186-206`) | Decision proposals evaluated by risk engine and quant checks | `id` (_id). **Missing index on `agentId`, `marketId`** | Production code (`agent-engine.service.ts:515, 563, 672, etc.`) | **Unwritten**: `suggestedSize` deprecated float. |
| **`Trade`** (`schema.prisma:214-243`) | Executed or failed trades | `id` (_id), `@@index([userId, createdAt])`. **Missing index on `agentId`** | Production code (`agent-engine.service.ts:887, 1069`) | **Unwritten**: `size`, `price`, `pnl` deprecated floats. |
| **`Position`** (`schema.prisma:245-275`) | Current outcome contract inventory (YES/NO) | `id` (_id). **Missing index on `userId`, `agentId`, `status`, `marketId`** | Production code (`agent-engine.service.ts:912, 1090, 1139`) | **Unwritten**: `size`, `averageEntryPrice`, `currentPrice`, `unrealizedPnL`, `realizedPnL` deprecated floats. |
| **`ReasoningEvent`** (`schema.prisma:277-288`) | Audit logs of agent reasoning and decision steps | `id` (_id). **Missing index on `agentId`** | Production code (`agent-engine.service.ts:525, 575, etc.`) | None. All fields written during cycle execution and read by `/agents/:id/reasoning`. |
| **`WaitlistEntry`** (`schema.prisma:290-297`) | Early access registrations | `id` (_id), `email` (@unique), `referralCode` (@unique) | Production code (`waitlist.service.ts:16`) | None. Written on public waitlist signup. |
| **`MigrationRecord`** (`schema.prisma:299-304`) | Execution audit log of one-time data migrations | `id` (_id), `key` (@unique) | Maintenance scripts (`scripts/migrate-*.ts`) | None. Written upon migration completion and read as idempotency guard. |
| **`LedgerAccount`** (`schema.prisma:325-337`) | Accounts under double-entry ledger | `id` (_id), `@@unique([ownerType, ownerId, currency])` | Production code (`ledger.service.ts:114, 150`) | None. Written upon user/platform initialization and read on every balance check. |
| **`LedgerTransaction`** (`schema.prisma:339-348`) | Balanced multi-entry transaction header | `id` (_id), `idempotencyKey` (@unique) | Production code (`ledger.service.ts:352`) | None. Written on every posting; read during reconciliation. |
| **`LedgerEntry`** (`schema.prisma:350-360`) | Individual debit or credit leg linked to account | `id` (_id). **Missing indexes on `transactionId`, `accountId`** | Production code (`ledger.service.ts:360`) | None. Written on ledger posting; read on balance computation. |
| **`BookLevel`** (`schema.prisma:362-373`) | Individual orderbook price level | `id` (_id). **Missing index on `snapshotBidId`, `snapshotAskId`** | Production code (`agent-engine.service.ts:383, 391`) | None. Written during snapshot capture; read in reasoning context. |
| **`BookSnapshot`** (`schema.prisma:375-384`) | Orderbook depth snapshot | `id` (_id). **Missing index on `marketId`** | Production code (`agent-engine.service.ts:377`) | None. Written before trade simulation; read by `ReasoningContextService`. |
| **`RefreshToken`** (`schema.prisma:391-408`) | Hashed refresh credentials with rotation families | `id` (_id), `tokenHash` (@unique). **Missing index on `familyId`, `userId`** | Production code (`token.service.ts:77, 185`) | None. Written on login/refresh; read and revoked during token rotation. |
| **`Payment`** (`schema.prisma:410-432`) | NOWPayments invoice records | `id` (_id), `orderId` (@unique), `paymentId` (@unique), `@@index([userId])` | Production code (`billing.service.ts:107, 207`) | None. Written on invoice creation and updated by webhook IPN. |
| **`Subscription`** (`schema.prisma:434-449`) | User membership plan status and term dates | `id` (_id), `userId` (@unique) | Production code (`billing.service.ts:234, 451, 473`) | None. Written upon payment completion; read by portal and tier checks. |
| **`CreditBalance`** (`schema.prisma:450-458`) | Prepaid monthly subscription credits | `id` (_id), `userId` (@unique) | Production code (`billing.service.ts:256, 385, 494`) | None. Written on crypto credit purchase; read by portal and drawdown. |

---

## 3. Endpoint inventory

Comprehensive audit of all 37 HTTP endpoints in `backend/src/`:

| Method | Path | Controller | Guards | Zod / Param Schema | Throttling | Status Codes | Mutates | Flags |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/` | `AppController:8` | None | None | Global (60/min) | 200 | None | **Missing guard**, missing schema |
| `POST` | `/agents/:id/simulate` | `AgentEngineController:31` | `JwtAuthGuard`, `OwnershipGuard` | `ParseObjectIdPipe` (:id), `SimulateAgentSchema` (body) | Global (60/min) | 201, 400, 401, 403, 404 | TradeProposal, Trade, Position, Ledger, ReasoningEvent | None |
| `POST` | `/agents/:id/deploy` | `AgentEngineController:52` | `JwtAuthGuard`, `OwnershipGuard` | `ParseObjectIdPipe` (:id), `DeployAgentSchema` (body) | Global (60/min) | 201, 400, 401, 403, 404 | Agent, AgentStrategy, AgentRiskConfig | None |
| `POST` | `/agents/run-cycle` | `AgentEngineController:71` | `JwtAuthGuard` | None | `@Throttle(2, 60s)` | 201, 401 | Trades, Positions, Ledger across all agents | **Missing role guard (`@Roles('ADMIN')`)**, missing schema |
| `GET` | `/system/summary` | `AgentEngineController:77` | None | None | Global (60/min) | 200 | None | **Missing guard**, missing schema |
| `GET` | `/portfolio/positions` | `AgentEngineController:83` | `JwtAuthGuard` | None | Global (60/min) | 200, 401, 404 | None | **Missing schema on query param** |
| `GET` | `/portfolio/trades` | `AgentEngineController:92` | `JwtAuthGuard` | None | Global (60/min) | 200, 401, 404 | None | **Missing schema on query param** |
| `POST` | `/agents` | `AgentsController:14` | `JwtAuthGuard` | `CreateAgentSchema` (body) | Global (60/min) | 201, 400, 401, 402 | Agent, AgentStrategy, AgentRiskConfig | None |
| `GET` | `/agents` | `AgentsController:24` | None | None | Global (60/min) | 200 | None | **Missing guard**, missing schema on query param |
| `GET` | `/agents/feed/global` | `AgentsController:29` | None | None | Global (60/min) | 200 | None | **Missing guard**, missing schema |
| `GET` | `/agents/:id` | `AgentsController:35` | `JwtAuthGuard`, `OwnershipGuard` | `ParseObjectIdPipe` (:id) | Global (60/min) | 200, 400, 401, 403, 404 | None | None |
| `GET` | `/agents/:id/reasoning` | `AgentsController:41` | `JwtAuthGuard`, `OwnershipGuard` | `ParseObjectIdPipe` (:id) | Global (60/min) | 200, 400, 401, 403, 404 | None | None |
| `POST` | `/agents/:id/resume` | `AgentsController:47` | `JwtAuthGuard`, `OwnershipGuard` | `ParseObjectIdPipe` (:id) | Global (60/min) | 201, 400, 401, 403, 404 | Agent.status (`ACTIVE`) | None |
| `POST` | `/agents/:id/pause` | `AgentsController:53` | `JwtAuthGuard`, `OwnershipGuard` | `ParseObjectIdPipe` (:id) | Global (60/min) | 201, 400, 401, 403, 404 | Agent.status (`PAUSED`) | None |
| `POST` | `/agents/:id/stop` | `AgentsController:59` | `JwtAuthGuard`, `OwnershipGuard` | `ParseObjectIdPipe` (:id) | Global (60/min) | 201, 400, 401, 403, 404 | Agent.status (`STOPPED`) | None |
| `POST` | `/auth/signup` | `AuthController:56` | None | `SignupSchema` (body) | `@Throttle(3, 60s)` | 201, 400 | User, Wallet, RefreshToken, LedgerAccount | **Public endpoint** (no auth guard by design) |
| `POST` | `/auth/register` | `AuthController:56` | None | `SignupSchema` (body) | `@Throttle(3, 60s)` | 201, 400 | User, Wallet, RefreshToken, LedgerAccount | **Public endpoint** (alias for signup) |
| `POST` | `/auth/login` | `AuthController:72` | None | `LoginSchema` (body) | `@Throttle(5, 60s)` | 200, 400, 401 | RefreshToken, set-cookie | **Public endpoint** (keyed throttler on ip:email) |
| `POST` | `/auth/refresh` | `AuthController:87` | None | `RefreshSchema` (body) | Global (60/min) | 200, 401, 403 | RefreshToken, set-cookie | **Missing custom throttle**, public endpoint (token in cookie/body) |
| `POST` | `/auth/logout` | `AuthController:128` | None | `LogoutSchema` (body) | Global (60/min) | 200, 403 | RefreshToken (revoked), clear-cookie | **Missing custom throttle** |
| `GET` | `/auth/me` | `AuthController:163` | `JwtAuthGuard` | None | Global (60/min) | 200, 401 | None | Missing schema |
| `PATCH` | `/users/:id/mode` | `AuthController:169` | `JwtAuthGuard`, `OwnershipGuard` | `ParseObjectIdPipe` (:id), `UpdateModeSchema` (body) | Global (60/min) | 200, 400, 401, 404 | User.mode | None |
| `PATCH` | `/users/:id/plan` | `AuthController:178` | `JwtAuthGuard`, `OwnershipGuard` | `ParseObjectIdPipe` (:id), `UpdatePlanSchema` (body) | Global (60/min) | 200, 400, 401, 404 | User.plan | None |
| `POST` | `/users/:id/deposit` | `AuthController:188` | `JwtAuthGuard`, `OwnershipGuard` | `ParseObjectIdPipe` (:id), `DepositSchema` (body) | Global (60/min) | 201, 400, 401, 404 | LedgerTransaction, LedgerEntry, User balance | None |
| `POST` | `/users/:id/withdraw` | `AuthController:198` | `JwtAuthGuard`, `OwnershipGuard` | `ParseObjectIdPipe` (:id), `WithdrawSchema` (body) | Global (60/min) | 201, 400, 401, 404 | LedgerTransaction, LedgerEntry, User balance | None |
| `GET` | `/admin/users` | `AuthController:208` | `JwtAuthGuard`, `RolesGuard` (`ADMIN`) | None | Global (60/min) | 200, 401, 403 | None | Missing schema |
| `GET` | `/admin/users/:id` | `AuthController:215` | `JwtAuthGuard`, `RolesGuard` (`ADMIN`) | `ParseObjectIdPipe` (:id) | Global (60/min) | 200, 400, 401, 403, 404 | None | None |
| `PATCH` | `/admin/users/:id` | `AuthController:222` | `JwtAuthGuard`, `RolesGuard` (`ADMIN`) | `ParseObjectIdPipe` (:id), `AdminUpdateUserSchema` (body) | Global (60/min) | 200, 400, 401, 403, 404 | User fields | None |
| `POST` | `/billing/invoice` | `BillingController:21` | `JwtAuthGuard` | `CreateInvoiceSchema` (body) | Global (60/min) | 201, 400, 401, 502 | Payment (waiting) | None |
| `POST` | `/billing/webhook` | `BillingController:31` | None | None (Raw HMAC Verification) | Global (60/min) | 200, 400, 403 | Payment, Subscription, CreditBalance, User.plan | **Missing guard** (secured by HMAC header), missing schema |
| `POST` | `/billing/portal` | `BillingController:43` | `JwtAuthGuard` | None | Global (60/min) | 200, 401 | None | **Missing schema** |
| `POST` | `/billing/cancel` | `BillingController:50` | `JwtAuthGuard` | None | Global (60/min) | 200, 400, 401 | Subscription.cancelAtPeriodEnd | **Missing schema** |
| `GET` | `/markets` | `MarketsController:11` | None | None | Global (60/min) | 200 | Syncs markets if DB count = 0 | **Missing guard**, missing schema |
| `POST` | `/markets/seed` | `MarketsController:18` | `JwtAuthGuard` | None | `@Throttle(20, 60s)` | 201, 401 | Market, MarketSnapshot | **Missing role guard (`@Roles('ADMIN')`)**, missing schema |
| `GET` | `/markets/:id` | `MarketsController:23` | None | `ParseObjectIdPipe` (:id) | Global (60/min) | 200, 400, 404 | None | **Missing guard** (public endpoint by design) |
| `POST` | `/waitlist` | `WaitlistController:14` | None | `JoinWaitlistSchema` (body) | Global (60/min) | 201, 400, 409 | WaitlistEntry | **Missing guard** (public endpoint by design) |
| `GET` | `/waitlist/count` | `WaitlistController:23` | None | None | Global (60/min) | 200 | None | **Missing guard**, missing schema |
| `GET` | `/waitlist/admin` | `WaitlistController:31` | `JwtAuthGuard`, `RolesGuard` (`ADMIN`) | None | Global (60/min) | 200, 401, 403 | None | Missing schema |

---

## 4. Feature status matrix

| Capability | Status | File:Line Evidence | Actual Behaviour Description |
| :--- | :---: | :--- | :--- |
| **Market ingestion** | **WORKING** | [`backend/src/markets/markets.service.ts:35-139`](file:///backend/src/markets/markets.service.ts#L35-L139) | Syncs active markets from Polymarket Gamma API, extracts `yesTokenId`/`noTokenId`, rejects markets missing either token ID. |
| **CLOB book feed** | **WORKING** | [`backend/src/trading/book-feed.service.ts:113-226`](file:///backend/src/trading/book-feed.service.ts#L113-L226) | Queries `clob.polymarket.com/book`, sorts asks ascending & bids descending, converts prices to integer mills. |
| **Book cache** | **PARTIAL** | [`backend/src/trading/book-feed.service.ts:47, 117-120`](file:///backend/src/trading/book-feed.service.ts#L47) | In-memory 10s TTL cache works per-instance, but is not shared across multi-instance containers. |
| **Host breaker** | **WORKING** | [`backend/src/trading/book-feed.service.ts:56-93, 123-125`](file:///backend/src/trading/book-feed.service.ts#L56-L93) | Host-level circuit breaker trips open after 5 consecutive CLOB failures with 60s cooldown. |
| **LLM chain** | **WORKING** | [`backend/src/agent-engine/agent-engine.service.ts:1283-1380`](file:///backend/src/agent-engine/agent-engine.service.ts#L1283-L1380) | Cascades across primary, secondary, and tertiary models on error or timeout; falls back to deterministic heuristic. |
| **Per-model breakers** | **WORKING** | [`backend/src/agent-engine/circuit-breaker.ts:1-118`](file:///backend/src/agent-engine/circuit-breaker.ts#L1-L118) | Tripping threshold of 3 model failures opens circuit for 30s while tracking provider-wide failures separately. |
| **Grounding payload** | **WORKING** | [`backend/src/agent-engine/reasoning-context.service.ts:189-212`](file:///backend/src/agent-engine/reasoning-context.service.ts#L189-L212) | Compact 97-token JSON payload built entirely from database reads and orderbook snapshots. |
| **NO book fetch** | **WORKING** | [`backend/src/agent-engine/reasoning-context.service.ts:153-187`](file:///backend/src/agent-engine/reasoning-context.service.ts#L153-L187) | Attempts fetch for `noTokenId`; on failure falls back to derived book (`1000 - price`) and logs exactly once per cycle. |
| **Structured output** | **WORKING** | [`backend/src/agent-engine/structured-output.service.ts:50-147`](file:///backend/src/agent-engine/structured-output.service.ts#L50-L147) | Enforces schema constraints (`json_schema` for Groq, `responseSchema` for Gemini) returning typed `AgentDecision`. |
| **Zod validation** | **WORKING** | [`backend/src/agent-engine/structured-output.service.ts:95, 134`](file:///backend/src/agent-engine/structured-output.service.ts#L95) | Validates raw LLM JSON; on error formats field-level errors and triggers a single structured retry. |
| **Drift rejection** | **WORKING** | [`backend/src/trading/quant.service.ts:131-141`](file:///backend/src/trading/quant.service.ts#L131-L141) | Recomputes edge deterministically against book snapshot; rejects with `EDGE_DRIFT` if LLM claims > 2% deviation. |
| **Intent gate** | **WORKING** | [`backend/src/agent-engine/intent-gate.service.ts:56-75`](file:///backend/src/agent-engine/intent-gate.service.ts#L56-L75) | Fast regex/keyword classifier intercepts out-of-domain requests with 0 model calls and returns standard constraint. |
| **Token bucket** | **WORKING** | [`backend/src/agent-engine/cost-control.service.ts:16-75, 163-173`](file:///backend/src/agent-engine/cost-control.service.ts#L16-L75) | Rate limits each model to 8,000 tokens/minute ceiling; halts model calls when capacity is exhausted. |
| **Edge-band skip** | **WORKING** | [`backend/src/agent-engine/agent-engine.service.ts:621-629`](file:///backend/src/agent-engine/agent-engine.service.ts#L621-L629) | Evaluates edge against target; if > 15 points outside band, generates deterministic proposal skipping LLM. |
| **Global cycle** | **PARTIAL** | [`backend/src/agent-engine/agent-engine.service.ts:92-108, 317-338`](file:///backend/src/agent-engine/agent-engine.service.ts#L92-L108) | Background 60s timer runs all active agents; in-memory `isCycleRunning` flag is non-functional across multi-instance nodes. |
| **Risk engine** | **WORKING** | [`backend/src/risk/risk.service.ts:30-127`](file:///backend/src/risk/risk.service.ts#L30-L127) | Validates agent status, max drawdown, open positions limit, and clamps position sizes to user tier caps. |
| **Fill simulator** | **WORKING** | [`backend/src/trading/fill-simulator.ts:42-180`](file:///backend/src/trading/fill-simulator.ts#L42-L180) | Pure deterministic orderbook matching; walks levels in price order, computes VWAP, slippage, and fees. |
| **Partial fills** | **WORKING** | [`backend/src/trading/fill-simulator.ts:169-178`](file:///backend/src/trading/fill-simulator.ts#L169-L178) | Flags `partial: true` when available book depth is less than requested notional and fills available depth. |
| **Ledger posting** | **WORKING** | [`backend/src/ledger/ledger.service.ts:470-568`](file:///backend/src/ledger/ledger.service.ts#L470-L568) | Posts balanced double-entry transactions (Asset cash debit, fee credit, liability debit) with idempotency keys. |
| **Reconcile** | **WORKING** | [`backend/src/ledger/ledger.service.ts:900-964`](file:///backend/src/ledger/ledger.service.ts#L900-L964) | Verifies user cached balances equal ledger entries sum, checks zero-sum solvency, and matches position costs to cash spent. |
| **Mark-to-market** | **WORKING** | [`backend/src/agent-engine/agent-engine.service.ts:1128-1152`](file:///backend/src/agent-engine/agent-engine.service.ts#L1128-L1152) | Recomputes `unrealizedPnLMinor` from `qtyMilli` and best bid, caching integer mills on `Position`. |
| **Close path** | **WORKING** | [`backend/src/agent-engine/agent-engine.service.ts:988-1110`](file:///backend/src/agent-engine/agent-engine.service.ts#L988-L1110) | Matches inventory against opposite orderbook bids, books proceeds to user cash and diff to PnL account, sets `CLOSED`. |
| **Eight rejection codes** | **WORKING** | [`backend/src/agent-engine/execution-rejections.spec.ts:40-286`](file:///backend/src/agent-engine/execution-rejections.spec.ts#L40-L286) | Persists proposals with status `REJECTED` and canonical codes: `EDGE_BELOW_MIN`, `CONFIDENCE_BELOW_MIN`, `RISK_POSITION_LIMIT`, `RISK_DRAWDOWN`, `RISK_OPEN_LIMIT`, `INSUFFICIENT_BALANCE`, `STALE_BOOK`, `CROSSED_BOOK`. |
| **Auth** | **WORKING** | [`backend/src/auth/auth.service.ts:35-155`](file:///backend/src/auth/auth.service.ts#L35-L155) | User registration with argon2id hashing, login authentication, and JWT signing with 15-minute access expiration. |
| **Refresh rotation** | **WORKING** | [`backend/src/auth/token.service.ts:101-267`](file:///backend/src/auth/token.service.ts#L101-L267) | SHA-256 hashed refresh tokens rotated inside a transaction with 10s grace window and family-wide revocation on reuse. |
| **Ownership guard** | **WORKING** | [`backend/src/auth/guards/ownership.guard.ts:12-73`](file:///backend/src/auth/guards/ownership.guard.ts#L12-L73) | Validates ObjectId format, checks resource `ownerId === req.user.sub`, returns 404 on cross-tenant probes. |
| **Role guard** | **WORKING** | [`backend/src/auth/guards/roles.guard.ts:12-38`](file:///backend/src/auth/guards/roles.guard.ts#L12-L38) | Restricts endpoints decorated with `@Roles(...)` to matching user roles; returns 403 on mismatch. |
| **Throttling** | **WORKING** | [`backend/src/auth/guards/custom-throttler.guard.ts:5-22`](file:///backend/src/auth/guards/custom-throttler.guard.ts#L5-L22) | Custom throttler guard keys IP for unauthenticated routes, `ip:email` for login, and `user:<id>` for JWT sessions. |
| **Tier config** | **WORKING** | [`backend/src/config/tiers.ts:18-60`](file:///backend/src/config/tiers.ts#L18-L60) | Central config defining `FREE` ($100 cap, 2 trades/day), `PREMIUM` ($250 cap), and `PREMIUM_PLUS` ($1,000 cap). |
| **Tier enforcement** | **WORKING** | [`backend/src/agents/agents.service.ts:33-68`](file:///backend/src/agents/agents.service.ts#L33-L68) | Returns 402 on specialty mismatch, advanced risk without Plus, or exceeding custom agent caps. |
| **Daily trade counter** | **PARTIAL** | [`backend/src/agent-engine/agent-engine.service.ts:730-764`](file:///backend/src/agent-engine/agent-engine.service.ts#L730-L764) | Enforces limit by counting executed trades on UTC date; however, `User.tradesToday` column in database is never incremented. |
| **Agent creation** | **WORKING** | [`backend/src/agents/agents.service.ts:19-133`](file:///backend/src/agents/agents.service.ts#L19-L133) | Creates agent with strategy and risk config scoped to `req.user.sub`; clamps position size to tier limit. |
| **Agent lifecycle** | **WORKING** | [`backend/src/agents/agents.service.ts:164-169`](file:///backend/src/agents/agents.service.ts#L164-L169) | Transitions agent state between `ACTIVE`, `PAUSED`, and `STOPPED` via authenticated endpoints. |
| **Portfolio endpoints** | **WORKING** | [`backend/src/agent-engine/agent-engine.controller.ts:83-98`](file:///backend/src/agent-engine/agent-engine.controller.ts#L83-L98) | Returns user-scoped positions and trade history; returns 404 if client passes mismatched `userId`. |
| **Admin endpoints** | **WORKING** | [`backend/src/auth/auth.controller.ts:208-228`](file:///backend/src/auth/auth.controller.ts#L208-L228) | Protected by `RolesGuard` (`ADMIN`); allows viewing all users and updating roles/plans/balances. |
| **Billing invoice** | **WORKING** | [`backend/src/billing/billing.service.ts:49-128`](file:///backend/src/billing/billing.service.ts#L49-L128) | Generates NOWPayments sandbox invoice with price derived exclusively from `tiers.ts`; stores `Payment` in `waiting`. |
| **Billing webhook** | **WORKING** | [`backend/src/billing/billing.service.ts:135-216`](file:///backend/src/billing/billing.service.ts#L135-L216) | Validates raw body HMAC-SHA512 against secret; idempotent forward status processing ignores replays. |
| **Subscription lifecycle**| **WORKING** | [`backend/src/billing/billing.service.ts:220-285`](file:///backend/src/billing/billing.service.ts#L220-L285) | Upserts `Subscription` and `CreditBalance`, extends `periodEnd`, upgrades `User.plan` immediately upon payment. |
| **Credit drawdown** | **PARTIAL** | [`backend/src/billing/billing.service.ts:517-565`](file:///backend/src/billing/billing.service.ts#L517-L565) | Decrements months remaining and transitions to `PAST_DUE` then `EXPIRED`; **NOT CALLED BY ANY PRODUCTION TRIGGER**. |
| **Refund handling** | **WORKING** | [`backend/src/billing/billing.service.ts:377-407`](file:///backend/src/billing/billing.service.ts#L377-L407) | Deducts credited months, clamps credit at 0, and if 0 sets subscription to `EXPIRED` and plan to `FREE`. |

---

## 5. Test inventory

All 23 test suites passing in `backend/src/` (160 tests, 0 skipped, 0 failing):

| Suite | File Path | Tests | Assertions | What It Actually Proves |
| :--- | :--- | :---: | :---: | :--- |
| **Execution Close** | [`src/agent-engine/execution-close.spec.ts`](file:///backend/src/agent-engine/execution-close.spec.ts) | 2 | 10 | Realized PnL equals net proceeds minus cost basis; ledger credit/debit matches closed position. |
| **Book Feed** | [`src/trading/book-feed.spec.ts`](file:///backend/src/trading/book-feed.spec.ts) | 12 | 39 | Real Polymarket CLOB book parsing, sort order, empty book handling, timeout cap, and host breaker trips. |
| **Execution Invariants** | [`src/agent-engine/execution-invariant.spec.ts`](file:///backend/src/agent-engine/execution-invariant.spec.ts) | 3 | 12 | Solvency conservation equation holds; mark-to-market recomputes unrealized PnL at current bid. |
| **Phase A2 Security** | [`src/agent-engine/phase-a2-security.spec.ts`](file:///backend/src/agent-engine/phase-a2-security.spec.ts) | 11 | 42 | Ownership isolation, 404 anti-enumeration response, malformed ObjectId rejection, NO book single warn log. |
| **Execution Fill** | [`src/agent-engine/execution-fill.spec.ts`](file:///backend/src/agent-engine/execution-fill.spec.ts) | 2 | 8 | Size splitting across orderbook levels preserves exact integer `costMinor`. |
| **Completeness** | [`src/agent-engine/completeness.spec.ts`](file:///backend/src/agent-engine/completeness.spec.ts) | 3 | 15 | Full agent execution cycle operates strictly in integer minor units; balances remain integral. |
| **Auth Phase 2.5** | [`src/auth/auth-phase2-5.spec.ts`](file:///backend/src/auth/auth-phase2-5.spec.ts) | 10 | 33 | 10s token refresh grace window, cross-site origin verification, and CLI admin promotion script. |
| **Grounding & Struct Output** | [`src/agent-engine/grounding-and-structured-output.spec.ts`](file:///backend/src/agent-engine/grounding-and-structured-output.spec.ts) | 8 | 24 | Context payload is under 100 tokens (97 measured); Zod validation retry cycle formats field errors. |
| **Billing Sandbox** | [`src/billing/billing.sandbox.spec.ts`](file:///backend/src/billing/billing.sandbox.spec.ts) | 18 | 65 | NOWPayments invoice creation, HMAC signature verification, credit drawdown, grace period, and Invariant 8. |
| **Ledger Service** | [`src/ledger/ledger.service.spec.ts`](file:///backend/src/ledger/ledger.service.spec.ts) | 7 | 28 | Double-entry transaction balance, zero-sum solvency, idempotent posting, and transfer debit/credits. |
| **Execution Rejections** | [`src/agent-engine/execution-rejections.spec.ts`](file:///backend/src/agent-engine/execution-rejections.spec.ts) | 8 | 32 | All 8 canonical rejection codes persist `TradeProposal` with `status: 'REJECTED'` and rule metadata. |
| **Phase D AI Layer** | [`src/agent-engine/phase-d-ai-layer.spec.ts`](file:///backend/src/agent-engine/phase-d-ai-layer.spec.ts) | 8 | 26 | Intent gate 0-model intercept, `EDGE_DRIFT` rejection, token bucket rate limiter, and proposal cache TTL. |
| **Auth Phase 2** | [`src/auth/auth-phase2.spec.ts`](file:///backend/src/auth/auth-phase2.spec.ts) | 17 | 41 | Argon2id verification, JWT rotation family reuse detection, rate limiter IP:email tracking. |
| **Price Mills Migration** | [`src/common/price-mills-migration.spec.ts`](file:///backend/src/common/price-mills-migration.spec.ts) | 1 | 12 | Price migration multiplies minor prices x10 into mills idempotently with `MigrationRecord` guard. |
| **Phase B Tiers** | [`src/config/phase-b-tiers.spec.ts`](file:///backend/src/config/phase-b-tiers.spec.ts) | 13 | 48 | Tier specialty restrictions, custom agent limits, position size clamping, and daily trade enforcement. |
| **Minor Migration** | [`src/common/minor-migration.spec.ts`](file:///backend/src/common/minor-migration.spec.ts) | 2 | 8 | Float-to-minor migration script runs idempotently without altering existing integral data. |
| **Portfolio Leak** | [`src/agent-engine/portfolio-leak.spec.ts`](file:///backend/src/agent-engine/portfolio-leak.spec.ts) | 5 | 18 | Multi-tenant isolation: user cannot view or mutate another user's positions or trade history. |
| **LLM Chain** | [`src/agent-engine/llm-chain.spec.ts`](file:///backend/src/agent-engine/llm-chain.spec.ts) | 7 | 21 | Model circuit breaker tripping threshold (3 failures) and primary-to-secondary model fallback. |
| **Fill Simulator** | [`src/trading/fill-simulator.spec.ts`](file:///backend/src/trading/fill-simulator.spec.ts) | 8 | 27 | Pure orderbook walking, VWAP calculation, fee rounding, and Monte Carlo randomized book tests. |
| **Prisma Harness** | [`src/prisma/prisma-harness.spec.ts`](file:///backend/src/prisma/prisma-harness.spec.ts) | 4 | 8 | In-memory MongoMemoryReplSet connection lifecycle and database teardown. |
| **Money Math** | [`src/common/money.spec.ts`](file:///backend/src/common/money.spec.ts) | 8 | 26 | Boundary conditions (20M shares x 999 mills), Int32 limits, `calculateSizeMinor` precision. |
| **App Controller** | [`src/app.controller.spec.ts`](file:///backend/src/app.controller.spec.ts) | 1 | 1 | Health check endpoint returns "Hello World!". |
| **Tiers Config** | [`src/config/tiers.spec.ts`](file:///backend/src/config/tiers.spec.ts) | 1 | 4 | Tier constants structure, limit hierarchy, and date formatting key. |

### Files in `src/` at 0% Line Coverage

1. `backend/src/app.module.ts`: 0% (Nest root DI wiring module)
2. `backend/src/main.ts`: 0% (Nest bootstrap entrypoint)
3. `backend/src/agent-engine/agent-engine.module.ts`: 0% (DI module wiring)
4. `backend/src/agents/agents.module.ts`: 0% (DI module wiring)
5. `backend/src/auth/auth.module.ts`: 0% (DI module wiring)
6. `backend/src/ledger/ledger.module.ts`: 0% (DI module wiring)
7. `backend/src/markets/markets.module.ts`: 0% (DI module wiring)
8. `backend/src/risk/risk.module.ts`: 0% (DI module wiring)
9. `backend/src/waitlist/waitlist.module.ts`: 0% (DI module wiring)

*(Note: In NestJS, DI declaration modules instantiated at bootstrap are not executed in isolated unit test harnesses).*

### Public Methods with No Direct Test

1. **`MarketsService.findOne(id: string)`** ([`backend/src/markets/markets.service.ts:21`](file:///backend/src/markets/markets.service.ts#L21)): Not invoked in test suites.
2. **`MarketsController.findAll()`** ([`backend/src/markets/markets.controller.ts:12`](file:///backend/src/markets/markets.controller.ts#L12)): No HTTP controller test.
3. **`MarketsController.findOne(id: string)`** ([`backend/src/markets/markets.controller.ts:24`](file:///backend/src/markets/markets.controller.ts#L24)): No HTTP controller test.
4. **`WaitlistController.join(...)`** ([`backend/src/waitlist/waitlist.controller.ts:14`](file:///backend/src/waitlist/waitlist.controller.ts#L14)): No unit test asserting waitlist join flow.
5. **`WaitlistController.count()`** ([`backend/src/waitlist/waitlist.controller.ts:23`](file:///backend/src/waitlist/waitlist.controller.ts#L23)): No test.
6. **`WaitlistController.admin()`** ([`backend/src/waitlist/waitlist.controller.ts:31`](file:///backend/src/waitlist/waitlist.controller.ts#L31)): No test.
7. **`WaitlistService.join(name, email, referredBy)`** ([`backend/src/waitlist/waitlist.service.ts:12`](file:///backend/src/waitlist/waitlist.service.ts#L12)): No test.
8. **`WaitlistService.getCount()`** ([`backend/src/waitlist/waitlist.service.ts:39`](file:///backend/src/waitlist/waitlist.service.ts#L39)): No test.
9. **`WaitlistService.getAll()`** ([`backend/src/waitlist/waitlist.service.ts:47`](file:///backend/src/waitlist/waitlist.service.ts#L47)): No test.
10. **`BillingService.grantAdminSubscription(...)`** ([`backend/src/billing/billing.service.ts:462`](file:///backend/src/billing/billing.service.ts#L462)): Administrative bypass subscription grant has no test.
11. **`LedgerService.postCorrection(...)`** ([`backend/src/ledger/ledger.service.ts:966`](file:///backend/src/ledger/ledger.service.ts#L966)): Manual correction entry posting has no test.

---

## 6. Invariant compliance

### Invariant 1: AI never writes the ledger
- **Status:** **PASS**
- **Evidence:** In [`backend/src/agent-engine/agent-engine.service.ts:1283-1460`](file:///backend/src/agent-engine/agent-engine.service.ts#L1283-L1460), LLM outputs are restricted to `AgentDecision` (`action`, `confidence`, `estimatedProbability`, `rationale`). The decision is strictly validated against risk limits and simulated against orderbook levels in [`fill-simulator.ts:42-180`](file:///backend/src/trading/fill-simulator.ts#L42-L180). Only deterministic TypeScript code invokes [`LedgerService.postExecutionFill`](file:///backend/src/ledger/ledger.service.ts#L470). The LLM possesses no credentials, database access, or parameter control over ledger postings.

### Invariant 2: Rejections always persisted with a code
- **Status:** **PASS**
- **Evidence:** In [`backend/src/agent-engine/agent-engine.service.ts:518, 567, 675, 698, 744, 784, 800, 841`](file:///backend/src/agent-engine/agent-engine.service.ts#L518), every rejection path writes a `TradeProposal` with `status: 'REJECTED'`, a non-null `failureCode`, and a corresponding `ReasoningEvent`. All 8 canonical codes are verified by [`backend/src/agent-engine/execution-rejections.spec.ts:40-286`](file:///backend/src/agent-engine/execution-rejections.spec.ts#L40-L286).

### Invariant 3: Integer minor units throughout; no float money
- **Status:** **PASS**
- **Evidence:** All monetary database columns in active production code use integer units: `mills` for prices, `cents` (minor units) for balances and position costs, and integer USD for volume/liquidity ([`backend/prisma/schema.prisma:1`](file:///backend/prisma/schema.prisma#L1)). Deprecated float fields are no longer written by production services ([`backend/src/auth/auth.service.ts:53-67`](file:///backend/src/auth/auth.service.ts#L53-L67)). Arithmetic in [`common/money.ts`](file:///backend/src/common/money.ts) and [`trading/fill-simulator.ts`](file:///backend/src/trading/fill-simulator.ts) uses BigInt and integer rounding.

### Invariant 4: Append-only audit trail
- **Status:** **PASS**
- **Evidence:** A codebase scan confirms zero calls to `prisma.ledgerEntry.delete`, `prisma.ledgerEntry.update`, `prisma.ledgerTransaction.delete`, or `prisma.ledgerTransaction.update` in production code. Deletions occur solely in unit test setup teardown ([`backend/src/ledger/ledger.service.spec.ts:23-24`](file:///backend/src/ledger/ledger.service.spec.ts#L23-L24)). Corrections are posted via balanced append-only compensating entries via `postCorrection` ([`backend/src/ledger/ledger.service.ts:966`](file:///backend/src/ledger/ledger.service.ts#L966)).

### Invariant 5: Every external call has timeout, retry, breaker
- **Status:** **FAIL**
- **Evidence:**
  1. [`backend/src/markets/markets.service.ts:38`](file:///backend/src/markets/markets.service.ts#L38): Unbounded `fetch('https://gamma-api.polymarket.com/markets?...')` has **no `AbortSignal.timeout`**, **no retry loop**, and **no circuit breaker**.
  2. [`backend/src/billing/billing.service.ts:82`](file:///backend/src/billing/billing.service.ts#L82): NOWPayments invoice `fetch(apiUrl, ...)` has **no `AbortSignal.timeout`**, **no retry loop**, and **no circuit breaker**.

### Invariant 6: TypeScript strict, no new `any`
- **Status:** **FAIL**
- **Evidence:** While `strict: true` is enabled in [`backend/tsconfig.json:15`](file:///backend/tsconfig.json#L15), the codebase contains **167 instances of `: any` and `as any`** across production files, including:
  - Controller request handlers: [`agent-engine.controller.ts:34, 55, 84, 93`](file:///backend/src/agent-engine/agent-engine.controller.ts#L34), [`agents.controller.ts:16`](file:///backend/src/agents/agents.controller.ts#L16), [`billing.controller.ts:23, 34`](file:///backend/src/billing/billing.controller.ts#L23).
  - Service methods: `create(createAgentDto: any)` ([`agents.service.ts:19`](file:///backend/src/agents/agents.service.ts#L19)), `updateStatus(id, status: any)` ([`agents.service.ts:164`](file:///backend/src/agents/agents.service.ts#L164)), `processIpnEvent(payload: any)` ([`billing.service.ts:162`](file:///backend/src/billing/billing.service.ts#L162)), `tx?: any` ([`token.service.ts:69`](file:///backend/src/auth/token.service.ts#L69)).

### Invariant 7: Every endpoint has a Zod schema and guard
- **Status:** **FAIL**
- **Evidence:**
  - **Endpoints missing guards**: `POST /agents/run-cycle` and `POST /markets/seed` lack `RolesGuard` (`ADMIN`). Unauthenticated public routes without guards include `GET /`, `GET /system/summary`, `GET /agents`, `GET /agents/feed/global`, `GET /markets`, `GET /markets/:id`, `POST /waitlist`, `GET /waitlist/count`.
  - **Endpoints missing Zod schemas**: `POST /agents/run-cycle`, `POST /markets/seed`, `POST /billing/portal`, `POST /billing/cancel`, `GET /portfolio/positions` (unvalidated `userId` query), `GET /portfolio/trades` (unvalidated `userId` query), `GET /agents` (unvalidated `role` query).

### Invariant 8: Billing never touches the ledger
- **Status:** **PASS**
- **Evidence:** `BillingService` ([`backend/src/billing/billing.service.ts:1-567`](file:///backend/src/billing/billing.service.ts#L1-L567)) does not import `LedgerService`, inject `LedgerService`, or mutate `LedgerAccount`, `LedgerTransaction`, or `LedgerEntry`. It mutates only `Payment`, `Subscription`, `CreditBalance`, and `User.plan`. Verified by automated test in [`backend/src/billing/billing.sandbox.spec.ts:503-524`](file:///backend/src/billing/billing.sandbox.spec.ts#L503-L524).

### Invariant 9: Caller identity only from `req.user.sub`
- **Status:** **PASS**
- **Evidence:** All mutating and user-scoped endpoints obtain identity strictly from `req.user.sub`:
  - `agents.controller.ts:20`: `const userId = req.user.sub;`
  - `agent-engine.controller.ts:40, 59`: Explicitly checks `body.userId !== req.user.sub` and throws 400 Bad Request if client attempts to pass a different ID.
  - `billing.controller.ts:27, 45, 52`: `const userId = req.user.sub;`
  - `auth.controller.ts:165`: `req.user.sub;` all user resource routes (`/users/:id/*`) are guarded by `OwnershipGuard` verifying `id === req.user.sub`.

---

## 7. Every outstanding marker

All outstanding markers located across codebase:

1. **`backend/src/auth/auth.controller.ts:183`**:
   `// UNVERIFIED: real billing in Phase 5`
2. **`backend/src/auth/auth.controller.ts:193`**:
   `// FAKE: real chain verification in Phase 6`
3. **`backend/src/auth/token.service.ts:196`**:
   `// SECURITY DECISION: successorToken is the single plaintext credential at rest.`
4. **`backend/src/ledger/ledger.service.ts:331`**:
   `* @deprecated Use totalClientLiability instead.`
5. **`backend/prisma/schema.prisma:1`**:
   `// TYPE DECISION: Monetary fields are Int: price fields in mills (1 USD = 1,000 mills), balance/cost/size/pnl fields in cents (minor), volumeUsd and liquidityUsd in whole dollars. No BigInt, no Decimal, no floats. 6-decimal USDC conversion happens only at the Phase 6 chain boundary.`
6. **`backend/prisma/schema.prisma:21`**: `// DEPRECATED: read testBalanceMinor`
7. **`backend/prisma/schema.prisma:25`**: `// DEPRECATED: read liveBalanceMinor`
8. **`backend/prisma/schema.prisma:29`**: `// DEPRECATED: read creatorEarningsMinor`
9. **`backend/prisma/schema.prisma:47`**: `// DEPRECATED: read balanceMinor`
10. **`backend/prisma/schema.prisma:69`**: `// DEPRECATED: read totalProfitMinor`
11. **`backend/prisma/schema.prisma:120`**: `// DEPRECATED: read maxPositionSizeMinor`
12. **`backend/prisma/schema.prisma:123`**: `// DEPRECATED: read maxDailyLossMinor`
13. **`backend/prisma/schema.prisma:141`**: `// DEPRECATED: read yesPriceMillis`
14. **`backend/prisma/schema.prisma:145`**: `// DEPRECATED: read noPriceMillis`
15. **`backend/prisma/schema.prisma:148`**: `// DEPRECATED: read volumeUsd`
16. **`backend/prisma/schema.prisma:151`**: `// DEPRECATED: read liquidityUsd`
17. **`backend/prisma/schema.prisma:169`**: `// DEPRECATED: read yesPriceMillis`
18. **`backend/prisma/schema.prisma:172`**: `// DEPRECATED: read noPriceMillis`
19. **`backend/prisma/schema.prisma:175`**: `// DEPRECATED: read volumeUsd`
20. **`backend/prisma/schema.prisma:178`**: `// DEPRECATED: read liquidityUsd`
21. **`backend/prisma/schema.prisma:195`**: `// DEPRECATED: read suggestedSizeMinor`
22. **`backend/prisma/schema.prisma:220`**: `// DEPRECATED: read sizeMinor`
23. **`backend/prisma/schema.prisma:224`**: `// DEPRECATED: read priceMillis`
24. **`backend/prisma/schema.prisma:227`**: `// DEPRECATED: read pnlMinor`
25. **`backend/prisma/schema.prisma:253`**: `// DEPRECATED: read sizeMinor`
26. **`backend/prisma/schema.prisma:257`**: `// DEPRECATED: read averageEntryPriceMillis`
27. **`backend/prisma/schema.prisma:260`**: `// DEPRECATED: read currentPriceMillis`
28. **`backend/prisma/schema.prisma:263`**: `// DEPRECATED: read unrealizedPnLMinor`
29. **`backend/prisma/schema.prisma:266`**: `// DEPRECATED: read realizedPnLMinor`
30. **`backend/prisma/schema.prisma:399`**:
   `// SECURITY DECISION: successorToken is the single plaintext credential at rest, stored strictly within the 10s grace window to allow concurrent in-flight clients to receive their successor pair without family revocation. It is nulled when the successor is consumed.`

---

## 8. Environment and configuration

Inventory of all environment variables across backend source and configuration files:

| Environment Variable | Purpose | Required | Present in `.env.example` | Present in `env.schema.ts` | Flags |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **`DATABASE_URL`** | MongoDB connection URI | Yes | Yes (line 4) | Yes (line 4) | None |
| **`JWT_SECRET`** | Secret key for signing access tokens (min 32 chars) | Yes | Yes (line 9) | Yes (line 5) | None |
| **`PORT`** | HTTP server listening port | No (default: 3000) | Yes (line 6) | Yes (line 6) | None |
| **`NODE_ENV`** | Execution environment mode | No (default: development) | Yes (line 1) | Yes (line 10) | None |
| **`ADMIN_SECRET`** | Secret for promotional CLI scripts | No (default: koreai-admin-secret-2026) | Yes (line 10) | Yes (line 7) | None |
| **`COOKIE_CROSS_SITE`** | Enables `sameSite: none` for cross-origin cookies | No (default: false) | Yes (line 11) | Yes (line 9) | None |
| **`CORS_ORIGIN`** | Comma-separated list of allowed origins | No | Yes (line 12) | Yes (line 8) | None |
| **`GROQ_API_KEY`** | API key for Groq LLM inference | No | Yes (line 16) | Yes (line 11) | None |
| **`GEMINI_API_KEY`** | API key for Google Gemini inference | No | Yes (line 17) | Yes (line 12) | None |
| **`LLM_PRIMARY`** | Primary pinned model identifier | No | Yes (line 20) | Yes (line 13) | None |
| **`LLM_SECONDARY`** | Secondary fallback model identifier | No | Yes (line 21) | Yes (line 14) | None |
| **`LLM_TERTIARY`** | Tertiary fallback model identifier | No | Yes (line 23) | Yes (line 15) | None |
| **`NOWPAYMENTS_API_KEY`** | API key for NOWPayments crypto gateway | No (default: sandbox key) | **NO** | Yes (line 16) | **Documented in code but missing from `.env.example`** |
| **`NOWPAYMENTS_IPN_SECRET`**| HMAC secret for validating webhook signatures | No (default: sandbox secret) | **NO** | Yes (line 17) | **Documented in code but missing from `.env.example`** |
| **`NOWPAYMENTS_SANDBOX`** | Toggle sandbox vs production gateway URL | No (default: true) | **NO** | Yes (line 18) | **Documented in code but missing from `.env.example`** |
| **`NOWPAYMENTS_IPN_URL`** | Callback URL sent to invoice API | No | **NO** | **NO** | **Undocumented in `.env.example` and omitted from `env.schema.ts`** |
| **`AI_PROVIDER`** | Selector for AI provider | No | Yes (line 15) | **NO** | **Documented in `.env.example` but UNUSED in code** |
| **`EXECUTION_PROVIDER`** | Selector for execution engine | No | Yes (line 26) | **NO** | **Documented in `.env.example` but UNUSED in code** |
| **`WEB_APP_URL`** | Frontend web application URL | No | Yes (line 27) | **NO** | **Documented in `.env.example` but UNUSED in backend code** |

---

## 9. Scripts

Audit of all 10 maintenance and migration scripts under `backend/scripts/`:

| Script File | What It Mutates | Idempotent | Marker Key | Run Against Live Atlas? |
| :--- | :--- | :---: | :--- | :---: |
| **`backfill-minor.ts`** | `User`, `Wallet`, `Agent`, `AgentRiskConfig`, `Market`, `MarketSnapshot`, `TradeProposal`, `Trade`, `Position` (populates minor fields from legacy floats) | Yes | `migration:minor:v1` | **YES** (Applied at `2026-11-02T11:26:19.301Z`, 996 proposals, 846 trades) |
| **`backfill-volume-usd.ts`** | `Market.volumeUsd`, `Market.liquidityUsd`, `MarketSnapshot.volumeUsd`, `MarketSnapshot.liquidityUsd` | Yes | `migration:volume-usd:v1` | **YES** (Applied at `2026-11-02T11:48:46.467Z`, 30 markets) |
| **`hash-passwords.ts`** | Updates unhashed `User.password` with argon2id and sets `passwordAlgo: 'argon2id'` | Yes | `migration:hash-passwords:v1` | **YES** (Applied at `2026-11-04T15:16:36.844Z`) |
| **`migrate-ledger-opening-balances.ts`** | Creates Platform Treasury & Fee `LedgerAccount`, User cash `LedgerAccount`, opening balance `LedgerTransaction` & `LedgerEntry` | Yes | `migration:ledger-open:v1` | **YES** (Applied at `2026-11-02T15:56:38.313Z`, $35,000 opened) |
| **`migrate-price-mills.ts`** | Multiplies minor prices x10 to mills on `Market`, `MarketSnapshot`, `Trade`, `Position`, `BookLevel` | Yes | `migration:price-mills:v1` | **NO** (Marker absent from live Atlas database) |
| **`promote-admin.ts`** | Sets `User.role = Role.ADMIN` for targeted email | Yes | None | **NO** (Live users remain `USER`) |
| **`reconcile-ledger.ts`** | Read-only verification sweep of all user balances, platform accounts, and position costs | Yes | None | **YES** (Executed live: 3 user accounts checked, 0 mismatches, 0 sum) |
| **`seed-and-close-lifecycle.ts`** | Seeds test user `lifecycle-trader@kore.test`, agent, executes order, marks-to-market, and closes position | Yes | `lifecycle-seed-v1` | **YES** (User `lifecycle-trader@kore.test` present in live Atlas with closed trades) |
| **`verify-minor.ts`** | Read-only check comparing float columns with minor integer columns | Yes | None | **YES** (Used in Phase 1 verification) |
| **`verify-volume-usd.ts`** | Read-only check comparing float volume with integer `volumeUsd` | Yes | None | **YES** (Used in Phase 1 verification) |

---

## 10. Known defects

Ranked in descending order of blast radius:

### 1. High Blast Radius — Unbounded Network Calls
- **Locations:** [`backend/src/markets/markets.service.ts:38`](file:///backend/src/markets/markets.service.ts#L38) (`fetch('https://gamma-api.polymarket.com/...')`), [`backend/src/billing/billing.service.ts:82`](file:///backend/src/billing/billing.service.ts#L82) (`fetch(apiUrl, ...)` to NOWPayments).
- **Defect:** Network calls lack an `AbortSignal.timeout`, retry loop, and circuit breaker.
- **Impact:** An upstream latency spike or outage on Polymarket Gamma or NOWPayments hangs the executing Node.js event loop thread indefinitely, exhausting socket connections and causing widespread gateway timeouts (504).

### 2. High Blast Radius — Missing Database Secondary Indexes in MongoDB
- **Locations:** [`backend/prisma/schema.prisma:350-360`](file:///backend/prisma/schema.prisma#L350-L360) (`LedgerEntry`), [`schema.prisma:245-275`](file:///backend/prisma/schema.prisma#L245-L275) (`Position`), [`schema.prisma:62`](file:///backend/prisma/schema.prisma#L62) (`Agent`), [`schema.prisma:216`](file:///backend/prisma/schema.prisma#L216) (`Trade`), [`schema.prisma:394-395`](file:///backend/prisma/schema.prisma#L394-L395) (`RefreshToken`).
- **Defect:** In MongoDB via Prisma, foreign keys do not automatically create indexes. `LedgerEntry` has no index on `accountId` or `transactionId`; `Position` has no index on `userId`, `agentId`, or `status`; `Agent` has no index on `ownerId`; `RefreshToken` has no index on `familyId`.
- **Impact:** Ledger reconciliation (`balanceOf`), position queries (`getPositions`), and token family revocations perform full collection scans (COLLSCAN) across the database. As transaction volume accumulates, database CPU and RAM spike, leading to query timeouts and database deadlocks.

### 3. High Blast Radius — Orphaned Credit Drawdown Worker
- **Location:** [`backend/src/billing/billing.service.ts:517-565`](file:///backend/src/billing/billing.service.ts#L517-L565) (`drawdownMonthlyCredit`).
- **Defect:** The monthly subscription credit decrement and expiration logic is defined in `BillingService` but has zero callers in production code (no Nest `@Cron()`, no setInterval, no queue job).
- **Impact:** Subscriptions never decrement prepaid months, never transition to `PAST_DUE`, and never expire. Users who paid for a single month receive perpetual subscription access indefinitely.

### 4. High Blast Radius — Missing Role Guards on Mutating Endpoints
- **Locations:** [`backend/src/agent-engine/agent-engine.controller.ts:71`](file:///backend/src/agent-engine/agent-engine.controller.ts#L71) (`POST /agents/run-cycle`), [`backend/src/markets/markets.controller.ts:18`](file:///backend/src/markets/markets.controller.ts#L18) (`POST /markets/seed`).
- **Defect:** Endpoints are protected by `JwtAuthGuard` but lack `@Roles('ADMIN')` and `RolesGuard`.
- **Impact:** Any regular registered user with a valid JWT can invoke `POST /agents/run-cycle` to trigger trading loops across all system and other users' agents, or invoke `POST /markets/seed` to trigger external market scraping.

### 5. Medium Blast Radius — Silent Clamping on Agent Creation & Arithmetic Bounds
- **Locations:** [`backend/src/agents/agents.service.ts:91-96`](file:///backend/src/agents/agents.service.ts#L91-L96), [`backend/src/common/money.ts:85-90`](file:///backend/src/common/money.ts#L85-L90).
- **Defect:** When a user requests a `maxPositionSize` exceeding their plan limit, `AgentsService.create` silently overrides the requested value to `tier.maxPositionMinor` with a logger warning rather than returning 400 Bad Request or 402 Payment Required. In `money.ts`, `calculateSizeMinor` silently clamps overflows to `INT32_MAX`.
- **Impact:** Client applications are misled regarding the configured agent position parameters without explicit error feedback.

### 6. Medium Blast Radius — Stale / Unmaintained Schema Field `User.tradesToday`
- **Location:** [`backend/prisma/schema.prisma:28`](file:///backend/prisma/schema.prisma#L28), [`backend/src/agent-engine/agent-engine.service.ts:730-764`](file:///backend/src/agent-engine/agent-engine.service.ts#L730-L764).
- **Defect:** `User.tradesToday` is never updated when trades execute. `AgentEngineService` evaluates daily limits by counting rows in the `Trade` table directly over UTC boundaries.
- **Impact:** The frontend reads `user.tradesToday` from `/auth/me` and permanently displays `0 / 2` trades in the user dashboard and sidebar, regardless of how many trades were executed today.

### 7. Medium Blast Radius — Swallowed Errors in Background Loops and Sync
- **Locations:** [`backend/src/agent-engine/agent-engine.service.ts:332-334`](file:///backend/src/agent-engine/agent-engine.service.ts#L332-L334), [`backend/src/markets/markets.service.ts:135-138`](file:///backend/src/markets/markets.service.ts#L135-L138).
- **Defect:** `runAllActiveCycles` catches agent cycle errors with a logger warning and continues; `syncLivePolymarketMarkets` catches ingestion errors and returns an error object without raising an HTTP exception.
- **Impact:** Failed agent executions fail silently in background sweeps, masking underlying provider or database failures from monitoring systems.

### 8. Medium Blast Radius — In-Memory Concurrency Locks Across Horizontal Instances
- **Locations:** [`backend/src/agent-engine/agent-engine.service.ts:318`](file:///backend/src/agent-engine/agent-engine.service.ts#L318) (`isCycleRunning`), [`backend/src/trading/book-feed.service.ts:47`](file:///backend/src/trading/book-feed.service.ts#L47) (`cache`), [`backend/src/agent-engine/cost-control.service.ts:82, 86`](file:///backend/src/agent-engine/cost-control.service.ts#L82).
- **Defect:** State locks, book caches, and token buckets are stored in memory variables within the Node.js process.
- **Impact:** Running behind a multi-container load balancer causes instances to execute cycles simultaneously, duplicating trades and multiplying external API token limits.

### 9. Medium Blast Radius — Missing `migration:price-mills:v1` on Live Production Atlas
- **Location:** MongoDB Atlas Database (`MigrationRecord` collection).
- **Defect:** Live Atlas database has applied `migration:minor:v1`, `volume-usd:v1`, and `ledger-open:v1`, but `migration:price-mills:v1` has not been applied.
- **Impact:** Legacy orderbook levels, positions, or markets created prior to the mills refactor that rely on `priceMillis` remain in unmigrated states.

---

## 11. Production readiness

| Category | Status | Specific Blocker |
| :--- | :---: | :--- |
| **Real money on the line** | **NOT READY** | On-chain EVM wallet settlement is stubbed (`auth.controller.ts:193` marked `// FAKE: real chain verification in Phase 6`); Polymarket live order placement is unintegrated (`EXECUTION_PROVIDER="mock"`); missing database indexes on `LedgerEntry` risk database latency under real trading volume; unbounded `fetch()` calls in `MarketsService` and `BillingService`. |
| **Load-balanced multi-instance** | **NOT READY** | Concurrency mutex `this.isCycleRunning` is an in-memory process variable (`agent-engine.service.ts:318`); orderbook cache (`book-feed.service.ts:47`) and token rate limiter buckets (`cost-control.service.ts:86`) are in-memory Maps; no distributed job scheduler (Redis/BullMQ) is wired. |
| **Cold start** | **READY** | Application initializes cleanly; Prisma and MongoMemoryReplSet / Atlas connections establish under 3 seconds; `onModuleInit` background loop is protected by try-catch. |
| **Atlas failover** | **NOT READY** | While Prisma connects using `retryWrites=true&w=majority`, `withRetry` in `agent-engine.service.ts:111` retries only write conflicts (P2034/112), not primary election connection drops (`MongoNetworkError`); health check endpoint `GET /` does not probe database connectivity. |
| **Secrets rotation** | **NOT READY** | `JWT_SECRET` verification is static (`jwt.util.ts:14`); rotating the secret immediately invalidates all active sessions with no grace period; plaintext `successorToken` is temporarily stored in database during rotation window (`token.service.ts:196`). |
| **Backup / Restore** | **NOT READY** | Automated point-in-time recovery testing and restore runbooks are absent from the repository; disaster recovery verification has never been validated against a staging restore. |
| **Observability** | **NOT READY** | Zero OpenTelemetry, Prometheus, or structured JSON logging infrastructure; no liveness/readiness health probes (`/healthz`) to verify database status or circuit breaker states; errors log to standard console with no alerting webhooks. |

---

## 12. What is genuinely required next

Ordered list of concrete technical requirements closing defects identified in this report:

1. **Apply `migrate-price-mills.ts` to Live MongoDB Atlas Cluster**
   - **Closes Defect:** Defect 9 (Missing `migration:price-mills:v1` on Atlas).
   - **What Breaks Today:** Stored markets and historical positions created prior to mills migration contain minor unit prices, causing a 10x calculation mismatch in VWAP and PnL.
2. **Add Missing Indexes to `backend/prisma/schema.prisma`**
   - **Closes Defect:** Defect 2 (Missing database secondary indexes in MongoDB).
   - **What Breaks Today:** `LedgerEntry` searches on `accountId`, position lookups on `userId`/`status`, and token revocations perform full collection scans, degrading response times and causing database write timeouts under production scale.
3. **Add Timeout, Retries, and Breaker to External `fetch()` Calls**
   - **Closes Defect:** Defect 1 (Unbounded network calls in `MarketsService` and `BillingService`).
   - **What Breaks Today:** An outage or network timeout on Polymarket Gamma API or NOWPayments hangs the executing Node.js event loop thread indefinitely.
4. **Implement Scheduled Cron Job for `BillingService.drawdownMonthlyCredit`**
   - **Closes Defect:** Defect 3 (Orphaned credit drawdown worker).
   - **What Breaks Today:** Prepaid crypto subscriptions never decrement months, never transition to `PAST_DUE`, and never expire, granting users permanent free access.
5. **Add `RolesGuard` and `@Roles('ADMIN')` to Mutating Endpoints**
   - **Closes Defect:** Defect 4 (Missing role guards on `POST /agents/run-cycle` and `POST /markets/seed`).
   - **What Breaks Today:** Any registered user can trigger platform-wide execution cycles or re-seed markets.
6. **Maintain `User.tradesToday` on Execution or Derive Dynamically in Profile**
   - **Closes Defect:** Defect 6 (Stale schema field `User.tradesToday`).
   - **What Breaks Today:** User dashboard and sidebar permanently display `0 / 2` trades used, failing to reflect actual daily activity.
7. **Replace Silent Clamping with Validation Errors on Agent Creation**
   - **Closes Defect:** Defect 5 (Silent clamping on agent creation).
   - **What Breaks Today:** Users creating agents with position sizes exceeding their tier are silently capped without error feedback explaining tier restrictions.
8. **Replace In-Memory Locks with Distributed Redis/BullMQ Locks**
   - **Closes Defect:** Defect 8 (In-memory concurrency locks across horizontal instances).
   - **What Breaks Today:** Deploying behind a load balancer causes duplicate trade executions and multiplies token limit consumption across instances.
9. **Add Health Check Endpoint (`/healthz`) Probing Database & Circuit Breakers**
   - **Closes Defect:** Observability & Atlas Failover gap.
   - **What Breaks Today:** Container orchestrators and load balancers route traffic to unresponsive instances that have lost database connectivity.

---

## Verbatim outputs

### `npm run verify` output

```
> backend@0.0.1 verify
> tsc --noEmit && npm test


> backend@0.0.1 test
> node --max-old-space-size=4096 node_modules/jest/bin/jest.js --maxWorkers=50%

[Nest] 23172  - 11/07/2026, 2:48:42 AM    WARN [BookFeedService] Polymarket CLOB host circuit breaker OPENED after 5 consecutive failures
[Nest] 23172  - 11/07/2026, 2:48:42 AM     LOG [MarketsService] Fetching live prediction markets from Polymarket Gamma API...
[Nest] 23172  - 11/07/2026, 2:48:42 AM    WARN [MarketsService] Rejected market "Invalid Market Missing Tokens Array" at ingestion: missing yesTokenId or noTokenId
[Nest] 23172  - 11/07/2026, 2:48:42 AM    WARN [MarketsService] Rejected market "Invalid Market Missing NO Token" at ingestion: missing yesTokenId or noTokenId
[Nest] 23172  - 11/07/2026, 2:48:42 AM     LOG [MarketsService] Successfully synced 1 live markets from Polymarket.
PASS src/agent-engine/execution-close.spec.ts (5.468 s)
[Nest] 23172  - 11/07/2026, 2:48:42 AM    WARN [AgentEngineService] Circuit breaker OPEN for [groq/qwen/qwen3.8-27b], skipping
[Nest] 23172  - 11/07/2026, 2:48:42 AM    WARN [AgentEngineService] Circuit breaker OPEN for [google/gemini-3.5-flash], skipping
[Nest] 23172  - 11/07/2026, 2:48:42 AM    WARN [AgentEngineService] Circuit breaker OPEN for [groq/openai/gpt-oss-20b], skipping
PASS src/trading/book-feed.spec.ts (5.73 s)
[Nest] 31004  - 11/07/2026, 2:48:43 AM    WARN [AgentEngineService] Database write conflict on attempt 1. Retrying in 21ms...
[Nest] 31004  - 11/07/2026, 2:48:43 AM    WARN [AgentEngineService] Database write conflict on attempt 2. Retrying in 34ms...
[Nest] 31004  - 11/07/2026, 2:48:43 AM    WARN [AgentEngineService] Database write conflict on attempt 1. Retrying in 31ms...
PASS src/agent-engine/execution-invariant.spec.ts (6.006 s)
[Nest] 31004  - 11/07/2026, 2:48:43 AM    WARN [AgentEngineService] Database write conflict on attempt 2. Retrying in 50ms...
[Nest] 31004  - 11/07/2026, 2:48:43 AM    WARN [AgentEngineService] Database write conflict on attempt 3. Retrying in 24ms...
PASS src/agent-engine/phase-a2-security.spec.ts (6.332 s)
[Nest] 31004  - 11/07/2026, 2:48:43 AM    WARN [ReasoningContextService] Cycle [6aee837bfbec1cbd6c7d34c8]: Real NO book fetch failed for token no-token-fallback, falling back to derived NO book from YES: Polymarket CLOB timeout
PASS src/agent-engine/execution-fill.spec.ts
PASS src/agent-engine/completeness.spec.ts
PASS src/auth/auth-phase2-5.spec.ts
  ● Console

    console.log
      [promote-admin] Successfully promoted "admin-candidate@kore.test" to ADMIN.

      at promoteUserToAdmin (../scripts/promote-admin.ts:32:11)

    console.log
      [promote-admin] User "admin-candidate@kore.test" is already an ADMIN (idempotent).

      at promoteUserToAdmin (../scripts/promote-admin.ts:22:13)

PASS src/agent-engine/grounding-and-structured-output.spec.ts
  ● Console

    console.log
      [Token Probe 3.2] Real Market Payload Token Count: 97 tokens (JSON length: 338 chars)

      at Object.<anonymous> (agent-engine/grounding-and-structured-output.spec.ts:196:15)

[Nest] 38232  - 11/07/2026, 2:48:46 AM    WARN [StructuredOutputService] Zod schema validation failed on attempt 1 for [groq/qwen/qwen3.8-27b]:
"confidence": expected number, got string
[Nest] 38232  - 11/07/2026, 2:48:46 AM    WARN [StructuredOutputService] Zod schema validation failed on attempt 1 for [groq/qwen/qwen3.8-27b]:
"action": Invalid option: expected one of "BUY_YES"|"BUY_NO"|"HOLD"
[Nest] 38232  - 11/07/2026, 2:48:48 AM     LOG [IntentGateService] Intent gate: prompt matched out-of-domain keywords [poem, write me]. Zero model calls invoked.
[Nest] 38232  - 11/07/2026, 2:48:48 AM     LOG [CostControlService] Cache invalidated for mkt_cache_test_1:BUY_YES:500: volume moved by 26.0% (>= 25%)
[Nest] 38232  - 11/07/2026, 2:48:48 AM    WARN [CostControlService] Token bucket exhausted for model [groq/qwen/qwen3.8-27b]. 8,000/min ceiling reached. Halting calls.
PASS src/billing/billing.sandbox.spec.ts (5.394 s)
PASS src/ledger/ledger.service.spec.ts
PASS src/agent-engine/execution-rejections.spec.ts
PASS src/agent-engine/phase-d-ai-layer.spec.ts (5.408 s)
PASS src/auth/auth-phase2.spec.ts
[Nest] 36220  - 11/07/2026, 2:48:52 AM    WARN [AgentsService] Agent creation: requested maxPositionSize $500 (50000 minor) exceeds FREE tier limit $100 (10000 minor). Clamping to tier limit.
PASS src/common/price-mills-migration.spec.ts
  ● Console

    console.log
      --- Starting Price Mills Migration (migration:price-mills:v1) ---

      at runPriceMillsMigration (../scripts/migrate-price-mills.ts:18:11)

    console.log
      [Migration] Market: migrated 1 records.

      at runPriceMillsMigration (../scripts/migrate-price-mills.ts:70:13)

    console.log
      [Migration] MarketSnapshot: migrated 0 records.

      at runPriceMillsMigration (../scripts/migrate-price-mills.ts:94:13)

    console.log
      [Migration] Trade: migrated 1 records.

      at runPriceMillsMigration (../scripts/migrate-price-mills.ts:124:13)

    console.log
      [Migration] Position: migrated 1 records.

      at runPriceMillsMigration (../scripts/migrate-price-mills.ts:148:13)

    console.log
      [Migration] BookLevel: migrated 1 records.

      at runPriceMillsMigration (../scripts/migrate-price-mills.ts:178:13)

    console.log
      --- Migration migration:price-mills:v1 Completed Successfully ---

      at runPriceMillsMigration (../scripts/migrate-price-mills.ts:193:13)

    console.log
      --- Starting Price Mills Migration (migration:price-mills:v1) ---

      at runPriceMillsMigration (../scripts/migrate-price-mills.ts:18:11)

    console.log
      [Guard] Migration "migration:price-mills:v1" was already applied at 2026-11-07T01:48:53.774Z. Aborting execution to prevent duplicate processing. Pass force=true to override.

      at runPriceMillsMigration (../scripts/migrate-price-mills.ts:26:13)

PASS src/config/phase-b-tiers.spec.ts
PASS src/common/minor-migration.spec.ts
PASS src/agent-engine/portfolio-leak.spec.ts
PASS src/agent-engine/llm-chain.spec.ts
[Nest] 31004  - 11/07/2026, 2:48:55 AM    WARN [AgentEngineService] Circuit breaker OPEN for [groq/qwen/qwen3.8-27b], skipping
[Nest] 31004  - 11/07/2026, 2:48:55 AM    WARN [AgentEngineService] Circuit breaker OPEN for [google/gemini-3.5-flash], skipping
PASS src/trading/fill-simulator.spec.ts
  ● Console

    console.log
      [Property Test 1.5a] Max per-level rounding error observed across 200 randomized books: 0 cents

      at Object.<anonymous> (trading/fill-simulator.spec.ts:236:13)

PASS src/prisma/prisma-harness.spec.ts
PASS src/common/money.spec.ts
PASS src/app.controller.spec.ts
PASS src/config/tiers.spec.ts

Test Suites: 23 passed, 23 total
Tests:       160 passed, 160 total
Snapshots:   0 total
Time:        20.229 s, estimated 40 s
Ran all test suites.
```

### `reconcile-ledger.ts` output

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


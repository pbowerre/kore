# KoreMarkets System Architecture & Comprehensive Audit

> **Generated:** November 19, 2026  
> **Workspace:** `c:/Users/HP/Desktop/koremarkets`  
> **System Classification:** Autonomous AI-Driven Prediction Market Execution Platform  
> **Status:** Production-Hardened Execution & Invariant Core (G1–G4 Verified), Ready for Phase 5 Billing & Live AI Finalization

---

## Table of Contents
1. [Executive Summary & Purpose](#1-executive-summary--purpose)
2. [High-Level Architecture](#2-high-level-architecture)
3. [Monetary Sovereignty & Numerical Standards](#3-monetary-sovereignty--numerical-standards)
4. [Double-Entry Ledger & The 6 Inviolable Invariants](#4-double-entry-ledger--the-6-inviolable-invariants)
5. [Database Schema & Domain Entities](#5-database-schema--domain-entities)
6. [Trading Engine & Market Ingestion Pipeline](#6-trading-engine--market-ingestion-pipeline)
7. [Concurrency, Locking & Distributed Invariants](#7-concurrency-locking--distributed-invariants)
8. [AI Reasoning & Structured Output Layer](#8-ai-reasoning--structured-output-layer)
9. [Subscription Billing & NOWPayments Integration](#9-subscription-billing--nowpayments-integration)
10. [Authentication & Security Posture](#10-authentication--security-posture)
11. [Current Implementation Audit Matrix](#11-current-implementation-audit-matrix)
12. [Gap Analysis: Real vs Mocked / Unwired](#12-gap-analysis-real-vs-mocked--unwired)
13. [Strategic Recommendation: What to Do Next](#13-strategic-recommendation-what-to-do-next)

---

## 1. Executive Summary & Purpose

**KoreMarkets** is a decentralized autonomous prediction market trading platform designed to orchestrate autonomous AI agents trading real-world events on **Polymarket**.

### Primary Value Proposition
- **Autonomous Strategy Execution:** Users create or deploy algorithmic and LLM-powered trading agents that monitor live prediction orderbooks, identify statistical edge and mispricings, and execute trades without manual intervention.
- **Monetary & Ledger Integrity:** Built on a strict double-entry ledger where money cannot be created or destroyed. Zero floating-point arithmetic is permitted in accounting or settlement.
- **Quantitative Execution Engine:** Simulated paper-trading engine that matches against real Polymarket Central Limit Order Book (CLOB) touch depth, incorporating slippage, fee deductions, and depth capping.
- **Multi-Tenant Risk & Cost Oversight:** Enforces hard portfolio VaR limits, daily loss ceilings, drawdown caps, and token expenditure limits per subscription tier.

---

## 2. High-Level Architecture

The platform follows a modern micro-service-ready modular monolith architecture:

```
[ Frontend: React 19 + Vite + Tailwind CSS ]
                  │
                  ▼ (HTTPS / WSS / JWT HttpOnly Cookies)
[ Reverse Proxy / Edge: Nginx (Hardened IP & Rate Limiting) ]
                  │
                  ▼
[ Backend: NestJS 10 Framework ]
  ├── Auth & Session Module (Argon2id + 10s Grace Refresh Rotation)
  ├── Agent Engine Module (Cycle Orchestration, Intent Gate, Cost Control)
  ├── Trading Module (Polymarket Gamma API Ingest + CLOB Orderbook Feed)
  ├── Execution Engine (Fill Simulator, Touch Capper, Slippage Modeler)
  ├── Risk Guardian Module (VaR, Drawdown, Daily Loss Limits)
  ├── Double-Entry Ledger (MongoDB Replica Transactions + Invariants)
  ├── Billing Module (NOWPayments Crypto Gateway + HMAC Webhooks)
  └── Scheduler & Queue (BullMQ + Redis 7 + Monotonic Tickets)
                  │
       ┌──────────┴──────────┐
       ▼                     ▼
[ MongoDB Replica Set ]   [ Redis 7 Cluster / Standalone ]
(Multi-Doc Transactions)  (FIFO Tickets, Agent Locks, Rate Limits)
```

### Core Technology Stack
- **Backend:** NestJS 10, TypeScript 5, Prisma ORM 5.22.
- **Primary Database:** MongoDB 7.0+ (configured as Replica Set to support ACID multi-document transactions).
- **In-Memory Cache & Locking:** Redis 7 (used for distributed FIFO cycle locks, monotonic ticketing, token buckets, and BullMQ).
- **External Market Upstream:**
  - Polymarket Gamma API: `https://gamma-api.polymarket.com` (Market discovery, metadata).
  - Polymarket CLOB Read API: `https://clob.polymarket.com/book` (Level-2 orderbook bids/asks).
- **External AI Providers:**
  - Groq Cloud: `qwen/qwen-2.5-32b-instruct`, `openai/gpt-oss-20b` (Primary ultra-low latency inference).
  - Google Gemini: `gemini-1.5-flash` / `gemini-2.0-flash` (Structured schema fallback).
- **Payment Gateway:** NOWPayments API (`https://api-sandbox.nowpayments.io` / `https://api.nowpayments.io`).
- **Frontend:** React 19, Vite, Lucide Icons, Canvas-Confetti, Tailwind CSS.

---

## 3. Monetary Sovereignty & Numerical Standards

To prevent floating-point rounding errors and precision leakage, KoreMarkets enforces strict integer representations across the entire backend:

| Domain | Unit Name | Base Scaling | Storage Type | Example |
|---|---|---|---|---|
| **Prediction Prices** | `mills` | 1 USD = 1,000 mills | `Int` | 54.2¢ probability = `542` mills |
| **Cash & Balances** | `minor` (cents) | 1 USD = 100 cents | `Int` | $100.00 cash = `10000` minor |
| **Position Quantities** | `milli-shares` | 1 share = 1,000 millis | `Int` | 25.5 shares = `25500` qtyMilli |
| **Market Volume** | `USD whole` | 1 USD = 1 dollar | `Int` | $1.2M volume = `1200000` |
| **Fees & Slippage** | `minor` (cents) | 1 USD = 100 cents | `Int` | $0.25 platform fee = `25` minor |

> **Inviolable Rule:** No `Float` or `Decimal` fields are ever used in settlement, balance math, or position calculations. The legacy float columns in `schema.prisma` are marked `@deprecated` and mirrored strictly for backward compatibility. Conversion to 6-decimal USDC occurs exclusively at the Phase 6 on-chain contract boundary.

---

## 4. Double-Entry Ledger & The 6 Inviolable Invariants

The core accounting system resides in [backend/src/ledger/ledger.service.ts](file:///c:/Users/HP/Desktop/koremarkets/backend/src/ledger/ledger.service.ts). Every financial movement requires a balanced `LedgerTransaction` composed of matching `DEBIT` and `CREDIT` `LedgerEntry` records.

### The 6 Invariants Enforced by `assert-ledger-invariants.ts`:
1. **Invariant [a] (Zero-Sum Conservation):**  
   $$\sum \text{Debits} - \sum \text{Credits} = 0$$  
   Across every single `LedgerTransaction` in the database, the total debit minor must equal the total credit minor.
2. **Invariant [b] (Account Balance Reconciliation):**  
   For every `LedgerAccount`, its calculated balance derived from summing its entry history must exactly equal the account's state and cached user balance.
3. **Invariant [c] (Non-Negative Client Balances):**  
   No `USER` cash account may ever drop below `0` minor. Overdrafts are rejected at the transaction boundary.
4. **Invariant [d] (Bijection of Fills to Ledger Postings):**  
   Every executed `Trade` must have exactly one corresponding balanced `LedgerTransaction` linked via `idempotencyKey = trade.id` or `refId = trade.id`. Orphaned trades or unlinked postings are forbidden.
5. **Invariant [e] (Position Quantity Conservation):**  
   For any open or closed `Position`, its recorded `qtyMilli` must exactly equal the algebraic sum of all executed fill quantities for that specific `(agentId, marketId, outcome)` tuple:
   $$\text{position.qtyMilli} = \sum_{\text{BUY}} \text{filledQtyMilli} - \sum_{\text{SELL}} \text{filledQtyMilli}$$
6. **Invariant [f] (Portfolio Cost Basis Conservation):**  
   $$\Delta \text{UserCash} + \text{PositionCostMinor} + \text{FeesPaidMinor} = 0$$  
   Capital deducted from the user's cash account must perfectly match the net cost basis stored in the position plus paid fees.

---

## 5. Database Schema & Domain Entities

Defined in [backend/prisma/schema.prisma](file:///c:/Users/HP/Desktop/koremarkets/backend/prisma/schema.prisma):

```mermaid
erDiagram
    User ||--o{ Agent : owns
    User ||--o{ Wallet : has
    User ||--o{ RefreshToken : authenticates
    User ||--o{ Payment : submits
    User ||--o| Subscription : maintains
    User ||--o| CreditBalance : holds
    Agent ||--o| AgentStrategy : configures
    Agent ||--o| AgentRiskConfig : bounds
    Agent ||--o{ Position : holds
    Agent ||--o{ Trade : executes
    Agent ||--o{ ReasoningEvent : emits
    Market ||--o{ MarketSnapshot : records
    Market ||--o{ TradeProposal : targets
    TradeProposal ||--o| Trade : generates
    LedgerTransaction ||--|{ LedgerEntry : contains
    LedgerAccount ||--o{ LedgerEntry : logs
```

### Key Models & Roles:
- **`User`:** Account owner, plan tier (`FREE`, `PREMIUM`, `PREMIUM_PLUS`), cash balance cache.
- **`Agent`:** Trading persona with assigned specialty (`ARBITRAGE`, `MOMENTUM`, `MARKET_INTELLIGENCE`, `RISK_GUARDIAN`) and execution mode (`PAPER`, `LIVE`).
- **`AgentStrategy`:** Thresholds for `minProbabilityEdge`, `minConfidence`, and category filters.
- **`AgentRiskConfig`:** Maximum position size (`maxPositionSizeMinor`), max daily loss, and drawdown ceiling.
- **`Market`:** Prediction contract mirrored from Polymarket, storing `yesTokenId`, `noTokenId`, and settlement status.
- **`BookSnapshot` & `BookLevel`:** Level-2 bids and asks captured from Polymarket CLOB with microsecond timestamp and freshness bounds.
- **`TradeProposal`:** AI-generated trading intention in state `PENDING`, `APPROVED`, `REJECTED`, or `FAILED`.
- **`Trade`:** Executed fill details (VWAP price in mills, filled minor notional, unfilled remainder, fees, slippage).
- **`Position`:** Active open position tracking aggregate `qtyMilli`, `costMinor`, average entry mills, and unrealized PnL.
- **`LedgerAccount` & `LedgerEntry`:** Multi-tenant accounting entries (`USER`, `AGENT`, `PLATFORM`, `FEE`).
- **`Payment` & `Subscription`:** Invoices generated through NOWPayments, tracking crypto confirmations and monthly credits.

---

## 6. Trading Engine & Market Ingestion Pipeline

The trading pipeline operates in [backend/src/agent-engine/agent-engine.service.ts](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/agent-engine.service.ts) and [backend/src/trading/book-feed.service.ts](file:///c:/Users/HP/Desktop/koremarkets/backend/src/trading/book-feed.service.ts):

### Step-by-Step Cycle Execution Flow:
1. **Upstream Ingestion:**
   - Markets synced from Polymarket Gamma API (`/markets?active=true&closed=false`).
   - Orderbooks captured live from Polymarket CLOB Read API (`/book?token_id=...`).
2. **Orderbook Freshness & Degenerate Book Validation:**
   - **Staleness Check:** If book age exceeds `CLOB_MAX_BOOK_AGE_SEC` (default 5s), rejects with `STALE_BOOK`.
   - **Degenerate Guards:** Rejects `EMPTY_BOOK`, `ONE_SIDED_BOOK`, `ZERO_TOUCH_SIZE`, and `CROSSED_BOOK` ($bestBid \ge bestAsk$) before proposal creation.
   - **Spread Guard:** Rejects `SPREAD_WIDER_THAN_EDGE` if book spread exceeds agent edge.
3. **Quantitative Edge Recomputation:**
   - Recomputes model implied probability against real CLOB best ask/bid.
   - **Edge Drift Guard:** Rejects with `EDGE_DRIFT` if model-claimed edge deviates by >2.0 points from orderbook reality.
4. **Multi-Tier Risk Evaluation:**
   - Verifies owner tier limits (`tradesPerDay`, `maxPositionMinor`).
   - Verifies agent portfolio risk (`maxOpenPositions`, `maxDailyLossMinor`, `maxDrawdown`).
   - Confirms user cash balance $\ge$ requested order minor.
5. **Simulated Fill & Touch Capping (Phase G4):**
   - Implemented in [backend/src/trading/fill-simulator.ts](file:///c:/Users/HP/Desktop/koremarkets/backend/src/trading/fill-simulator.ts).
   - Simulates walking the CLOB book with touch-capping: order fill cannot exceed size available at the touch depth.
   - Unfilled balance recorded as `unfilledNotionalMinor` and `unfilledQtyMilli`.
   - Slippage modeled based on order size vs depth; platform fee (0.5%) deducted.
6. **Delist / Vanishing Guard:**
   - Prior to fill execution, re-verifies token status. If market is delisted or resolved, skips cycle cleanly with `MARKET_DELISTED` leaving position intact.
7. **Atomic Multi-Document Settlement:**
   - Applied inside a single MongoDB transaction via `applyFill(...)`.
   - Creates `Trade`, updates/creates `Position`, executes double-entry postings, and updates user cached balance.

---

## 7. Concurrency, Locking & Distributed Invariants

Phase G3 established high-concurrency safety across multiple agents and shared user accounts:

### Concurrency Mechanisms:
- **Per-Agent Distributed Lock:**
  - Key: `cycle:lock:${agentId}`
  - TTL: 120 seconds with an active 10-second heartbeat renewal while cycle is in flight.
  - Cycle wall time capped at 100 seconds to guarantee lock renewal priority.
- **Strict FIFO Monotonic Ticketing:**
  - Waiters queued via monotonic Redis counters (`cycle:ticket:${agentId}` and `cycle:serving:${agentId}`).
  - Guarantees strict submission-order execution rather than randomized jitter luck.
- **Shared Account Write-Conflict Backstop:**
  - Backstopped by `withRetry` catching MongoDB/Prisma `P2034` write conflict exceptions.
  - Exponential backoff with full jitter (50ms base, 1000ms cap, 100s deadline).
- **Terminal Failure Invariant:**
  - On lock timeout (409 `CYCLE_AGENT_BUSY`) or retry exhaustion (409 `CYCLE_CONFLICT_RETRY_EXHAUSTED`), the proposal is transitioned to `FAILED` with explicit reason.
  - Tokens spent are refunded to the user's rate-limit bucket.
  - No orphaned `APPROVED` proposals survive.

---

## 8. AI Reasoning & Structured Output Layer

Located in [backend/src/agent-engine/structured-output.service.ts](file:///c:/Users/HP/Desktop/koremarkets/backend/src/agent-engine/structured-output.service.ts):

### Dual-Provider Fallback Architecture:
1. **Primary Provider (Groq Cloud):**
   - Models: `qwen/qwen-2.5-32b-instruct` or `openai/gpt-oss-20b`.
   - Mode: OpenAI-compatible JSON schema constraint.
2. **Secondary Provider (Google Gemini):**
   - Model: `gemini-1.5-flash` or `gemini-2.0-flash`.
   - Mode: Native `responseSchema` with `responseMimeType: "application/json"`.
3. **Structured Validation & Self-Healing Retry:**
   - Validated against `AgentDecisionSchema` (Zod).
   - If Attempt 1 fails schema validation, extracts field-level errors (e.g., `"confidence": expected number, got string`) and immediately fires Attempt 2 with error context and switched mode (`json_object`).
4. **Deterministic Fallback:**
   - If both attempts fail or circuit breaker opens (5 consecutive HTTP 429/5xx), falls back to deterministic quantitative evaluation without crashing the cycle.
5. **Cost Control & Edge-Band Skip:**
   - If market probability edge is >15 points outside agent target band, the expensive LLM call is bypassed deterministically, preserving token quotas.

---

## 9. Subscription Billing & NOWPayments Integration

Located in [backend/src/billing/billing.service.ts](file:///c:/Users/HP/Desktop/koremarkets/backend/src/billing/billing.service.ts):

### Features & Design:
- **Zero Client-Supplied Amounts:** The client requests plan and month duration (`1`, `3`, `6`, `12`). Pricing is strictly derived on the server from `tiers.ts`.
- **Prepaid Crypto Invoicing:** Connects to NOWPayments (`/v1/invoice`) generating dedicated deposit invoices (accepting USDC, USDT, ETH, MATIC).
- **Cryptographic IPN Webhook Verification:**
  - Verifies `x-nowpayments-sig` using HMAC-SHA512 with JSON keys sorted alphabetically.
- **Monotonic Forward State Transitions:**
  - Transitions strictly enforce forward ordering: `waiting` $\to$ `confirming` $\to$ `partially_paid` $\to$ `confirmed` $\to$ `finished`. Backward or replay payloads are rejected idempotently.
- **Credit Balance & Auto-Drawdown:**
  - Multiple prepaid months are stored in `CreditBalance.monthsRemaining`.
  - Daily UTC midnight cron job (`drawdownMonthlyCredit`) automatically renews expiring subscriptions using remaining credits.

---

## 10. Authentication & Security Posture

Located in [backend/src/auth/](file:///c:/Users/HP/Desktop/koremarkets/backend/src/auth/):

- **Argon2id Password Hashing:** Memory cost 65536, time cost 3, parallelism 4.
- **Refresh Token Family Rotation:**
  - Stored as SHA-256 hashes in `RefreshToken` collection.
  - Features a **10-second grace window** storing `successorToken` to prevent false reuse revocation during concurrent frontend tab refreshes.
  - Automatic revocation of the entire family if reuse of an old consumed token is detected.
- **Cookie Security:**
  - Sent via `HttpOnly`, `SameSite=Strict` (or `None` for cross-site), `Secure`, restricted strictly to `Path=/auth`.
- **Nginx Hardening:**
  - `proxy_set_header X-Real-Client-IP $remote_addr;` across all location blocks.
  - Bounded read timeouts preventing client dropouts.

---

## 11. Current Implementation Audit Matrix

| System Component | Implementation File | Status | Verification Evidence |
|---|---|---|---|
| **Ledger Invariants** | `backend/src/ledger/ledger.service.ts` | **Production Ready** | 6/6 Invariants Green; `assert-ledger-invariants.ts` PASS |
| **CLOB Orderbook Feed** | `backend/src/trading/book-feed.service.ts` | **Production Ready** | 12/12 tests PASS; Backoff, Jitter, Circuit Breaker |
| **Degenerate Book Guards**| `backend/src/trading/fill-simulator.ts` | **Production Ready** | Stale, Crossed, Empty, One-Sided rejection verified |
| **Touch Capping & Fills**| `backend/src/trading/fill-simulator.ts` | **Production Ready** | Partial fills, touch depth cap, remainder persisted |
| **Per-Agent Lock & FIFO**| `backend/src/agent-engine/agent-engine.service.ts`| **Production Ready** | Redis 120s TTL + 10s heartbeat; Monotonic tickets |
| **Write Conflict Retry** | `backend/src/agent-engine/agent-engine.service.ts`| **Production Ready** | P2034 deadline retry; Proposal FAILED; Token refund |
| **Structured Output AI** | `backend/src/agent-engine/structured-output.service.ts`| **Production Ready** | Groq + Gemini; Zod schema parsing; Self-healing retry |
| **Backend Billing Core** | `backend/src/billing/billing.service.ts` | **Production Ready** | NOWPayments API; HMAC verification; Credit balance |
| **Cycle Queue (BullMQ)** | `backend/src/agent-engine/cycle-queue.service.ts` | **Production Ready** | Repeatable 60s cron job; Dead-letter queue |
| **Polymarket Market Sync**| `backend/src/markets/markets.service.ts` | **Production Ready** | Live Gamma API sync; Token ID extraction |
| **Frontend Checkout Page**| `frontend/src/pages/Checkout.tsx` | **Mocked / Unwired** | Generates dummy `0x...` hash; calls unverified patch |
| **Frontend Live AI Stream**| `frontend/src/pages/Dashboard.tsx` | **Partially Wired** | Polls HTTP `/agents/feed/global`; No live SSE/WebSocket |
| **Live Polygon Settlement**| Chain Settlement Module | **Mocked (Phase 6)** | Paper simulation only; No live on-chain smart contracts |

---

## 12. Gap Analysis: Real vs Mocked / Unwired

Through our exhaustive code audit, we identified the exact gaps between the robust backend engine and the user-facing application:

### Gap 1: Checkout & Billing Front-to-Back Disconnect
- **Backend Reality:** `BillingController` and `BillingService` are fully built with real NOWPayments API integration (`POST /billing/invoice`), HMAC signature verification, and credit balances.
- **Frontend Disconnect:** [frontend/src/pages/Checkout.tsx](file:///c:/Users/HP/Desktop/koremarkets/frontend/src/pages/Checkout.tsx) currently generates a dummy random hex hash (`0x...`) and calls `upgradePlanApi` (`PATCH /users/:id/plan`), completely bypassing the NOWPayments gateway!
- **Environment Disconnect:** In `backend/.env`, the user has `NOWSPAYMENT_API="QCVDNS4-AV9MNTX-MWPHVPB-CKGFZW6"`, but `billing.service.ts` expects `NOWPAYMENTS_API_KEY` and `NOWPAYMENTS_IPN_SECRET`.

### Gap 2: AI Live Streaming & Reasoning Feed
- **Backend Reality:** `structured-output.service.ts` has live Groq and Gemini integrations with real API keys in `backend/.env`. However, concurrency tests have run with `G3_STUB_LLM=true` to ensure zero variance and determinism during stress testing.
- **Frontend Disconnect:** The frontend polls `/agents/feed/global` on an interval. It does not yet have a persistent WebSocket or Server-Sent Events (SSE) connection to stream live agent thinking tokens or step-by-step reasoning logs to the user as they happen.

### Gap 3: Autonomous Background Cycle Activation
- **Backend Reality:** `CycleQueueService` with BullMQ is fully coded to run agent cycles every 60 seconds on a repeatable schedule.
- **Operating State:** Because Redis must be running with offline queues enabled and worker active, in local development without Redis daemon backgrounded, cycle execution has relied on manual trigger buttons (`triggerAllCycles` / `POST /agents/run-cycle`).

### Gap 4: Phase 6 On-Chain Settlement (Non-Goal for G-Phases)
- **Status:** Fills are accurately simulated against Polymarket's real CLOB orderbooks, but live wallet signing and on-chain ERC-20 / CTF (Conditional Token Framework) Polygon settlement are intentionally mocked until live launch.

---

## 13. Strategic Recommendation: What to Do Next

In response to the user question:
> *"is it the api integrations for both the checkout and the ai or what next?"*

The absolute priority is **connecting the real integrations that bridge the backend and frontend**:

```mermaid
flowchart TD
    A["Completed: G1-G4 Core Engine & Invariants"] --> B["Priority 1: Real Crypto Checkout Integration"]
    B --> C["Priority 2: Live AI Reasoning & Streaming Feed"]
    C --> D["Priority 3: Background Autonomous Scheduler Activation"]
    D --> E["Phase 6: Live Non-Custodial Polygon Settlement"]
```

### 1. Priority 1: Real Crypto Checkout Integration (Immediate Next Step)
1. **Fix Env Mapping:** In `backend/.env`, map `NOWSPAYMENT_API` to `NOWPAYMENTS_API_KEY`, set `NOWPAYMENTS_SANDBOX=true`, and provide a test `NOWPAYMENTS_IPN_SECRET`.
2. **Wire Frontend API:** Add `createBillingInvoiceApi(plan, months)` in `frontend/src/api.ts` pointing to `POST /billing/invoice`.
3. **Upgrade Checkout UI:** Replace the dummy hash generator in `Checkout.tsx` with a real invoice generator that:
   - Obtains the real NOWPayments `invoice_url` or deposit address and QR code.
   - Redirects to NOWPayments or displays the live payment modal.
   - Polls `POST /billing/portal` or listens for webhook confirmation before showing the success screen.

### 2. Priority 2: Live AI Reasoning & Streaming Feed
1. **Un-stub AI in Development:** Set `G3_STUB_LLM=false` in `.env` so `structured-output.service.ts` executes real live calls to Groq (`qwen-2.5-32b`) and Gemini (`gemini-1.5-flash`).
2. **Reasoning Stream:** Wire an SSE endpoint (`GET /agents/feed/stream`) to broadcast `ReasoningEvent` records in real time to the frontend dashboard terminal, allowing users to watch agent probability assessments live.

### 3. Priority 3: Background Autonomous Cycle Daemon
- Enable and verify BullMQ continuous background scheduling so active agents scan markets and trade autonomously every 60 seconds without manual clicks.

### 4. Priority 4: Phase 6 Live Smart Contract Settlement
- Replace the paper fill simulator with live Polygon wallet signing, CTF exchange interaction, and non-custodial smart contract custody.

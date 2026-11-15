# KoreAI — AI Trading Agent Platform

## Getting Started

### Prerequisites
- Node.js 18+
- Docker (for local Redis and MongoDB) or a cloud Redis/MongoDB URI

### 1. Start Infrastructure (Redis & MongoDB)
```bash
docker compose up -d
```
> **Note**: Redis (`redis:7-alpine` on port 6379) is required for distributed agent cycle mutex, token bucket rate limiting, and order book caching. Check status with `docker compose ps` or test with `redis-cli ping`.

### 2. Setup Backend
```bash
cd backend
cp .env.example .env
npm install
npx prisma generate
npx prisma db push
npm run start:dev
```

The API will be running at http://localhost:3500

### 3. Setup Frontend
```bash
cd frontend
npm install
npm run dev
```

The app will be running at http://localhost:5173

---

## Architecture

```
koremarkets/
├── backend/           NestJS API
│   ├── src/
│   │   ├── agents/           Agent CRUD + reasoning feed
│   │   ├── agent-engine/     AI orchestration + execution loop
│   │   ├── markets/          Market data abstraction
│   │   ├── risk/             Deterministic risk engine
│   │   └── prisma/           Prisma database service
│   └── prisma/
│       └── schema.prisma     MongoDB schema
│
└── frontend/          React + Vite + Tailwind
    └── src/
        ├── pages/
        │   ├── Dashboard.tsx
        │   ├── Markets.tsx
        │   ├── ActivityFeed.tsx
        │   └── agents/
        │       ├── AgentsList.tsx
        │       └── CreateAgent.tsx
        └── api.ts             API client layer
```

## Core Data Flow (Non-negotiable architectural rule)

```
Market Data → AI Reasoning (mocked) → Trade Proposal 
  → Deterministic Risk Engine → Execution (Paper)
  → ReasoningEvent (audit trail)
```

The AI **never** directly executes a trade. All proposals are validated by the deterministic risk engine before any execution occurs.

## Dev Utilities

Seed mock markets (in browser):
- Go to `/markets` → click "Seed Mock Markets"
- Or `POST http://localhost:3500/markets/seed`

Trigger agent simulation cycle:
- `POST http://localhost:3500/agents/:id/simulate`
- Or click the ▶ button on the Dashboard

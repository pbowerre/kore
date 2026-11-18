import { createTestDb, TestDbContext } from '../../test/test-db';
import { AgentEngineController } from './agent-engine.controller';
import { AgentEngineService } from './agent-engine.service';
import { AgentsController } from '../agents/agents.controller';
import { AgentsService } from '../agents/agents.service';
import { MarketsController } from '../markets/markets.controller';
import { MarketsService } from '../markets/markets.service';
import { AuthController } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';
import { TokenService } from '../auth/token.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OwnershipGuard } from '../auth/guards/ownership.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Reflector } from '@nestjs/core';
import { CircuitBreakerOpenError } from '../common/hardened-fetch';
import * as hardenedFetchModule from '../common/hardened-fetch';
import { ParseObjectIdPipe, isValidObjectId } from '../common/pipes/parse-object-id.pipe';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { ReasoningContextService } from './reasoning-context.service';
import { BookFeedService } from '../trading/book-feed.service';
import { QuantService } from '../trading/quant.service';
import { RiskService } from '../risk/risk.service';
import { signAccessToken } from '../auth/jwt.util';
import {
  BadRequestException,
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
  HttpException,
  ExecutionContext,
} from '@nestjs/common';
import { defaultHostCircuitBreaker } from '../common/circuit-breaker';

describe('Phase A.2 — Security Fixes & Guard Invariants', () => {
  let testCtx: TestDbContext;
  let prisma: any;
  let agentEngineService: AgentEngineService;
  let agentEngineController: AgentEngineController;
  let agentsService: AgentsService;
  let agentsController: AgentsController;
  let marketsService: MarketsService;
  let marketsController: MarketsController;
  let authService: AuthService;
  let authController: AuthController;
  let ownershipGuard: OwnershipGuard;
  let jwtAuthGuard: JwtAuthGuard;

  const JWT_SECRET = 'phase-a2-test-jwt-secret-with-plenty-of-bytes-123456';
  process.env.JWT_SECRET = JWT_SECRET;

  beforeAll(async () => {
    testCtx = await createTestDb();
    prisma = testCtx.prisma;

    agentsService = new AgentsService(prisma);
    agentsController = new AgentsController(agentsService);

    marketsService = new MarketsService(prisma);
    marketsController = new MarketsController(marketsService);

    const tokenService = new TokenService(prisma);
    authService = new AuthService(prisma, tokenService);
    authController = new AuthController(authService);

    ownershipGuard = new OwnershipGuard(prisma);
    jwtAuthGuard = new JwtAuthGuard();

    const riskService = new RiskService(prisma);
    const bookFeedService = new BookFeedService();
    const quantService = new QuantService();
    agentEngineService = new AgentEngineService(
      prisma,
      riskService,
      agentsService,
      marketsService,
      quantService,
    );
    agentEngineController = new AgentEngineController(agentEngineService);
  });

  afterAll(async () => {
    await testCtx.cleanup();
  });

  function createMockContext(req: any, handler?: any, targetClass?: any): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => ({
          cookie: jest.fn(),
          clearCookie: jest.fn(),
        }),
        getNext: () => jest.fn(),
      }),
      getHandler: () => handler || (() => {}),
      getClass: () => targetClass || class DummyClass {},
      getArgs: () => [req],
      getArgByIndex: () => req,
      getType: () => 'http',
    } as unknown as ExecutionContext;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. Malformed ObjectId on one route per family returns 400
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Requirement 6: ParseObjectIdPipe & Malformed ObjectId Guarding', () => {
    it('validates 24-character hexadecimal MongoDB ObjectId correctly', () => {
      expect(isValidObjectId('507f1f77bcf86cd799439011')).toBe(true);
      expect(isValidObjectId('64b7f1234567890abcdef123')).toBe(true);
      expect(isValidObjectId('not-valid-id')).toBe(false);
      expect(isValidObjectId('123')).toBe(false);
      expect(isValidObjectId(null)).toBe(false);
      expect(isValidObjectId(undefined)).toBe(false);
    });

    it('ParseObjectIdPipe throws 400 Bad Request on malformed ObjectId', () => {
      const pipe = new ParseObjectIdPipe();
      expect(() => pipe.transform('invalid-id')).toThrow(BadRequestException);
      expect(() => pipe.transform('12345')).toThrow(BadRequestException);
      expect(pipe.transform('507f1f77bcf86cd799439011')).toBe('507f1f77bcf86cd799439011');
    });

    it('Agent family: OwnershipGuard throws 400 before querying Prisma when ID is malformed', async () => {
      const prismaSpy = jest.spyOn(prisma.agent, 'findUnique');
      const req = {
        user: { sub: '507f1f77bcf86cd799439011', role: 'USER' },
        params: { id: 'malformed-agent-id-123' },
        path: '/agents/malformed-agent-id-123/simulate',
      };
      const ctx = createMockContext(req);

      await expect(ownershipGuard.canActivate(ctx)).rejects.toThrow(BadRequestException);
      // Malformed ID must NOT reach Prisma inside the guard
      expect(prismaSpy).not.toHaveBeenCalled();
      prismaSpy.mockRestore();
    });

    it('User family: OwnershipGuard throws 400 before checking ownership when ID is malformed', async () => {
      const req = {
        user: { sub: '507f1f77bcf86cd799439011', role: 'USER' },
        params: { id: 'malformed-user-id' },
        path: '/users/malformed-user-id/deposit',
      };
      const ctx = createMockContext(req);

      await expect(ownershipGuard.canActivate(ctx)).rejects.toThrow(BadRequestException);
    });

    it('Market family: ParseObjectIdPipe on GET /markets/:id throws 400 for malformed ID', () => {
      const pipe = new ParseObjectIdPipe();
      expect(() => marketsController.findOne(pipe.transform('malformed-market-id'))).toThrow(
        BadRequestException,
      );
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Unauthenticated run-cycle and POST /agents return 401
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Requirement 1 & 2: Unauthenticated Protection', () => {
    it('unauthenticated POST /agents/run-cycle returns 401 (JwtAuthGuard throws)', () => {
      const req = { headers: {} };
      const ctx = createMockContext(req, AgentEngineController.prototype.runAllCycles);
      expect(() => jwtAuthGuard.canActivate(ctx)).toThrow(UnauthorizedException);
    });

    it('unauthenticated POST /agents returns 401 (JwtAuthGuard throws)', () => {
      const req = { headers: {} };
      const ctx = createMockContext(req, AgentsController.prototype.create);
      expect(() => jwtAuthGuard.canActivate(ctx)).toThrow(UnauthorizedException);
    });

    it('unauthenticated POST /markets/seed returns 401 (JwtAuthGuard throws)', () => {
      const req = { headers: {} };
      const ctx = createMockContext(req, MarketsController.prototype.seed);
      expect(() => jwtAuthGuard.canActivate(ctx)).toThrow(UnauthorizedException);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. POST /agents: derives ownerId from req.user.sub and enforces custom limit (3)
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Requirement 2: POST /agents Owner Derivation & Custom Agent Limit', () => {
    it('derives ownerId from req.user.sub and ignores any ownerId/userId in body', async () => {
      const user = await prisma.user.create({
        data: {
          email: `agent-owner-${Date.now()}@kore.test`,
          name: 'Agent Owner Test',
          testBalanceMinor: 1000000,
        },
      });

      const bodyWithSpoofedOwner = {
        name: 'Alpha Quant Agent',
        ownerId: 'spoofed-attacker-user-id',
        userId: 'spoofed-attacker-user-id-2',
      };

      const req = { user: { sub: user.id } };
      const createdAgent = await agentsController.create(req, bodyWithSpoofedOwner as any);

      expect(createdAgent.ownerId).toBe(user.id);
      expect(createdAgent.ownerId).not.toBe('spoofed-attacker-user-id');
    });

    it('enforces custom-agent limit of 3; the 4th creation throws 402 Payment Required (CUSTOM_AGENT_LIMIT)', async () => {
      const user = await prisma.user.create({
        data: {
          email: `limit-test-${Date.now()}@kore.test`,
          name: 'Limit Test User',
          plan: 'PREMIUM',
          testBalanceMinor: 1000000,
        },
      });

      const req = { user: { sub: user.id } };

      // Agent 1: OK
      await agentsController.create(req, { name: 'Agent 1' } as any);
      // Agent 2: OK
      await agentsController.create(req, { name: 'Agent 2' } as any);
      // Agent 3: OK
      await agentsController.create(req, { name: 'Agent 3' } as any);

      // Agent 4: Exceeds limit -> 402 Payment Required
      try {
        await agentsController.create(req, { name: 'Agent 4' } as any);
        fail('Expected 402 CUSTOM_AGENT_LIMIT');
      } catch (err: any) {
        expect(err).toBeInstanceOf(HttpException);
        expect(err.getStatus()).toBe(402);
        const resp = err.getResponse();
        const msg = typeof resp === 'string' ? resp : resp.message;
        expect(msg).toBe('CUSTOM_AGENT_LIMIT');
      }
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 4. POST /agents/:id/simulate & /deploy: reject mismatched userId with 400
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Requirement 3, 4, 7: Caller Identity & Mismatch Rejection', () => {
    it('POST /agents/:id/simulate rejects with 400 if body carries a mismatched userId', async () => {
      const validId = '507f1f77bcf86cd799439011';
      const req = { user: { sub: 'real-user-123' } };
      const body = { userId: 'attacker-user-456' };

      await expect(
        agentEngineController.simulate(validId, req, body),
      ).rejects.toThrow(BadRequestException);
    });

    it('POST /agents/:id/simulate rejects with 400 if query carries a mismatched userId', async () => {
      const validId = '507f1f77bcf86cd799439011';
      const req = { user: { sub: 'real-user-123' } };

      await expect(
        agentEngineController.simulate(validId, req, undefined, 'attacker-user-456'),
      ).rejects.toThrow(BadRequestException);
    });

    it('POST /agents/:id/deploy rejects with 400 if body carries a mismatched userId', async () => {
      const validId = '507f1f77bcf86cd799439011';
      const req = { user: { sub: 'real-user-123' } };
      const body = {
        allocatedCapital: 500,
        userId: 'attacker-user-456',
      };

      await expect(
        agentEngineController.deploy(validId, req, body),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 5. withRetry: deadline-based P2034-only retry, 409 CYCLE_CONFLICT_RETRY_EXHAUSTED
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Requirement 11: withRetry WriteConflict Handling & Exhaustion', () => {
    it('retries on P2034 and succeeds if operation clears before wall deadline', async () => {
      let callCount = 0;
      const operation = jest.fn(async () => {
        callCount++;
        if (callCount < 3) {
          const err: any = new Error('Transaction failed due to a write conflict');
          err.code = 'P2034';
          throw err;
        }
        return 'success_val';
      });

      const result = await agentEngineService.withRetry(operation, {
        maxWallMs: 500,
        baseDelayMs: 5,
        capDelayMs: 20,
      });
      expect(result).toBe('success_val');
      expect(callCount).toBe(3);
    });

    it('retries on P2034 until deadline exhaustion, then throws HTTP 409 CYCLE_CONFLICT_RETRY_EXHAUSTED', async () => {
      let callCount = 0;
      const operation = jest.fn(async () => {
        callCount++;
        const err: any = new Error('Persistent write conflict');
        err.code = 'P2034';
        throw err;
      });

      let caught: any = null;
      try {
        await agentEngineService.withRetry(operation, {
          maxWallMs: 60,
          baseDelayMs: 10,
          capDelayMs: 25,
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(HttpException);
      expect(caught.getStatus()).toBe(409);
      expect(caught.getResponse()).toMatchObject({
        statusCode: 409,
        code: 'CYCLE_CONFLICT_RETRY_EXHAUSTED',
      });
      expect(callCount).toBeGreaterThanOrEqual(2);
    });

    it('does NOT retry non-P2034 errors (rethrows immediately on attempt 1)', async () => {
      let callCount = 0;
      const operation = jest.fn(async () => {
        callCount++;
        const err: any = new Error('Unique constraint failed (non-P2034)');
        err.code = 'P2002';
        throw err;
      });

      await expect(
        agentEngineService.withRetry(operation, {
          maxWallMs: 500,
          baseDelayMs: 10,
          capDelayMs: 50,
        }),
      ).rejects.toThrow('Unique constraint failed (non-P2034)');
      expect(callCount).toBe(1);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 6. ReasoningContextService: Real NO book fetch with single warning log on failure
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Requirement 9: Real NO Book Fetch & Fallback', () => {
    it('fetches real NO book when bookFeedService succeeds', async () => {
      const mockFeedService: any = {
        fetchBook: jest.fn(async (tokenId: string) => {
          if (tokenId === 'no-token-123') {
            return {
              tokenId,
              bids: [{ priceMillis: 380, qty: 500, sizeMinor: 1900 }],
              asks: [{ priceMillis: 970, qty: 800, sizeMinor: 7760 }],
              capturedAt: new Date(),
              staleAfterMs: 60000,
            };
          }
          throw new Error('Not found');
        }),
      };

      const market = await prisma.market.create({
        data: {
          title: 'NO Token Test Market',
          category: 'Crypto',
          status: 'ACTIVE',
          source: 'POLYMARKET',
          yesTokenId: 'yes-token-123',
          noTokenId: 'no-token-123',
          yesPriceMillis: 600,
          noPriceMillis: 400,
          volumeUsd: 50000,
        },
      });

      const user = await prisma.user.create({
        data: { email: `no-test-${Date.now()}@kore.test`, name: 'NO Test' },
      });

      const agent = await prisma.agent.create({
        data: {
          name: 'NO Test Agent',
          slug: `no-agent-${Date.now()}`,
          description: 'NO Test Agent description',
          ownerId: user.id,
        },
      });

      const service = new ReasoningContextService(prisma, mockFeedService);
      const payload = await service.build(market.id, agent.id);

      expect(payload.n.bb).toBe(380);
      expect(payload.n.ba).toBe(970);
      expect(payload.n.b).toEqual([[380, 500]]);
      expect(payload.n.a).toEqual([[970, 800]]);
    });

    it('falls back to derived NO book and logs once per cycle on fetch failure', async () => {
      const mockFeedService: any = {
        fetchBook: jest.fn(async () => {
          throw new Error('Polymarket CLOB timeout');
        }),
      };

      const market = await prisma.market.create({
        data: {
          title: 'Fallback NO Market',
          category: 'Crypto',
          status: 'ACTIVE',
          source: 'POLYMARKET',
          yesTokenId: 'yes-token-fallback',
          noTokenId: 'no-token-fallback',
          yesPriceMillis: 650,
          noPriceMillis: 350,
          volumeUsd: 10000,
        },
      });

      // Create snapshot with YES bids/asks
      await prisma.bookSnapshot.create({
        data: {
          marketId: market.id,
          staleAfterMs: 60000,
          capturedAt: new Date(),
          bids: { create: [{ side: 'BID', priceMillis: 18, qty: 1000, sizeMinor: 180 }] },
          asks: { create: [{ side: 'ASK', priceMillis: 610, qty: 2000, sizeMinor: 12200 }] },
        },
      });

      const user = await prisma.user.create({
        data: { email: `fallback-test-${Date.now()}@kore.test`, name: 'Fallback User' },
      });

      const agent = await prisma.agent.create({
        data: {
          name: 'Fallback Agent',
          slug: `fallback-agent-${Date.now()}`,
          description: 'Fallback Agent description',
          ownerId: user.id,
        },
      });

      const service = new ReasoningContextService(prisma, mockFeedService);
      const warnSpy = jest.spyOn((service as any).logger, 'warn');

      const payload = await service.build(market.id, agent.id);

      // Warning logged once for the cycle
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0][0]).toContain('Real NO book fetch failed');

      // Fallback derived values:
      // nBestBid = 1000 - 610 = 390
      // nBestAsk = 1000 - 18 = 982
      expect(payload.n.bb).toBe(390);
      expect(payload.n.ba).toBe(982);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Admin Guards on POST /agents/run-cycle and POST /markets/seed
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Admin Guards on Sensitive Endpoints', () => {
    const reflector = new Reflector();
    const rolesGuard = new RolesGuard(reflector);

    it('rejects USER role on POST /agents/run-cycle with 403 Forbidden and allows ADMIN', () => {
      const handler = agentEngineController.runAllCycles;
      const targetClass = AgentEngineController;

      const userCtx = createMockContext({ user: { sub: 'u1', role: 'USER' } }, handler, targetClass);
      expect(() => rolesGuard.canActivate(userCtx)).toThrow(ForbiddenException);

      const adminCtx = createMockContext({ user: { sub: 'a1', role: 'ADMIN' } }, handler, targetClass);
      expect(rolesGuard.canActivate(adminCtx)).toBe(true);
    });

    it('rejects USER role on POST /markets/seed with 403 Forbidden and allows ADMIN', () => {
      const handler = marketsController.seed;
      const targetClass = MarketsController;

      const userCtx = createMockContext({ user: { sub: 'u1', role: 'USER' } }, handler, targetClass);
      expect(() => rolesGuard.canActivate(userCtx)).toThrow(ForbiddenException);

      const adminCtx = createMockContext({ user: { sub: 'a1', role: 'ADMIN' } }, handler, targetClass);
      expect(rolesGuard.canActivate(adminCtx)).toBe(true);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Cold-Start Decision: GET /markets (200 + warning) vs POST /markets/seed (503)
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Cold-Start Breaker Behavior', () => {
    it('serves empty list with 200 on GET /markets when DB is empty and breaker is open, logging UPSTREAM_UNAVAILABLE once', async () => {
      await prisma.market.deleteMany({});
      for (let i = 0; i < 5; i++) {
        defaultHostCircuitBreaker.recordHostFailure('gamma-api.polymarket.com');
      }
      expect(defaultHostCircuitBreaker.isHostOpen('gamma-api.polymarket.com')).toBe(true);

      const warnSpy = jest.spyOn((marketsService as any).logger, 'warn');

      // First call: empty DB, breaker open -> serves [] with 200, logs UPSTREAM_UNAVAILABLE
      const result1 = await marketsController.findAll();
      expect(result1).toEqual([]);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('UPSTREAM_UNAVAILABLE'));
      expect(warnSpy).toHaveBeenCalledTimes(1);

      // Second call: still empty DB, breaker open -> serves [] with 200, logs at most once per cooldown
      const result2 = await marketsController.findAll();
      expect(result2).toEqual([]);
      expect(warnSpy).toHaveBeenCalledTimes(1);

      warnSpy.mockRestore();
      defaultHostCircuitBreaker.reset();
    });

    it('throws 503 UPSTREAM_UNAVAILABLE on POST /markets/seed when breaker is open', async () => {
      for (let i = 0; i < 5; i++) {
        defaultHostCircuitBreaker.recordHostFailure('gamma-api.polymarket.com');
      }
      expect(defaultHostCircuitBreaker.isHostOpen('gamma-api.polymarket.com')).toBe(true);

      await expect(marketsController.seed()).rejects.toThrow(HttpException);
      try {
        await marketsController.seed();
      } catch (err: any) {
        expect(err.getStatus()).toBe(503);
        expect(err.message).toBe('UPSTREAM_UNAVAILABLE');
      } finally {
        defaultHostCircuitBreaker.reset();
      }
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 8. Phase G2 Hardening — Cycle Idempotency Lock Release on Mid-Cycle Failure
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Phase G2 Hardening: Cycle Idempotency Safety', () => {
    it('releases idempotency lock on forced mid-cycle failure so immediate retry succeeds, and returns 409 with stored result on duplicate', async () => {
      const store = new Map<string, string>();
      const fakeRedisClient = {
        set: jest.fn(async (key: string, val: string, ...args: any[]) => {
          if (args.includes('NX') && store.has(key)) return null;
          store.set(key, val);
          return 'OK';
        }),
        get: jest.fn(async (key: string) => store.get(key) ?? null),
        del: jest.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
      };
      const fakeRedisService = { getClient: () => fakeRedisClient } as any;
      const controller = new AgentEngineController(agentEngineService, fakeRedisService);

      const spy = jest
        .spyOn(agentEngineService, 'runAgentCycle')
        .mockRejectedValueOnce(new Error('FORCED_MID_CYCLE_FAILURE'))
        .mockResolvedValueOnce(undefined as any);

      const agentId = '507f1f77bcf86cd799439011';
      const userId = '507f1f77bcf86cd799439022';
      const key = 'forced-failure-retry-key';
      const req = { user: { sub: userId }, headers: { 'idempotency-key': key } };

      // 1. First attempt throws mid-cycle -> lock MUST be deleted
      await expect(controller.simulate(agentId, req)).rejects.toThrow('FORCED_MID_CYCLE_FAILURE');
      expect(fakeRedisClient.del).toHaveBeenCalledWith(`idempotency:cycle:${userId}:${key}`);
      expect(store.has(`idempotency:cycle:${userId}:${key}`)).toBe(false);

      // 2. Immediate retry with the exact same Idempotency-Key succeeds
      const retryRes = await controller.simulate(agentId, req);
      expect(retryRes).toEqual({
        success: true,
        agentId,
        userId,
        message: 'Agent simulation cycle completed successfully.',
      });
      expect(spy).toHaveBeenCalledTimes(2);

      // 3. Duplicate submission returns HTTP 409 with the stored first result without re-running cycle
      let caughtConflict: any = null;
      try {
        await controller.simulate(agentId, req);
      } catch (err) {
        caughtConflict = err;
      }
      expect(caughtConflict).toBeInstanceOf(HttpException);
      expect(caughtConflict.getStatus()).toBe(409);
      expect(caughtConflict.getResponse()).toEqual(retryRes);
      expect(spy).toHaveBeenCalledTimes(2);

      spy.mockRestore();
    });

    it('scopes idempotency lock by userId so two users sharing a literal key both succeed with distinct outcomes and no 409', async () => {
      const store = new Map<string, string>();
      const fakeRedisClient = {
        set: jest.fn(async (key: string, val: string, ...args: any[]) => {
          if (args.includes('NX') && store.has(key)) return null;
          store.set(key, val);
          return 'OK';
        }),
        get: jest.fn(async (key: string) => store.get(key) ?? null),
        del: jest.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
      };
      const controller = new AgentEngineController(agentEngineService, {
        getClient: () => fakeRedisClient,
      } as any);
      const spy = jest.spyOn(agentEngineService, 'runAgentCycle').mockResolvedValue(undefined as any);

      const sharedKey = 'same-literal-key-across-users';
      const userA = '507f1f77bcf86cd799439031';
      const userB = '507f1f77bcf86cd799439032';
      const agentA = '507f1f77bcf86cd799439041';
      const agentB = '507f1f77bcf86cd799439042';

      const resA = await controller.simulate(agentA, {
        user: { sub: userA },
        headers: { 'idempotency-key': sharedKey },
      });
      const resB = await controller.simulate(agentB, {
        user: { sub: userB },
        headers: { 'idempotency-key': sharedKey },
      });

      expect(resA.userId).toBe(userA);
      expect(resA.agentId).toBe(agentA);
      expect(resB.userId).toBe(userB);
      expect(resB.agentId).toBe(agentB);
      expect(resA).not.toEqual(resB);
      expect(store.has(`idempotency:cycle:${userA}:${sharedKey}`)).toBe(true);
      expect(store.has(`idempotency:cycle:${userB}:${sharedKey}`)).toBe(true);
      expect(spy).toHaveBeenCalledTimes(2);

      spy.mockRestore();
    });
  });
});

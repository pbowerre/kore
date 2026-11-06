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
  NotFoundException,
  HttpException,
  ExecutionContext,
} from '@nestjs/common';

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
  // 5. withRetry: injects P2034, retries, then exhausts cleanly after 3 attempts
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Requirement 11: withRetry WriteConflict Handling & Exhaustion', () => {
    it('retries on P2034 and succeeds if operation clears before max retries', async () => {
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

      const result = await agentEngineService.withRetry(operation, 3, 1);
      expect(result).toBe('success_val');
      expect(callCount).toBe(3);
    });

    it('retries on P2034, then exhausts cleanly after 3 attempts (4 total calls) and throws', async () => {
      let callCount = 0;
      const operation = jest.fn(async () => {
        callCount++;
        const err: any = new Error('Persistent write conflict');
        err.code = 'P2034';
        throw err;
      });

      await expect(agentEngineService.withRetry(operation, 3, 1)).rejects.toThrow(
        'Persistent write conflict',
      );
      // Initial call (attempt 0) + 3 retries (attempts 1, 2, 3) = 4 total calls
      expect(callCount).toBe(4);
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
});

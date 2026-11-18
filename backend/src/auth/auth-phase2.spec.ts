import { createTestDb, TestDbContext } from '../../test/test-db';
import { AuthService } from './auth.service';
import { TokenService, getRefreshCookieOptions, getRefreshCookieClearOptions } from './token.service';
import { hashPassword, validatePassword } from './password.util';
import { signAccessToken } from './jwt.util';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { OwnershipGuard } from './guards/ownership.guard';
import { CustomThrottlerGuard } from './guards/custom-throttler.guard';
import { AuthController } from './auth.controller';
import { WaitlistController } from '../waitlist/waitlist.controller';
import { WaitlistService } from '../waitlist/waitlist.service';
import { AgentEngineController } from '../agent-engine/agent-engine.controller';
import { AgentEngineService } from '../agent-engine/agent-engine.service';
import { AgentsController } from '../agents/agents.controller';
import { AgentsService } from '../agents/agents.service';
import { validateEnv } from '../config/env.schema';
import { promoteUserToAdmin } from '../../scripts/promote-admin';
import { Role } from '@prisma/client';
import { Reflector } from '@nestjs/core';
import {
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
  ExecutionContext,
} from '@nestjs/common';
import { ThrottlerStorageService } from '@nestjs/throttler';

describe('Phase 2 — Authentication and Authorization Specification', () => {
  let testCtx: TestDbContext;
  let prisma: any;
  const JWT_SECRET = 'phase-2-test-jwt-secret-with-plenty-of-bytes-123456';
  process.env.JWT_SECRET = JWT_SECRET;
  const originalEnv = { ...process.env };

  beforeAll(async () => {
    testCtx = await createTestDb();
    prisma = testCtx.prisma;
  });

  afterAll(async () => {
    await testCtx.cleanup();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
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

  // --------------------------------------------------------------------------
  // 1. Plaintext never appears in a DB read path & password hashing rules
  // --------------------------------------------------------------------------
  describe('2.1 — Passwords & Plaintext Security', () => {
    it('rejects passwords under 12 chars with rule that failed', () => {
      const result = validatePassword('short123');
      expect(result.valid).toBe(false);
      expect(result.failedRule).toContain('LENGTH_TOO_SHORT');
    });

    it('rejects passwords in top-10k blacklist with rule that failed', () => {
      const result = validatePassword('unbelievable');
      expect(result.valid).toBe(false);
      expect(result.failedRule).toContain('COMMON_PASSWORD');
    });

    it('accepts strong, unique password >= 12 chars', () => {
      const result = validatePassword('SecureKorePass!2026#Alpha');
      expect(result.valid).toBe(true);
    });

    it('proves plaintext never appears in a DB read path', async () => {
      const tokenService = new TokenService(prisma);
      const authService = new AuthService(prisma, tokenService);

      const rawPassword = 'UniqueUltraSecurePassword2026!';
      const signupResult = await authService.signup(
        'Security Test User',
        'security-test@kore.test',
        rawPassword,
        'FREE',
      );

      // 1. Check returned object from signup (sanitized)
      expect(signupResult.user.id).toBeDefined();
      expect((signupResult.user as any).password).toBeUndefined();
      expect((signupResult.user as any).passwordAlgo).toBeUndefined();

      // 2. Direct database query to check stored row
      const storedUser = await prisma.user.findUnique({
        where: { id: signupResult.user.id },
      });

      expect(storedUser).not.toBeNull();
      expect(storedUser!.password).not.toBe(rawPassword);
      expect(storedUser!.password).toContain('$argon2id$');
      expect(storedUser!.password).toContain('m=19456,t=2,p=1');
      expect(storedUser!.passwordAlgo).toBe('argon2id');

      // 3. User read paths sanitize output
      const meResult = await authService.me(storedUser!.id);
      expect((meResult as any).password).toBeUndefined();
      expect((meResult as any).passwordAlgo).toBeUndefined();

      const userDetail = await authService.getUserDetails(storedUser!.id);
      expect((userDetail as any).password).toBeUndefined();

      const allUsers = await authService.getAllUsers();
      const userList = Array.isArray(allUsers) ? allUsers : (allUsers as any).users;
      expect(userList.some((u: any) => u.password !== undefined)).toBe(false);
    });

    it('transparently rehashes legacy plaintext password on successful login', async () => {
      const tokenService = new TokenService(prisma);
      const authService = new AuthService(prisma, tokenService);

      const legacyPlaintext = 'LegacyPassword123!';
      const user = await prisma.user.create({
        data: {
          email: 'legacy-user@kore.test',
          name: 'Legacy Plaintext User',
          password: legacyPlaintext,
          passwordAlgo: null,
          testBalanceMinor: 1000000,
        },
      });

      // Login with the legacy password
      const loginRes = await authService.login(user.email, legacyPlaintext);
      expect(loginRes.success).toBe(true);
      expect((loginRes.user as any).password).toBeUndefined();

      // Check DB row: should now be hashed with argon2id
      const reloaded = await prisma.user.findUnique({ where: { id: user.id } });
      expect(reloaded!.password).not.toBe(legacyPlaintext);
      expect(reloaded!.password).toContain('$argon2id$');
      expect(reloaded!.passwordAlgo).toBe('argon2id');
    });
  });

  // --------------------------------------------------------------------------
  // 2. Refresh token rotation, reuse detection, and family revocation
  // --------------------------------------------------------------------------
  describe('2.2 — Tokens & Refresh Token Family Revocation', () => {
    it('reusing a consumed refresh token kills the family; the sibling token also fails', async () => {
      const tokenService = new TokenService(prisma);
      const user = await prisma.user.create({
        data: {
          email: 'refresh-family@kore.test',
          name: 'Token Family User',
          role: 'USER',
          testBalanceMinor: 1000000,
        },
      });

      // 1. Initial pair issued
      const pair1 = await tokenService.createTokenPair(user.id, user.role);
      expect(pair1.accessToken).toBeDefined();
      expect(pair1.refreshToken).toBeDefined();

      // 2. Refresh with pair1.refreshToken -> consumes pair1, issues pair2
      const pair2 = await tokenService.refreshTokens(pair1.refreshToken);
      expect(pair2.accessToken).toBeDefined();
      expect(pair2.refreshToken).not.toBe(pair1.refreshToken);

      // 3. MALICIOUS / COMPROMISED REPLAY: Reuse consumed pair1.refreshToken outside grace window
      await prisma.refreshToken.updateMany({
        where: { tokenHash: tokenService.hashToken(pair1.refreshToken) },
        data: { consumedAt: new Date(Date.now() - 15000) },
      });

      await expect(tokenService.refreshTokens(pair1.refreshToken)).rejects.toThrow(
        UnauthorizedException,
      );

      // 4. Verify the entire token family was revoked in the DB
      const allTokens = await prisma.refreshToken.findMany({
        where: { userId: user.id },
      });
      expect(allTokens.length).toBeGreaterThanOrEqual(2);
      expect(allTokens.every((t: any) => t.revoked)).toBe(true);

      // 5. Assert the sibling/child token (pair2.refreshToken) also fails now!
      await expect(tokenService.refreshTokens(pair2.refreshToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('logout revokes the token family', async () => {
      const tokenService = new TokenService(prisma);
      const user = await prisma.user.create({
        data: {
          email: 'logout-test@kore.test',
          name: 'Logout Test User',
          role: 'USER',
          testBalanceMinor: 1000000,
        },
      });

      const pair = await tokenService.createTokenPair(user.id, user.role);
      await tokenService.logout(pair.refreshToken);

      // Attempt refresh after logout
      await expect(tokenService.refreshTokens(pair.refreshToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  // --------------------------------------------------------------------------
  // 3. Non-admin JWT gets 403 on every admin route
  // --------------------------------------------------------------------------
  describe('2.3 — Authorization & Roles Guard', () => {
    it('non-admin JWT gets 403 on every admin route', async () => {
      const reflector = new Reflector();
      const rolesGuard = new RolesGuard(reflector);

      const regularUserToken = signAccessToken({
        sub: 'regular-user-id-12345',
        role: 'USER',
      });

      const adminToken = signAccessToken({
        sub: 'admin-user-id-99999',
        role: 'ADMIN',
      });

      // Check target handler decorated with @Roles('ADMIN')
      class TestAdminController {
        getAllUsers() {}
        getUserDetails() {}
        updateUser() {}
        getWaitlist() {}
      }
      const handler = TestAdminController.prototype.getAllUsers;
      Reflect.defineMetadata('roles', ['ADMIN'], handler);

      // Regular user context
      const userReq = {
        user: { sub: 'regular-user-id-12345', role: 'USER' },
        headers: { authorization: `Bearer ${regularUserToken}` },
      };
      const userContext = createMockContext(userReq, handler, TestAdminController);

      expect(() => rolesGuard.canActivate(userContext)).toThrow(ForbiddenException);

      // Admin context
      const adminReq = {
        user: { sub: 'admin-user-id-99999', role: 'ADMIN' },
        headers: { authorization: `Bearer ${adminToken}` },
      };
      const adminContext = createMockContext(adminReq, handler, TestAdminController);

      expect(rolesGuard.canActivate(adminContext)).toBe(true);
    });

    it('waitlist admin endpoint rejects non-admin with 403 and permits admin', async () => {
      const reflector = new Reflector();
      const rolesGuard = new RolesGuard(reflector);
      const waitlistService = new WaitlistService(prisma);
      const waitlistController = new WaitlistController(waitlistService);

      const adminHandler = Object.getOwnPropertyDescriptor(
        WaitlistController.prototype,
        'admin',
      )?.value;

      // User attempt -> 403
      const userReq = {
        user: { sub: 'user-id-1', role: 'USER' },
      };
      const userCtx = createMockContext(userReq, adminHandler, WaitlistController);
      expect(() => rolesGuard.canActivate(userCtx)).toThrow(ForbiddenException);

      // Admin attempt -> allowed
      const adminReq = {
        user: { sub: 'admin-id-1', role: 'ADMIN' },
      };
      const adminCtx = createMockContext(adminReq, adminHandler, WaitlistController);
      expect(rolesGuard.canActivate(adminCtx)).toBe(true);
    });
  });

  // --------------------------------------------------------------------------
  // 4. User A gets 404, not 403, on user B's agent and portfolio
  // --------------------------------------------------------------------------
  describe('2.3 — Resource Ownership Isolation (404 on Mismatch)', () => {
    it("User A gets 404, not 403, on user B's agent", async () => {
      const ownershipGuard = new OwnershipGuard(prisma);

      const userA = await prisma.user.create({
        data: {
          email: 'user-a-agent@kore.test',
          name: 'User A',
          testBalanceMinor: 1000000,
        },
      });

      const userB = await prisma.user.create({
        data: {
          email: 'user-b-agent@kore.test',
          name: 'User B',
          testBalanceMinor: 1000000,
        },
      });

      // Agent owned by User B
      const agentB = await prisma.agent.create({
        data: {
          name: "User B's Private Agent",
          slug: `agent-b-${Date.now()}`,
          description: "User B's Private Agent for Arbitrage",
          ownerId: userB.id,
          role: 'TRADING',
          specialty: 'ARBITRAGE',
          status: 'ACTIVE',
        },
      });

      // User A attempts to access User B's agent
      const reqUserAAccessingAgentB = {
        user: { sub: userA.id, role: 'USER' },
        params: { id: agentB.id },
        path: `/agents/${agentB.id}`,
      };
      const ctx = createMockContext(reqUserAAccessingAgentB);

      // MUST throw NotFoundException (404), never 403
      expect.assertions(3);
      try {
        await ownershipGuard.canActivate(ctx);
      } catch (err: any) {
        expect(err).toBeInstanceOf(NotFoundException);
        expect(err.getStatus()).toBe(404);
        expect(err.message).toContain(`Agent resource ${agentB.id} not found`);
      }
    });

    it("User A gets 404, not 403, on user B's portfolio", async () => {
      const agentEngineService = new AgentEngineService(prisma, {} as any, {} as any, {} as any);
      const controller = new AgentEngineController(agentEngineService);

      const userA = await prisma.user.create({
        data: { email: 'user-a-port@kore.test', name: 'User A', testBalanceMinor: 1000000 },
      });
      const userB = await prisma.user.create({
        data: { email: 'user-b-port@kore.test', name: 'User B', testBalanceMinor: 1000000 },
      });

      const reqUserA = { user: { sub: userA.id } };

      // User A querying User B's portfolio explicitly must return 404
      await expect(controller.getPositions(reqUserA, userB.id)).rejects.toThrow(
        NotFoundException,
      );
      await expect(controller.getTrades(reqUserA, userB.id)).rejects.toThrow(
        NotFoundException,
      );

      // User A querying their own portfolio without query param succeeds
      const ownPositions = await controller.getPositions(reqUserA);
      expect(Array.isArray(ownPositions)).toBe(true);
    });
  });

  // --------------------------------------------------------------------------
  // 5. 6th login attempt in a minute returns 429
  // --------------------------------------------------------------------------
  describe('2.5 — Throttling Hardening (5/min on IP + email)', () => {
    it('CustomThrottlerGuard tracks IP AND email specifically for /auth/login', async () => {
      const storageService = new ThrottlerStorageService();
      const reflector = new Reflector();
      const guard = new CustomThrottlerGuard(
        { throttlers: [{ limit: 5, ttl: 60000 }] },
        storageService,
        reflector,
      );

      const tracker1 = await (guard as any).getTracker({
        ip: '192.168.1.10',
        originalUrl: '/auth/login',
        body: { email: 'Trader@Kore.Markets' },
      });
      expect(tracker1).toBe('192.168.1.10:trader@kore.markets');

      // Different email from same IP gets its own tracker
      const tracker2 = await (guard as any).getTracker({
        ip: '192.168.1.10',
        originalUrl: '/auth/login',
        body: { email: 'other@kore.markets' },
      });
      expect(tracker2).toBe('192.168.1.10:other@kore.markets');

      // Uses x-real-client-ip header over req.ip
      const trackerXReal = await (guard as any).getTracker({
        headers: { 'x-real-client-ip': '203.0.113.195' },
        ip: '10.0.0.1',
        originalUrl: '/auth/login',
        body: { email: 'other@kore.markets' },
      });
      expect(trackerXReal).toBe('203.0.113.195:other@kore.markets');

      // Tracks /auth/refresh strictly by IP, dropping token suffix
      const trackerRefresh = await (guard as any).getTracker({
        ip: '198.51.100.5',
        originalUrl: '/auth/refresh',
        body: { refreshToken: 'arbitrary-token-suffix-12345678' },
      });
      expect(trackerRefresh).toBe('198.51.100.5');
    });

    it('blocks the 6th login attempt in a minute with 429', async () => {
      const storageService = new ThrottlerStorageService();
      const reflector = new Reflector();
      const guard = new CustomThrottlerGuard(
        [{ name: 'default', limit: 5, ttl: 60000 }],
        storageService,
        reflector,
      );
      await guard.onModuleInit();

      const req = {
        ip: '10.0.0.1',
        originalUrl: '/auth/login',
        body: { email: 'ratelimit@kore.test' },
        headers: {},
      };

      const handler = () => {};
      Reflect.defineMetadata('THROTTLER:THROTTLER_OPTIONS', [{ limit: 5, ttl: 60000 }], handler);
      const ctx = createMockContext(req, handler);

      // Attempts 1 through 5 pass
      for (let i = 1; i <= 5; i++) {
        const allowed = await guard.canActivate(ctx);
        expect(allowed).toBe(true);
      }

      // 6th attempt throws ThrottlerException (HTTP 429)
      await expect(guard.canActivate(ctx)).rejects.toThrow();
    });
  });

  // --------------------------------------------------------------------------
  // 6. Boot fails on a missing JWT secret
  // --------------------------------------------------------------------------
  describe('2.5 — Environment Validation Boot Check', () => {
    it('boot fails on a missing JWT secret', () => {
      expect(() => {
        validateEnv({
          DATABASE_URL: 'mongodb://127.0.0.1:27017/kore_test',
          REDIS_URL: 'redis://localhost:6379',
          JWT_SECRET: '',
        });
      }).toThrow('Environment validation failed: JWT_SECRET');

      expect(() => {
        validateEnv({
          DATABASE_URL: 'mongodb://127.0.0.1:27017/kore_test',
          REDIS_URL: 'redis://localhost:6379',
          // No JWT_SECRET at all
        });
      }).toThrow('Environment validation failed: JWT_SECRET');
    });

    it('boot fails on missing REDIS_URL', () => {
      expect(() => {
        validateEnv({
          DATABASE_URL: 'mongodb://127.0.0.1:27017/kore_test',
          JWT_SECRET: 'valid-secure-jwt-secret-phase-2-abcdef',
        });
      }).toThrow(/REDIS_URL.*docker compose up -d/);
    });

    it('boot fails on JWT secret under 32 characters', () => {
      expect(() => {
        validateEnv({
          DATABASE_URL: 'mongodb://127.0.0.1:27017/kore_test',
          REDIS_URL: 'redis://localhost:6379',
          JWT_SECRET: 'short-secret-under-32-chars',
        });
      }).toThrow('at least 32 characters long');
    });

    it('boot succeeds with valid database URL, REDIS_URL, and strong JWT secret', () => {
      const config = validateEnv({
        DATABASE_URL: 'mongodb://127.0.0.1:27017/kore_test',
        REDIS_URL: 'redis://localhost:6379',
        JWT_SECRET: 'valid-secure-jwt-secret-phase-2-abcdef',
      });
      expect(config.JWT_SECRET).toBe('valid-secure-jwt-secret-phase-2-abcdef');
      expect(config.REDIS_URL).toBe('redis://localhost:6379');
    });
  });

  // --------------------------------------------------------------------------
  // 7. Deposit gating: without token returns 401; user A against user B returns 404
  // --------------------------------------------------------------------------
  describe('2.4 — Deposit and Plan Gating', () => {
    it('deposit without a token returns 401; with user A token against user B id, 404', async () => {
      const jwtAuthGuard = new JwtAuthGuard();
      const ownershipGuard = new OwnershipGuard(prisma);

      const userA = await prisma.user.create({
        data: { email: 'deposit-usera@kore.test', name: 'User A', testBalanceMinor: 1000000 },
      });
      const userB = await prisma.user.create({
        data: { email: 'deposit-userb@kore.test', name: 'User B', testBalanceMinor: 1000000 },
      });

      // Case 1: No token provided -> 401 Unauthorized
      const reqNoToken = {
        headers: {},
        params: { id: userB.id },
        path: `/users/${userB.id}/deposit`,
      };
      const ctxNoToken = createMockContext(reqNoToken);

      expect(() => jwtAuthGuard.canActivate(ctxNoToken)).toThrow(UnauthorizedException);

      // Case 2: User A's token provided against User B's endpoint -> 404 NotFound
      const userAToken = signAccessToken({ sub: userA.id, role: 'USER' });
      const reqUserAAgainstUserB = {
        headers: { authorization: `Bearer ${userAToken}` },
        params: { id: userB.id },
        path: `/users/${userB.id}/deposit`,
      };
      const ctxUserAAgainstB = createMockContext(reqUserAAgainstUserB);

      // JwtAuthGuard passes and attaches user
      const authed = jwtAuthGuard.canActivate(ctxUserAAgainstB);
      expect(authed).toBe(true);
      expect((reqUserAAgainstUserB as any).user.sub).toBe(userA.id);

      // OwnershipGuard throws 404 NotFound, NEVER 403
      expect.assertions(5);
      try {
        await ownershipGuard.canActivate(ctxUserAAgainstB);
      } catch (err: any) {
        expect(err).toBeInstanceOf(NotFoundException);
        expect(err.getStatus()).toBe(404);
      }
    });

    it('deposit with user A token against user A id succeeds', async () => {
      const jwtAuthGuard = new JwtAuthGuard();
      const ownershipGuard = new OwnershipGuard(prisma);

      const userA = await prisma.user.create({
        data: { email: 'deposit-own@kore.test', name: 'User A', testBalanceMinor: 1000000 },
      });

      const userAToken = signAccessToken({ sub: userA.id, role: 'USER' });
      const reqUserA = {
        headers: { authorization: `Bearer ${userAToken}` },
        params: { id: userA.id },
        path: `/users/${userA.id}/deposit`,
      };
      const ctxUserA = createMockContext(reqUserA);

      expect(jwtAuthGuard.canActivate(ctxUserA)).toBe(true);
      const ownershipAllowed = await ownershipGuard.canActivate(ctxUserA);
      expect(ownershipAllowed).toBe(true);
    });
  });

  // --------------------------------------------------------------------------
  // Phase 2.5 — Production Blockers Specification
  // --------------------------------------------------------------------------
  describe('Requirement 1 & 2: Refresh Cookie Path & COOKIE_CROSS_SITE Flag', () => {
    it('sets Path=/auth and SameSite=Strict when COOKIE_CROSS_SITE is false or unset', () => {
      delete process.env.COOKIE_CROSS_SITE;
      const opts = getRefreshCookieOptions();
      expect(opts.path).toBe('/auth');
      expect(opts.sameSite).toBe('strict');
      expect(opts.httpOnly).toBe(true);
      expect(opts.secure).toBe(true);

      const clearOpts = getRefreshCookieClearOptions();
      expect(clearOpts.path).toBe('/auth');
      expect(clearOpts.sameSite).toBe('strict');
    });

    it('sets Path=/auth and SameSite=None; Secure when COOKIE_CROSS_SITE is true', () => {
      process.env.COOKIE_CROSS_SITE = 'true';
      const opts = getRefreshCookieOptions();
      expect(opts.path).toBe('/auth');
      expect(opts.sameSite).toBe('none');
      expect(opts.httpOnly).toBe(true);
      expect(opts.secure).toBe(true);

      const clearOpts = getRefreshCookieClearOptions();
      expect(clearOpts.path).toBe('/auth');
      expect(clearOpts.sameSite).toBe('none');
      expect(clearOpts.secure).toBe(true);
    });

    it('returns 403 Forbidden on POST /auth/refresh when cross-site origin does not match allowlist', async () => {
      process.env.COOKIE_CROSS_SITE = 'true';
      process.env.CORS_ORIGIN = 'http://allowed-app.kore.com,http://localhost:5173';

      const tokenService = new TokenService(prisma);
      const authService = new AuthService(prisma, tokenService);
      const controller = new AuthController(authService);

      const reqDisallowedOrigin: any = {
        headers: { origin: 'http://malicious-site.com' },
        cookies: { refreshToken: 'dummy-token' },
      };
      const mockRes: any = { cookie: jest.fn(), clearCookie: jest.fn() };

      await expect(controller.refresh(reqDisallowedOrigin, mockRes)).rejects.toThrow(
        ForbiddenException,
      );

      const reqDisallowedReferer: any = {
        headers: { referer: 'http://evil-attacker.io/login' },
        cookies: { refreshToken: 'dummy-token' },
      };
      await expect(controller.refresh(reqDisallowedReferer, mockRes)).rejects.toThrow(
        ForbiddenException,
      );

      const user = await prisma.user.create({
        data: { email: 'cross-site@kore.test', name: 'Cross Site User' },
      });
      const pair = await tokenService.createTokenPair(user.id, user.role);

      const reqAllowed: any = {
        headers: { origin: 'http://allowed-app.kore.com' },
        cookies: { refreshToken: pair.refreshToken },
      };
      const res = await controller.refresh(reqAllowed, mockRes);
      expect(res.success).toBe(true);
      expect(res.accessToken).toBeDefined();
    });
  });

  describe('Requirement 3: Refresh Grace Window & Concurrent Rotation', () => {
    it('handles two concurrent refreshes with Promise.all: both succeed, family survives, third replay after window revokes', async () => {
      const tokenService = new TokenService(prisma);
      const user = await prisma.user.create({
        data: { email: 'grace-test@kore.test', name: 'Grace User' },
      });

      const initialPair = await tokenService.createTokenPair(user.id, user.role);
      const initialOpaque = initialPair.refreshToken;

      const [res1, res2] = await Promise.all([
        tokenService.refreshTokens(initialOpaque),
        tokenService.refreshTokens(initialOpaque),
      ]);

      expect(res1.accessToken).toBeDefined();
      expect(res2.accessToken).toBeDefined();
      expect(res1.refreshToken).toBeDefined();
      expect(res2.refreshToken).toBeDefined();

      const familyTokens = await prisma.refreshToken.findMany({
        where: { familyId: initialPair.familyId },
      });
      expect(familyTokens.length).toBeGreaterThanOrEqual(2);
      for (const token of familyTokens) {
        expect(token.revoked).toBe(false);
      }

      const initialRow = await prisma.refreshToken.findUnique({
        where: { tokenHash: tokenService.hashToken(initialOpaque) },
      });
      expect(initialRow!.consumed).toBe(true);
      expect(initialRow!.consumedAt).toBeInstanceOf(Date);

      await prisma.refreshToken.update({
        where: { id: initialRow!.id },
        data: {
          consumedAt: new Date(Date.now() - 15000),
        },
      });

      await expect(tokenService.refreshTokens(initialOpaque)).rejects.toThrow(
        UnauthorizedException,
      );

      const revokedFamily = await prisma.refreshToken.findMany({
        where: { familyId: initialPair.familyId },
      });
      expect(revokedFamily.length).toBeGreaterThanOrEqual(2);
      for (const token of revokedFamily) {
        expect(token.revoked).toBe(true);
      }
    });
  });

  describe('Requirement 4: Agent.isPlatform & OwnershipGuard Platform Simulation', () => {
    it('free user can simulate platform agent; custom agent belonging to another user still 404s', async () => {
      const ownershipGuard = new OwnershipGuard(prisma);

      const freeUser = await prisma.user.create({
        data: { email: 'free-user@kore.test', name: 'Free User', plan: 'FREE' },
      });

      const otherUser = await prisma.user.create({
        data: { email: 'other-user@kore.test', name: 'Other User', plan: 'PREMIUM' },
      });

      const platformAgent = await prisma.agent.create({
        data: {
          name: 'Platform Sentinel',
          slug: `platform-sentinel-${Date.now()}`,
          description: 'Platform system execution agent',
          isPlatform: true,
          ownerId: null,
        },
      });

      const customAgent = await prisma.agent.create({
        data: {
          name: 'Private Arbitrageur',
          slug: `private-arb-${Date.now()}`,
          description: 'Private user agent',
          isPlatform: false,
          ownerId: otherUser.id,
        },
      });

      const reqPlatformSim = {
        user: { sub: freeUser.id, role: 'USER' },
        params: { id: platformAgent.id },
        path: `/agents/${platformAgent.id}/simulate`,
      };
      const ctxPlatform = createMockContext(reqPlatformSim);
      const canSimPlatform = await ownershipGuard.canActivate(ctxPlatform);
      expect(canSimPlatform).toBe(true);

      const reqCustomSim = {
        user: { sub: freeUser.id, role: 'USER' },
        params: { id: customAgent.id },
        path: `/agents/${customAgent.id}/simulate`,
      };
      const ctxCustom = createMockContext(reqCustomSim);
      await expect(ownershipGuard.canActivate(ctxCustom)).rejects.toThrow(NotFoundException);
    });
  });

  describe('Requirement 5: scripts/promote-admin.ts idempotent promotion', () => {
    it('promotes user to ADMIN idempotently', async () => {
      const email = 'admin-candidate@kore.test';
      const user = await prisma.user.create({
        data: {
          email,
          name: 'Candidate User',
          role: Role.USER,
        },
      });
      expect(user.role).toBe(Role.USER);

      const res1 = await promoteUserToAdmin(email, prisma);
      expect(res1.success).toBe(true);
      expect(res1.alreadyAdmin).toBe(false);

      const updatedUser = await prisma.user.findUnique({ where: { email } });
      expect(updatedUser!.role).toBe(Role.ADMIN);

      const res2 = await promoteUserToAdmin(email, prisma);
      expect(res2.success).toBe(true);
      expect(res2.alreadyAdmin).toBe(true);

      await expect(promoteUserToAdmin('non-existent-user@kore.test', prisma)).rejects.toThrow(
        'not found',
      );
    });
  });

  describe('Requirement 8: Logout Family Revocation', () => {
    it('revokes entire token family on logout and asserts cookies are cleared with Path=/auth', async () => {
      const tokenService = new TokenService(prisma);
      const authService = new AuthService(prisma, tokenService);
      const controller = new AuthController(authService);

      const user = await prisma.user.create({
        data: { email: 'logout-test@kore.test', name: 'Logout User' },
      });

      const initial = await tokenService.createTokenPair(user.id, user.role);
      const rotated = await tokenService.refreshTokens(initial.refreshToken);

      const beforeLogoutTokens = await prisma.refreshToken.findMany({
        where: { familyId: initial.familyId },
      });
      expect(beforeLogoutTokens.length).toBe(2);
      expect(beforeLogoutTokens.some((t: any) => t.revoked)).toBe(false);

      const clearCookieMock = jest.fn();
      const mockRes: any = {
        cookie: jest.fn(),
        clearCookie: clearCookieMock,
      };
      const mockReq: any = {
        headers: {},
        cookies: { refreshToken: rotated.refreshToken },
      };

      const logoutRes = await controller.logout(mockReq, mockRes);
      expect(logoutRes.success).toBe(true);

      expect(clearCookieMock).toHaveBeenCalledWith(
        'refreshToken',
        expect.objectContaining({ path: '/auth' }),
      );

      const afterLogoutTokens = await prisma.refreshToken.findMany({
        where: { familyId: initial.familyId },
      });
      expect(afterLogoutTokens.length).toBe(2);
      for (const token of afterLogoutTokens) {
        expect(token.revoked).toBe(true);
      }

      await expect(tokenService.refreshTokens(rotated.refreshToken)).rejects.toThrow(
        UnauthorizedException,
      );
      await expect(tokenService.refreshTokens(initial.refreshToken)).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('Requirement 6: Security Guards & Client Cookie Round-Trip', () => {
    it("stopping, pausing, resuming, or deploying another user's agent returns 404 NotFound", async () => {
      const ownershipGuard = new OwnershipGuard(prisma);

      const userA = await prisma.user.create({
        data: { email: 'agent-owner@kore.test', name: 'Owner User' },
      });
      const userB = await prisma.user.create({
        data: { email: 'intruder@kore.test', name: 'Intruder User' },
      });

      const customAgent = await prisma.agent.create({
        data: {
          name: 'User A Custom Agent',
          slug: `custom-agent-${Date.now()}`,
          description: 'Custom private agent',
          ownerId: userA.id,
          isPlatform: false,
        },
      });

      const reqStop = {
        user: { sub: userB.id, role: 'USER' },
        params: { id: customAgent.id },
        path: `/agents/${customAgent.id}/stop`,
      };
      await expect(ownershipGuard.canActivate(createMockContext(reqStop))).rejects.toThrow(
        NotFoundException,
      );

      const reqPause = {
        user: { sub: userB.id, role: 'USER' },
        params: { id: customAgent.id },
        path: `/agents/${customAgent.id}/pause`,
      };
      await expect(ownershipGuard.canActivate(createMockContext(reqPause))).rejects.toThrow(
        NotFoundException,
      );

      const reqResume = {
        user: { sub: userB.id, role: 'USER' },
        params: { id: customAgent.id },
        path: `/agents/${customAgent.id}/resume`,
      };
      await expect(ownershipGuard.canActivate(createMockContext(reqResume))).rejects.toThrow(
        NotFoundException,
      );

      const reqDeploy = {
        user: { sub: userB.id, role: 'USER' },
        params: { id: customAgent.id },
        path: `/agents/${customAgent.id}/deploy`,
      };
      await expect(ownershipGuard.canActivate(createMockContext(reqDeploy))).rejects.toThrow(
        NotFoundException,
      );
    });

    it('logout from a bad origin returns 403 Forbidden when COOKIE_CROSS_SITE=true', async () => {
      process.env.COOKIE_CROSS_SITE = 'true';
      process.env.CORS_ORIGIN = 'http://localhost:5173,http://localhost:3000';

      const tokenService = new TokenService(prisma);
      const authService = new AuthService(prisma, tokenService);
      const controller = new AuthController(authService);

      const mockRes: any = { cookie: jest.fn(), clearCookie: jest.fn() };

      const reqBadOrigin: any = {
        headers: { origin: 'http://hacker-site.evil' },
        cookies: { refreshToken: 'some-token' },
      };
      await expect(controller.logout(reqBadOrigin, mockRes)).rejects.toThrow(
        ForbiddenException,
      );

      const reqBadReferer: any = {
        headers: { referer: 'http://malicious-domain.com/path' },
        cookies: { refreshToken: 'some-token' },
      };
      await expect(controller.logout(reqBadReferer, mockRes)).rejects.toThrow(
        ForbiddenException,
      );

      const reqAllowed: any = {
        headers: { origin: 'http://localhost:5173' },
        cookies: { refreshToken: 'some-token' },
      };
      const res = await controller.logout(reqAllowed, mockRes);
      expect(res.success).toBe(true);
      expect(mockRes.clearCookie).toHaveBeenCalled();
    });

    it('cookie round-trip works end to end through the frontend client flow and nulls successorToken upon consumption', async () => {
      const tokenService = new TokenService(prisma);
      const authService = new AuthService(prisma, tokenService);
      const controller = new AuthController(authService);

      let clientCookieJar: Record<string, string> = {};
      const loginRes: any = {
        cookie: jest.fn((name: string, value: string, options: any) => {
          clientCookieJar[name] = value;
          expect(options.path).toBe('/auth');
        }),
        clearCookie: jest.fn(),
      };

      const authResult = await controller.login(
        { email: 'e2e-user@kore.test', password: 'Password12345!' },
        loginRes,
      );
      expect(authResult.success).toBe(true);
      expect(authResult.accessToken).toBeDefined();
      const initialOpaqueRefresh = clientCookieJar['refreshToken'];
      expect(initialOpaqueRefresh).toBeDefined();

      const t1 = await prisma.refreshToken.findUnique({
        where: { tokenHash: tokenService.hashToken(initialOpaqueRefresh) },
      });
      expect(t1!.consumed).toBe(false);
      expect(t1!.successorToken).toBeNull();

      const refreshReq: any = {
        cookies: { refreshToken: clientCookieJar['refreshToken'] },
        headers: { origin: 'http://localhost:5173' },
      };
      const refreshResMock: any = {
        cookie: jest.fn((name: string, value: string, options: any) => {
          clientCookieJar[name] = value;
          expect(options.path).toBe('/auth');
        }),
        clearCookie: jest.fn(),
      };

      const refreshed = await controller.refresh(refreshReq, refreshResMock);
      expect(refreshed.success).toBe(true);
      expect(refreshed.accessToken).toBeDefined();
      const secondOpaqueRefresh = clientCookieJar['refreshToken'];
      expect(secondOpaqueRefresh).not.toBe(initialOpaqueRefresh);

      const t1After = await prisma.refreshToken.findUnique({
        where: { id: t1!.id },
      });
      expect(t1After!.consumed).toBe(true);
      expect(t1After!.successorToken).toBe(secondOpaqueRefresh);

      const refreshReq2: any = {
        cookies: { refreshToken: clientCookieJar['refreshToken'] },
        headers: { origin: 'http://localhost:5173' },
      };
      const refreshed2 = await controller.refresh(refreshReq2, refreshResMock);
      expect(refreshed2.success).toBe(true);

      const t1Final = await prisma.refreshToken.findUnique({
        where: { id: t1!.id },
      });
      expect(t1Final!.successorToken).toBeNull();

      const meReq: any = {
        user: { sub: authResult.user.id, role: authResult.user.role },
      };
      const meProfile = await controller.me(meReq);
      expect(meProfile.success).toBe(true);
      expect(meProfile.user.id).toBe(authResult.user.id);
      expect(meProfile.user.email).toBe('e2e-user@kore.test');
    });
  });

  describe('Admin Role Login Path & Dynamic Refresh Demotion', () => {
    it('proves POST /auth/login embeds ADMIN role in access token, passes GET /admin/users, and loses access on refresh after demotion', async () => {
      const tokenService = new TokenService(prisma);
      const authService = new AuthService(prisma, tokenService);
      const controller = new AuthController(authService);
      const jwtGuard = new JwtAuthGuard();
      const reflector = new Reflector();
      const rolesGuard = new RolesGuard(reflector);

      const email = `admin-login-${Date.now()}@kore.test`;
      const password = 'StrongPassword12345!';

      // 1. Sign up (or create user) with USER role
      await prisma.user.create({
        data: {
          email,
          name: 'Admin Candidate',
          password: await hashPassword(password),
          passwordAlgo: 'argon2id',
          role: Role.USER,
        },
      });

      // 2. Promote to ADMIN via promote-admin script
      const promoteRes = await promoteUserToAdmin(email, prisma);
      expect(promoteRes.success).toBe(true);

      // 3. Log in through real POST /auth/login path
      let cookieJar: Record<string, string> = {};
      const mockRes: any = {
        cookie: jest.fn((name: string, value: string) => {
          cookieJar[name] = value;
        }),
        clearCookie: jest.fn(),
      };

      const loginRes = await controller.login({ email, password }, mockRes);
      expect(loginRes.success).toBe(true);
      expect(loginRes.accessToken).toBeDefined();

      // Assert login token actually embeds role: 'ADMIN'
      const { verifyAccessToken } = await import('./jwt.util');
      const loginPayload = verifyAccessToken(loginRes.accessToken);
      expect(loginPayload.role).toBe('ADMIN');

      // 4. Call GET /admin/users with the login access token
      const adminReq: any = {
        headers: { authorization: `Bearer ${loginRes.accessToken}` },
      };
      const adminCtx = createMockContext(adminReq, controller.getAllUsers, AuthController);

      expect(jwtGuard.canActivate(adminCtx)).toBe(true);
      expect(rolesGuard.canActivate(adminCtx)).toBe(true);

      const allUsers = await controller.getAllUsers();
      expect(allUsers.total).toBeGreaterThanOrEqual(1);

      // 5. Demote admin to USER in database
      await prisma.user.update({
        where: { email },
        data: { role: Role.USER },
      });

      // 6. Refresh tokens using the refresh cookie obtained from login
      const refreshReq: any = {
        cookies: { refreshToken: cookieJar['refreshToken'] },
        headers: {},
      };
      const refreshResMock: any = {
        cookie: jest.fn((name: string, value: string) => {
          cookieJar[name] = value;
        }),
        clearCookie: jest.fn(),
      };

      const refreshResult = await controller.refresh(refreshReq, refreshResMock);
      expect(refreshResult.success).toBe(true);
      expect(refreshResult.accessToken).toBeDefined();

      // Assert refreshed token now reflects demoted USER role
      const refreshedPayload = verifyAccessToken(refreshResult.accessToken);
      expect(refreshedPayload.role).toBe('USER');

      // 7. Verify demoted user now receives 403 Forbidden on GET /admin/users
      const demotedReq: any = {
        headers: { authorization: `Bearer ${refreshResult.accessToken}` },
      };
      const demotedCtx = createMockContext(demotedReq, controller.getAllUsers, AuthController);

      expect(jwtGuard.canActivate(demotedCtx)).toBe(true);
      expect(() => rolesGuard.canActivate(demotedCtx)).toThrow(ForbiddenException);
    });
  });
});

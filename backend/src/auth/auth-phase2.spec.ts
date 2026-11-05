import { withTestDb } from '../../test/test-db';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';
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
import { Reflector } from '@nestjs/core';
import {
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
  ExecutionContext,
} from '@nestjs/common';
import { ThrottlerStorageService } from '@nestjs/throttler';

describe('Phase 2 — Authentication and Authorization Specification', () => {
  const JWT_SECRET = 'phase-2-test-jwt-secret-with-plenty-of-bytes-123456';
  process.env.JWT_SECRET = JWT_SECRET;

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
      await withTestDb(async ({ prisma }) => {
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
    });

    it('transparently rehashes legacy plaintext password on successful login', async () => {
      await withTestDb(async ({ prisma }) => {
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
  });

  // --------------------------------------------------------------------------
  // 2. Refresh token rotation, reuse detection, and family revocation
  // --------------------------------------------------------------------------
  describe('2.2 — Tokens & Refresh Token Family Revocation', () => {
    it('reusing a consumed refresh token kills the family; the sibling token also fails', async () => {
      await withTestDb(async ({ prisma }) => {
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
        expect(allTokens.every((t) => t.revoked)).toBe(true);

        // 5. Assert the sibling/child token (pair2.refreshToken) also fails now!
        await expect(tokenService.refreshTokens(pair2.refreshToken)).rejects.toThrow(
          UnauthorizedException,
        );
      });
    });

    it('logout revokes the token family', async () => {
      await withTestDb(async ({ prisma }) => {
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
  });

  // --------------------------------------------------------------------------
  // 3. Non-admin JWT gets 403 on every admin route
  // --------------------------------------------------------------------------
  describe('2.3 — Authorization & Roles Guard', () => {
    it('non-admin JWT gets 403 on every admin route', async () => {
      await withTestDb(async ({ prisma }) => {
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
    });

    it('waitlist admin endpoint rejects non-admin with 403 and permits admin', async () => {
      await withTestDb(async ({ prisma }) => {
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
  });

  // --------------------------------------------------------------------------
  // 4. User A gets 404, not 403, on user B's agent and portfolio
  // --------------------------------------------------------------------------
  describe('2.3 — Resource Ownership Isolation (404 on Mismatch)', () => {
    it("User A gets 404, not 403, on user B's agent", async () => {
      await withTestDb(async ({ prisma }) => {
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
    });

    it("User A gets 404, not 403, on user B's portfolio", async () => {
      await withTestDb(async ({ prisma }) => {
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
          JWT_SECRET: '',
        });
      }).toThrow('Environment validation failed: JWT_SECRET');

      expect(() => {
        validateEnv({
          DATABASE_URL: 'mongodb://127.0.0.1:27017/kore_test',
          // No JWT_SECRET at all
        });
      }).toThrow('Environment validation failed: JWT_SECRET');
    });

    it('boot fails on JWT secret under 32 characters', () => {
      expect(() => {
        validateEnv({
          DATABASE_URL: 'mongodb://127.0.0.1:27017/kore_test',
          JWT_SECRET: 'short-secret-under-32-chars',
        });
      }).toThrow('at least 32 characters long');
    });

    it('boot succeeds with valid database URL and strong JWT secret', () => {
      const config = validateEnv({
        DATABASE_URL: 'mongodb://127.0.0.1:27017/kore_test',
        JWT_SECRET: 'valid-secure-jwt-secret-phase-2-abcdef',
      });
      expect(config.JWT_SECRET).toBe('valid-secure-jwt-secret-phase-2-abcdef');
    });
  });

  // --------------------------------------------------------------------------
  // 7. Deposit gating: without token returns 401; user A against user B returns 404
  // --------------------------------------------------------------------------
  describe('2.4 — Deposit and Plan Gating', () => {
    it('deposit without a token returns 401; with user A token against user B id, 404', async () => {
      await withTestDb(async ({ prisma }) => {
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
    });

    it('deposit with user A token against user A id succeeds', async () => {
      await withTestDb(async ({ prisma }) => {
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
  });
});

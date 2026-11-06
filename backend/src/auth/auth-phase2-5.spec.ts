import { createTestDb, TestDbContext } from '../../test/test-db';
import { AuthService } from './auth.service';
import { TokenService, getRefreshCookieOptions, getRefreshCookieClearOptions } from './token.service';
import { AuthController } from './auth.controller';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { OwnershipGuard } from './guards/ownership.guard';
import { signAccessToken } from './jwt.util';
import { promoteUserToAdmin } from '../../scripts/promote-admin';
import { ForbiddenException, NotFoundException, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Role } from '@prisma/client';

describe('Phase 2.5 — Production Blockers Specification', () => {
  let testCtx: TestDbContext;
  let prisma: any;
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

  function createMockContext(req: any, res?: any): ExecutionContext {
    const mockRes = res || {
      cookie: jest.fn(),
      clearCookie: jest.fn(),
    };
    return {
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => mockRes,
        getNext: () => jest.fn(),
      }),
      getHandler: () => () => {},
      getClass: () => class DummyClass {},
      getArgs: () => [req, mockRes],
      getArgByIndex: (i: number) => (i === 0 ? req : mockRes),
      getType: () => 'http',
    } as unknown as ExecutionContext;
  }

  // --------------------------------------------------------------------------
  // 1 & 2. Cookie Path & COOKIE_CROSS_SITE Flag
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
      await (async () => {
        process.env.COOKIE_CROSS_SITE = 'true';
        process.env.CORS_ORIGIN = 'http://allowed-app.kore.com,http://localhost:5173';

        const tokenService = new TokenService(prisma);
        const authService = new AuthService(prisma, tokenService);
        const controller = new AuthController(authService);

        // Case A: Disallowed Origin header -> 403
        const reqDisallowedOrigin: any = {
          headers: { origin: 'http://malicious-site.com' },
          cookies: { refreshToken: 'dummy-token' },
        };
        const mockRes: any = { cookie: jest.fn(), clearCookie: jest.fn() };

        await expect(controller.refresh(reqDisallowedOrigin, mockRes)).rejects.toThrow(
          ForbiddenException,
        );

        // Case B: Disallowed Referer header -> 403
        const reqDisallowedReferer: any = {
          headers: { referer: 'http://evil-attacker.io/login' },
          cookies: { refreshToken: 'dummy-token' },
        };
        await expect(controller.refresh(reqDisallowedReferer, mockRes)).rejects.toThrow(
          ForbiddenException,
        );

        // Case C: Allowed Origin -> passes origin check (will proceed to token validation)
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
      })();
    });
  });

  // --------------------------------------------------------------------------
  // 3. Refresh Grace & Concurrency Specification
  // --------------------------------------------------------------------------
  describe('Requirement 3: Refresh Grace Window & Concurrent Rotation', () => {
    it('handles two concurrent refreshes with Promise.all: both succeed, family survives, third replay after window revokes', async () => {
      await (async () => {
        const tokenService = new TokenService(prisma);
        const user = await prisma.user.create({
          data: { email: 'grace-test@kore.test', name: 'Grace User' },
        });

        // 1. Initial token pair issued
        const initialPair = await tokenService.createTokenPair(user.id, user.role);
        const initialOpaque = initialPair.refreshToken;

        // 2. Fire two concurrent refreshes with Promise.all presenting the same token
        const [res1, res2] = await Promise.all([
          tokenService.refreshTokens(initialOpaque),
          tokenService.refreshTokens(initialOpaque),
        ]);

        // Both calls must succeed!
        expect(res1.accessToken).toBeDefined();
        expect(res2.accessToken).toBeDefined();
        expect(res1.refreshToken).toBeDefined();
        expect(res2.refreshToken).toBeDefined();

        // The family survives! Verify none of the family tokens are marked revoked.
        const familyTokens = await prisma.refreshToken.findMany({
          where: { familyId: initialPair.familyId },
        });
        expect(familyTokens.length).toBeGreaterThanOrEqual(2);
        for (const token of familyTokens) {
          expect(token.revoked).toBe(false);
        }

        // The initial token should be consumed with consumedAt recorded
        const initialRow = await prisma.refreshToken.findUnique({
          where: { tokenHash: tokenService.hashToken(initialOpaque) },
        });
        expect(initialRow!.consumed).toBe(true);
        expect(initialRow!.consumedAt).toBeInstanceOf(Date);

        // 3. Third replay outside the 10s grace window (simulate expired consumedAt)
        await prisma.refreshToken.update({
          where: { id: initialRow!.id },
          data: {
            consumedAt: new Date(Date.now() - 15000), // 15 seconds ago (> 10s grace)
          },
        });

        // Calling refresh with the original token now must trigger revocation
        await expect(tokenService.refreshTokens(initialOpaque)).rejects.toThrow(
          UnauthorizedException,
        );

        // Assert all tokens in the family are now revoked
        const revokedFamily = await prisma.refreshToken.findMany({
          where: { familyId: initialPair.familyId },
        });
        expect(revokedFamily.length).toBeGreaterThanOrEqual(2);
        for (const token of revokedFamily) {
          expect(token.revoked).toBe(true);
        }
      })();
    });
  });

  // --------------------------------------------------------------------------
  // 4. Agent.isPlatform & OwnershipGuard
  // --------------------------------------------------------------------------
  describe('Requirement 4: Agent.isPlatform & OwnershipGuard Platform Simulation', () => {
    it('free user can simulate platform agent; custom agent belonging to another user still 404s', async () => {
      await (async () => {
        const ownershipGuard = new OwnershipGuard(prisma);

        const freeUser = await prisma.user.create({
          data: { email: 'free-user@kore.test', name: 'Free User', plan: 'FREE' },
        });

        const otherUser = await prisma.user.create({
          data: { email: 'other-user@kore.test', name: 'Other User', plan: 'PREMIUM' },
        });

        // Create platform agent (isPlatform: true)
        const platformAgent = await prisma.agent.create({
          data: {
            name: 'Platform Sentinel',
            slug: `platform-sentinel-${Date.now()}`,
            description: 'Platform system execution agent',
            isPlatform: true,
            ownerId: null,
          },
        });

        // Create custom agent owned by otherUser (isPlatform: false)
        const customAgent = await prisma.agent.create({
          data: {
            name: 'Private Arbitrageur',
            slug: `private-arb-${Date.now()}`,
            description: 'Private user agent',
            isPlatform: false,
            ownerId: otherUser.id,
          },
        });

        // 1. Free user simulates platform agent -> OwnershipGuard PASSES
        const reqPlatformSim = {
          user: { sub: freeUser.id, role: 'USER' },
          params: { id: platformAgent.id },
          path: `/agents/${platformAgent.id}/simulate`,
        };
        const ctxPlatform = createMockContext(reqPlatformSim);
        const canSimPlatform = await ownershipGuard.canActivate(ctxPlatform);
        expect(canSimPlatform).toBe(true);

        // 2. Free user simulates custom agent belonging to other user -> 404 NotFoundException
        const reqCustomSim = {
          user: { sub: freeUser.id, role: 'USER' },
          params: { id: customAgent.id },
          path: `/agents/${customAgent.id}/simulate`,
        };
        const ctxCustom = createMockContext(reqCustomSim);
        await expect(ownershipGuard.canActivate(ctxCustom)).rejects.toThrow(NotFoundException);
      })();
    });
  });

  // --------------------------------------------------------------------------
  // 5. scripts/promote-admin.ts idempotent execution
  // --------------------------------------------------------------------------
  describe('Requirement 5: scripts/promote-admin.ts idempotent promotion', () => {
    it('promotes user to ADMIN idempotently', async () => {
      await (async () => {
        const email = 'admin-candidate@kore.test';
        const user = await prisma.user.create({
          data: {
            email,
            name: 'Candidate User',
            role: Role.USER,
          },
        });
        expect(user.role).toBe(Role.USER);

        // First run: promotes to ADMIN
        const res1 = await promoteUserToAdmin(email, prisma);
        expect(res1.success).toBe(true);
        expect(res1.alreadyAdmin).toBe(false);

        const updatedUser = await prisma.user.findUnique({ where: { email } });
        expect(updatedUser!.role).toBe(Role.ADMIN);

        // Second run: idempotent, no-op
        const res2 = await promoteUserToAdmin(email, prisma);
        expect(res2.success).toBe(true);
        expect(res2.alreadyAdmin).toBe(true);

        // Non-existent user throws error
        await expect(promoteUserToAdmin('non-existent-user@kore.test', prisma)).rejects.toThrow(
          'not found',
        );
      })();
    });
  });

  // --------------------------------------------------------------------------
  // 8. Logout Family Revocation Test
  // --------------------------------------------------------------------------
  describe('Requirement 8: Logout Family Revocation', () => {
    it('revokes entire token family on logout and asserts cookies are cleared with Path=/auth', async () => {
      await (async () => {
        const tokenService = new TokenService(prisma);
        const authService = new AuthService(prisma, tokenService);
        const controller = new AuthController(authService);

        const user = await prisma.user.create({
          data: { email: 'logout-test@kore.test', name: 'Logout User' },
        });

        // Create token pair
        const initial = await tokenService.createTokenPair(user.id, user.role);
        // Rotate once so we have 2 tokens in the family
        const rotated = await tokenService.refreshTokens(initial.refreshToken);

        const beforeLogoutTokens = await prisma.refreshToken.findMany({
          where: { familyId: initial.familyId },
        });
        expect(beforeLogoutTokens.length).toBe(2);
        expect(beforeLogoutTokens.some((t: any) => t.revoked)).toBe(false);

        // Call logout via controller
        const clearCookieMock = jest.fn();
        const mockRes: any = {
          cookie: jest.fn(),
          clearCookie: clearCookieMock,
        };
        const mockReq: any = {
          cookies: { refreshToken: rotated.refreshToken },
        };

        const logoutRes = await controller.logout(mockReq, mockRes);
        expect(logoutRes.success).toBe(true);

        // Assert cookie cleared with Path=/auth
        expect(clearCookieMock).toHaveBeenCalledWith(
          'refreshToken',
          expect.objectContaining({ path: '/auth' }),
        );

        // Assert EVERY token in the family is now revoked in the database!
        const afterLogoutTokens = await prisma.refreshToken.findMany({
          where: { familyId: initial.familyId },
        });
        expect(afterLogoutTokens.length).toBe(2);
        for (const token of afterLogoutTokens) {
          expect(token.revoked).toBe(true);
        }

        // Subsequent refresh with either token is strictly rejected
        await expect(tokenService.refreshTokens(rotated.refreshToken)).rejects.toThrow(
          UnauthorizedException,
        );
        await expect(tokenService.refreshTokens(initial.refreshToken)).rejects.toThrow(
          UnauthorizedException,
        );
      })();
    });
  });

  // --------------------------------------------------------------------------
  // Requirement 6: Security and End-to-End Client Tests
  // --------------------------------------------------------------------------
  describe('Requirement 6: Security Guards & Client Cookie Round-Trip', () => {
    it("stopping, pausing, resuming, or deploying another user's agent returns 404 NotFound", async () => {
      await (async () => {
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

        // 1. User B attempts to stop User A's agent -> 404 NotFound
        const reqStop = {
          user: { sub: userB.id, role: 'USER' },
          params: { id: customAgent.id },
          path: `/agents/${customAgent.id}/stop`,
        };
        await expect(ownershipGuard.canActivate(createMockContext(reqStop))).rejects.toThrow(
          NotFoundException,
        );

        // 2. User B attempts to pause User A's agent -> 404 NotFound
        const reqPause = {
          user: { sub: userB.id, role: 'USER' },
          params: { id: customAgent.id },
          path: `/agents/${customAgent.id}/pause`,
        };
        await expect(ownershipGuard.canActivate(createMockContext(reqPause))).rejects.toThrow(
          NotFoundException,
        );

        // 3. User B attempts to resume User A's agent -> 404 NotFound
        const reqResume = {
          user: { sub: userB.id, role: 'USER' },
          params: { id: customAgent.id },
          path: `/agents/${customAgent.id}/resume`,
        };
        await expect(ownershipGuard.canActivate(createMockContext(reqResume))).rejects.toThrow(
          NotFoundException,
        );

        // 4. User B attempts to deploy User A's agent -> 404 NotFound
        const reqDeploy = {
          user: { sub: userB.id, role: 'USER' },
          params: { id: customAgent.id },
          path: `/agents/${customAgent.id}/deploy`,
        };
        await expect(ownershipGuard.canActivate(createMockContext(reqDeploy))).rejects.toThrow(
          NotFoundException,
        );
      })();
    });

    it('logout from a bad origin returns 403 Forbidden when COOKIE_CROSS_SITE=true', async () => {
      await (async () => {
        process.env.COOKIE_CROSS_SITE = 'true';
        process.env.CORS_ORIGIN = 'http://localhost:5173,http://localhost:3000';

        const tokenService = new TokenService(prisma);
        const authService = new AuthService(prisma, tokenService);
        const controller = new AuthController(authService);

        const mockRes: any = { cookie: jest.fn(), clearCookie: jest.fn() };

        // Disallowed Origin header -> 403
        const reqBadOrigin: any = {
          headers: { origin: 'http://hacker-site.evil' },
          cookies: { refreshToken: 'some-token' },
        };
        await expect(controller.logout(reqBadOrigin, mockRes)).rejects.toThrow(
          ForbiddenException,
        );

        // Disallowed Referer header -> 403
        const reqBadReferer: any = {
          headers: { referer: 'http://malicious-domain.com/path' },
          cookies: { refreshToken: 'some-token' },
        };
        await expect(controller.logout(reqBadReferer, mockRes)).rejects.toThrow(
          ForbiddenException,
        );

        // Allowed Origin -> passes and clears cookie
        const reqAllowed: any = {
          headers: { origin: 'http://localhost:5173' },
          cookies: { refreshToken: 'some-token' },
        };
        const res = await controller.logout(reqAllowed, mockRes);
        expect(res.success).toBe(true);
        expect(mockRes.clearCookie).toHaveBeenCalled();
      })();
    });

    it('cookie round-trip works end to end through the frontend client flow and nulls successorToken upon consumption', async () => {
      await (async () => {
        const tokenService = new TokenService(prisma);
        const authService = new AuthService(prisma, tokenService);
        const controller = new AuthController(authService);

        // 1. User logs in (auto-creates or signs in)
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

        // Check initial token record in DB: unconsumed, no successor yet
        const t1 = await prisma.refreshToken.findUnique({
          where: { tokenHash: tokenService.hashToken(initialOpaqueRefresh) },
        });
        expect(t1!.consumed).toBe(false);
        expect(t1!.successorToken).toBeNull();

        // 2. Client encounters expired accessToken -> calls silentRefresh()
        // Client performs POST /auth/refresh with credentials: 'include' sending the cookie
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

        // Check DB state: t1 is consumed, has successorToken set strictly during grace
        const t1After = await prisma.refreshToken.findUnique({
          where: { id: t1!.id },
        });
        expect(t1After!.consumed).toBe(true);
        expect(t1After!.successorToken).toBe(secondOpaqueRefresh);

        // 3. Next client rotation consumes the successor (secondOpaqueRefresh)
        const refreshReq2: any = {
          cookies: { refreshToken: clientCookieJar['refreshToken'] },
          headers: { origin: 'http://localhost:5173' },
        };
        const refreshed2 = await controller.refresh(refreshReq2, refreshResMock);
        expect(refreshed2.success).toBe(true);

        // Invariant Requirement 1: When the successor is consumed, its predecessor's successorToken IS NULLED!
        const t1Final = await prisma.refreshToken.findUnique({
          where: { id: t1!.id },
        });
        expect(t1Final!.successorToken).toBeNull();

        // 4. Verify access token from cookie refresh authenticates protected route (GET /auth/me)
        const meReq: any = {
          user: { sub: authResult.user.id, role: authResult.user.role },
        };
        const meProfile = await controller.me(meReq);
        expect(meProfile.success).toBe(true);
        expect(meProfile.user.id).toBe(authResult.user.id);
        expect(meProfile.user.email).toBe('e2e-user@kore.test');
      })();
    });
  });
});

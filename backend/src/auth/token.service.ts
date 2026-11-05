import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import * as crypto from 'crypto';
import { signAccessToken } from './jwt.util';
import { User } from '@prisma/client';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  familyId: string;
}

export const REFRESH_COOKIE_NAME = 'refreshToken';

export function getRefreshCookieOptions() {
  const isCrossSite = process.env.COOKIE_CROSS_SITE === 'true';
  return {
    httpOnly: true,
    secure: true,
    sameSite: (isCrossSite ? 'none' : 'strict') as 'none' | 'strict',
    path: '/auth',
    maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
  };
}

export function getRefreshCookieClearOptions() {
  const isCrossSite = process.env.COOKIE_CROSS_SITE === 'true';
  return {
    httpOnly: true,
    secure: true,
    sameSite: (isCrossSite ? 'none' : 'strict') as 'none' | 'strict',
    path: '/auth',
  };
}

export const REFRESH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'strict' as const,
  path: '/auth',
  maxAge: 30 * 24 * 60 * 60 * 1000,
};

@Injectable()
export class TokenService {
  constructor(private prisma: PrismaService) {}

  /**
   * Hashes an opaque token using SHA-256 for secure storage at rest.
   */
  hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  /**
   * Generates a 256-bit (32 bytes) cryptographically random opaque refresh token.
   */
  generateOpaqueToken(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  /**
   * Creates a new access + refresh token pair.
   */
  async createTokenPair(
    userId: string,
    role: string,
    familyId?: string,
    tx?: any,
  ): Promise<TokenPair> {
    const client = tx || this.prisma;
    const tokenFamily = familyId || crypto.randomUUID();
    const opaqueRefreshToken = this.generateOpaqueToken();
    const tokenHash = this.hashToken(opaqueRefreshToken);
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days

    await client.refreshToken.create({
      data: {
        tokenHash,
        userId,
        familyId: tokenFamily,
        expiresAt,
      },
    });

    const accessToken = signAccessToken({ sub: userId, role });

    return {
      accessToken,
      refreshToken: opaqueRefreshToken,
      familyId: tokenFamily,
    };
  }

  /**
   * Rotates refresh token inside a single transaction.
   * Refresh grace: if the presented token is consumed, consumedAt is under 10s old,
   * and its successor is unconsumed, return the successor pair without revoking.
   * Only revoke on reuse outside the window.
   */
  async refreshTokens(opaqueRefreshToken: string): Promise<{
    accessToken: string;
    refreshToken: string;
    user: User;
  }> {
    if (!opaqueRefreshToken) {
      throw new UnauthorizedException('Refresh token is required');
    }

    const tokenHash = this.hashToken(opaqueRefreshToken);
    const GRACE_PERIOD_MS = 10000; // 10 seconds

    // Check token record
    const tokenRecord = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!tokenRecord || tokenRecord.revoked) {
      throw new UnauthorizedException('Invalid or revoked refresh token');
    }

    // Reuse detection with 10s grace window:
    if (tokenRecord.consumed) {
      const now = Date.now();
      const consumedAtTime = tokenRecord.consumedAt ? tokenRecord.consumedAt.getTime() : 0;
      const isWithinGrace = now - consumedAtTime < GRACE_PERIOD_MS;

      if (isWithinGrace && tokenRecord.successorHash) {
        const successor = await this.prisma.refreshToken.findUnique({
          where: { tokenHash: tokenRecord.successorHash },
          include: { user: true },
        });

        if (successor && !successor.consumed && !successor.revoked && tokenRecord.successorToken) {
          // Successor is unconsumed: return successor pair without revoking!
          const accessToken = signAccessToken({
            sub: successor.userId,
            role: successor.user.role,
          });
          return {
            accessToken,
            refreshToken: tokenRecord.successorToken,
            user: successor.user,
          };
        }
      }

      // Outside the grace window, or successor already consumed/revoked: revoke whole family!
      await this.prisma.refreshToken.updateMany({
        where: { familyId: tokenRecord.familyId },
        data: { revoked: true, successorToken: null },
      });
      throw new UnauthorizedException('Refresh token reuse detected. Token family revoked.');
    }

    if (tokenRecord.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token has expired');
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await tx.refreshToken.findUnique({
          where: { id: tokenRecord.id },
          include: { user: true },
        });

        if (!current || current.revoked) {
          throw new UnauthorizedException('Invalid or revoked refresh token');
        }

        if (current.consumed) {
          const now = Date.now();
          const consumedAtTime = current.consumedAt ? current.consumedAt.getTime() : 0;
          const isWithinGrace = now - consumedAtTime < GRACE_PERIOD_MS;
          if (isWithinGrace && current.successorHash && current.successorToken) {
            const succ = await tx.refreshToken.findUnique({
              where: { tokenHash: current.successorHash },
              include: { user: true },
            });
            if (succ && !succ.consumed && !succ.revoked) {
              return {
                accessToken: signAccessToken({ sub: succ.userId, role: succ.user.role }),
                refreshToken: current.successorToken,
                user: succ.user,
              };
            }
          }
          await tx.refreshToken.updateMany({
            where: { familyId: current.familyId },
            data: { revoked: true, successorToken: null },
          });
          throw new UnauthorizedException('Refresh token reuse detected. Token family revoked.');
        }

        // SECURITY DECISION: successorToken is the single plaintext credential at rest.
        // It is stored ephemerally to support concurrent in-flight refresh grace (10s window).
        // It is strictly nulled when the successor is consumed, revoked, or on logout.

        // Null predecessor's successorToken now that current (its successor) is consumed
        await tx.refreshToken.updateMany({
          where: { successorHash: current.tokenHash },
          data: { successorToken: null },
        });

        // Issue a new pair maintaining the same familyId
        const newOpaque = this.generateOpaqueToken();
        const newTokenHash = this.hashToken(newOpaque);
        const newExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

        // Mark current as consumed with pointer to successor
        await tx.refreshToken.update({
          where: { id: current.id },
          data: {
            consumed: true,
            consumedAt: new Date(),
            successorHash: newTokenHash,
            successorToken: newOpaque,
          },
        });

        await tx.refreshToken.create({
          data: {
            tokenHash: newTokenHash,
            userId: current.userId,
            familyId: current.familyId,
            expiresAt: newExpiresAt,
          },
        });

        const accessToken = signAccessToken({
          sub: current.userId,
          role: tokenRecord.user.role,
        });

        return {
          accessToken,
          refreshToken: newOpaque,
          user: tokenRecord.user,
        };
      });
    } catch (err: any) {
      if (err?.message?.includes('WriteConflict') || err?.code === 'P2034' || err?.message?.includes('Transaction failed')) {
        return await this.refreshTokens(opaqueRefreshToken);
      }
      throw err;
    }
  }

  /**
   * Revokes the entire token family on logout and nulls plaintext successorToken.
   */
  async logout(opaqueRefreshToken?: string): Promise<void> {
    if (!opaqueRefreshToken) return;

    const tokenHash = this.hashToken(opaqueRefreshToken);
    const tokenRecord = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      select: { familyId: true },
    });

    if (tokenRecord) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: tokenRecord.familyId },
        data: { revoked: true, successorToken: null },
      });
    }
  }
}

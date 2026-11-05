import * as jwt from 'jsonwebtoken';
import * as crypto from 'crypto';

export interface JwtPayload {
  sub: string;
  role: string;
  jti: string;
  iat?: number;
  exp?: number;
}

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.trim().length === 0) {
    throw new Error('JWT_SECRET environment variable is missing.');
  }
  return secret;
}

/**
 * Signs access JWT:
 * - 15 minutes expiration
 * - Algorithm: HS256
 * - Claims: sub (userId), role (USER | ADMIN), jti (unique UUID)
 */
export function signAccessToken(payload: { sub: string; role: string }): string {
  const secret = getJwtSecret();
  const jti = crypto.randomUUID();

  return jwt.sign(
    {
      sub: payload.sub,
      role: payload.role,
      jti,
    },
    secret,
    {
      algorithm: 'HS256',
      expiresIn: '15m',
    },
  );
}

/**
 * Verifies access JWT with HS256 algorithm check.
 */
export function verifyAccessToken(token: string): JwtPayload {
  const secret = getJwtSecret();
  return jwt.verify(token, secret, {
    algorithms: ['HS256'],
  }) as JwtPayload;
}

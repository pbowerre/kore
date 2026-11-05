import * as argon2 from 'argon2';
import * as crypto from 'crypto';
const rawPasswords = require('./top-10k-passwords.json');
const topPasswords: string[] = Array.isArray(rawPasswords) ? rawPasswords : (rawPasswords.default || []);

const TOP_10K_SET = new Set<string>(topPasswords.map((p: string) => String(p).toLowerCase()));

export interface PasswordValidationResult {
  valid: boolean;
  failedRule?: string;
}

/**
 * Validates password strength:
 * - Reject passwords under 12 chars.
 * - Reject anything in bundled top-10k list.
 * Returns the rule that failed.
 */
export function validatePassword(password: string): PasswordValidationResult {
  if (!password || password.length < 12) {
    return {
      valid: false,
      failedRule: 'LENGTH_TOO_SHORT: Password must be at least 12 characters long',
    };
  }

  if (TOP_10K_SET.has(password.toLowerCase().trim())) {
    return {
      valid: false,
      failedRule: 'COMMON_PASSWORD: Password is too common (found in top-10k blacklist)',
    };
  }

  return { valid: true };
}

/**
 * Hashes password using argon2id:
 * - memory: 19 MiB (19456 KiB)
 * - iterations: 2
 * - parallelism: 1
 * - salt: 16 bytes
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  return await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19 * 1024,
    timeCost: 2,
    parallelism: 1,
    salt,
  });
}

/**
 * Verifies argon2id password hash.
 */
export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

import * as crypto from 'crypto';

/**
 * Sorts object keys alphabetically (standard NOWPayments IPN verification format).
 */
export function sortObjectKeys(obj: any): any {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
    return obj;
  }
  const sortedKeys = Object.keys(obj).sort();
  const result: Record<string, any> = {};
  for (const key of sortedKeys) {
    result[key] = sortObjectKeys(obj[key]);
  }
  return result;
}

/**
 * Computes HMAC-SHA512 over payload.
 * If Buffer or string, computes directly without JSON.stringify(JSON.parse(...)).
 * If object, sorts keys alphabetically then stringifies.
 */
export function computeNowpaymentsSig(payload: any, secret: string): string {
  if (Buffer.isBuffer(payload)) {
    return crypto.createHmac('sha512', secret).update(payload).digest('hex');
  }
  if (typeof payload === 'string') {
    return crypto.createHmac('sha512', secret).update(Buffer.from(payload, 'utf8')).digest('hex');
  }
  const sorted = sortObjectKeys(payload);
  const jsonString = JSON.stringify(sorted);
  return crypto.createHmac('sha512', secret).update(Buffer.from(jsonString, 'utf8')).digest('hex');
}

/**
 * Timing-safe comparison of the incoming x-nowpayments-sig against computed HMAC-SHA512.
 * Directly hashes req.rawBody (Buffer) without JSON.stringify(JSON.parse(...)).
 * Compares strictly on equal-length buffers using crypto.timingSafeEqual.
 */
export function verifyNowpaymentsSignature(
  rawBody: Buffer | string,
  signature: string | undefined,
  secret: string,
): boolean {
  if (!signature || !secret) return false;
  try {
    const rawBuf: Buffer = Buffer.isBuffer(rawBody)
      ? rawBody
      : Buffer.from(String(rawBody), 'utf8');

    // 1. Direct HMAC-SHA512 over the raw body buffer (no JSON.stringify(JSON.parse(...)))
    const directSig = crypto.createHmac('sha512', secret).update(rawBuf).digest('hex');
    const directBuf = Buffer.from(directSig, 'utf8');
    const sigBuf = Buffer.from(signature, 'utf8');

    if (directBuf.length === sigBuf.length && crypto.timingSafeEqual(directBuf, sigBuf)) {
      return true;
    }

    // 2. Compatibility check for payloads where caller passed unsorted JSON string
    // but signature was calculated over sorted keys
    const rawString = rawBuf.toString('utf8');
    const parsed = JSON.parse(rawString);
    const sorted = sortObjectKeys(parsed);
    const sortedString = JSON.stringify(sorted);
    const sortedSig = crypto.createHmac('sha512', secret).update(Buffer.from(sortedString, 'utf8')).digest('hex');
    const sortedBuf = Buffer.from(sortedSig, 'utf8');

    if (sortedBuf.length === sigBuf.length && crypto.timingSafeEqual(sortedBuf, sigBuf)) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

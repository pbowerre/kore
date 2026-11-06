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
 * Computes HMAC-SHA512 over the JSON payload with keys sorted alphabetically.
 */
export function computeNowpaymentsSig(payload: any, secret: string): string {
  const sorted = sortObjectKeys(payload);
  const jsonString = JSON.stringify(sorted);
  return crypto.createHmac('sha512', secret).update(jsonString).digest('hex');
}

/**
 * Timing-safe comparison of the incoming x-nowpayments-sig against computed HMAC-SHA512.
 */
export function verifyNowpaymentsSignature(
  rawBody: Buffer | string,
  signature: string | undefined,
  secret: string,
): boolean {
  if (!signature || !secret) return false;
  try {
    const rawString = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
    const parsed = JSON.parse(rawString);
    const expectedSig = computeNowpaymentsSig(parsed, secret);

    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    const sigBuf = Buffer.from(signature, 'utf8');
    if (expectedBuf.length !== sigBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(expectedBuf, sigBuf);
  } catch {
    return false;
  }
}

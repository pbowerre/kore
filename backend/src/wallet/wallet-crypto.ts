import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

export function getEncryptionKey(rawKey?: string): Buffer {
  const key = rawKey || process.env.WALLET_KEY_ENCRYPTION_KEY || 'default-dev-wallet-encryption-key-32-bytes!';
  return createHash('sha256').update(key).digest();
}

export function encryptPrivateKey(privateKeyHex: string, rawKey?: string): string {
  const key = getEncryptionKey(rawKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);

  const cleanHex = privateKeyHex.startsWith('0x') ? privateKeyHex.slice(2) : privateKeyHex;
  let encrypted = cipher.update(cleanHex, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const tag = cipher.getAuthTag();

  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted}`;
}

export function decryptPrivateKey(encryptedPayload: string, rawKey?: string): string {
  const parts = encryptedPayload.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted private key format. Expected iv:tag:ciphertext');
  }
  const [ivHex, tagHex, cipherHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const key = getEncryptionKey(rawKey);

  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  let decrypted = decipher.update(cipherHex, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return `0x${decrypted}`;
}

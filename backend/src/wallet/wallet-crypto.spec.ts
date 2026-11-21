import { encryptPrivateKey, decryptPrivateKey, getEncryptionKey } from './wallet-crypto';

describe('WalletCrypto (AES-256-GCM)', () => {
  const sampleKey = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

  it('encrypts and decrypts private key without data loss', () => {
    const encrypted = encryptPrivateKey(sampleKey);
    expect(encrypted).toBeDefined();
    expect(encrypted).not.toContain(sampleKey);

    const parts = encrypted.split(':');
    expect(parts.length).toBe(3); // iv:tag:ciphertext

    const decrypted = decryptPrivateKey(encrypted);
    expect(decrypted.toLowerCase()).toBe(sampleKey.toLowerCase());
  });

  it('fails decryption when ciphertext is tampered', () => {
    const encrypted = encryptPrivateKey(sampleKey);
    const [iv, tag, cipher] = encrypted.split(':');
    // Tamper with ciphertext
    const tamperedCipher = (cipher.slice(0, -2) + (cipher.slice(-2) === 'aa' ? 'bb' : 'aa'));
    const tamperedPayload = `${iv}:${tag}:${tamperedCipher}`;

    expect(() => decryptPrivateKey(tamperedPayload)).toThrow();
  });

  it('fails decryption when auth tag is tampered', () => {
    const encrypted = encryptPrivateKey(sampleKey);
    const [iv, tag, cipher] = encrypted.split(':');
    const tamperedTag = '00'.repeat(16);
    const tamperedPayload = `${iv}:${tamperedTag}:${cipher}`;

    expect(() => decryptPrivateKey(tamperedPayload)).toThrow();
  });

  it('produces 32-byte key buffer from arbitrary string', () => {
    const keyBuf = getEncryptionKey('arbitrary-length-custom-key');
    expect(keyBuf.length).toBe(32);
  });
});

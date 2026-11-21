import { PrismaService } from '../prisma/prisma.service';
import { WalletDerivationService } from './wallet-derivation.service';
import { createTestDb, TestDbContext } from '../../test/test-db';

describe('WalletDerivationService', () => {
  let testCtx: TestDbContext;
  let service: WalletDerivationService;
  let prisma: PrismaService;

  beforeAll(async () => {
    process.env.WALLET_MNEMONIC = 'test test test test test test test test test test test junk';
    process.env.WALLET_DERIVATION_BASE = "m/44'/60'/0'/0";

    testCtx = await createTestDb();
    prisma = testCtx.prisma;
    service = new WalletDerivationService(prisma);
  });

  afterAll(async () => {
    await testCtx.cleanup();
  });

  it('derives expected deterministic BIP-44 keypair for index 0', () => {
    const keypair0 = service.deriveKeypair(0);
    expect(keypair0.address.toLowerCase()).toBe('0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266');
    expect(keypair0.privateKeyHex.toLowerCase()).toBe(
      '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
    );
  });

  it('assigns monotonic sequential derivation index and persists encrypted key', async () => {
    const user = await prisma.user.create({
      data: {
        email: `derived-user-${Date.now()}@kore.test`,
        name: 'Derived User',
        plan: 'FREE',
      },
    });

    const wallet = await service.createDerivedWallet(user.id);
    expect(wallet.derivationIndex).toBeGreaterThan(0);
    expect(wallet.encryptedPrivateKey).toBeDefined();
    expect(wallet.encryptedPrivateKey).toContain(':');
    expect(wallet.status).toBe('ACTIVE');
    expect(wallet.isUnrecoverable).toBe(false);

    // Can decrypt key
    const decryptedKey = await service.getDecryptedPrivateKey(wallet.id);
    expect(decryptedKey.startsWith('0x')).toBe(true);
    expect(decryptedKey.length).toBe(66);
  });

  it('rotates wallet to a new derived address and resets unrecoverable flag', async () => {
    const user = await prisma.user.create({
      data: {
        email: `rotate-user-${Date.now()}@kore.test`,
        name: 'Rotate User',
        plan: 'FREE',
      },
    });

    // Create legacy unrecoverable wallet
    const legacyWallet = await prisma.wallet.create({
      data: {
        userId: user.id,
        address: '0x' + '11'.repeat(20),
        isUnrecoverable: true,
        status: 'DEPOSIT_ADDRESS_UNRECOVERABLE',
      },
    });

    // Attempting to decrypt unrecoverable wallet must throw
    await expect(service.getDecryptedPrivateKey(legacyWallet.id)).rejects.toThrow(
      /DEPOSIT_ADDRESS_UNRECOVERABLE/,
    );

    // Rotate wallet
    const rotated = await service.rotateWallet(user.id);
    expect(rotated.id).toBe(legacyWallet.id);
    expect(rotated.address).not.toBe(legacyWallet.address);
    expect(rotated.isUnrecoverable).toBe(false);
    expect(rotated.status).toBe('ACTIVE');
    expect(rotated.derivationIndex).toBeGreaterThan(0);

    // Now decryption works
    const decryptedRotated = await service.getDecryptedPrivateKey(rotated.id);
    expect(decryptedRotated.startsWith('0x')).toBe(true);
  });
});

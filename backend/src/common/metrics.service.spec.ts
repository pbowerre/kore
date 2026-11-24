import { MetricsService } from './metrics.service';
import { PolygonChainService } from '../chain/polygon-chain.service';
import { LedgerService } from '../ledger/ledger.service';
import { WalletDerivationService } from '../wallet/wallet-derivation.service';
import { PrismaService } from '../prisma/prisma.service';
import { createTestDb, TestDbContext } from '../../test/test-db';
import { parseUnits, PublicClient } from 'viem';
import { WithdrawalStatus } from '@prisma/client';

describe('MetricsService & Metric Counters (Step 2.4 DoD)', () => {
  let metrics: MetricsService;
  let testCtx: TestDbContext;
  let prisma: PrismaService;
  let ledger: LedgerService;
  let walletDerivation: WalletDerivationService;
  let chainService: PolygonChainService;

  beforeAll(async () => {
    process.env.WALLET_MNEMONIC = 'test test test test test test test test test test test junk';
    process.env.WALLET_DERIVATION_BASE = "m/44'/60'/0'/0";
    process.env.CONFIRMATIONS = '5';
    process.env.MIN_MATIC_GAS_RESERVE = '0.05';
    process.env.NODE_ENV = 'test';

    testCtx = await createTestDb();
    prisma = testCtx.prisma;
    metrics = new MetricsService();
    ledger = new LedgerService(prisma, metrics);
    walletDerivation = new WalletDerivationService(prisma);
    chainService = new PolygonChainService(prisma, ledger, walletDerivation, metrics);
    await ledger.onModuleInit();
  });

  afterAll(async () => {
    await testCtx.cleanup();
  });

  beforeEach(async () => {
    metrics.reset();
  });

  it('proves metric registry supports increment, get, getAll, and reset', () => {
    expect(metrics.get('NONCE_GAP')).toBe(0);
    expect(metrics.increment('NONCE_GAP')).toBe(1);
    expect(metrics.increment('NONCE_GAP', 3)).toBe(4);
    expect(metrics.get('NONCE_GAP')).toBe(4);

    const all = metrics.getAll();
    expect(all.NONCE_GAP).toBe(4);
    expect(all.USER_LIVE_CACHE).toBe(0);
    expect(all.TREASURY_LOW_BALANCE).toBe(0);
    expect(all.TREASURY_LOW_GAS).toBe(0);

    metrics.reset();
    expect(metrics.get('NONCE_GAP')).toBe(0);
  });

  it('2.4 DoD: TREASURY_LOW_BALANCE counter increments when treasury USDC is insufficient and can be read back', async () => {
    const initial = metrics.get('TREASURY_LOW_BALANCE');
    jest.spyOn(chainService, 'getTreasuryUsdcBalanceMinor').mockResolvedValue(100);
    jest.spyOn(chainService, 'getTreasuryGasBalance').mockResolvedValue({
      balanceWei: parseUnits('1.0', 18),
      balanceMatic: '1.0',
      sufficient: true,
    });

    await expect(chainService.assertTreasuryPreflight(5000, 'LIVE')).rejects.toThrow(
      /TREASURY_LOW_BALANCE/,
    );
    expect(metrics.get('TREASURY_LOW_BALANCE')).toBe(initial + 1);
  });

  it('2.4 DoD: TREASURY_LOW_GAS counter increments when gas reserve is insufficient and can be read back', async () => {
    const initial = metrics.get('TREASURY_LOW_GAS');
    jest.spyOn(chainService, 'getTreasuryUsdcBalanceMinor').mockResolvedValue(100000);
    jest.spyOn(chainService, 'getTreasuryGasBalance').mockResolvedValue({
      balanceWei: parseUnits('0.001', 18),
      balanceMatic: '0.001',
      sufficient: false,
    });

    await expect(chainService.assertTreasuryPreflight(5000, 'LIVE')).rejects.toThrow(
      /TREASURY_LOW_GAS/,
    );
    expect(metrics.get('TREASURY_LOW_GAS')).toBe(initial + 1);
  });

  it('2.4 DoD: NONCE_GAP counter increments when stuck unmined payouts create a nonce gap on boot', async () => {
    const initial = metrics.get('NONCE_GAP');

    const user = await prisma.user.create({
      data: {
        email: `nonce-gap-${Date.now()}@kore.test`,
        name: 'Nonce Gap User',
        plan: 'FREE',
      },
    });

    // Create a stuck pending withdrawal with nonce >= onChainPending and createdAt 20 minutes ago
    const twentyMinsAgo = new Date(Date.now() - 20 * 60 * 1000);
    await prisma.withdrawal.create({
      data: {
        userId: user.id,
        amountMinor: 5000,
        netMinor: 4900,
        feeMinor: 100,
        destinationAddress: '0x1234567890123456789012345678901234567890',
        status: WithdrawalStatus.PENDING,
        nonce: 5,
        idempotencyKey: `stuck-withdrawal-${Date.now()}`,
        createdAt: twentyMinsAgo,
      },
    });

    const mockPublicClient = {
      getTransactionCount: jest.fn().mockResolvedValue(3), // on-chain pending is 3, DB max is 5 (gap = 3)
    } as unknown as PublicClient;

    chainService.setClients(mockPublicClient);

    await chainService.reconcileTreasuryNonceOnBoot();
    expect(metrics.get('NONCE_GAP')).toBe(initial + 1);
  });

  it('2.4 DoD: USER_LIVE_CACHE counter increments when cache mismatch is corrected and can be read back', async () => {
    const initial = metrics.get('USER_LIVE_CACHE');

    const user = await prisma.user.create({
      data: {
        email: `cache-fix-${Date.now()}@kore.test`,
        name: 'Cache Fix User',
        plan: 'FREE',
        mode: 'LIVE',
        liveBalance: 50.0,
        liveBalanceMinor: 5000,
      },
    });

    const userAcc = await ledger.getOrCreateUserCashAccount(user.id);
    const { treasury } = await ledger.ensurePlatformAccounts('USD');

    // Post 10,000 cents into user's ledger account
    await ledger.postTransfer(treasury.id, userAcc.id, 10000, {
      refType: 'TEST_SEED',
      refId: user.id,
    });

    // Live balance is still cached at 5000 while ledger balance is 10000
    // Run reconcile with autoFix = true
    const report = await ledger.reconcile({ autoFix: true });
    expect(report.mismatches.some((m) => m.userId === user.id && m.type === 'USER_LIVE_CACHE')).toBe(true);

    // Verify counter incremented
    expect(metrics.get('USER_LIVE_CACHE')).toBe(initial + 1);

    // Verify user record was corrected in DB
    const updatedUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(updatedUser!.liveBalanceMinor).toBe(10000);
  });
});

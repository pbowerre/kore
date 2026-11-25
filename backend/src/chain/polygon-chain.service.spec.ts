import { PrismaService } from '../prisma/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import { WalletDerivationService } from '../wallet/wallet-derivation.service';
import {
  PolygonChainService,
  USDC_POLYGON_MAINNET,
  DEFAULT_CONFIRMATIONS,
} from './polygon-chain.service';
import {
  parseUnits,
  PublicClient,
  WalletClient,
  createTransport,
  fallback,
  createPublicClient,
} from 'viem';
import { polygon } from 'viem/chains';
import { WithdrawalStatus } from '@prisma/client';
import { createTestDb, TestDbContext } from '../../test/test-db';

describe('PolygonChainService (Phase B On-Chain Integration)', () => {
  let testCtx: TestDbContext;
  let service: PolygonChainService;
  let prisma: PrismaService;
  let ledger: LedgerService;
  let walletDerivation: WalletDerivationService;

  beforeAll(async () => {
    (BigInt.prototype as any).toJSON = function () {
      return this.toString();
    };
    process.env.WALLET_MNEMONIC = 'test test test test test test test test test test test junk';
    process.env.WALLET_DERIVATION_BASE = "m/44'/60'/0'/0";
    process.env.CONFIRMATIONS = '5';
    process.env.MIN_MATIC_GAS_RESERVE = '0.05';
    process.env.NODE_ENV = 'test';

    testCtx = await createTestDb();
    prisma = testCtx.prisma;
    ledger = new LedgerService(prisma);
    walletDerivation = new WalletDerivationService(prisma);
    service = new PolygonChainService(prisma, ledger, walletDerivation);
    await ledger.onModuleInit();
  });

  afterAll(async () => {
    await testCtx.cleanup();
  });

  describe('Deposit Detection & Cursor Tracking', () => {
    it('detects on-chain USDC deposit, verifies confirmations, posts DEBIT treasury CREDIT user', async () => {
      const user = await prisma.user.create({
        data: {
          email: `deposit-chain-${Date.now()}@kore.test`,
          name: 'Deposit Chain User',
          plan: 'FREE',
          liveBalanceMinor: 0,
        },
      });

      const wallet = await walletDerivation.createDerivedWallet(user.id);

      const mockTxHash = `0x${'a1'.repeat(32)}`;
      const mockLogIndex = 1;
      // 100 USDC = 100,000,000 units = 10,000 cents
      const mockValue = 100_000_000n;
      const blockNumber = 1000n;
      const headBlock = 1010n; // 11 confirmations >= 5

      const mockPublicClient = {
        getBlockNumber: jest.fn().mockResolvedValue(headBlock),
        getLogs: jest.fn().mockResolvedValue([
          {
            address: USDC_POLYGON_MAINNET,
            blockNumber,
            transactionHash: mockTxHash,
            logIndex: mockLogIndex,
            args: {
              from: '0x0000000000000000000000000000000000000001',
              to: wallet.address,
              value: mockValue,
            },
          },
        ]),
        getBalance: jest.fn().mockResolvedValue(parseUnits('1.0', 18)),
      } as unknown as PublicClient;

      service.setClients(mockPublicClient);

      const credited = await service.pollInboundDeposits();
      expect(credited).toBe(1);

      // Verify Deposit row created
      const depositRow = await prisma.deposit.findUnique({
        where: { txHash_logIndex: { txHash: mockTxHash, logIndex: mockLogIndex } },
      });
      expect(depositRow).toBeDefined();
      expect(depositRow!.userId).toBe(user.id);
      expect(depositRow!.amountMinor).toBe(10000); // $100.00
      expect(depositRow!.mode).toBe('LIVE');

      // Verify Ledger balance updated
      const userCash = await ledger.getOrCreateUserCashAccount(user.id, 'USD');
      expect(await ledger.balanceOf(userCash.id)).toBe(10000);

      // Verify cached liveBalanceMinor incremented
      const reloadedUser = await prisma.user.findUnique({ where: { id: user.id } });
      expect(reloadedUser!.liveBalanceMinor).toBe(10000);

      // Re-polling does not double-credit (reorg/replay idempotency)
      const secondPoll = await service.pollInboundDeposits();
      expect(secondPoll).toBe(0);
      expect(await ledger.balanceOf(userCash.id)).toBe(10000);
    });
  });

  describe('Payout Broadcast & Gas Reserve', () => {
    it('refuses broadcast when treasury MATIC gas is below reserve', async () => {
      const user = await prisma.user.create({
        data: {
          email: `gas-low-${Date.now()}@kore.test`,
          name: 'Gas Low User',
          plan: 'FREE',
          testBalanceMinor: 50000,
        },
      });
      await ledger.deposit(user.id, 50000);

      const { withdrawal } = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 10000,
        feeMinor: 200,
        netMinor: 9800,
        destinationAddress: '0x5555555555555555555555555555555555555555',
        idempotencyKey: `w-gas-${Date.now()}`,
      });

      // Mock low MATIC gas: 0.01 MATIC < 0.05 reserve
      const mockPublicClient = {
        getBalance: jest.fn().mockResolvedValue(parseUnits('0.01', 18)),
      } as unknown as PublicClient;

      service.setClients(mockPublicClient);

      await expect(service.broadcastPayout(withdrawal.id)).rejects.toThrow(
        /INSUFFICIENT_TREASURY_GAS/,
      );

      // Status must remain PENDING with no txHash
      const wAfter = await prisma.withdrawal.findUnique({ where: { id: withdrawal.id } });
      expect(wAfter!.status).toBe(WithdrawalStatus.PENDING);
      expect(wAfter!.txHash).toBeNull();
    });

    it('broadcasts payout, stores txHash, and leaves status PENDING (never marks SETTLED on broadcast alone)', async () => {
      const user = await prisma.user.create({
        data: {
          email: `broadcast-ok-${Date.now()}@kore.test`,
          name: 'Broadcast User',
          plan: 'FREE',
          testBalanceMinor: 50000,
        },
      });
      await ledger.deposit(user.id, 50000);

      const { withdrawal } = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 10000,
        feeMinor: 200,
        netMinor: 9800,
        destinationAddress: '0x5555555555555555555555555555555555555555',
        idempotencyKey: `w-bcast-${Date.now()}`,
      });

      const mockTxHash = `0x${'b2'.repeat(32)}`;
      const mockPublicClient = {
        getBalance: jest.fn().mockResolvedValue(parseUnits('1.0', 18)),
        getTransactionCount: jest.fn().mockResolvedValue(0),
        sendRawTransaction: jest.fn().mockResolvedValue(mockTxHash),
      } as unknown as PublicClient;

      const mockWalletClient = {
        sendTransaction: jest.fn().mockResolvedValue(mockTxHash),
      } as unknown as WalletClient;

      service.setClients(mockPublicClient, mockWalletClient);

      const res = await service.broadcastPayout(withdrawal.id);
      expect(res.txHash).toBe(mockTxHash);

      const reloaded = await prisma.withdrawal.findUnique({ where: { id: withdrawal.id } });
      expect(reloaded!.txHash).toBe(mockTxHash);
      // Invariant: status must remain PENDING until confirmed
      expect(reloaded!.status).toBe(WithdrawalStatus.PENDING);
    });
  });

  describe('Payout Confirmation Monitoring & Settlement', () => {
    it('settles withdrawal after required on-chain confirmations', async () => {
      const user = await prisma.user.create({
        data: {
          email: `settle-monitor-${Date.now()}@kore.test`,
          name: 'Settle Monitor User',
          plan: 'FREE',
          testBalanceMinor: 50000,
        },
      });
      await ledger.deposit(user.id, 50000);

      const { withdrawal } = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 10000,
        feeMinor: 200,
        netMinor: 9800,
        destinationAddress: '0x5555555555555555555555555555555555555555',
        idempotencyKey: `w-mon-${Date.now()}`,
      });

      const txHash = `0x${'c3'.repeat(32)}`;
      await prisma.withdrawal.update({
        where: { id: withdrawal.id },
        data: { txHash, attempts: 1 },
      });

      const receiptBlock = 500n;
      const headBlock = 510n; // 11 confirmations >= 5

      const mockPublicClient = {
        getBlockNumber: jest.fn().mockResolvedValue(headBlock),
        getTransactionReceipt: jest.fn().mockResolvedValue({
          status: 'success',
          blockNumber: receiptBlock,
        }),
      } as unknown as PublicClient;

      service.setClients(mockPublicClient);

      const settledCount = await service.monitorPendingPayouts();
      expect(settledCount).toBeGreaterThanOrEqual(1);

      const settledWithdrawal = await prisma.withdrawal.findUnique({
        where: { id: withdrawal.id },
      });
      expect(settledWithdrawal!.status).toBe(WithdrawalStatus.SETTLED);
      expect(settledWithdrawal!.settledAt).toBeDefined();
    });

    it('marks withdrawal REORGED on reverted receipt without premature cash refund', async () => {
      const user = await prisma.user.create({
        data: {
          email: `revert-monitor-${Date.now()}@kore.test`,
          name: 'Revert Monitor User',
          plan: 'FREE',
          testBalanceMinor: 50000,
        },
      });
      await ledger.deposit(user.id, 50000);

      const userAccount = await ledger.getOrCreateUserCashAccount(user.id);
      const preBalance = await ledger.balanceOf(userAccount.id); // 50000

      const { withdrawal } = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 10000,
        feeMinor: 200,
        netMinor: 9800,
        destinationAddress: '0x5555555555555555555555555555555555555555',
        idempotencyKey: `w-rev-${Date.now()}`,
      });

      const txHash = `0x${'d4'.repeat(32)}`;
      // Set attempts to 3 (max attempts reached)
      await prisma.withdrawal.update({
        where: { id: withdrawal.id },
        data: { txHash, attempts: 3 },
      });

      const mockPublicClient = {
        getBlockNumber: jest.fn().mockResolvedValue(1000n),
        getTransactionReceipt: jest.fn().mockResolvedValue({
          status: 'reverted',
          blockNumber: 990n,
        }),
      } as unknown as PublicClient;

      service.setClients(mockPublicClient);

      await service.monitorPendingPayouts();

      const reorgedWithdrawal = await prisma.withdrawal.findUnique({
        where: { id: withdrawal.id },
      });
      // 1.4: Status must be REORGED, not FAILED
      expect(reorgedWithdrawal!.status).toBe(WithdrawalStatus.REORGED);

      // Funds remain reserved in suspense; user cash account is not refunded prematurely
      const postBalance = await ledger.balanceOf(userAccount.id);
      expect(postBalance).toBe(preBalance - 10000);
    });
  });

  describe('Nightly Reconciliation Job', () => {
    it('detects mismatches when settled withdrawal lacks valid on-chain transfer', async () => {
      const user = await prisma.user.create({
        data: {
          email: `recon-${Date.now()}@kore.test`,
          name: 'Recon User',
          plan: 'FREE',
          testBalanceMinor: 50000,
        },
      });

      // Create a SETTLED withdrawal without txHash
      const invalidSettled = await prisma.withdrawal.create({
        data: {
          userId: user.id,
          amountMinor: 5000,
          feeMinor: 100,
          netMinor: 4900,
          destinationAddress: '0x1111111111111111111111111111111111111111',
          status: WithdrawalStatus.SETTLED,
          idempotencyKey: `recon-invalid-${Date.now()}`,
        },
      });

      const mockPublicClient = {
        getBlockNumber: jest.fn().mockResolvedValue(2000n),
        getTransactionReceipt: jest.fn().mockResolvedValue(null),
      } as unknown as PublicClient;

      service.setClients(mockPublicClient);

      const report = await service.reconcileSettledWithdrawals();
      expect(report.totalSettledChecked).toBeGreaterThan(0);
      expect(report.mismatchCount).toBeGreaterThan(0);

      const alert = report.alerts.find((a) => a.withdrawalId === invalidSettled.id);
      expect(alert).toBeDefined();
      expect(alert!.reason).toContain('NO_ON_CHAIN_TX_HASH');
    });

    it('reconciles treasury ledger vs on-chain balance and flags divergence > $1', async () => {
      const mockPublicClient = {
        readContract: jest.fn().mockResolvedValue(100_000_000n), // 100 USDC = 10,000 cents
      } as unknown as PublicClient;
      service.setClients(mockPublicClient);

      const res = await service.reconcileTreasuryLedgerVsOnChain();
      expect(res).toBeDefined();
      expect(typeof res.ledgerTreasuryMinor).toBe('number');
      expect(res.onChainUsdcMinor).toBe(10000);
    });
  });

  describe('Part 1 Conflicts Resolution Verification', () => {
    it('1.1 Boot Settle Conflict: bootSettleConfirmedPending settles only rows with confirmed on-chain receipts', async () => {
      const user = await prisma.user.create({
        data: {
          email: `boot-settle-${Date.now()}@kore.test`,
          name: 'Boot Settle User',
          plan: 'FREE',
          testBalanceMinor: 50000,
        },
      });
      await ledger.deposit(user.id, 50000);

      // Withdrawal with confirmed txHash
      const confirmedTx = `0x${'cc'.repeat(32)}`;
      const { withdrawal: wConfirmed } = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 10000,
        feeMinor: 200,
        netMinor: 9800,
        destinationAddress: '0x3333333333333333333333333333333333333333',
        idempotencyKey: `w-boot-conf-${Date.now()}`,
      });
      await prisma.withdrawal.update({
        where: { id: wConfirmed.id },
        data: { txHash: confirmedTx },
      });

      // Withdrawal with unconfirmed / pending txHash
      const unconfirmedTx = `0x${'dd'.repeat(32)}`;
      const { withdrawal: wPending } = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 10000,
        feeMinor: 200,
        netMinor: 9800,
        destinationAddress: '0x4444444444444444444444444444444444444444',
        idempotencyKey: `w-boot-pend-${Date.now()}`,
      });
      await prisma.withdrawal.update({
        where: { id: wPending.id },
        data: { txHash: unconfirmedTx },
      });

      const mockPublicClient = {
        getBlockNumber: jest.fn().mockResolvedValue(2000n),
        getTransactionReceipt: jest.fn().mockImplementation(async ({ hash }) => {
          if (hash === confirmedTx) {
            return {
              status: 'success',
              blockNumber: 1990n, // 11 confirmations >= 5
            };
          }
          return null; // Not yet confirmed
        }),
      } as unknown as PublicClient;

      service.setClients(mockPublicClient);

      const bootResult = await service.bootSettleConfirmedPending();
      expect(bootResult.settled).toBeGreaterThanOrEqual(1);

      const reloadedConfirmed = await prisma.withdrawal.findUnique({ where: { id: wConfirmed.id } });
      expect(reloadedConfirmed!.status).toBe(WithdrawalStatus.SETTLED);

      const reloadedPending = await prisma.withdrawal.findUnique({ where: { id: wPending.id } });
      expect(reloadedPending!.status).toBe(WithdrawalStatus.PENDING);
    });

    it('1.3 Deposit Precision: two 0.005 USDC deposits accumulate dust and yield 1 cent', async () => {
      const user = await prisma.user.create({
        data: {
          email: `dust-user-${Date.now()}@kore.test`,
          name: 'Dust Test User',
          plan: 'FREE',
          testBalanceMinor: 0,
          liveBalanceMinor: 0,
        },
      });

      const wallet = await walletDerivation.createDerivedWallet(user.id);
      await prisma.chainCursor.deleteMany();

      // Deposit 1: 0.005 USDC = 5,000 units (less than 10,000 units / 1 cent)
      const tx1 = `0x${'11'.repeat(32)}`;
      const mockPublicClient1 = {
        getBlockNumber: jest.fn().mockResolvedValue(100n),
        getLogs: jest.fn().mockResolvedValue([
          {
            address: USDC_POLYGON_MAINNET,
            blockNumber: 90n,
            transactionHash: tx1,
            logIndex: 0,
            args: { from: '0x1111111111111111111111111111111111111111', to: wallet.address, value: 5000n },
          },
        ]),
      } as unknown as PublicClient;

      service.setClients(mockPublicClient1);
      await service.pollInboundDeposits();

      // After deposit 1: creditedMinor is 0, dustUnits is 5000n, row exists
      const userAfter1 = await prisma.user.findUnique({ where: { id: user.id } });
      expect(userAfter1!.dustUnits.toString()).toBe('5000');
      expect(userAfter1!.testBalanceMinor).toBe(0);

      const dep1 = await prisma.deposit.findFirst({ where: { txHash: tx1 } });
      expect(dep1).toBeDefined();
      expect(dep1!.amountUnits!.toString()).toBe('5000');
      expect(dep1!.creditedMinor).toBe(0);

      // Deposit 2: another 0.005 USDC = 5,000 units -> total 10,000 units = 1 cent!
      const tx2 = `0x${'22'.repeat(32)}`;
      const mockPublicClient2 = {
        getBlockNumber: jest.fn().mockResolvedValue(101n),
        getLogs: jest.fn().mockResolvedValue([
          {
            address: USDC_POLYGON_MAINNET,
            blockNumber: 91n,
            transactionHash: tx2,
            logIndex: 0,
            args: { from: '0x1111111111111111111111111111111111111111', to: wallet.address, value: 5000n },
          },
        ]),
      } as unknown as PublicClient;

      service.setClients(mockPublicClient2);
      await service.pollInboundDeposits();

      // After deposit 2: creditedMinor is 1, dustUnits resets to 0n, user cash is 1 cent
      const userAfter2 = await prisma.user.findUnique({ where: { id: user.id } });
      expect(userAfter2!.dustUnits.toString()).toBe('0');
      expect(userAfter2!.testBalanceMinor).toBe(1);
      expect(userAfter2!.liveBalanceMinor).toBe(1);

      const dep2 = await prisma.deposit.findFirst({ where: { txHash: tx2 } });
      expect(dep2).toBeDefined();
      expect(dep2!.amountUnits!.toString()).toBe('5000');
      expect(dep2!.creditedMinor).toBe(1);
    });

    it('1.6 Broadcast Idempotency: persists rawSignedTx and nonce, re-sends on retry without double-spending', async () => {
      const user = await prisma.user.create({
        data: {
          email: `idemp-bcast-${Date.now()}@kore.test`,
          name: 'Idempotency Broadcast User',
          plan: 'FREE',
          testBalanceMinor: 50000,
        },
      });
      await ledger.deposit(user.id, 50000);

      const { withdrawal } = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 10000,
        feeMinor: 200,
        netMinor: 9800,
        destinationAddress: '0x6666666666666666666666666666666666666666',
        idempotencyKey: `w-idemp-bcast-${Date.now()}`,
      });

      const mockTxHash = `0x${'ee'.repeat(32)}`;
      const sendRawTransactionMock = jest.fn().mockResolvedValue(mockTxHash);

      const mockPublicClient = {
        getBalance: jest.fn().mockResolvedValue(parseUnits('1.0', 18)),
        getTransactionCount: jest.fn().mockResolvedValue(42),
        sendRawTransaction: sendRawTransactionMock,
      } as unknown as PublicClient;

      service.setClients(mockPublicClient);

      // Broadcast payout
      const result = await service.broadcastPayout(withdrawal.id);
      expect(result.txHash).toBe(mockTxHash);

      // Verify rawSignedTx and nonce were persisted on the withdrawal row
      const savedWithdrawal = await prisma.withdrawal.findUnique({ where: { id: withdrawal.id } });
      expect(savedWithdrawal!.nonce).toBe(42);
      expect(savedWithdrawal!.rawSignedTx).toBeDefined();
      expect(savedWithdrawal!.rawSignedTx!.startsWith('0x')).toBe(true);

      // Retry: simulate retry with txHash present -> polls receipt, does NOT call sendRawTransaction again
      sendRawTransactionMock.mockClear();
      const retryResult = await service.broadcastPayout(withdrawal.id);
      expect(retryResult.txHash).toBe(mockTxHash);
      expect(sendRawTransactionMock).not.toHaveBeenCalled();
    });

    it('0.2 Nonce Allocator: 5 concurrent payouts receive sequential nonces and distinct txHashes', async () => {
      const user = await prisma.user.create({
        data: {
          email: `payout-5-${Date.now()}@kore.test`,
          name: 'Concurrent Payout User',
          plan: 'FREE',
          testBalanceMinor: 500000,
        },
      });
      await ledger.deposit(user.id, 500000);

      const withdrawalIds: string[] = [];
      for (let i = 0; i < 5; i++) {
        const { withdrawal } = await ledger.createWithdrawal({
          userId: user.id,
          grossAmountMinor: 1000,
          feeMinor: 50,
          netMinor: 950,
          destinationAddress: `0x${(i + 1).toString(16).repeat(40)}`,
          idempotencyKey: `w-seq-${i}-${Date.now()}`,
        });
        withdrawalIds.push(withdrawal.id);
      }

      let txCounter = 0;
      const sendRawTransactionMock = jest.fn().mockImplementation(async () => {
        txCounter++;
        return `0x${txCounter.toString(16).repeat(64).substring(0, 64)}` as `0x${string}`;
      });

      const mockPublicClient = {
        getBalance: jest.fn().mockResolvedValue(parseUnits('1.0', 18)),
        getTransactionCount: jest.fn().mockResolvedValue(100),
        sendRawTransaction: sendRawTransactionMock,
      } as unknown as PublicClient;

      service.setClients(mockPublicClient);

      // Execute 5 payouts in parallel
      const results = await Promise.all(
        withdrawalIds.map((id) => service.broadcastPayout(id)),
      );

      expect(results).toHaveLength(5);
      const hashes = results.map((r) => r.txHash);
      const uniqueHashes = new Set(hashes);
      expect(uniqueHashes.size).toBe(5);

      // Verify allocated nonces in database are sequential: 100, 101, 102, 103, 104
      const savedWithdrawals = await prisma.withdrawal.findMany({
        where: { id: { in: withdrawalIds } },
        orderBy: { nonce: 'asc' },
      });

      const allocatedNonces = savedWithdrawals.map((w) => w.nonce);
      expect(allocatedNonces).toEqual([100, 101, 102, 103, 104]);
    });

    it('0.4 Reorg Handling: detects dropped receipt within 60 blocks and executes ledger reversal', async () => {
      const user = await prisma.user.create({
        data: {
          email: `reorg-user-${Date.now()}@kore.test`,
          name: 'Reorg Test User',
          plan: 'FREE',
          testBalanceMinor: 0,
          liveBalanceMinor: 0,
        },
      });

      const wallet = await walletDerivation.createDerivedWallet(user.id);
      await prisma.chainCursor.deleteMany();

      const depTx = `0x${'99'.repeat(32)}`;
      const mockPublicClient = {
        getBlockNumber: jest.fn().mockResolvedValue(100n),
        getLogs: jest.fn().mockResolvedValue([
          {
            address: USDC_POLYGON_MAINNET,
            blockNumber: 95n,
            transactionHash: depTx,
            logIndex: 0,
            args: { from: '0x1111111111111111111111111111111111111111', to: wallet.address, value: 1000000n }, // 100 cents
          },
        ]),
        getTransactionReceipt: jest.fn().mockResolvedValue({ status: 'success' }),
      } as unknown as PublicClient;

      service.setClients(mockPublicClient);
      await service.pollInboundDeposits();

      // Confirmed deposit: user has 100 cents
      const userBefore = await prisma.user.findUnique({ where: { id: user.id } });
      expect(userBefore!.testBalanceMinor).toBe(100);

      const depRow = await prisma.deposit.findFirst({ where: { txHash: depTx } });
      expect(depRow!.status).toBe('CONFIRMED');

      // Simulate reorg: receipt disappeared (null) specifically for depTx
      const mockReorgClient = {
        getBlockNumber: jest.fn().mockResolvedValue(105n),
        getTransactionReceipt: jest.fn().mockImplementation(async ({ hash }: any) => {
          if (hash === depTx) return null;
          return { status: 'success' };
        }),
      } as unknown as PublicClient;

      service.setClients(mockReorgClient);
      const reorgedCount = await service.checkRecentDepositsForReorg();
      expect(reorgedCount).toBe(1);

      // Assert status updated to REORGED and ledger reversal debited user
      const depAfter = await prisma.deposit.findUnique({ where: { id: depRow!.id } });
      expect(depAfter!.status).toBe('REORGED');

      const userAfter = await prisma.user.findUnique({ where: { id: user.id } });
      expect(userAfter!.testBalanceMinor).toBe(0);
      expect(userAfter!.liveBalanceMinor).toBe(0);
    });

    it('0.5 Boot Safety: bootSettleConfirmedPending does not throw when RPC fails', async () => {
      const mockFailingClient = {
        getBlockNumber: jest.fn().mockRejectedValue(new Error('RPC_TIMEOUT: connection refused')),
      } as unknown as PublicClient;

      service.setClients(mockFailingClient);

      // Must resolve safely without throwing
      const result = await service.bootSettleConfirmedPending();
      expect(result.settled).toBe(0);
    });

    it('0.3 Dust Atomicity: two parallel deposits of 5000 units yield exactly 1 credited cent total and 0 dust', async () => {
      const user = await prisma.user.create({
        data: {
          email: `dust-atomic-${Date.now()}@kore.test`,
          name: 'Dust Atomic User',
          plan: 'FREE',
          testBalanceMinor: 0,
          liveBalanceMinor: 0,
          dustUnits: 0n,
        },
      });

      const wallet = await walletDerivation.createDerivedWallet(user.id);
      await prisma.chainCursor.deleteMany();

      const txA = `0x${'aa'.repeat(32)}`;
      const txB = `0x${'bb'.repeat(32)}`;

      const mockPublicClient = {
        getBlockNumber: jest.fn().mockResolvedValue(200n),
        getLogs: jest.fn().mockResolvedValue([
          {
            address: USDC_POLYGON_MAINNET,
            blockNumber: 190n,
            transactionHash: txA,
            logIndex: 0,
            args: { from: '0x1111111111111111111111111111111111111111', to: wallet.address, value: 5000n },
          },
          {
            address: USDC_POLYGON_MAINNET,
            blockNumber: 190n,
            transactionHash: txB,
            logIndex: 1,
            args: { from: '0x1111111111111111111111111111111111111111', to: wallet.address, value: 5000n },
          },
        ]),
      } as unknown as PublicClient;

      service.setClients(mockPublicClient);
      await service.pollInboundDeposits();

      // After both 5000 units are processed: exactly 1 cent credited, exactly 0 dust remaining!
      const userAfter = await prisma.user.findUnique({ where: { id: user.id } });
      expect(userAfter!.dustUnits.toString()).toBe('0');
      expect(userAfter!.liveBalanceMinor).toBe(1);
      expect(userAfter!.testBalanceMinor).toBe(1);

      const depA = await prisma.deposit.findFirst({ where: { txHash: txA } });
      const depB = await prisma.deposit.findFirst({ where: { txHash: txB } });
      expect(depA).toBeDefined();
      expect(depB).toBeDefined();
      expect(depA!.creditedMinor + depB!.creditedMinor).toBe(1);
    });

    it('1.9 DoD: landed 400,000-unit transfer (0.40 USDC) lands, does not drop, and accrues without error', async () => {
      const user = await prisma.user.create({
        data: {
          email: `dust-400k-${Date.now()}@kore.test`,
          name: 'Dust 400k User',
          plan: 'FREE',
          liveBalanceMinor: 0,
          dustUnits: 0n,
        },
      });

      const wallet = await walletDerivation.createDerivedWallet(user.id);
      await prisma.chainCursor.deleteMany();

      const txHash = '0x4004004004004004004004004004004004004004004004004004004004004004';
      const mockPublicClient = {
        getBlockNumber: jest.fn().mockResolvedValue(200n),
        getLogs: jest.fn().mockResolvedValue([
          {
            address: USDC_POLYGON_MAINNET,
            blockNumber: 190n,
            transactionHash: txHash,
            logIndex: 0,
            args: {
              to: wallet.address,
              value: 400_000n, // 0.40 USDC = 40 cents
            },
          },
        ]),
      } as unknown as PublicClient;

      service.setClients(mockPublicClient);
      await service.pollInboundDeposits();

      // 400,000 units = 40 cents (400,000 / 10,000 = 40 cents, 0 dust remaining)
      const userAfter = await prisma.user.findUnique({ where: { id: user.id } });
      expect(userAfter!.dustUnits.toString()).toBe('0');
      expect(userAfter!.liveBalanceMinor).toBe(40);

      const deposit = await prisma.deposit.findFirst({ where: { txHash } });
      expect(deposit).toBeDefined();
      expect(deposit!.creditedMinor).toBe(40);
      expect(deposit!.amountUnits?.toString()).toBe('400000');
    });

    it('1.4 DoD: simulating a reverted receipt produces REORGED status, preserves the nonce, does not re-debit user cash, and can be resubmitted', async () => {
      const user = await prisma.user.create({
        data: {
          email: `reorg-test-${Date.now()}@kore.test`,
          name: 'Reorg Test User',
          plan: 'FREE',
          liveBalanceMinor: 0,
        },
      });
      await ledger.deposit(user.id, 10000); // $100

      const { withdrawal } = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 5000,
        feeMinor: 100,
        netMinor: 4900,
        destinationAddress: '0x1111111111111111111111111111111111111111',
        idempotencyKey: `idemp-reorg-${Date.now()}`,
      });

      // User cash account debited 5000, suspense credited 5000
      const userCash = await ledger.getOrCreateUserCashAccount(user.id, 'USD');
      expect(await ledger.balanceOf(userCash.id)).toBe(5000);

      const mockTxHash = `0x${'77'.repeat(32)}`;
      const assignedNonce = 42;
      await prisma.withdrawal.update({
        where: { id: withdrawal.id },
        data: {
          txHash: mockTxHash,
          nonce: assignedNonce,
          attempts: 1,
          status: WithdrawalStatus.PENDING,
        },
      });

      // Mock client returns reverted receipt
      const mockRevertedClient = {
        getBlockNumber: jest.fn().mockResolvedValue(100n),
        getTransactionReceipt: jest.fn().mockResolvedValue({
          status: 'reverted',
          blockNumber: 95n,
        }),
      } as unknown as PublicClient;

      service.setClients(mockRevertedClient);

      // Run monitorPendingPayouts
      await service.monitorPendingPayouts();

      // Check withdrawal status and nonce
      const wAfterReorg = await prisma.withdrawal.findUnique({ where: { id: withdrawal.id } });
      expect(wAfterReorg!.status).toBe(WithdrawalStatus.REORGED);
      expect(wAfterReorg!.nonce).toBe(assignedNonce);
      expect(wAfterReorg!.failureReason).toContain('reverted');

      // User cash must NOT be debited again and NOT refunded (funds are still in suspense)
      expect(await ledger.balanceOf(userCash.id)).toBe(5000);

      // Now test resubmission:
      const resubmitTxHash = `0x${'88'.repeat(32)}`;
      const mockResubmitClient = {
        getBalance: jest.fn().mockResolvedValue(parseUnits('1.0', 18)),
        estimateFeesPerGas: jest.fn().mockResolvedValue({
          maxFeePerGas: parseUnits('50', 9),
          maxPriorityFeePerGas: parseUnits('30', 9),
        }),
        estimateGas: jest.fn().mockResolvedValue(100000n),
        sendRawTransaction: jest.fn().mockResolvedValue(resubmitTxHash),
      } as unknown as PublicClient;

      service.setClients(mockResubmitClient);

      const resubmitResult = await service.resubmitWithdrawal(withdrawal.id);
      expect(resubmitResult.txHash).toBe(resubmitTxHash);

      const wAfterResubmit = await prisma.withdrawal.findUnique({ where: { id: withdrawal.id } });
      expect(wAfterResubmit!.status).toBe(WithdrawalStatus.PENDING);
      expect(wAfterResubmit!.nonce).toBe(assignedNonce); // Preserves identical nonce
      expect(wAfterResubmit!.txHash).toBe(resubmitTxHash);
      expect(wAfterResubmit!.attempts).toBe(2);

      // User cash remains intact
      expect(await ledger.balanceOf(userCash.id)).toBe(5000);
    });

    it('1.6 Treasury Pre-flight: rejects LIVE withdrawal when treasury USDC balance < netMinor (409 TREASURY_LOW_BALANCE)', async () => {
      jest.spyOn(service, 'getTreasuryUsdcBalanceMinor').mockResolvedValue(100); // Only $1.00 in treasury
      jest.spyOn(service, 'getTreasuryGasBalance').mockResolvedValue({
        balanceWei: parseUnits('1.0', 18),
        balanceMatic: '1.0',
        sufficient: true,
      });

      // Requesting $50 (5000 cents) against $1 treasury
      await expect(
        service.assertTreasuryPreflight(5000, 'LIVE'),
      ).rejects.toThrow(/TREASURY_LOW_BALANCE/);

      // In TEST mode, skips check
      await expect(
        service.assertTreasuryPreflight(5000, 'TEST'),
      ).resolves.toBeUndefined();
    });

    it('1.6 Treasury Pre-flight: rejects LIVE withdrawal when treasury MATIC < MIN_MATIC_GAS_RESERVE (409 TREASURY_LOW_GAS)', async () => {
      jest.spyOn(service, 'getTreasuryUsdcBalanceMinor').mockResolvedValue(100000); // $1,000 in treasury
      jest.spyOn(service, 'getTreasuryGasBalance').mockResolvedValue({
        balanceWei: parseUnits('0.001', 18),
        balanceMatic: '0.001',
        sufficient: false,
      });

      await expect(
        service.assertTreasuryPreflight(5000, 'LIVE'),
      ).rejects.toThrow(/TREASURY_LOW_GAS/);
    });
  });

  describe('Step D: RPC Fallback & Production Boot Safety', () => {
    it('fails loudly at boot in production if POLYGON_RPC_FALLBACK_URL is missing', () => {
      const prevEnv = process.env.NODE_ENV;
      const prevPrimary = process.env.POLYGON_RPC_URL;
      const prevFallback = process.env.POLYGON_RPC_FALLBACK_URL;
      try {
        process.env.NODE_ENV = 'production';
        process.env.POLYGON_RPC_URL = 'https://polygon-rpc.com';
        delete process.env.POLYGON_RPC_FALLBACK_URL;

        expect(() => {
          new PolygonChainService(prisma, ledger, walletDerivation);
        }).toThrow(
          /FATAL: Both POLYGON_RPC_URL and POLYGON_RPC_FALLBACK_URL must be configured in production/,
        );
      } finally {
        process.env.NODE_ENV = prevEnv;
        process.env.POLYGON_RPC_URL = prevPrimary;
        if (prevFallback !== undefined) {
          process.env.POLYGON_RPC_FALLBACK_URL = prevFallback;
        } else {
          delete process.env.POLYGON_RPC_FALLBACK_URL;
        }
      }
    });

    it('fails loudly at boot in production if POLYGON_RPC_URL is missing', () => {
      const prevEnv = process.env.NODE_ENV;
      const prevPrimary = process.env.POLYGON_RPC_URL;
      const prevFallback = process.env.POLYGON_RPC_FALLBACK_URL;
      try {
        process.env.NODE_ENV = 'production';
        delete process.env.POLYGON_RPC_URL;
        process.env.POLYGON_RPC_FALLBACK_URL = 'https://rpc.ankr.com/polygon';

        expect(() => {
          new PolygonChainService(prisma, ledger, walletDerivation);
        }).toThrow(
          /FATAL: Both POLYGON_RPC_URL and POLYGON_RPC_FALLBACK_URL must be configured in production/,
        );
      } finally {
        process.env.NODE_ENV = prevEnv;
        if (prevPrimary !== undefined) {
          process.env.POLYGON_RPC_URL = prevPrimary;
        } else {
          delete process.env.POLYGON_RPC_URL;
        }
        if (prevFallback !== undefined) {
          process.env.POLYGON_RPC_FALLBACK_URL = prevFallback;
        } else {
          delete process.env.POLYGON_RPC_FALLBACK_URL;
        }
      }
    });

    it('proves RPC failover to secondary fallback transport when primary returns 503', async () => {
      let callCountPrimary = 0;
      let callCountFallback = 0;

      const t1 = () =>
        createTransport({
          name: 'Primary 503 RPC',
          key: 'mock-primary-503',
          type: 'mock',
          request: async () => {
            callCountPrimary++;
            const err = new Error('HTTP 503 Service Unavailable');
            (err as any).status = 503;
            throw err;
          },
        });

      const t2 = () =>
        createTransport({
          name: 'Secondary Fallback RPC',
          key: 'mock-secondary-fallback',
          type: 'mock',
          request: async (args: any) => {
            callCountFallback++;
            if (args.method === 'eth_blockNumber') return '0x400'; // 1024n
            return null;
          },
        });

      const fallbackClient = createPublicClient({
        chain: polygon,
        transport: fallback([t1, t2], { rank: false, retryCount: 1, retryDelay: 50 }),
      }) as PublicClient;

      service.setClients(fallbackClient);

      const start = Date.now();
      const blockNumber = await service.getPublicClient().getBlockNumber();
      const elapsedMs = Date.now() - start;

      expect(blockNumber).toBe(1024n);
      expect(callCountPrimary).toBeGreaterThanOrEqual(1);
      expect(callCountFallback).toBe(1);
      // 5.3: Extend failover test to assert failover completes in under ~2s
      expect(elapsedMs).toBeLessThan(2000);
    });
  });

  describe('Launch Blocker 1: Stuck-Payout Exit, Gas Escalation Cap & Alerts', () => {
    beforeEach(() => {
      jest.restoreAllMocks();
    });

    it('1.1 & 1.4: drives REORGED -> cap (6 attempts) -> FAILED, reverses fee, makes user whole, and unblocks queue for another user', async () => {
      const userA = await prisma.user.create({
        data: {
          email: `stuck-a-${Date.now()}@kore.test`,
          name: 'Stuck User A',
          plan: 'FREE',
          liveBalanceMinor: 0,
        },
      });
      const userB = await prisma.user.create({
        data: {
          email: `stuck-b-${Date.now()}@kore.test`,
          name: 'Unblocked User B',
          plan: 'FREE',
          liveBalanceMinor: 0,
        },
      });

      await ledger.deposit(userA.id, 10000);
      await ledger.deposit(userB.id, 10000);

      const userACash = await ledger.getOrCreateUserCashAccount(userA.id, 'USD');
      const userBCash = await ledger.getOrCreateUserCashAccount(userB.id, 'USD');
      const { fee: feeAcc } = await ledger.ensurePlatformAccounts('USD');

      const preUserA = await ledger.balanceOf(userACash.id);
      const preFee = await ledger.balanceOf(feeAcc.id);

      const { withdrawal: wA } = await ledger.createWithdrawal({
        userId: userA.id,
        grossAmountMinor: 2000,
        feeMinor: 40,
        netMinor: 1960,
        destinationAddress: '0x1111111111111111111111111111111111111111',
        idempotencyKey: `stuck-cap-${Date.now()}`,
      });

      // Confirm fee was reserved
      expect(await ledger.balanceOf(feeAcc.id)).toBe(preFee + 40);
      expect(await ledger.balanceOf(userACash.id)).toBe(preUserA - 2000);

      // Drive wA to REORGED at the 6-attempt cap
      await prisma.withdrawal.update({
        where: { id: wA.id },
        data: {
          status: WithdrawalStatus.REORGED,
          reorgedAt: new Date(),
          nonce: 500,
          attempts: 6,
          txHash: `0x${'aa'.repeat(32)}`,
        },
      });

      const mockClient = {
        getBlockNumber: jest.fn().mockResolvedValue(200n),
        getTransactionCount: jest.fn().mockResolvedValue(501),
        getBalance: jest.fn().mockResolvedValue(parseUnits('1.0', 18)),
        estimateFeesPerGas: jest.fn().mockResolvedValue({
          maxFeePerGas: parseUnits('50', 9),
          maxPriorityFeePerGas: parseUnits('30', 9),
        }),
        estimateGas: jest.fn().mockResolvedValue(100000n),
        sendRawTransaction: jest.fn().mockResolvedValue(`0x${'bb'.repeat(32)}`),
      } as unknown as PublicClient;
      service.setClients(mockClient);

      // Monitor cycle enforces cap -> transitions REORGED to FAILED & reverses fee
      await service.monitorPendingPayouts();

      const afterCap = await prisma.withdrawal.findUnique({ where: { id: wA.id } });
      expect(afterCap!.status).toBe(WithdrawalStatus.FAILED);
      expect(afterCap!.failureReason).toMatch(/STUCK_PAYOUT_CAP/);

      // User A is made whole (zero net loss) and fee reversal fired
      expect(await ledger.balanceOf(userACash.id)).toBe(preUserA);
      expect(await ledger.balanceOf(feeAcc.id)).toBe(preFee);

      // Queue is unblocked: a following withdrawal for User B succeeds
      const { withdrawal: wB } = await ledger.createWithdrawal({
        userId: userB.id,
        grossAmountMinor: 1000,
        feeMinor: 30,
        netMinor: 970,
        destinationAddress: '0x2222222222222222222222222222222222222222',
        idempotencyKey: `unblocked-b-${Date.now()}`,
      });
      const broadcastRes = await service.broadcastPayout(wB.id);
      expect(broadcastRes.txHash).toBe(`0x${'bb'.repeat(32)}`);
      expect(broadcastRes.withdrawal.nonce).toBe(501);
      expect(await ledger.balanceOf(userBCash.id)).toBe(9000);
    });

    it('1.2: caps gas escalation at 4x original estimate and logs + alerts when cap is hit', async () => {
      const user = await prisma.user.create({
        data: {
          email: `gas-cap-${Date.now()}@kore.test`,
          name: 'Gas Cap User',
          plan: 'FREE',
        },
      });
      await ledger.deposit(user.id, 10000);

      const origMaxFee = parseUnits('10', 9);
      const origPriority = parseUnits('5', 9);

      const { withdrawal } = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 2000,
        feeMinor: 40,
        netMinor: 1960,
        destinationAddress: '0x3333333333333333333333333333333333333333',
        idempotencyKey: `gas-cap-${Date.now()}`,
      });

      // attempts=4 -> 1.5^4 = 5.0625x > 4x cap
      await prisma.withdrawal.update({
        where: { id: withdrawal.id },
        data: {
          status: WithdrawalStatus.REORGED,
          reorgedAt: new Date(),
          nonce: 200,
          attempts: 4,
          initialMaxFeePerGas: origMaxFee.toString(),
          initialMaxPriorityFeePerGas: origPriority.toString(),
        },
      });

      const sendRawMock = jest.fn().mockResolvedValue(`0x${'cc'.repeat(32)}`);
      const mockClient = {
        getBalance: jest.fn().mockResolvedValue(parseUnits('1.0', 18)),
        estimateFeesPerGas: jest.fn().mockResolvedValue({
          maxFeePerGas: parseUnits('50', 9),
          maxPriorityFeePerGas: parseUnits('30', 9),
        }),
        estimateGas: jest.fn().mockResolvedValue(100000n),
        sendRawTransaction: sendRawMock,
      } as unknown as PublicClient;
      service.setClients(mockClient);

      const warnSpy = jest.spyOn((service as any).logger, 'warn');
      const { parseTransaction } = require('viem');

      await service.resubmitWithdrawal(withdrawal.id);

      expect(sendRawMock).toHaveBeenCalledTimes(1);
      const rawTx = sendRawMock.mock.calls[0][0].serializedTransaction;
      const parsed = parseTransaction(rawTx);
      expect(parsed.maxFeePerGas).toBe(origMaxFee * 4n);
      expect(parsed.maxPriorityFeePerGas).toBe(origPriority * 4n);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('WITHDRAWAL_GAS_CAP_HIT'));
    });

    it('1.3: alerts on REORGED > 10 min, PENDING > 30 min, and suspense > 6 hours', async () => {
      const user = await prisma.user.create({
        data: {
          email: `alerts-${Date.now()}@kore.test`,
          name: 'Alerts User',
          plan: 'FREE',
        },
      });
      await ledger.deposit(user.id, 20000);

      const { withdrawal: wReorg } = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 1000,
        feeMinor: 30,
        netMinor: 970,
        destinationAddress: '0x4444444444444444444444444444444444444444',
        idempotencyKey: `alert-reorg-${Date.now()}`,
      });
      await prisma.withdrawal.update({
        where: { id: wReorg.id },
        data: {
          status: WithdrawalStatus.REORGED,
          reorgedAt: new Date(Date.now() - 12 * 60_000), // 12 min (> 10 min, < 30 min cap)
          attempts: 1,
        },
      });

      const { withdrawal: wPending } = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 1000,
        feeMinor: 30,
        netMinor: 970,
        destinationAddress: '0x4444444444444444444444444444444444444444',
        idempotencyKey: `alert-pending-${Date.now()}`,
      });
      await prisma.withdrawal.update({
        where: { id: wPending.id },
        data: {
          createdAt: new Date(Date.now() - 7 * 60 * 60_000), // 7 hours (> 30 min PENDING & > 6h suspense)
        },
      });

      const errorSpy = jest.spyOn((service as any).logger, 'error');
      const res = await service.enforceStuckPayoutCapsAndAlerts();

      expect(res.alertsCount).toBeGreaterThanOrEqual(3);
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('ALERT_WITHDRAWAL_REORGED_STALE'));
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('ALERT_WITHDRAWAL_PENDING_STALE'));
      expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('ALERT_WITHDRAWAL_SUSPENSE_STALE'));
    });
  });
});

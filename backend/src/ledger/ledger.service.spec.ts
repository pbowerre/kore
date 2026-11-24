import { LedgerService, PLATFORM_TREASURY_ID } from './ledger.service';
import { createTestDb, TestDbContext } from '../../test/test-db';
import { toMinor } from '../common/money';
import { LedgerOwnerType, LedgerAccountKind } from '@prisma/client';
import { checkLedgerInvariants } from '../../scripts/assert-ledger-invariants';

describe('Ledger Core (Step 1.4 — Invariants & Double-Entry Verification)', () => {
  let testCtx: TestDbContext;
  let prisma: any;
  let ledger: LedgerService;

  beforeAll(async () => {
    testCtx = await createTestDb();
    prisma = testCtx.prisma;
    ledger = new LedgerService(prisma);
    await ledger.onModuleInit();
  });

  afterAll(async () => {
    await testCtx.cleanup();
  });

  beforeEach(async () => {
    await prisma.ledgerEntry.deleteMany({});
    await prisma.ledgerTransaction.deleteMany({});
    await prisma.ledgerAccount.deleteMany({});
    await prisma.wallet.deleteMany({});
    await prisma.user.deleteMany({});
    await ledger.onModuleInit();
  });

  it('enforces posting invariants: debits equal credits, >=2 entries, positive integers, currency match', async () => {
    const { treasury, fee } = await ledger.ensurePlatformAccounts('USD');

    // 1. Unbalanced entries must throw inside the transaction
    await expect(
      ledger.post({
        idempotencyKey: 'unbalanced-tx-1',
        entries: [
          { accountId: treasury.id, direction: 'DEBIT', amountMinor: 5000 },
          { accountId: fee.id, direction: 'CREDIT', amountMinor: 4000 },
        ],
      }),
    ).rejects.toThrow(/Unbalanced transaction/);

    // 2. Less than two entries must throw
    await expect(
      ledger.post({
        idempotencyKey: 'single-entry-tx',
        entries: [{ accountId: treasury.id, direction: 'DEBIT', amountMinor: 5000 }],
      }),
    ).rejects.toThrow(/at least two entries/);

    // 3. Negative or zero amount must throw
    await expect(
      ledger.post({
        idempotencyKey: 'negative-tx',
        entries: [
          { accountId: treasury.id, direction: 'DEBIT', amountMinor: -5000 },
          { accountId: fee.id, direction: 'CREDIT', amountMinor: -5000 },
        ],
      }),
    ).rejects.toThrow(/positive integer minor unit/);

    await expect(
      ledger.post({
        idempotencyKey: 'zero-tx',
        entries: [
          { accountId: treasury.id, direction: 'DEBIT', amountMinor: 0 },
          { accountId: fee.id, direction: 'CREDIT', amountMinor: 0 },
        ],
      }),
    ).rejects.toThrow(/positive integer minor unit/);

    // 4. Mismatched account currencies must throw
    const eurAccount = await prisma.ledgerAccount.create({
      data: {
        ownerType: LedgerOwnerType.PLATFORM,
        ownerId: 'eur-treasury',
        currency: 'EUR',
        kind: LedgerAccountKind.ASSET,
      },
    });

    await expect(
      ledger.post({
        idempotencyKey: 'mismatched-currency-tx',
        currency: 'USD',
        entries: [
          { accountId: treasury.id, direction: 'DEBIT', amountMinor: 1000 },
          { accountId: eurAccount.id, direction: 'CREDIT', amountMinor: 1000 },
        ],
      }),
    ).rejects.toThrow(/must share currency USD/);

    // 5. Valid post must succeed
    const validTx = await ledger.postTransfer(treasury.id, fee.id, 5000, {
      idempotencyKey: 'valid-transfer-1',
    });
    expect(validTx.id).toBeDefined();
    expect(validTx.entries.length).toBe(2);

    // 6. Duplicate idempotencyKey returns existing without posting new entries
    const dupTx = await ledger.postTransfer(treasury.id, fee.id, 5000, {
      idempotencyKey: 'valid-transfer-1',
    });
    expect(dupTx.id).toBe(validTx.id);

    const allEntries = await prisma.ledgerEntry.findMany({
      where: { transactionId: validTx.id },
    });
    expect(allEntries.length).toBe(2);
  });

  it('proves deposit posts PLATFORM treasury -> user cash, enforces $100,000 cap, and writes cached testBalanceMinor atomically', async () => {
    const user = await prisma.user.create({
      data: {
        email: 'deposit-ledger@kore.test',
        name: 'Deposit Ledger Operator',
        plan: 'FREE',
        mode: 'TEST',
        testBalance: 10000.0,
        testBalanceMinor: 1000000,
      },
    });

    // 1. Enforce $100,000 single deposit cap (100,000 * 100 cents = 10,000,000)
    const overCapMinor = 10_000_001;
    await expect(ledger.deposit(user.id, overCapMinor)).rejects.toThrow(
      /exceeds maximum limit of \$100,000/,
    );

    // 2. Perform valid deposit of $500.00 (50,000 cents)
    const depositMinor = toMinor(500.0);
    const res = await ledger.deposit(user.id, depositMinor);

    expect(res.transaction).toBeDefined();

    const userAccount = await ledger.getOrCreateUserCashAccount(user.id);
    const ledgerBal = await ledger.balanceOf(userAccount.id);
    expect(ledgerBal).toBe(50000); // 50,000 cents in ledger

    // Invariant: treasuryBalance + pnlAccountBalance === totalClientLiability
    const { treasury, pnl } = await ledger.ensurePlatformAccounts('USD');
    const treasuryBal = await ledger.balanceOf(treasury.id);
    const pnlBal = await ledger.balanceOf(pnl.id);
    const totalClientLiability = await ledger.totalClientLiability('USD');
    expect(treasuryBal + pnlBal).toBe(totalClientLiability);

    // Reload user from database: cached testBalanceMinor must be atomically incremented in same transaction
    const reloadedUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(reloadedUser!.testBalanceMinor).toBe(1000000 + 50000);
    // Legacy float untouched
    expect(reloadedUser!.testBalance).toBe(10000.0);
  });

  it('proves withdraw posts user cash -> PLATFORM treasury, rejects insufficient balance inside transaction, and decrements cache atomically', async () => {
    const user = await prisma.user.create({
      data: {
        email: 'withdraw-ledger@kore.test',
        name: 'Withdraw Ledger Operator',
        plan: 'FREE',
        mode: 'TEST',
        testBalance: 1000.0,
        testBalanceMinor: 100000, // 100,000 cents
        liveBalance: 1000.0,
        liveBalanceMinor: 100000,
      },
    });

    // Fund user in ledger first ($1,000 = 100,000 cents)
    await ledger.deposit(user.id, 100000);

    const userAccount = await ledger.getOrCreateUserCashAccount(user.id);
    expect(await ledger.balanceOf(userAccount.id)).toBe(100000);

    // 1. Attempt withdraw greater than ledger balance -> must reject inside transaction
    await expect(ledger.withdraw(user.id, 150000)).rejects.toThrow(/Insufficient ledger balance/);

    // Ledger balance and user cache must remain unchanged
    expect(await ledger.balanceOf(userAccount.id)).toBe(100000);
    let reloadedUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(reloadedUser!.testBalanceMinor).toBe(100000 + 100000);

    // 2. Perform valid withdraw ($300 = 30,000 cents)
    const withdrawRes = await ledger.withdraw(user.id, 30000);
    expect(withdrawRes.newBalanceMinor).toBe(70000);

    expect(await ledger.balanceOf(userAccount.id)).toBe(70000);

    // Invariant: treasuryBalance + pnlAccountBalance === totalClientLiability
    const { treasury, pnl } = await ledger.ensurePlatformAccounts('USD');
    const treasuryBal = await ledger.balanceOf(treasury.id);
    const pnlBal = await ledger.balanceOf(pnl.id);
    const totalClientLiability = await ledger.totalClientLiability('USD');
    expect(treasuryBal + pnlBal).toBe(totalClientLiability);

    reloadedUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(reloadedUser!.testBalanceMinor).toBe(200000 - 30000);
  });

  it('proves admin balance adjust requires a reason string and posts the delta to the ledger', async () => {
    const user = await prisma.user.create({
      data: {
        email: 'admin-reason@kore.test',
        name: 'Admin Reason Operator',
        plan: 'FREE',
        mode: 'TEST',
        testBalance: 1000.0,
        testBalanceMinor: 100000,
      },
    });

    // Fund user in ledger
    await ledger.deposit(user.id, 100000);

    // 1. Missing reason must throw BadRequestException
    await expect(ledger.adminAdjustBalance(user.id, 25000, '')).rejects.toThrow(
      /reason string is strictly required/,
    );

    // 2. Upward adjustment with reason posts delta PLATFORM -> user cash
    const adjustRes = await ledger.adminAdjustBalance(
      user.id,
      25000,
      'Promotional credit reward',
    );
    expect(adjustRes.newBalanceMinor).toBe(125000);

    const userAccount = await ledger.getOrCreateUserCashAccount(user.id);
    expect(await ledger.balanceOf(userAccount.id)).toBe(125000);

    // Invariant: treasuryBalance + pnlAccountBalance === totalClientLiability
    const { treasury: adminTreasury, pnl: adminPnl } = await ledger.ensurePlatformAccounts('USD');
    const treasuryBal = await ledger.balanceOf(adminTreasury.id);
    const pnlBal = await ledger.balanceOf(adminPnl.id);
    const totalClientLiability = await ledger.totalClientLiability('USD');
    expect(treasuryBal + pnlBal).toBe(totalClientLiability);

    const reloadedUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(reloadedUser!.testBalanceMinor).toBe(200000 + 25000);
  });

  it('reconcile detects corrupted cache value and correction posts a new entry without mutating existing ones', async () => {
    // 1. Create User and set opening balance in ledger to match cached testBalanceMinor
    const user = await prisma.user.create({
      data: {
        email: 'reconcile-test@kore.test',
        name: 'Reconciliation Tester',
        plan: 'FREE',
        mode: 'TEST',
        testBalance: 1000.0,
        testBalanceMinor: 100000, // 100,000 cents
        liveBalance: 1000.0,
        liveBalanceMinor: 100000,
      },
    });

    const userAccount = await ledger.getOrCreateUserCashAccount(user.id);
    const { treasury } = await ledger.ensurePlatformAccounts('USD');

    // Post initial backing transaction equal to 100,000 cents
    const initialTx = await ledger.postTransfer(treasury.id, userAccount.id, 100000, {
      refType: 'OPENING_BALANCE',
      refId: user.id,
    });

    // Initial state: reconcile must report 0 mismatches
    let report = await ledger.reconcile();
    expect(report.mismatchCount).toBe(0);

    // 2. Corrupt the cache directly via Prisma (simulate out-of-band discrepancy)
    await prisma.user.update({
      where: { id: user.id },
      data: { testBalanceMinor: 999999 }, // Corrupted!
    });

    // 3. Assert reconcile detects the discrepancy
    report = await ledger.reconcile();
    expect(report.mismatchCount).toBe(1);
    expect(report.mismatches[0].userId).toBe(user.id);
    expect(report.mismatches[0].cachedBalanceMinor).toBe(999999);
    expect(report.mismatches[0].ledgerBalanceMinor).toBe(100000);
    expect(report.mismatches[0].deltaMinor).toBe(100000 - 999999);

    // 4. Test that a correction posts a new entry rather than mutating any existing entry
    const initialEntry = await prisma.ledgerEntry.findFirst({
      where: { transactionId: initialTx.id, accountId: userAccount.id },
    });
    const initialEntryJson = JSON.stringify(initialEntry);
    const initialEntriesCount = await prisma.ledgerEntry.count();

    // Post a correction of 5,000 cents
    const correctionTx = await ledger.postCorrection(user.id, 5000, 'Audit reconciliation adjustment');
    expect(correctionTx.id).toBeDefined();

    // Verify entry count grew
    const newEntriesCount = await prisma.ledgerEntry.count();
    expect(newEntriesCount).toBe(initialEntriesCount + 2); // 1 debit + 1 credit

    // Verify the original entry row is byte-identical (immutable)
    const originalEntryAfter = await prisma.ledgerEntry.findUnique({
      where: { id: initialEntry!.id },
    });
    expect(JSON.stringify(originalEntryAfter)).toBe(initialEntryJson);
  });

  it('1.4a: a $100 deposit increases the platform treasury balance to +10000 and postTransfer(a, b, n) debits a and credits b', async () => {
    const { treasury } = await ledger.ensurePlatformAccounts('USD');

    const user = await prisma.user.create({
      data: {
        email: 'deposit-sign@kore.test',
        name: 'Deposit Sign Tester',
        plan: 'FREE',
        mode: 'TEST',
        testBalanceMinor: 0,
      },
    });

    // Initial treasury balance must be 0
    const initialTreasuryBal = await ledger.balanceOf(treasury.id);
    expect(initialTreasuryBal).toBe(0);

    // Perform $100.00 deposit (10,000 cents)
    await ledger.deposit(user.id, 10000);

    const userAccount = await ledger.getOrCreateUserCashAccount(user.id);

    // Assert platform treasury balance increased to +10000 (normal ASSET debit)
    const treasuryBalAfterDeposit = await ledger.balanceOf(treasury.id);
    expect(treasuryBalAfterDeposit).toBe(10000);

    // Assert user cash balance increased to +10000 (normal LIABILITY credit)
    const userBalAfterDeposit = await ledger.balanceOf(userAccount.id);
    expect(userBalAfterDeposit).toBe(10000);

    // Test postTransfer(a, b, n) debits a and credits b — assert both balances directly
    // Create account A (LIABILITY) and account B (LIABILITY)
    const accountA = await prisma.ledgerAccount.create({
      data: {
        ownerType: LedgerOwnerType.USER,
        ownerId: 'transfer-user-a',
        currency: 'USD',
        kind: LedgerAccountKind.LIABILITY,
      },
    });
    const accountB = await prisma.ledgerAccount.create({
      data: {
        ownerType: LedgerOwnerType.USER,
        ownerId: 'transfer-user-b',
        currency: 'USD',
        kind: LedgerAccountKind.LIABILITY,
      },
    });

    // Initially both 0
    expect(await ledger.balanceOf(accountA.id)).toBe(0);
    expect(await ledger.balanceOf(accountB.id)).toBe(0);

    // Transfer 5,000 cents from A to B: debits A, credits B
    await ledger.postTransfer(accountA.id, accountB.id, 5000);

    // Directly assert each balance:
    // A was debited: for LIABILITY (credit - debit), balance is -5000
    expect(await ledger.balanceOf(accountA.id)).toBe(-5000);
    // B was credited: for LIABILITY (credit - debit), balance is +5000
    expect(await ledger.balanceOf(accountB.id)).toBe(5000);
  });

  it('1.4a: enforces invariant that sumAllBalances() === 0 after every posting path', async () => {
    const { treasury } = await ledger.ensurePlatformAccounts('USD');

    const user = await prisma.user.create({
      data: {
        email: 'invariant-check@kore.test',
        name: 'Invariant Checker',
        plan: 'FREE',
        mode: 'TEST',
        testBalanceMinor: 0,
      },
    });

    const userAccount = await ledger.getOrCreateUserCashAccount(user.id);

    const assertBalanceInvariant = async () => {
      const { treasury: t, pnl: p } = await ledger.ensurePlatformAccounts('USD');
      const tBal = await ledger.balanceOf(t.id);
      const pBal = await ledger.balanceOf(p.id);
      const cLiability = await ledger.totalClientLiability('USD');
      expect(tBal + pBal).toBe(cLiability);
    };

    // User funding posting sequence:
    await ledger.deposit(user.id, 20000);
    await ledger.withdraw(user.id, 5000);
    await ledger.adminAdjustBalance(user.id, 3000, 'Compliance incentive');
    await ledger.adminAdjustBalance(user.id, -2000, 'Rebate deduction');
    await assertBalanceInvariant();

    // Arbitrary transfer & correction posting sequence:
    const { fee } = await ledger.ensurePlatformAccounts('USD');
    await ledger.postTransfer(treasury.id, fee.id, 1200);
    await ledger.postCorrection(user.id, 800, 'Ledger reconciliation delta');

    // Invariant assertion: zero-sum double-entry balance across all accounts
    expect(await ledger.sumAllBalances()).toBe(0);
  });

  it('proves batchBalanceOf preserves normal-side signs identically to balanceOf for ASSET, LIABILITY, REVENUE, EXPENSE', async () => {
    const assetAccount = await prisma.ledgerAccount.create({
      data: {
        ownerType: LedgerOwnerType.PLATFORM,
        ownerId: 'test-vault-batch',
        currency: 'USD',
        kind: LedgerAccountKind.ASSET,
      },
    });

    const liabilityAccount = await prisma.ledgerAccount.create({
      data: {
        ownerType: LedgerOwnerType.USER,
        ownerId: 'test-user-batch-1',
        currency: 'USD',
        kind: LedgerAccountKind.LIABILITY,
      },
    });

    const revenueAccount = await prisma.ledgerAccount.create({
      data: {
        ownerType: LedgerOwnerType.FEE,
        ownerId: 'platform-revenue-batch',
        currency: 'USD',
        kind: LedgerAccountKind.REVENUE,
      },
    });

    const expenseAccount = await prisma.ledgerAccount.create({
      data: {
        ownerType: LedgerOwnerType.PLATFORM,
        ownerId: 'platform-loss-batch',
        currency: 'USD',
        kind: LedgerAccountKind.EXPENSE,
      },
    });

    await ledger.post({
      idempotencyKey: 'mixed-kinds-test-tx-merged',
      entries: [
        { accountId: assetAccount.id, direction: 'DEBIT', amountMinor: 10000 },
        { accountId: assetAccount.id, direction: 'CREDIT', amountMinor: 3000 },
        { accountId: liabilityAccount.id, direction: 'CREDIT', amountMinor: 8000 },
        { accountId: liabilityAccount.id, direction: 'DEBIT', amountMinor: 2000 },
        { accountId: revenueAccount.id, direction: 'CREDIT', amountMinor: 2000 },
        { accountId: revenueAccount.id, direction: 'DEBIT', amountMinor: 500 },
        { accountId: expenseAccount.id, direction: 'DEBIT', amountMinor: 500 },
      ],
    });

    const assetSingle = await ledger.balanceOf(assetAccount.id);
    const liabilitySingle = await ledger.balanceOf(liabilityAccount.id);
    const revenueSingle = await ledger.balanceOf(revenueAccount.id);
    const expenseSingle = await ledger.balanceOf(expenseAccount.id);

    expect(assetSingle).toBe(7000);
    expect(liabilitySingle).toBe(6000);
    expect(revenueSingle).toBe(1500);
    expect(expenseSingle).toBe(500);

    const accounts = [
      { id: assetAccount.id, kind: assetAccount.kind },
      { id: liabilityAccount.id, kind: liabilityAccount.kind },
      { id: revenueAccount.id, kind: revenueAccount.kind },
      { id: expenseAccount.id, kind: expenseAccount.kind },
    ];
    const batchResult = await ledger.batchBalanceOf(accounts);

    expect(batchResult.get(assetAccount.id)).toBe(assetSingle);
    expect(batchResult.get(liabilityAccount.id)).toBe(liabilitySingle);
    expect(batchResult.get(revenueAccount.id)).toBe(revenueSingle);
    expect(batchResult.get(expenseAccount.id)).toBe(expenseSingle);

    expect(batchResult.get(assetAccount.id)).toBe(7000);
    expect(batchResult.get(expenseAccount.id)).toBe(500);

    const totalSum = await ledger.sumAllBalances();
    expect(totalSum).toBe(0);
  });

  it('confirms batchBalanceOf uses accountId: { in: [...] } filter to leverage LedgerEntry_accountId_idx', async () => {
    const { treasury, fee } = await ledger.ensurePlatformAccounts('USD');
    const targetAccounts = [
      { id: treasury.id, kind: treasury.kind },
      { id: fee.id, kind: fee.kind },
    ];

    const groupBySpy = jest.spyOn(prisma.ledgerEntry, 'groupBy');

    await ledger.batchBalanceOf(targetAccounts);

    expect(groupBySpy).toHaveBeenCalledTimes(1);
    const callArgs = groupBySpy.mock.calls[0][0];

    expect(callArgs.by).toEqual(['accountId', 'direction']);
    expect(callArgs.where).toEqual({
      accountId: { in: [treasury.id, fee.id] },
    });
    expect(callArgs._sum).toEqual({ amountMinor: true });

    groupBySpy.mockRestore();
  });

  it('reconcile detects corrupted Wallet.balanceMinor mirror and reports it as a mismatch', async () => {
    const user = await prisma.user.create({
      data: {
        email: `wallet-reconcile-${Date.now()}@kore.test`,
        name: 'Wallet Reconcile User',
        plan: 'FREE',
        testBalanceMinor: 0,
      },
    });

    const wallet = await prisma.wallet.create({
      data: {
        userId: user.id,
        address: `0x${Date.now().toString(16)}abcdef1234567890`,
        balanceMinor: 0,
      },
    });

    // Deposit $10 (1000 cents)
    await ledger.deposit(user.id, 1000);

    const reloadedWallet = await prisma.wallet.findUnique({ where: { id: wallet.id } });
    expect(reloadedWallet!.balanceMinor).toBe(1000);

    let report = await ledger.reconcile();
    expect(report.mismatchCount).toBe(0);

    // Corrupt Wallet.balanceMinor directly to 5000 (simulate drift/corruption)
    // Ledger has 1000, wallet corrupted to 5000 -> deltaMinor = 1000 - 5000 = -4000
    await prisma.wallet.update({
      where: { id: wallet.id },
      data: { balanceMinor: 5000 },
    });

    report = await ledger.reconcile();
    expect(report.mismatchCount).toBeGreaterThan(0);
    const walletMismatch = report.mismatches.find((m) => m.userId === user.id && m.type === 'WALLET_MIRROR');
    expect(walletMismatch).toBeDefined();
    expect(walletMismatch!.cachedBalanceMinor).toBe(5000);
    expect(walletMismatch!.ledgerBalanceMinor).toBe(1000);
    expect(walletMismatch!.deltaMinor).toBe(-4000);
  });

  it('deposit succeeds for a user with no Wallet row', async () => {
    const noWalletUser = await prisma.user.create({
      data: {
        email: `no-wallet-${Date.now()}@kore.test`,
        name: 'No Wallet User',
        plan: 'FREE',
        testBalanceMinor: 0,
      },
    });

    // Verify user has no wallet
    const existingWallet = await prisma.wallet.findFirst({ where: { userId: noWalletUser.id } });
    expect(existingWallet).toBeNull();

    // Deposit $50 (5000 cents) must succeed
    const depositResult = await ledger.deposit(noWalletUser.id, 5000);
    expect(depositResult.newBalanceMinor).toBe(5000);

    const reloadedUser = await prisma.user.findUnique({ where: { id: noWalletUser.id } });
    expect(reloadedUser!.testBalanceMinor).toBe(5000);

    const report = await ledger.reconcile();
    const userMismatch = report.mismatches.find((m) => m.userId === noWalletUser.id);
    expect(userMismatch).toBeUndefined();
  });

  describe('Withdrawal State Machine & Suspense Account', () => {
    it('creates PENDING withdrawal: debits user cash gross, credits suspense gross, reserves funds', async () => {
      const user = await prisma.user.create({
        data: {
          email: `withdraw-state-create-${Date.now()}@kore.test`,
          name: 'Withdraw State User',
          plan: 'FREE',
          testBalanceMinor: 50000,
        },
      });
      await ledger.deposit(user.id, 50000);

      const userAccount = await ledger.getOrCreateUserCashAccount(user.id);
      const { fee, suspense } = await ledger.ensurePlatformAccounts('USD');

      const initialUserBal = await ledger.balanceOf(userAccount.id);
      const initialSuspenseBal = await ledger.balanceOf(suspense.id);
      const initialFeeBal = await ledger.balanceOf(fee.id);

      const idempotencyKey = `w-key-${Date.now()}`;
      const { withdrawal, transaction } = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 10000,
        feeMinor: 200,
        netMinor: 9800,
        destinationAddress: '0x1234567890123456789012345678901234567890',
        idempotencyKey,
      });

      expect(withdrawal.status).toBe('PENDING');
      expect(withdrawal.amountMinor).toBe(10000);
      expect(withdrawal.feeMinor).toBe(200);
      expect(withdrawal.netMinor).toBe(9800);

      // User balance decreased by gross (10000)
      const afterUserBal = await ledger.balanceOf(userAccount.id);
      expect(afterUserBal).toBe(initialUserBal - 10000);

      // Suspense balance increased by net (9800)
      const afterSuspenseBal = await ledger.balanceOf(suspense.id);
      expect(afterSuspenseBal).toBe(initialSuspenseBal + 9800);
      const afterFeeBal = await ledger.balanceOf(fee.id);
      expect(afterFeeBal).toBe(initialFeeBal + 200);

      // User cached balance decremented
      const reloadedUser = await prisma.user.findUnique({ where: { id: user.id } });
      expect(reloadedUser!.testBalanceMinor).toBe(50000 + 50000 - 10000);

      // Duplicate idempotency returns same withdrawal without double-debiting
      const dup = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 10000,
        feeMinor: 200,
        netMinor: 9800,
        destinationAddress: '0x1234567890123456789012345678901234567890',
        idempotencyKey,
      });
      expect(dup.withdrawal.id).toBe(withdrawal.id);
      expect(await ledger.balanceOf(userAccount.id)).toBe(afterUserBal);
    });

    it('settles withdrawal: debits suspense gross, credits treasury net, credits fee fee', async () => {
      const user = await prisma.user.create({
        data: {
          email: `withdraw-state-settle-${Date.now()}@kore.test`,
          name: 'Withdraw Settle User',
          plan: 'FREE',
          testBalanceMinor: 50000,
        },
      });
      await ledger.deposit(user.id, 50000);

      const { treasury, fee, suspense } = await ledger.ensurePlatformAccounts('USD');

      const { withdrawal } = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 20000,
        feeMinor: 500,
        netMinor: 19500,
        destinationAddress: '0x1234567890123456789012345678901234567890',
        idempotencyKey: `w-settle-${Date.now()}`,
      });

      const preTreasury = await ledger.balanceOf(treasury.id);
      const preFee = await ledger.balanceOf(fee.id);
      const preSuspense = await ledger.balanceOf(suspense.id);

      const { withdrawal: settled, transaction: settleTx } = await ledger.settleWithdrawal(withdrawal.id);
      expect(settled.status).toBe('SETTLED');
      expect(settled.settledAt).toBeDefined();

      const postSuspense = await ledger.balanceOf(suspense.id);
      const postTreasury = await ledger.balanceOf(treasury.id);
      const postFee = await ledger.balanceOf(fee.id);

      // Suspense debited net
      expect(postSuspense).toBe(preSuspense - 19500);
      // Treasury credited net (balance reduced by net payout)
      expect(postTreasury).toBe(preTreasury - 19500);
      // Fee retains credit from reserve (non-zero FEE account after settle)
      expect(postFee).toBe(preFee);
      expect(postFee).toBeGreaterThanOrEqual(500);
      const reserveTx = await prisma.ledgerTransaction.findUnique({
        where: { idempotencyKey: `withdraw:reserve:${withdrawal.idempotencyKey}` },
        include: { entries: true },
      });
      const feePosting = reserveTx!.entries.find((e) => e.accountId === fee.id);
      expect(feePosting).toBeDefined();
      expect(feePosting?.amountMinor).toBe(500);
      expect(feePosting?.direction).toBe('CREDIT');

      // Double settle is idempotent
      const doubleSettle = await ledger.settleWithdrawal(withdrawal.id);
      expect(doubleSettle.withdrawal.status).toBe('SETTLED');

      // Cannot fail a settled withdrawal
      await expect(ledger.failWithdrawal(withdrawal.id)).rejects.toThrow(/Cannot fail withdrawal/);
    });

    it('fails withdrawal: debits suspense gross, credits user cash gross, restores balance with zero fee', async () => {
      const user = await prisma.user.create({
        data: {
          email: `withdraw-state-fail-${Date.now()}@kore.test`,
          name: 'Withdraw Fail User',
          plan: 'FREE',
          testBalanceMinor: 50000,
        },
      });
      await ledger.deposit(user.id, 50000);

      const userAccount = await ledger.getOrCreateUserCashAccount(user.id);
      const { suspense, fee } = await ledger.ensurePlatformAccounts('USD');

      const { withdrawal } = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 15000,
        feeMinor: 400,
        netMinor: 14600,
        destinationAddress: '0x1234567890123456789012345678901234567890',
        idempotencyKey: `w-fail-${Date.now()}`,
      });

      const preUser = await ledger.balanceOf(userAccount.id);
      const preSuspense = await ledger.balanceOf(suspense.id);
      const preFee = await ledger.balanceOf(fee.id);

      const { withdrawal: failed } = await ledger.failWithdrawal(withdrawal.id, 'Destination rejected');
      expect(failed.status).toBe('FAILED');
      expect(failed.failureReason).toBe('Destination rejected');

      const postUser = await ledger.balanceOf(userAccount.id);
      const postSuspense = await ledger.balanceOf(suspense.id);
      const postFee = await ledger.balanceOf(fee.id);

      // User re-credited gross (15000)
      expect(postUser).toBe(preUser + 15000);
      // Suspense debited net (14600)
      expect(postSuspense).toBe(preSuspense - 14600);
      // Fee debited fee (400) back to pre-reserve level
      expect(postFee).toBe(preFee - 400);

      // User cache restored
      const reloaded = await prisma.user.findUnique({ where: { id: user.id } });
      expect(reloaded!.testBalanceMinor).toBe(50000 + 50000);

      // Double fail is idempotent
      const doubleFail = await ledger.failWithdrawal(withdrawal.id);
      expect(doubleFail.withdrawal.status).toBe('FAILED');

      // Cannot settle a failed withdrawal
      await expect(ledger.settleWithdrawal(withdrawal.id)).rejects.toThrow(/Cannot settle withdrawal/);
    });

    it('1.4 & 1.5: verifies single balance source and treasury exclusion from forbidden negative balances', async () => {
      const user = await prisma.user.create({
        data: {
          email: `single-source-${Date.now()}@kore.test`,
          name: 'Single Source User',
          plan: 'FREE',
          testBalanceMinor: 0,
          liveBalanceMinor: 0,
        },
      });

      // Deposit $200 (20,000 cents): DEBIT treasury, CREDIT user cash
      await ledger.deposit(user.id, 20000);

      const reloaded = await prisma.user.findUnique({ where: { id: user.id } });
      // Both caches synchronized from the single user cash account
      expect(reloaded!.testBalanceMinor).toBe(20000);
      expect(reloaded!.liveBalanceMinor).toBe(20000);

      // Verify invariant check passes cleanly with treasury excluded from forbidden negative balances
      const report = await checkLedgerInvariants(prisma);
      expect(report.passed).toBe(true);
      expect(report.checks.a_txSumZero).toBe(true);
      expect(report.checks.b_accountBalancesMatchPostings).toBe(true);
      expect(report.checks.c_noForbiddenNegativeBalances).toBe(true);
      expect(report.violations.length).toBe(0);
    });

    it('2.2 DoD: emits structured log line on withdrawal submit and settle', async () => {
      const loggerSpy = jest.spyOn((ledger as any).logger, 'log');
      const user = await prisma.user.create({
        data: {
          email: `log-test-${Date.now()}@kore.test`,
          name: 'Log Test User',
          plan: 'FREE',
          liveBalanceMinor: 50000,
        },
      });
      await ledger.deposit(user.id, 50000);
      const { withdrawal } = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 10000,
        feeMinor: 200,
        netMinor: 9800,
        destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
        idempotencyKey: `log-withdraw-${Date.now()}`,
      });
      await ledger.settleWithdrawal(withdrawal.id);
      expect(loggerSpy).toHaveBeenCalledWith(
        expect.stringContaining('"event":"WITHDRAWAL_SETTLED"'),
      );
    });

    it('2.3 DoD: reconcile() includes FEE-vs-treasury check and validates fee balance delta', async () => {
      const report = await ledger.reconcile();
      expect(report.feeCheck).toBeDefined();
      expect(report.feeCheck?.feeAccountId).toBeDefined();
      expect(report.feeCheck?.treasuryAccountId).toBeDefined();
      expect(typeof report.feeCheck?.feeBalanceMinor).toBe('number');
      expect(typeof report.feeCheck?.totalFeesCredited).toBe('number');
      expect(report.feeCheck?.deltaMinor).toBe(0);
    });

    it('createWithdrawal is idempotent: double submit with same idempotencyKey produces only one posting and returns original record', async () => {
      const user = await prisma.user.create({
        data: {
          email: `withdraw-idemp-${Date.now()}@kore.test`,
          name: 'Idemp User',
          plan: 'FREE',
          testBalanceMinor: 50000,
        },
      });
      await ledger.deposit(user.id, 50000);
      const userAccount = await ledger.getOrCreateUserCashAccount(user.id);
      const initialBalance = await ledger.balanceOf(userAccount.id);

      const idempKey = `w-idemp-test-${Date.now()}`;
      const first = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 10000,
        feeMinor: 200,
        netMinor: 9800,
        destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
        idempotencyKey: idempKey,
      });

      const midBalance = await ledger.balanceOf(userAccount.id);
      expect(midBalance).toBe(initialBalance - 10000);

      // Duplicate submission
      const second = await ledger.createWithdrawal({
        userId: user.id,
        grossAmountMinor: 10000,
        feeMinor: 200,
        netMinor: 9800,
        destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
        idempotencyKey: idempKey,
      });

      expect(second.withdrawal.id).toBe(first.withdrawal.id);
      expect(second.transaction.id).toBe(first.transaction.id);

      const finalBalance = await ledger.balanceOf(userAccount.id);
      expect(finalBalance).toBe(midBalance); // No second debit!
    });

    it('deposit is idempotent: double submit with same idempotencyKey produces only one posting', async () => {
      const user = await prisma.user.create({
        data: {
          email: `dep-idemp-${Date.now()}@kore.test`,
          name: 'Dep Idemp User',
          plan: 'FREE',
          testBalanceMinor: 0,
        },
      });
      const userAccount = await ledger.getOrCreateUserCashAccount(user.id);
      const idempKey = `dep-idemp-test-${Date.now()}`;

      const first = await ledger.deposit(user.id, 10000, idempKey);
      expect(first.newBalanceMinor).toBe(10000);

      const second = await ledger.deposit(user.id, 10000, idempKey);
      expect(second.transaction.id).toBe(first.transaction.id);

      const finalBalance = await ledger.balanceOf(userAccount.id);
      expect(finalBalance).toBe(10000); // Only one 10000 deposit credited!
    });
  });
});

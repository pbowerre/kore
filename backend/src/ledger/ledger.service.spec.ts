import { LedgerService, PLATFORM_TREASURY_ID } from './ledger.service';
import { withTestDb } from '../../test/test-db';
import { toMinor } from '../common/money';
import { LedgerOwnerType, LedgerAccountKind } from '@prisma/client';

describe('Ledger Core (Step 1.4 — Invariants & Double-Entry Verification)', () => {
  it('enforces posting invariants: debits equal credits, >=2 entries, positive integers, currency match', async () => {
    await withTestDb(async ({ prisma }) => {
      const ledger = new LedgerService(prisma);
      await ledger.onModuleInit();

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
  });

  it('proves deposit posts PLATFORM treasury -> user cash, enforces $100,000 cap, and writes cached testBalanceMinor atomically', async () => {
    await withTestDb(async ({ prisma }) => {
      const ledger = new LedgerService(prisma);
      await ledger.onModuleInit();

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
  });

  it('proves withdraw posts user cash -> PLATFORM treasury, rejects insufficient balance inside transaction, and decrements cache atomically', async () => {
    await withTestDb(async ({ prisma }) => {
      const ledger = new LedgerService(prisma);
      await ledger.onModuleInit();

      const user = await prisma.user.create({
        data: {
          email: 'withdraw-ledger@kore.test',
          name: 'Withdraw Ledger Operator',
          plan: 'FREE',
          mode: 'TEST',
          testBalance: 1000.0,
          testBalanceMinor: 100000, // 100,000 cents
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
  });

  it('proves admin balance adjust requires a reason string and posts the delta to the ledger', async () => {
    await withTestDb(async ({ prisma }) => {
      const ledger = new LedgerService(prisma);
      await ledger.onModuleInit();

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
  });

  it('reconcile detects corrupted cache value and correction posts a new entry without mutating existing ones', async () => {
    await withTestDb(async ({ prisma }) => {
      const ledger = new LedgerService(prisma);
      await ledger.onModuleInit();

      // 1. Create User and set opening balance in ledger to match cached testBalanceMinor
      const user = await prisma.user.create({
        data: {
          email: 'reconcile-test@kore.test',
          name: 'Reconciliation Tester',
          plan: 'FREE',
          mode: 'TEST',
          testBalance: 1000.0,
          testBalanceMinor: 100000, // 100,000 cents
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
  });

  it('1.4a: a $100 deposit increases the platform treasury balance to +10000 and postTransfer(a, b, n) debits a and credits b', async () => {
    await withTestDb(async ({ prisma }) => {
      const ledger = new LedgerService(prisma);
      await ledger.onModuleInit();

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
  });

  it('1.4a: enforces invariant that sumAllBalances() === 0 after every posting path', async () => {
    await withTestDb(async ({ prisma }) => {
      const ledger = new LedgerService(prisma);
      await ledger.onModuleInit();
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
  });
});

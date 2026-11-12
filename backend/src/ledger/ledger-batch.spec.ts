import { LedgerService } from './ledger.service';
import { createTestDb, TestDbContext } from '../../test/test-db';
import { LedgerOwnerType, LedgerAccountKind, LedgerEntryDirection } from '@prisma/client';

describe('Ledger batchBalanceOf Equivalence & Normal Sign Verification', () => {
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
    await ledger.onModuleInit();
  });

  it('proves batchBalanceOf preserves normal-side signs identically to balanceOf for ASSET, LIABILITY, REVENUE, EXPENSE', async () => {
    // 1. Create one account of each kind
    const assetAccount = await prisma.ledgerAccount.create({
      data: {
        ownerType: LedgerOwnerType.PLATFORM,
        ownerId: 'test-vault',
        currency: 'USD',
        kind: LedgerAccountKind.ASSET,
      },
    });

    const liabilityAccount = await prisma.ledgerAccount.create({
      data: {
        ownerType: LedgerOwnerType.USER,
        ownerId: 'test-user-1',
        currency: 'USD',
        kind: LedgerAccountKind.LIABILITY,
      },
    });

    const revenueAccount = await prisma.ledgerAccount.create({
      data: {
        ownerType: LedgerOwnerType.FEE,
        ownerId: 'platform-revenue',
        currency: 'USD',
        kind: LedgerAccountKind.REVENUE,
      },
    });

    const expenseAccount = await prisma.ledgerAccount.create({
      data: {
        ownerType: LedgerOwnerType.PLATFORM,
        ownerId: 'platform-loss',
        currency: 'USD',
        kind: LedgerAccountKind.EXPENSE,
      },
    });

    // 2. Post balanced transaction with distinct debits and credits across all 4 account kinds
    // Asset: Debit 10,000, Credit 3,000 -> Expected normal balance (DEBIT - CREDIT): +7,000
    // Liability: Credit 8,000, Debit 2,000 -> Expected normal balance (CREDIT - DEBIT): +6,000
    // Revenue: Credit 2,000, Debit 500 -> Expected normal balance (CREDIT - DEBIT): +1,500
    // Expense: Debit 500, Credit 0 -> Expected normal balance (DEBIT - CREDIT): +500
    // Total Debits: 10,000 + 2,000 + 500 + 500 = 13,000
    // Total Credits: 3,000 + 8,000 + 2,000 + 0 = 13,000 (Balanced!)
    await ledger.post({
      idempotencyKey: 'mixed-kinds-test-tx',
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

    // 3. Compute individual balanceOf for every account
    const assetSingle = await ledger.balanceOf(assetAccount.id);
    const liabilitySingle = await ledger.balanceOf(liabilityAccount.id);
    const revenueSingle = await ledger.balanceOf(revenueAccount.id);
    const expenseSingle = await ledger.balanceOf(expenseAccount.id);

    // Assert individual values match accounting definitions:
    expect(assetSingle).toBe(7000); // ASSET: 10000 - 3000 = +7000
    expect(liabilitySingle).toBe(6000); // LIABILITY: 8000 - 2000 = +6000
    expect(revenueSingle).toBe(1500); // REVENUE: 2000 - 500 = +1500
    expect(expenseSingle).toBe(500); // EXPENSE: 500 - 0 = +500

    // 4. Compute batchBalanceOf for the mixed account set
    const accounts = [
      { id: assetAccount.id, kind: assetAccount.kind },
      { id: liabilityAccount.id, kind: liabilityAccount.kind },
      { id: revenueAccount.id, kind: revenueAccount.kind },
      { id: expenseAccount.id, kind: expenseAccount.kind },
    ];
    const batchResult = await ledger.batchBalanceOf(accounts);

    // 5. Assert batchBalanceOf returns EXACTLY what individual balanceOf returns
    expect(batchResult.get(assetAccount.id)).toBe(assetSingle);
    expect(batchResult.get(liabilityAccount.id)).toBe(liabilitySingle);
    expect(batchResult.get(revenueAccount.id)).toBe(revenueSingle);
    expect(batchResult.get(expenseAccount.id)).toBe(expenseSingle);

    // Verify sign preservation: if batch had returned credit - debit for everything,
    // ASSET would have been -7000 and EXPENSE would have been -500.
    expect(batchResult.get(assetAccount.id)).toBe(7000);
    expect(batchResult.get(expenseAccount.id)).toBe(500);

    // 6. Assert sumAllBalances() returns exactly 0
    const totalSum = await ledger.sumAllBalances();
    expect(totalSum).toBe(0);
  });

  it('confirms batchBalanceOf uses accountId: { in: [...] } filter to leverage LedgerEntry_accountId_idx', async () => {
    const { treasury, fee } = await ledger.ensurePlatformAccounts('USD');
    const targetAccounts = [
      { id: treasury.id, kind: treasury.kind },
      { id: fee.id, kind: fee.kind },
    ];

    // Spy on prisma.ledgerEntry.groupBy to inspect the exact query arguments passed
    const groupBySpy = jest.spyOn(prisma.ledgerEntry, 'groupBy');

    await ledger.batchBalanceOf(targetAccounts);

    expect(groupBySpy).toHaveBeenCalledTimes(1);
    const callArgs = groupBySpy.mock.calls[0][0];

    // Verify filter parameters match index requirement
    expect(callArgs.by).toEqual(['accountId', 'direction']);
    expect(callArgs.where).toEqual({
      accountId: { in: [treasury.id, fee.id] },
    });
    expect(callArgs._sum).toEqual({ amountMinor: true });

    console.log('[Generated Query Assertion] prisma.ledgerEntry.groupBy filter:', JSON.stringify(callArgs.where));
    groupBySpy.mockRestore();
  });
});

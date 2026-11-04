"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const ledger_service_1 = require("../src/ledger/ledger.service");
const prisma_service_1 = require("../src/prisma/prisma.service");
async function runReconcile() {
    console.log('--- Starting Ledger Reconciliation Sweep ---');
    const prismaService = new prisma_service_1.PrismaService();
    await prismaService.$connect();
    const ledgerService = new ledger_service_1.LedgerService(prismaService);
    await ledgerService.onModuleInit();
    const report = await ledgerService.reconcile();
    console.log(`[Reconcile] Total user accounts checked: ${report.totalUsersChecked}`);
    console.log(`[Reconcile] Total mismatches found: ${report.mismatchCount}`);
    const { treasury, fee, pnl } = await ledgerService.ensurePlatformAccounts('USD');
    const treasuryBal = await ledgerService.balanceOf(treasury.id);
    const feeBal = await ledgerService.balanceOf(fee.id);
    const pnlBal = await ledgerService.balanceOf(pnl.id);
    const treasuryEntries = await prismaService.ledgerEntry.findMany({ where: { accountId: treasury.id } });
    const treasuryCredits = treasuryEntries.filter(e => e.direction === 'CREDIT').reduce((s, e) => s + e.amountMinor, 0);
    const treasuryDebits = treasuryEntries.filter(e => e.direction === 'DEBIT').reduce((s, e) => s + e.amountMinor, 0);
    const oldConventionTreasuryBal = treasuryCredits - treasuryDebits;
    console.log(`[Reconcile] Platform Treasury balance (normal ASSET DEBIT-CREDIT): ${treasuryBal} cents ($${(treasuryBal / 100).toFixed(2)})`);
    console.log(`[Reconcile] Platform Treasury balance (old-convention CREDIT-DEBIT): ${oldConventionTreasuryBal} cents ($${(oldConventionTreasuryBal / 100).toFixed(2)}) [Negative Treasury Record]`);
    console.log(`[Reconcile] Platform Fee balance (normal REVENUE CREDIT-DEBIT): ${feeBal} cents ($${(feeBal / 100).toFixed(2)})`);
    console.log(`[Reconcile] Platform PnL balance (normal EXPENSE DEBIT-CREDIT): ${pnlBal} cents ($${(pnlBal / 100).toFixed(2)})`);
    console.log(`[Reconcile] Position cost vs Agent cash mismatches: ${report.positionMismatches?.length ?? 0}`);
    const totalSum = await ledgerService.sumAllBalances();
    console.log(`[Reconcile] Total sum across all accounts (sumAllBalances): ${totalSum} cents`);
    if (report.mismatchCount > 0 || (report.positionMismatches && report.positionMismatches.length > 0)) {
        console.error('[Reconcile] Mismatches detected:');
        if (report.mismatchCount > 0)
            console.error(JSON.stringify(report.mismatches, null, 2));
        if (report.positionMismatches && report.positionMismatches.length > 0) {
            console.error(JSON.stringify(report.positionMismatches, null, 2));
        }
        await prismaService.$disconnect();
        process.exit(1);
    }
    else {
        console.log('[Reconcile] 100% match! Every cached balance is equal to its ledger sum.');
        await prismaService.$disconnect();
        process.exit(0);
    }
}
runReconcile().catch((err) => {
    console.error('[Reconcile Error]', err);
    process.exit(1);
});
//# sourceMappingURL=reconcile-ledger.js.map
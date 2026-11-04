"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LedgerService = exports.TRANSACTION_OPTIONS = exports.MAX_SINGLE_DEPOSIT_MINOR = exports.DEFAULT_CURRENCY = exports.PLATFORM_PNL_ID = exports.FEE_ACCOUNT_ID = exports.PLATFORM_TREASURY_ID = void 0;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
const client_1 = require("@prisma/client");
exports.PLATFORM_TREASURY_ID = 'treasury';
exports.FEE_ACCOUNT_ID = 'fee';
exports.PLATFORM_PNL_ID = 'pnl';
exports.DEFAULT_CURRENCY = 'USD';
exports.MAX_SINGLE_DEPOSIT_MINOR = 100_000 * 100;
exports.TRANSACTION_OPTIONS = { timeout: 60000, maxWait: 20000 };
let LedgerService = class LedgerService {
    constructor(prisma) {
        this.prisma = prisma;
    }
    async onModuleInit() {
        await this.ensurePlatformAccounts(exports.DEFAULT_CURRENCY);
    }
    async ensurePlatformAccounts(currency = exports.DEFAULT_CURRENCY) {
        const treasury = await this.prisma.ledgerAccount.upsert({
            where: {
                ownerType_ownerId_currency: {
                    ownerType: client_1.LedgerOwnerType.PLATFORM,
                    ownerId: exports.PLATFORM_TREASURY_ID,
                    currency,
                },
            },
            update: {},
            create: {
                ownerType: client_1.LedgerOwnerType.PLATFORM,
                ownerId: exports.PLATFORM_TREASURY_ID,
                currency,
                kind: client_1.LedgerAccountKind.ASSET,
            },
        });
        const fee = await this.prisma.ledgerAccount.upsert({
            where: {
                ownerType_ownerId_currency: {
                    ownerType: client_1.LedgerOwnerType.FEE,
                    ownerId: exports.FEE_ACCOUNT_ID,
                    currency,
                },
            },
            update: {},
            create: {
                ownerType: client_1.LedgerOwnerType.FEE,
                ownerId: exports.FEE_ACCOUNT_ID,
                currency,
                kind: client_1.LedgerAccountKind.REVENUE,
            },
        });
        const pnl = await this.prisma.ledgerAccount.upsert({
            where: {
                ownerType_ownerId_currency: {
                    ownerType: client_1.LedgerOwnerType.PLATFORM,
                    ownerId: exports.PLATFORM_PNL_ID,
                    currency,
                },
            },
            update: {},
            create: {
                ownerType: client_1.LedgerOwnerType.PLATFORM,
                ownerId: exports.PLATFORM_PNL_ID,
                currency,
                kind: client_1.LedgerAccountKind.EXPENSE,
            },
        });
        return { treasury, fee, pnl };
    }
    async getOrCreateUserCashAccount(userId, currency = exports.DEFAULT_CURRENCY, tx) {
        const client = tx || this.prisma;
        return client.ledgerAccount.upsert({
            where: {
                ownerType_ownerId_currency: {
                    ownerType: client_1.LedgerOwnerType.USER,
                    ownerId: userId,
                    currency,
                },
            },
            update: {},
            create: {
                ownerType: client_1.LedgerOwnerType.USER,
                ownerId: userId,
                currency,
                kind: client_1.LedgerAccountKind.LIABILITY,
            },
        });
    }
    async getOrCreateAgentAccount(agentId, currency = exports.DEFAULT_CURRENCY, tx) {
        const client = tx || this.prisma;
        return client.ledgerAccount.upsert({
            where: {
                ownerType_ownerId_currency: {
                    ownerType: client_1.LedgerOwnerType.AGENT,
                    ownerId: agentId,
                    currency,
                },
            },
            update: {},
            create: {
                ownerType: client_1.LedgerOwnerType.AGENT,
                ownerId: agentId,
                currency,
                kind: client_1.LedgerAccountKind.LIABILITY,
            },
        });
    }
    async getOrCreateAgentCashAccount(agentId, currency = exports.DEFAULT_CURRENCY, tx) {
        return this.getOrCreateAgentAccount(agentId, currency, tx);
    }
    async balanceOf(accountId, tx) {
        const client = tx || this.prisma;
        const account = await client.ledgerAccount.findUnique({
            where: { id: accountId },
            select: { kind: true },
        });
        if (!account) {
            throw new common_1.NotFoundException(`Ledger account not found: ${accountId}`);
        }
        const entries = await client.ledgerEntry.findMany({
            where: { accountId },
            select: { direction: true, amountMinor: true },
        });
        const isNormalDebit = account.kind === client_1.LedgerAccountKind.ASSET || account.kind === client_1.LedgerAccountKind.EXPENSE;
        return entries.reduce((sum, e) => {
            const isDebit = e.direction === client_1.LedgerEntryDirection.DEBIT;
            if (isNormalDebit) {
                return sum + (isDebit ? e.amountMinor : -e.amountMinor);
            }
            else {
                return sum + (isDebit ? -e.amountMinor : e.amountMinor);
            }
        }, 0);
    }
    async sumAllBalances(tx) {
        const client = tx || this.prisma;
        const accounts = await client.ledgerAccount.findMany({
            select: { id: true, kind: true },
        });
        let total = 0;
        for (const acc of accounts) {
            const bal = await this.balanceOf(acc.id, client);
            if (acc.kind === client_1.LedgerAccountKind.ASSET || acc.kind === client_1.LedgerAccountKind.EXPENSE) {
                total += bal;
            }
            else {
                total -= bal;
            }
        }
        return total;
    }
    async totalUserLiability(currency = exports.DEFAULT_CURRENCY, tx) {
        const client = tx || this.prisma;
        const userAccounts = await client.ledgerAccount.findMany({
            where: {
                ownerType: client_1.LedgerOwnerType.USER,
                currency,
                kind: client_1.LedgerAccountKind.LIABILITY,
            },
            select: { id: true },
        });
        let sum = 0;
        for (const acc of userAccounts) {
            sum += await this.balanceOf(acc.id, client);
        }
        return sum;
    }
    async post(params) {
        const currency = params.currency || exports.DEFAULT_CURRENCY;
        return await this.prisma.$transaction(async (tx) => {
            const existing = await tx.ledgerTransaction.findUnique({
                where: { idempotencyKey: params.idempotencyKey },
                include: { entries: true },
            });
            if (existing) {
                return existing;
            }
            if (!params.entries || params.entries.length < 2) {
                throw new common_1.BadRequestException('Transaction must contain at least two entries.');
            }
            for (const e of params.entries) {
                if (!Number.isInteger(e.amountMinor) || e.amountMinor <= 0) {
                    throw new common_1.BadRequestException(`Every entry amount must be a positive integer minor unit, got ${e.amountMinor}.`);
                }
            }
            let sumDebits = 0;
            let sumCredits = 0;
            for (const e of params.entries) {
                if (e.direction === 'DEBIT') {
                    sumDebits += e.amountMinor;
                }
                else if (e.direction === 'CREDIT') {
                    sumCredits += e.amountMinor;
                }
                else {
                    throw new common_1.BadRequestException(`Invalid entry direction: ${e.direction}`);
                }
            }
            if (sumDebits !== sumCredits) {
                throw new common_1.BadRequestException(`Unbalanced transaction: sum of debits (${sumDebits}) must equal sum of credits (${sumCredits}).`);
            }
            const accountIds = Array.from(new Set(params.entries.map((e) => e.accountId)));
            const accounts = await tx.ledgerAccount.findMany({
                where: { id: { in: accountIds } },
            });
            if (accounts.length !== accountIds.length) {
                throw new common_1.BadRequestException('One or more accountIds not found in ledger.');
            }
            for (const acc of accounts) {
                if (acc.currency !== currency) {
                    throw new common_1.BadRequestException(`All accounts in transaction must share currency ${currency}, but account ${acc.id} is ${acc.currency}.`);
                }
            }
            const createdTx = await tx.ledgerTransaction.create({
                data: {
                    idempotencyKey: params.idempotencyKey,
                    currency,
                    refType: params.refType,
                    refId: params.refId,
                    entries: {
                        create: params.entries.map((e) => ({
                            accountId: e.accountId,
                            direction: e.direction === 'DEBIT' ? client_1.LedgerEntryDirection.DEBIT : client_1.LedgerEntryDirection.CREDIT,
                            amountMinor: e.amountMinor,
                        })),
                    },
                },
                include: { entries: true },
            });
            if (params.cacheUpdater) {
                await params.cacheUpdater(tx);
            }
            return createdTx;
        }, exports.TRANSACTION_OPTIONS);
    }
    async postTransfer(fromAccountId, toAccountId, amountMinor, ref) {
        const idempotencyKey = ref?.idempotencyKey ||
            `transfer:${fromAccountId}:${toAccountId}:${Date.now()}:${Math.random().toString(36).substring(2, 9)}`;
        return this.post({
            idempotencyKey,
            currency: ref?.currency || exports.DEFAULT_CURRENCY,
            refType: ref?.refType || 'TRANSFER',
            refId: ref?.refId,
            entries: [
                { accountId: fromAccountId, direction: 'DEBIT', amountMinor },
                { accountId: toAccountId, direction: 'CREDIT', amountMinor },
            ],
            cacheUpdater: ref?.cacheUpdater,
        });
    }
    async postExecutionFill(params) {
        const currency = params.currency || exports.DEFAULT_CURRENCY;
        const idempotencyKey = `fill:${params.proposalId}`;
        return await this.prisma.$transaction(async (tx) => {
            const existing = await tx.ledgerTransaction.findUnique({
                where: { idempotencyKey },
                include: { entries: true },
            });
            if (existing) {
                return existing;
            }
            const userCash = await this.getOrCreateUserCashAccount(params.userId, currency, tx);
            const agentCash = await this.getOrCreateAgentCashAccount(params.agentId, currency, tx);
            const { fee } = await this.ensurePlatformAccounts(currency);
            const userBal = await this.balanceOf(userCash.id, tx);
            if (userBal < params.filledNotionalMinor) {
                throw new common_1.BadRequestException(`Insufficient ledger balance: available ${userBal} cents, required ${params.filledNotionalMinor} cents.`);
            }
            const entries = [
                {
                    accountId: userCash.id,
                    direction: client_1.LedgerEntryDirection.DEBIT,
                    amountMinor: params.filledNotionalMinor,
                },
                {
                    accountId: agentCash.id,
                    direction: client_1.LedgerEntryDirection.CREDIT,
                    amountMinor: params.filledNotionalMinor,
                },
            ];
            if (params.feeMinor > 0) {
                entries.push({
                    accountId: agentCash.id,
                    direction: client_1.LedgerEntryDirection.DEBIT,
                    amountMinor: params.feeMinor,
                }, {
                    accountId: fee.id,
                    direction: client_1.LedgerEntryDirection.CREDIT,
                    amountMinor: params.feeMinor,
                });
            }
            const createdTx = await tx.ledgerTransaction.create({
                data: {
                    idempotencyKey,
                    currency,
                    refType: 'TRADE_FILL',
                    refId: params.proposalId,
                    entries: {
                        create: entries,
                    },
                },
                include: { entries: true },
            });
            await tx.user.update({
                where: { id: params.userId },
                data: {
                    testBalanceMinor: { decrement: params.filledNotionalMinor },
                },
            });
            return createdTx;
        }, exports.TRANSACTION_OPTIONS);
    }
    async postPositionClose(params) {
        const currency = params.currency || exports.DEFAULT_CURRENCY;
        const idempotencyKey = `close:${params.positionId}:${params.proceedsMinor}:${params.feeMinor}`;
        const netProceedsMinor = params.proceedsMinor - params.feeMinor;
        const realizedPnLMinor = netProceedsMinor - params.costBasisMinor;
        const txResult = await this.prisma.$transaction(async (tx) => {
            const existing = await tx.ledgerTransaction.findUnique({
                where: { idempotencyKey },
                include: { entries: true },
            });
            if (existing) {
                return existing;
            }
            const userCash = await this.getOrCreateUserCashAccount(params.userId, currency, tx);
            const agentCash = await this.getOrCreateAgentCashAccount(params.agentId, currency, tx);
            const { fee, pnl } = await this.ensurePlatformAccounts(currency);
            const entries = [];
            if (params.costBasisMinor > 0) {
                entries.push({
                    accountId: agentCash.id,
                    direction: client_1.LedgerEntryDirection.DEBIT,
                    amountMinor: params.costBasisMinor,
                });
            }
            if (netProceedsMinor > 0) {
                entries.push({
                    accountId: userCash.id,
                    direction: client_1.LedgerEntryDirection.CREDIT,
                    amountMinor: netProceedsMinor,
                });
            }
            if (params.feeMinor > 0) {
                entries.push({
                    accountId: fee.id,
                    direction: client_1.LedgerEntryDirection.CREDIT,
                    amountMinor: params.feeMinor,
                });
            }
            const delta = params.proceedsMinor - params.costBasisMinor;
            if (delta > 0) {
                entries.push({
                    accountId: pnl.id,
                    direction: client_1.LedgerEntryDirection.DEBIT,
                    amountMinor: delta,
                });
            }
            else if (delta < 0) {
                entries.push({
                    accountId: pnl.id,
                    direction: client_1.LedgerEntryDirection.CREDIT,
                    amountMinor: Math.abs(delta),
                });
            }
            const createdTx = await tx.ledgerTransaction.create({
                data: {
                    idempotencyKey,
                    currency,
                    refType: 'POSITION_CLOSE',
                    refId: params.positionId,
                    entries: {
                        create: entries,
                    },
                },
                include: { entries: true },
            });
            if (netProceedsMinor > 0) {
                await tx.user.update({
                    where: { id: params.userId },
                    data: {
                        testBalanceMinor: { increment: netProceedsMinor },
                    },
                });
            }
            return createdTx;
        }, exports.TRANSACTION_OPTIONS);
        return {
            transaction: txResult,
            realizedPnLMinor,
            netProceedsMinor,
        };
    }
    async deposit(userId, amountMinor, idempotencyKey, refId) {
        if (amountMinor <= 0 || !Number.isInteger(amountMinor)) {
            throw new common_1.BadRequestException('Deposit amount must be a positive integer in minor units.');
        }
        if (amountMinor > exports.MAX_SINGLE_DEPOSIT_MINOR) {
            throw new common_1.BadRequestException('Deposit amount exceeds maximum limit of $100,000.');
        }
        const { treasury } = await this.ensurePlatformAccounts(exports.DEFAULT_CURRENCY);
        const userAccount = await this.getOrCreateUserCashAccount(userId, exports.DEFAULT_CURRENCY);
        const txKey = idempotencyKey || `deposit:${userId}:${Date.now()}:${Math.random().toString(36).substring(2, 9)}`;
        const ledgerTx = await this.postTransfer(treasury.id, userAccount.id, amountMinor, {
            idempotencyKey: txKey,
            refType: 'DEPOSIT',
            refId,
            cacheUpdater: async (tx) => {
                await tx.user.update({
                    where: { id: userId },
                    data: {
                        testBalanceMinor: { increment: amountMinor },
                    },
                });
            },
        });
        const newBalanceMinor = await this.balanceOf(userAccount.id);
        return { transaction: ledgerTx, newBalanceMinor };
    }
    async withdraw(userId, amountMinor, idempotencyKey, refId) {
        if (amountMinor <= 0 || !Number.isInteger(amountMinor)) {
            throw new common_1.BadRequestException('Withdrawal amount must be a positive integer in minor units.');
        }
        const { treasury } = await this.ensurePlatformAccounts(exports.DEFAULT_CURRENCY);
        const userAccount = await this.getOrCreateUserCashAccount(userId, exports.DEFAULT_CURRENCY);
        const txKey = idempotencyKey || `withdraw:${userId}:${Date.now()}:${Math.random().toString(36).substring(2, 9)}`;
        const ledgerTx = await this.prisma.$transaction(async (tx) => {
            const existing = await tx.ledgerTransaction.findUnique({
                where: { idempotencyKey: txKey },
                include: { entries: true },
            });
            if (existing) {
                return existing;
            }
            const currentBalanceMinor = await this.balanceOf(userAccount.id, tx);
            if (currentBalanceMinor < amountMinor) {
                throw new common_1.BadRequestException(`Insufficient ledger balance: available ${currentBalanceMinor} cents, requested ${amountMinor} cents.`);
            }
            const createdTx = await tx.ledgerTransaction.create({
                data: {
                    idempotencyKey: txKey,
                    currency: exports.DEFAULT_CURRENCY,
                    refType: 'WITHDRAW',
                    refId,
                    entries: {
                        create: [
                            {
                                accountId: userAccount.id,
                                direction: client_1.LedgerEntryDirection.DEBIT,
                                amountMinor,
                            },
                            {
                                accountId: treasury.id,
                                direction: client_1.LedgerEntryDirection.CREDIT,
                                amountMinor,
                            },
                        ],
                    },
                },
                include: { entries: true },
            });
            await tx.user.update({
                where: { id: userId },
                data: {
                    testBalanceMinor: { decrement: amountMinor },
                },
            });
            return createdTx;
        }, exports.TRANSACTION_OPTIONS);
        const newBalanceMinor = await this.balanceOf(userAccount.id);
        return { transaction: ledgerTx, newBalanceMinor };
    }
    async adminAdjustBalance(userId, deltaMinor, reason, idempotencyKey) {
        if (!reason || !reason.trim()) {
            throw new common_1.BadRequestException('A reason string is strictly required for admin balance adjustments.');
        }
        if (deltaMinor === 0) {
            const userAccount = await this.getOrCreateUserCashAccount(userId, exports.DEFAULT_CURRENCY);
            const currentBalanceMinor = await this.balanceOf(userAccount.id);
            const dummyTx = {
                id: 'no-op',
                idempotencyKey: 'no-op',
                refType: 'ADMIN_ADJUST',
                refId: userId,
                currency: exports.DEFAULT_CURRENCY,
                createdAt: new Date(),
                entries: [],
            };
            return { transaction: dummyTx, newBalanceMinor: currentBalanceMinor };
        }
        const { treasury } = await this.ensurePlatformAccounts(exports.DEFAULT_CURRENCY);
        const userAccount = await this.getOrCreateUserCashAccount(userId, exports.DEFAULT_CURRENCY);
        const txKey = idempotencyKey ||
            `admin-adjust:${userId}:${Date.now()}:${Math.random().toString(36).substring(2, 9)}`;
        let ledgerTx;
        if (deltaMinor > 0) {
            ledgerTx = await this.postTransfer(treasury.id, userAccount.id, deltaMinor, {
                idempotencyKey: txKey,
                refType: 'ADMIN_ADJUST',
                refId: userId,
                cacheUpdater: async (tx) => {
                    await tx.user.update({
                        where: { id: userId },
                        data: { testBalanceMinor: { increment: deltaMinor } },
                    });
                },
            });
        }
        else {
            const absDelta = Math.abs(deltaMinor);
            ledgerTx = await this.prisma.$transaction(async (tx) => {
                const existing = await tx.ledgerTransaction.findUnique({
                    where: { idempotencyKey: txKey },
                    include: { entries: true },
                });
                if (existing)
                    return existing;
                const currentBalanceMinor = await this.balanceOf(userAccount.id, tx);
                if (currentBalanceMinor < absDelta) {
                    throw new common_1.BadRequestException(`Insufficient ledger balance for downward adjustment: available ${currentBalanceMinor} cents, decrement ${absDelta} cents.`);
                }
                const createdTx = await tx.ledgerTransaction.create({
                    data: {
                        idempotencyKey: txKey,
                        currency: exports.DEFAULT_CURRENCY,
                        refType: 'ADMIN_ADJUST',
                        refId: userId,
                        entries: {
                            create: [
                                {
                                    accountId: userAccount.id,
                                    direction: client_1.LedgerEntryDirection.DEBIT,
                                    amountMinor: absDelta,
                                },
                                {
                                    accountId: treasury.id,
                                    direction: client_1.LedgerEntryDirection.CREDIT,
                                    amountMinor: absDelta,
                                },
                            ],
                        },
                    },
                    include: { entries: true },
                });
                await tx.user.update({
                    where: { id: userId },
                    data: { testBalanceMinor: { decrement: absDelta } },
                });
                return createdTx;
            }, exports.TRANSACTION_OPTIONS);
        }
        const newBalanceMinor = await this.balanceOf(userAccount.id);
        return { transaction: ledgerTx, newBalanceMinor };
    }
    async reconcile() {
        const users = await this.prisma.user.findMany({
            select: { id: true, testBalanceMinor: true },
        });
        const mismatches = [];
        for (const u of users) {
            const userAccount = await this.getOrCreateUserCashAccount(u.id, exports.DEFAULT_CURRENCY);
            const ledgerBalanceMinor = await this.balanceOf(userAccount.id);
            const deltaMinor = ledgerBalanceMinor - u.testBalanceMinor;
            if (deltaMinor !== 0) {
                mismatches.push({
                    userId: u.id,
                    accountId: userAccount.id,
                    cachedBalanceMinor: u.testBalanceMinor,
                    ledgerBalanceMinor,
                    deltaMinor,
                });
            }
        }
        const agents = await this.prisma.agent.findMany({ select: { id: true } });
        const positionMismatches = [];
        for (const agent of agents) {
            const openPositions = await this.prisma.position.findMany({
                where: { agentId: agent.id, status: 'OPEN' },
                select: { costMinor: true },
            });
            const totalCostMinor = openPositions.reduce((s, p) => s + (p.costMinor ?? 0), 0);
            const agentAccount = await this.prisma.ledgerAccount.findUnique({
                where: {
                    ownerType_ownerId_currency: {
                        ownerType: client_1.LedgerOwnerType.AGENT,
                        ownerId: agent.id,
                        currency: exports.DEFAULT_CURRENCY,
                    },
                },
            });
            if (agentAccount) {
                const agentBalance = await this.balanceOf(agentAccount.id);
                const delta = agentBalance - totalCostMinor;
                if (delta !== 0) {
                    positionMismatches.push({
                        agentId: agent.id,
                        totalOpenPositionsCostMinor: totalCostMinor,
                        agentCashLedgerBalanceMinor: agentBalance,
                        deltaMinor: delta,
                    });
                }
            }
        }
        return {
            totalUsersChecked: users.length,
            mismatchCount: mismatches.length,
            mismatches,
            positionMismatches,
        };
    }
    async postCorrection(userId, deltaMinor, reason) {
        if (!reason || !reason.trim()) {
            throw new common_1.BadRequestException('A reason is required to post a ledger correction.');
        }
        const { treasury } = await this.ensurePlatformAccounts(exports.DEFAULT_CURRENCY);
        const userAccount = await this.getOrCreateUserCashAccount(userId, exports.DEFAULT_CURRENCY);
        const idempotencyKey = `correction:${userId}:${Date.now()}:${Math.random().toString(36).substring(2, 9)}`;
        if (deltaMinor > 0) {
            return this.postTransfer(treasury.id, userAccount.id, deltaMinor, {
                idempotencyKey,
                refType: 'CORRECTION',
                refId: userId,
            });
        }
        else {
            const absDelta = Math.abs(deltaMinor);
            return this.postTransfer(userAccount.id, treasury.id, absDelta, {
                idempotencyKey,
                refType: 'CORRECTION',
                refId: userId,
            });
        }
    }
};
exports.LedgerService = LedgerService;
exports.LedgerService = LedgerService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], LedgerService);
//# sourceMappingURL=ledger.service.js.map
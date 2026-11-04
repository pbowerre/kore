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
exports.AuthService = void 0;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
const crypto_1 = require("crypto");
const money_1 = require("../common/money");
const ledger_service_1 = require("../ledger/ledger.service");
const ADMIN_TOKEN = process.env.ADMIN_SECRET || 'koreai-admin-secret-2026';
let AuthService = class AuthService {
    constructor(prisma, ledgerService) {
        this.prisma = prisma;
        this.ledger = ledgerService || new ledger_service_1.LedgerService(this.prisma);
    }
    async signup(name, email, password, _requestedPlan = 'FREE') {
        const cleanEmail = email.toLowerCase().trim();
        const existing = await this.prisma.user.findUnique({ where: { email: cleanEmail } });
        if (existing) {
            throw new common_1.ConflictException('An account with this email already exists.');
        }
        const user = await this.prisma.user.create({
            data: {
                name: name.trim(),
                email: cleanEmail,
                password: password || '',
                plan: 'FREE',
                mode: 'TEST',
                testBalanceMinor: 1000000,
                liveBalanceMinor: 0,
                tradesToday: 0,
                creatorEarningsMinor: 0,
            },
        });
        const walletAddress = '0x' + (0, crypto_1.randomBytes)(20).toString('hex');
        const wallet = await this.prisma.wallet.create({
            data: {
                userId: user.id,
                address: walletAddress,
                balanceMinor: 0,
            },
        });
        try {
            const waitlistExisting = await this.prisma.waitlistEntry.findUnique({ where: { email: cleanEmail } });
            if (!waitlistExisting) {
                await this.prisma.waitlistEntry.create({
                    data: {
                        name: user.name,
                        email: user.email,
                        referralCode: (0, crypto_1.randomBytes)(3).toString('hex').toUpperCase(),
                        referredBy: `REGISTRATION`,
                    },
                });
            }
        }
        catch { }
        return {
            success: true,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                plan: user.plan,
                mode: user.mode,
                testBalance: user.testBalanceMinor,
                liveBalance: user.liveBalanceMinor,
                testBalanceMinor: user.testBalanceMinor,
                liveBalanceMinor: user.liveBalanceMinor,
                tradesToday: user.tradesToday,
                creatorEarnings: user.creatorEarningsMinor,
                creatorEarningsMinor: user.creatorEarningsMinor,
                createdAt: user.createdAt,
                walletAddress: wallet.address,
            },
        };
    }
    async login(email, password) {
        const cleanEmail = email.toLowerCase().trim();
        let user = await this.prisma.user.findUnique({
            where: { email: cleanEmail },
            include: { wallets: true },
        });
        if (!user) {
            const walletAddress = '0x' + (0, crypto_1.randomBytes)(20).toString('hex');
            user = await this.prisma.user.create({
                data: {
                    name: cleanEmail.split('@')[0].replace(/[._-]/g, ' ') || 'Trader',
                    email: cleanEmail,
                    password: password || '',
                    plan: 'FREE',
                    mode: 'TEST',
                    testBalanceMinor: 1000000,
                    liveBalanceMinor: 0,
                    tradesToday: 0,
                    creatorEarningsMinor: 0,
                    wallets: {
                        create: {
                            address: walletAddress,
                            balanceMinor: 0,
                        },
                    },
                },
                include: { wallets: true },
            });
        }
        else if (user.password && password && user.password !== password) {
            throw new common_1.UnauthorizedException('Invalid email or password.');
        }
        let walletAddress = user.wallets?.[0]?.address;
        if (!walletAddress) {
            walletAddress = '0x' + (0, crypto_1.randomBytes)(20).toString('hex');
            await this.prisma.wallet.create({
                data: {
                    userId: user.id,
                    address: walletAddress,
                    balanceMinor: 0,
                },
            });
        }
        return {
            success: true,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                plan: user.plan,
                mode: user.mode,
                testBalance: user.testBalanceMinor,
                liveBalance: user.liveBalanceMinor,
                testBalanceMinor: user.testBalanceMinor,
                liveBalanceMinor: user.liveBalanceMinor,
                tradesToday: user.tradesToday,
                creatorEarnings: user.creatorEarningsMinor,
                creatorEarningsMinor: user.creatorEarningsMinor,
                createdAt: user.createdAt,
                walletAddress,
            },
        };
    }
    async upgradePlan(userId, plan, txHash) {
        const targetPlan = plan?.toUpperCase();
        const allowed = ['FREE', 'PREMIUM', 'PREMIUM_PLUS'];
        if (!allowed.includes(targetPlan)) {
            throw new common_1.BadRequestException(`Invalid plan: ${plan}. Allowed: ${allowed.join(', ')}`);
        }
        const user = await this.prisma.user.findUnique({ where: { id: userId } });
        if (!user) {
            throw new common_1.NotFoundException('User not found');
        }
        const updated = await this.prisma.user.update({
            where: { id: userId },
            data: { plan: targetPlan },
        });
        return {
            success: true,
            message: `Account plan upgraded to ${targetPlan}!`,
            plan: updated.plan,
            txHash: txHash || `0x${(0, crypto_1.randomBytes)(20).toString('hex')}`,
        };
    }
    async updateMode(userId, mode) {
        const user = await this.prisma.user.update({
            where: { id: userId },
            data: { mode },
        });
        return { success: true, mode: user.mode };
    }
    async deposit(userId, amount, mode, txHash) {
        if (amount <= 0) {
            throw new common_1.BadRequestException('Deposit amount must be greater than 0.');
        }
        if (amount > 100000) {
            throw new common_1.BadRequestException('Deposit amount exceeds maximum limit of $100,000.');
        }
        const user = await this.prisma.user.findUnique({ where: { id: userId } });
        if (!user) {
            throw new common_1.NotFoundException('User not found');
        }
        const amountMinor = (0, money_1.toMinor)(amount);
        if (mode === 'LIVE') {
            const updated = await this.prisma.user.update({
                where: { id: userId },
                data: { liveBalanceMinor: { increment: amountMinor } },
            });
            return {
                success: true,
                mode,
                amount: amountMinor,
                amountMinor,
                txHash: txHash || `0x${(0, crypto_1.randomBytes)(20).toString('hex')}`,
                testBalance: updated.testBalanceMinor,
                liveBalance: updated.liveBalanceMinor,
                walletBalance: updated.liveBalanceMinor,
                testBalanceMinor: updated.testBalanceMinor,
                liveBalanceMinor: updated.liveBalanceMinor,
            };
        }
        const { newBalanceMinor } = await this.ledger.deposit(userId, amountMinor, undefined, txHash);
        const reloaded = await this.prisma.user.findUnique({ where: { id: userId } });
        return {
            success: true,
            mode,
            amount: amountMinor,
            amountMinor,
            txHash: txHash || `0x${(0, crypto_1.randomBytes)(20).toString('hex')}`,
            testBalance: reloaded?.testBalanceMinor ?? newBalanceMinor,
            liveBalance: reloaded?.liveBalanceMinor || 0,
            walletBalance: reloaded?.testBalanceMinor ?? newBalanceMinor,
            testBalanceMinor: reloaded?.testBalanceMinor ?? newBalanceMinor,
            liveBalanceMinor: reloaded?.liveBalanceMinor || 0,
        };
    }
    async withdraw(userId, amount, mode = 'TEST') {
        if (amount <= 0) {
            throw new common_1.BadRequestException('Withdrawal amount must be greater than 0.');
        }
        const user = await this.prisma.user.findUnique({ where: { id: userId } });
        if (!user) {
            throw new common_1.NotFoundException('User not found');
        }
        const amountMinor = (0, money_1.toMinor)(amount);
        if (mode === 'LIVE') {
            if (user.liveBalanceMinor < amountMinor) {
                throw new common_1.BadRequestException('Insufficient live wallet balance.');
            }
            const updated = await this.prisma.user.update({
                where: { id: userId },
                data: { liveBalanceMinor: { decrement: amountMinor } },
            });
            return {
                success: true,
                mode,
                amount: amountMinor,
                amountMinor,
                testBalance: updated.testBalanceMinor,
                liveBalance: updated.liveBalanceMinor,
                walletBalance: updated.liveBalanceMinor,
                testBalanceMinor: updated.testBalanceMinor,
                liveBalanceMinor: updated.liveBalanceMinor,
            };
        }
        const { newBalanceMinor } = await this.ledger.withdraw(userId, amountMinor);
        const reloaded = await this.prisma.user.findUnique({ where: { id: userId } });
        return {
            success: true,
            mode,
            amount: amountMinor,
            amountMinor,
            testBalance: newBalanceMinor,
            liveBalance: reloaded?.liveBalanceMinor || 0,
            walletBalance: newBalanceMinor,
            testBalanceMinor: newBalanceMinor,
            liveBalanceMinor: reloaded?.liveBalanceMinor || 0,
        };
    }
    async getAllUsers(secret) {
        if (secret !== ADMIN_TOKEN) {
            throw new common_1.UnauthorizedException('Invalid admin token.');
        }
        const users = await this.prisma.user.findMany({
            orderBy: { createdAt: 'desc' },
            include: {
                agents: true,
                wallets: true,
            },
        });
        return {
            total: users.length,
            users,
        };
    }
    async getUserDetails(userId, secret) {
        if (secret !== ADMIN_TOKEN) {
            throw new common_1.UnauthorizedException('Invalid admin token.');
        }
        const user = await this.prisma.user.findUnique({
            where: { id: userId },
            include: {
                agents: {
                    include: {
                        strategy: true,
                        riskConfig: true,
                        positions: true,
                        trades: true,
                    },
                },
                wallets: true,
            },
        });
        if (!user)
            throw new common_1.NotFoundException('User not found.');
        return user;
    }
    async updateUser(userId, data, secret) {
        if (secret !== ADMIN_TOKEN) {
            throw new common_1.UnauthorizedException('Invalid admin token.');
        }
        const user = await this.prisma.user.findUnique({ where: { id: userId } });
        if (!user)
            throw new common_1.NotFoundException('User not found.');
        const targetTestBalanceMinor = typeof data.testBalanceMinor === 'number'
            ? data.testBalanceMinor
            : typeof data.testBalance === 'number'
                ? (0, money_1.toMinor)(data.testBalance)
                : undefined;
        if (targetTestBalanceMinor !== undefined) {
            if (!data.reason || !data.reason.trim()) {
                throw new common_1.BadRequestException('A reason string is strictly required for admin balance adjustments.');
            }
            const deltaMinor = targetTestBalanceMinor - user.testBalanceMinor;
            await this.ledger.adminAdjustBalance(userId, deltaMinor, data.reason);
        }
        const otherUpdates = {};
        if (data.plan)
            otherUpdates.plan = data.plan;
        if (data.mode)
            otherUpdates.mode = data.mode;
        if (typeof data.liveBalanceMinor === 'number') {
            otherUpdates.liveBalanceMinor = data.liveBalanceMinor;
        }
        else if (typeof data.liveBalance === 'number') {
            otherUpdates.liveBalanceMinor = (0, money_1.toMinor)(data.liveBalance);
        }
        if (Object.keys(otherUpdates).length > 0) {
            await this.prisma.user.update({
                where: { id: userId },
                data: otherUpdates,
            });
        }
        const updated = await this.prisma.user.findUnique({ where: { id: userId } });
        return updated;
    }
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService,
        ledger_service_1.LedgerService])
], AuthService);
//# sourceMappingURL=auth.service.js.map
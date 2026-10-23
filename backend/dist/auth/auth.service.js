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
const ADMIN_TOKEN = process.env.ADMIN_SECRET || 'koreai-admin-secret-2026';
let AuthService = class AuthService {
    constructor(prisma) {
        this.prisma = prisma;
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
                testBalance: 10000.0,
                liveBalance: 0.0,
                tradesToday: 0,
                creatorEarnings: 0.0,
            },
        });
        const walletAddress = '0x' + (0, crypto_1.randomBytes)(20).toString('hex');
        const wallet = await this.prisma.wallet.create({
            data: {
                userId: user.id,
                address: walletAddress,
                balance: 0.0,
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
                testBalance: user.testBalance,
                liveBalance: user.liveBalance,
                tradesToday: user.tradesToday,
                creatorEarnings: user.creatorEarnings,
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
                    testBalance: 10000.0,
                    liveBalance: 0.0,
                    tradesToday: 0,
                    creatorEarnings: 0.0,
                    wallets: {
                        create: {
                            address: walletAddress,
                            balance: 0.0,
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
                    balance: 0.0,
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
                testBalance: user.testBalance,
                liveBalance: user.liveBalance,
                tradesToday: user.tradesToday,
                creatorEarnings: user.creatorEarnings,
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
        const user = await this.prisma.user.findUnique({ where: { id: userId } });
        if (!user) {
            throw new common_1.NotFoundException('User not found');
        }
        const updateData = mode === 'LIVE'
            ? { liveBalance: +(user.liveBalance + amount).toFixed(2) }
            : { testBalance: +(user.testBalance + amount).toFixed(2) };
        const updated = await this.prisma.user.update({
            where: { id: userId },
            data: updateData,
        });
        return {
            success: true,
            mode,
            amount,
            txHash: txHash || `0x${Math.random().toString(16).substring(2, 42)}`,
            testBalance: updated.testBalance,
            liveBalance: updated.liveBalance,
            walletBalance: mode === 'LIVE' ? updated.liveBalance : updated.testBalance,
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
        const updated = await this.prisma.user.update({
            where: { id: userId },
            data: {
                ...(data.plan ? { plan: data.plan } : {}),
                ...(data.mode ? { mode: data.mode } : {}),
                ...(typeof data.testBalance === 'number' ? { testBalance: data.testBalance } : {}),
                ...(typeof data.liveBalance === 'number' ? { liveBalance: data.liveBalance } : {}),
            },
        });
        return updated;
    }
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService])
], AuthService);
//# sourceMappingURL=auth.service.js.map
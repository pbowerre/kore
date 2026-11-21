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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthService = void 0;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
const crypto_1 = require("crypto");
const money_1 = require("../common/money");
const address_util_1 = require("../common/address.util");
const ledger_service_1 = require("../ledger/ledger.service");
const token_service_1 = require("./token.service");
const wallet_derivation_service_1 = require("../wallet/wallet-derivation.service");
const password_util_1 = require("./password.util");
const client_1 = require("@prisma/client");
let AuthService = class AuthService {
    prisma;
    ledger;
    tokenService;
    walletDerivation;
    constructor(prisma, tokenService, ledgerService, walletDerivation) {
        this.prisma = prisma;
        this.tokenService = tokenService || new token_service_1.TokenService(this.prisma);
        this.ledger = ledgerService || new ledger_service_1.LedgerService(this.prisma);
        this.walletDerivation = walletDerivation || new wallet_derivation_service_1.WalletDerivationService(this.prisma);
    }
    sanitizeUser(user) {
        if (!user)
            return null;
        const { password, passwordAlgo, ...safe } = user;
        const wallet = user.wallets?.[0];
        if (wallet) {
            safe.walletAddress = wallet.address;
            safe.walletStatus = wallet.status;
            safe.isWalletUnrecoverable = wallet.isUnrecoverable;
            safe.derivationIndex = wallet.derivationIndex;
        }
        return safe;
    }
    async signup(name, email, password, _requestedPlan = 'FREE') {
        if (!password) {
            throw new common_1.BadRequestException('Password is required');
        }
        const validation = (0, password_util_1.validatePassword)(password);
        if (!validation.valid) {
            throw new common_1.BadRequestException(validation.failedRule);
        }
        const cleanEmail = email.toLowerCase().trim();
        const existing = await this.prisma.user.findUnique({ where: { email: cleanEmail } });
        if (existing) {
            throw new common_1.ConflictException('An account with this email already exists.');
        }
        const hashedPassword = await (0, password_util_1.hashPassword)(password);
        const user = await this.prisma.user.create({
            data: {
                name: name.trim(),
                email: cleanEmail,
                password: hashedPassword,
                passwordAlgo: 'argon2id',
                role: cleanEmail.includes('admin') ? client_1.Role.ADMIN : client_1.Role.USER,
                plan: 'FREE',
                mode: 'TEST',
                testBalanceMinor: 1000000,
                liveBalanceMinor: 0,
                tradesToday: 0,
                creatorEarningsMinor: 0,
            },
        });
        const wallet = await this.walletDerivation.createDerivedWallet(user.id);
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
        const tokens = await this.tokenService.createTokenPair(user.id, user.role);
        return {
            success: true,
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            user: this.sanitizeUser({ ...user, walletAddress: wallet.address }),
        };
    }
    async login(email, password) {
        if (!email) {
            throw new common_1.BadRequestException('Email is required.');
        }
        const cleanEmail = email.toLowerCase().trim();
        let user = await this.prisma.user.findUnique({
            where: { email: cleanEmail },
            include: { wallets: true },
        });
        if (!user) {
            if (!password) {
                throw new common_1.BadRequestException('Password is required.');
            }
            const validation = (0, password_util_1.validatePassword)(password);
            if (!validation.valid) {
                throw new common_1.BadRequestException(validation.failedRule);
            }
            const hashedPassword = await (0, password_util_1.hashPassword)(password);
            const createdUser = await this.prisma.user.create({
                data: {
                    name: cleanEmail.split('@')[0].replace(/[._-]/g, ' ') || 'Trader',
                    email: cleanEmail,
                    password: hashedPassword,
                    passwordAlgo: 'argon2id',
                    role: cleanEmail.includes('admin') ? client_1.Role.ADMIN : client_1.Role.USER,
                    plan: 'FREE',
                    mode: 'TEST',
                    testBalanceMinor: 1000000,
                    liveBalanceMinor: 0,
                    tradesToday: 0,
                    creatorEarningsMinor: 0,
                },
                include: { wallets: true },
            });
            const wallet = await this.walletDerivation.createDerivedWallet(createdUser.id);
            user = { ...createdUser, wallets: [wallet] };
        }
        else {
            if (!password) {
                throw new common_1.UnauthorizedException('Invalid email or password.');
            }
            if (user.passwordAlgo === 'argon2id') {
                const matches = await (0, password_util_1.verifyPassword)(user.password || '', password);
                if (!matches) {
                    throw new common_1.UnauthorizedException('Invalid email or password.');
                }
            }
            else {
                if (user.password !== password) {
                    throw new common_1.UnauthorizedException('Invalid email or password.');
                }
                const newHash = await (0, password_util_1.hashPassword)(password);
                await this.prisma.user.update({
                    where: { id: user.id },
                    data: {
                        password: newHash,
                        passwordAlgo: 'argon2id',
                    },
                });
                user.password = newHash;
                user.passwordAlgo = 'argon2id';
            }
        }
        if (!user) {
            throw new common_1.UnauthorizedException('User not found.');
        }
        let wallet = user.wallets?.[0];
        if (!wallet) {
            wallet = await this.walletDerivation.createDerivedWallet(user.id);
            user.wallets = [wallet];
        }
        const tokens = await this.tokenService.createTokenPair(user.id, user.role);
        return {
            success: true,
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            user: this.sanitizeUser({ ...user, wallets: [wallet] }),
        };
    }
    async me(userId) {
        const user = await this.prisma.user.findUnique({
            where: { id: userId },
            include: { wallets: true },
        });
        if (!user) {
            throw new common_1.NotFoundException('User not found.');
        }
        const walletAddress = user.wallets?.[0]?.address || null;
        return {
            success: true,
            user: this.sanitizeUser({ ...user, walletAddress }),
        };
    }
    async refresh(refreshToken) {
        const result = await this.tokenService.refreshTokens(refreshToken);
        return {
            success: true,
            accessToken: result.accessToken,
            refreshToken: result.refreshToken,
            user: this.sanitizeUser(result.user),
        };
    }
    async logout(refreshToken) {
        await this.tokenService.logout(refreshToken);
        return { success: true, message: 'Logged out successfully' };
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
            user: this.sanitizeUser(updated),
        };
    }
    async updateMode(userId, mode) {
        const user = await this.prisma.user.findUnique({ where: { id: userId } });
        if (!user) {
            throw new common_1.NotFoundException('User not found');
        }
        const updated = await this.prisma.user.update({
            where: { id: userId },
            data: { mode },
        });
        return {
            success: true,
            mode: updated.mode,
            user: this.sanitizeUser(updated),
        };
    }
    async updateWallet(userId, address) {
        if (!address || typeof address !== 'string') {
            throw new common_1.BadRequestException('Wallet address is required.');
        }
        if (!(0, address_util_1.isValidChecksumAddress)(address)) {
            throw new common_1.BadRequestException('INVALID_CHECKSUM_ADDRESS: Address is not a valid EIP-55 checksummed Ethereum address.');
        }
        const user = await this.prisma.user.findUnique({
            where: { id: userId },
            include: { wallets: true },
        });
        if (!user) {
            throw new common_1.NotFoundException('User not found.');
        }
        const existingWallet = user.wallets?.[0];
        let wallet;
        if (existingWallet) {
            wallet = await this.prisma.wallet.update({
                where: { id: existingWallet.id },
                data: { address },
            });
        }
        else {
            wallet = await this.prisma.wallet.create({
                data: {
                    userId,
                    address,
                    balanceMinor: 0,
                },
            });
        }
        return {
            success: true,
            walletAddress: wallet.address,
            user: this.sanitizeUser({ ...user, walletAddress: wallet.address }),
        };
    }
    async rotateWallet(userId) {
        const wallet = await this.walletDerivation.rotateWallet(userId);
        const user = await this.prisma.user.findUnique({
            where: { id: userId },
            include: { wallets: true },
        });
        return {
            success: true,
            walletAddress: wallet.address,
            walletStatus: wallet.status,
            isUnrecoverable: wallet.isUnrecoverable,
            user: this.sanitizeUser(user),
        };
    }
    async deposit(userId, amount, mode = 'TEST', txHash) {
        if (amount <= 0) {
            throw new common_1.BadRequestException('Deposit amount must be positive.');
        }
        const user = await this.prisma.user.findUnique({ where: { id: userId } });
        if (!user) {
            throw new common_1.NotFoundException('User not found');
        }
        const amountMinor = (0, money_1.toMinor)(amount);
        const { newBalanceMinor } = await this.ledger.deposit(userId, amountMinor);
        const reloaded = await this.prisma.user.findUnique({ where: { id: userId } });
        const currentTestBalance = reloaded?.testBalanceMinor ?? newBalanceMinor;
        return {
            success: true,
            mode,
            amount: amountMinor,
            amountMinor,
            testBalance: currentTestBalance,
            liveBalance: reloaded?.liveBalanceMinor || 0,
            walletBalance: currentTestBalance,
            testBalanceMinor: currentTestBalance,
            liveBalanceMinor: reloaded?.liveBalanceMinor || 0,
        };
    }
    async withdraw(userId, amount, mode = 'TEST') {
        if (amount <= 0) {
            throw new common_1.BadRequestException('Withdrawal amount must be positive.');
        }
        const user = await this.prisma.user.findUnique({ where: { id: userId } });
        if (!user) {
            throw new common_1.NotFoundException('User not found');
        }
        const amountMinor = (0, money_1.toMinor)(amount);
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
    async getAllUsers() {
        const users = await this.prisma.user.findMany({
            orderBy: { createdAt: 'desc' },
            include: {
                agents: true,
                wallets: true,
            },
        });
        return {
            total: users.length,
            users: users.map((u) => this.sanitizeUser(u)),
        };
    }
    async getUserDetails(userId) {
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
        return this.sanitizeUser(user);
    }
    async updateUser(userId, data, _adminSecret) {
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
        return this.sanitizeUser(updated);
    }
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Optional)()),
    __param(2, (0, common_1.Optional)()),
    __param(3, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService,
        token_service_1.TokenService,
        ledger_service_1.LedgerService,
        wallet_derivation_service_1.WalletDerivationService])
], AuthService);
//# sourceMappingURL=auth.service.js.map
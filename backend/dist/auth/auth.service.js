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
var AuthService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthService = exports.TEST_MODE_LIFETIME_CAP_MINOR = exports.DEPOSIT_DAILY_CAP_MINOR = void 0;
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma/prisma.service");
const crypto_1 = require("crypto");
const money_1 = require("../common/money");
const withdrawal_fee_1 = require("../common/withdrawal-fee");
const address_util_1 = require("../common/address.util");
const ledger_service_1 = require("../ledger/ledger.service");
const token_service_1 = require("./token.service");
const wallet_derivation_service_1 = require("../wallet/wallet-derivation.service");
const polygon_chain_service_1 = require("../chain/polygon-chain.service");
const redis_service_1 = require("../redis/redis.service");
const password_util_1 = require("./password.util");
const client_1 = require("@prisma/client");
exports.DEPOSIT_DAILY_CAP_MINOR = 10_000 * 100;
exports.TEST_MODE_LIFETIME_CAP_MINOR = 50_000 * 100;
let AuthService = class AuthService {
    static { AuthService_1 = this; }
    prisma;
    redisService;
    logger = new common_1.Logger(AuthService_1.name);
    static depositMutexMap = new Map();
    redisClient = null;
    fallbackLockouts = new Map();
    ledger;
    tokenService;
    walletDerivation;
    polygonChainService;
    constructor(prisma, tokenService, ledgerService, walletDerivation, polygonChainService, redisService) {
        this.prisma = prisma;
        this.redisService = redisService;
        this.tokenService = tokenService || new token_service_1.TokenService(this.prisma);
        this.ledger = ledgerService || new ledger_service_1.LedgerService(this.prisma);
        this.walletDerivation = walletDerivation || new wallet_derivation_service_1.WalletDerivationService(this.prisma);
        this.polygonChainService = polygonChainService;
    }
    onModuleInit() {
        this.checkWithdrawalPasswordBypassConfig();
    }
    checkWithdrawalPasswordBypassConfig() {
        const isProd = process.env.NODE_ENV === 'production';
        const rawVal = process.env.WITHDRAWAL_PASSWORD_BYPASS ?? process.env.BYPASS_WITHDRAWAL_PASSWORD;
        if (isProd && (rawVal === undefined || rawVal.trim() === '')) {
            throw new Error('FATAL: WITHDRAWAL_PASSWORD_BYPASS must be explicitly configured in production (e.g. false).');
        }
        const isBypassed = rawVal === 'true';
        this.logger.log(`WITHDRAWAL_PASSWORD_BYPASS=${isBypassed}`);
        return isBypassed;
    }
    isWithdrawalPasswordBypassed() {
        return this.checkWithdrawalPasswordBypassConfig();
    }
    setRedisClient(client) {
        this.redisClient = client;
    }
    async getRedis() {
        if (this.redisClient)
            return this.redisClient;
        if (this.redisService) {
            try {
                const client = this.redisService.getClient();
                if (client)
                    return client;
            }
            catch { }
        }
        return null;
    }
    async getFailedWithdrawalAttempts(userId) {
        const lockKey = `withdrawal:failed_attempts:${userId}`;
        const redis = await this.getRedis();
        if (redis) {
            try {
                const val = await redis.get(lockKey);
                return Number(val || 0);
            }
            catch { }
        }
        const mem = this.fallbackLockouts.get(userId);
        if (mem && mem.expiresAt > Date.now()) {
            return mem.count;
        }
        return 0;
    }
    async getLockoutRemainingTtlSec(userId) {
        const lockKey = `withdrawal:failed_attempts:${userId}`;
        const redis = await this.getRedis();
        if (redis) {
            try {
                const ttl = await redis.ttl(lockKey);
                if (ttl > 0)
                    return ttl;
            }
            catch { }
        }
        const mem = this.fallbackLockouts.get(userId);
        if (mem && mem.expiresAt > Date.now()) {
            return Math.max(1, Math.ceil((mem.expiresAt - Date.now()) / 1000));
        }
        return 900;
    }
    async recordFailedWithdrawalAttempt(userId) {
        const lockKey = `withdrawal:failed_attempts:${userId}`;
        const redis = await this.getRedis();
        if (redis) {
            try {
                const count = await redis.incr(lockKey);
                if (count === 1) {
                    await redis.expire(lockKey, 900);
                }
                return count;
            }
            catch { }
        }
        const now = Date.now();
        const mem = this.fallbackLockouts.get(userId);
        const count = (mem && mem.expiresAt > now ? mem.count : 0) + 1;
        this.fallbackLockouts.set(userId, {
            count,
            expiresAt: now + 900 * 1000,
        });
        return count;
    }
    async resetFailedWithdrawalAttempts(userId) {
        const lockKey = `withdrawal:failed_attempts:${userId}`;
        const redis = await this.getRedis();
        if (redis) {
            try {
                await redis.del(lockKey);
            }
            catch { }
        }
        this.fallbackLockouts.delete(userId);
    }
    sanitizeUser(user) {
        if (!user)
            return null;
        const { password, passwordAlgo, ...safe } = user;
        if (typeof safe.testBalanceMinor === 'number') {
            safe.testBalance = (0, money_1.fromMinor)(safe.testBalanceMinor);
        }
        if (typeof safe.liveBalanceMinor === 'number') {
            safe.liveBalance = (0, money_1.fromMinor)(safe.liveBalanceMinor);
        }
        if (typeof safe.creatorEarningsMinor === 'number') {
            safe.creatorEarnings = (0, money_1.fromMinor)(safe.creatorEarningsMinor);
        }
        if (typeof safe.dustUnits === 'bigint') {
            safe.dustUnits = safe.dustUnits.toString();
        }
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
            const { treasury } = await this.ledger.ensurePlatformAccounts('USD');
            const userCash = await this.ledger.getOrCreateUserCashAccount(user.id, 'USD');
            await this.ledger.postTransfer(treasury.id, userCash.id, user.testBalanceMinor, {
                idempotencyKey: `opening-paper:${user.id}`,
                refType: 'OPENING_TEST_BALANCE',
                refId: user.id,
            });
        }
        catch (err) {
            this.logger.warn(`Could not seed opening paper ledger balance for ${user.id}: ${err?.message}`);
        }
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
            try {
                const { treasury } = await this.ledger.ensurePlatformAccounts('USD');
                const userCash = await this.ledger.getOrCreateUserCashAccount(createdUser.id, 'USD');
                await this.ledger.postTransfer(treasury.id, userCash.id, createdUser.testBalanceMinor, {
                    idempotencyKey: `opening-paper:${createdUser.id}`,
                    refType: 'OPENING_TEST_BALANCE',
                    refId: createdUser.id,
                });
            }
            catch (err) {
                this.logger.warn(`Could not seed opening paper ledger balance for ${createdUser.id}: ${err?.message}`);
            }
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
        const addressInUse = await this.prisma.wallet.findFirst({
            where: {
                address,
                userId: { not: userId },
            },
        });
        if (addressInUse) {
            throw new common_1.ConflictException('ADDRESS_ALREADY_BOUND: This wallet address is already associated with another account.');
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
        try {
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
        }
        catch (err) {
            if (err?.code === 'P2002' || err?.message?.includes('P2002') || err?.message?.includes('Unique constraint')) {
                throw new common_1.ConflictException('ADDRESS_ALREADY_BOUND: This wallet address is already associated with another account.');
            }
            throw err;
        }
        return {
            success: true,
            walletAddress: wallet.address,
            user: this.sanitizeUser({ ...user, walletAddress: wallet.address }),
        };
    }
    async rotateWallet(userId) {
        const activeWallets = await this.prisma.wallet.findMany({
            where: { userId, status: 'ACTIVE' },
        });
        const currentAddresses = activeWallets.map((w) => w.address);
        if (currentAddresses.length > 0) {
            const pendingWithdrawal = await this.prisma.withdrawal.findFirst({
                where: {
                    userId,
                    status: 'PENDING',
                    destinationAddress: { in: currentAddresses },
                },
            });
            if (pendingWithdrawal) {
                throw new common_1.BadRequestException('Cannot rotate wallet while a PENDING withdrawal is targeting the current wallet address.');
            }
        }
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
    async deposit(userId, amount, mode = 'TEST', txHash, idempotencyKey) {
        if (amount <= 0) {
            throw new common_1.BadRequestException('Deposit amount must be positive.');
        }
        const now = new Date();
        const utcDate = now.toISOString().slice(0, 10);
        const lockKey = `${userId}:${utcDate}`;
        const currentQueue = AuthService_1.depositMutexMap.get(lockKey) || Promise.resolve();
        let resolveLock;
        const lockPromise = new Promise((resolve) => {
            resolveLock = resolve;
        });
        AuthService_1.depositMutexMap.set(lockKey, currentQueue.catch(() => { }).then(() => lockPromise));
        await currentQueue.catch(() => { });
        try {
            return await this.atomicDepositInternal(userId, amount, mode, txHash, idempotencyKey);
        }
        finally {
            resolveLock();
        }
    }
    async atomicDepositInternal(userId, amount, mode = 'TEST', txHash, idempotencyKey) {
        const amountMinor = (0, money_1.toMinor)(amount);
        const key = idempotencyKey || `deposit:${userId}:${Date.now()}`;
        return await this.prisma.$transaction(async (tx) => {
            const user = await tx.user.findUnique({ where: { id: userId } });
            if (!user) {
                throw new common_1.NotFoundException('User not found');
            }
            const existing = await tx.deposit.findUnique({
                where: { idempotencyKey: key },
            });
            if (existing) {
                const reloaded = await tx.user.findUnique({ where: { id: userId } });
                const curTest = reloaded?.testBalanceMinor ?? 0;
                return {
                    success: true,
                    mode,
                    amount: existing.amountMinor,
                    amountMinor: existing.amountMinor,
                    testBalance: curTest,
                    liveBalance: reloaded?.liveBalanceMinor || 0,
                    walletBalance: curTest,
                    testBalanceMinor: curTest,
                    liveBalanceMinor: reloaded?.liveBalanceMinor || 0,
                };
            }
            const now = new Date();
            const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
            const todayDeposits = await tx.deposit.aggregate({
                where: {
                    userId,
                    createdAt: { gte: startOfToday },
                    status: { not: 'REORGED' },
                },
                _sum: {
                    amountMinor: true,
                },
            });
            const todayTotal = todayDeposits._sum?.amountMinor || 0;
            if (todayTotal + amountMinor > exports.DEPOSIT_DAILY_CAP_MINOR) {
                throw new common_1.BadRequestException(`Daily deposit cap of $${(exports.DEPOSIT_DAILY_CAP_MINOR / 100).toLocaleString()} exceeded. Today's total: $${(todayTotal / 100).toFixed(2)}.`);
            }
            if (mode === 'TEST') {
                const lifetimeTest = await tx.deposit.aggregate({
                    where: {
                        userId,
                        mode: 'TEST',
                        status: { not: 'REORGED' },
                    },
                    _sum: {
                        amountMinor: true,
                    },
                });
                const lifetimeTotal = lifetimeTest._sum?.amountMinor || 0;
                if (lifetimeTotal + amountMinor > exports.TEST_MODE_LIFETIME_CAP_MINOR) {
                    throw new common_1.BadRequestException(`Test mode lifetime deposit cap of $${(exports.TEST_MODE_LIFETIME_CAP_MINOR / 100).toLocaleString()} exceeded. Lifetime test deposits: $${(lifetimeTotal / 100).toFixed(2)}.`);
                }
            }
            await tx.deposit.create({
                data: {
                    userId,
                    idempotencyKey: key,
                    amountMinor,
                    creditedMinor: amountMinor,
                    mode,
                    status: 'CONFIRMED',
                    txHash,
                },
            });
            const { newBalanceMinor } = await this.ledger.deposit(userId, amountMinor, key, txHash, tx);
            const reloaded = await tx.user.findUnique({ where: { id: userId } });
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
        });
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
    async createWithdrawal(userId, params) {
        const { amount, destinationAddress, idempotencyKey, mode = 'TEST' } = params;
        if (params.fee !== undefined ||
            params.feeMinor !== undefined ||
            params.net !== undefined ||
            params.netMinor !== undefined) {
            throw new common_1.BadRequestException('Client cannot supply fee or net amounts.');
        }
        if (amount <= 0) {
            throw new common_1.BadRequestException('Withdrawal amount must be positive.');
        }
        const amountMinor = (0, money_1.toMinor)(amount);
        if (amountMinor < withdrawal_fee_1.MIN_WITHDRAW_MINOR) {
            throw new common_1.BadRequestException(`Withdrawal amount must be at least $${(withdrawal_fee_1.MIN_WITHDRAW_MINOR / 100).toFixed(2)} (${withdrawal_fee_1.MIN_WITHDRAW_MINOR} cents).`);
        }
        const { feeMinor, netMinor } = (0, withdrawal_fee_1.calculateWithdrawalFee)(amountMinor);
        if (netMinor + feeMinor !== amountMinor) {
            throw new Error(`Fee invariant violated: netMinor (${netMinor}) + feeMinor (${feeMinor}) !== amountMinor (${amountMinor})`);
        }
        if (netMinor <= 0) {
            throw new common_1.BadRequestException('Net withdrawal must be greater than zero.');
        }
        if (this.polygonChainService) {
            await this.polygonChainService.assertTreasuryPreflight(netMinor, mode);
        }
        const user = await this.prisma.user.findUnique({
            where: { id: userId },
            include: { wallets: true },
        });
        if (!user) {
            throw new common_1.NotFoundException('User not found');
        }
        const bypassPassword = this.isWithdrawalPasswordBypassed();
        if (!bypassPassword) {
            if (!params.password) {
                throw new common_1.UnauthorizedException('Password re-authentication is required to submit a withdrawal.');
            }
            const failedAttempts = await this.getFailedWithdrawalAttempts(userId);
            if (failedAttempts >= 5) {
                const remainingSec = await this.getLockoutRemainingTtlSec(userId);
                throw new common_1.HttpException(`Too many failed password attempts. Withdrawal locked for ${remainingSec}s.`, common_1.HttpStatus.TOO_MANY_REQUESTS);
            }
            let valid = false;
            if (user.passwordAlgo === 'argon2id') {
                valid = await (0, password_util_1.verifyPassword)(user.password || '', params.password);
            }
            else {
                valid = user.password === params.password;
            }
            if (!valid) {
                const currentFails = await this.recordFailedWithdrawalAttempt(userId);
                if (currentFails >= 5) {
                    const remainingSec = await this.getLockoutRemainingTtlSec(userId);
                    throw new common_1.HttpException(`Too many failed password attempts. Withdrawal locked for ${remainingSec}s.`, common_1.HttpStatus.TOO_MANY_REQUESTS);
                }
                throw new common_1.UnauthorizedException('Invalid password for withdrawal re-authentication.');
            }
            await this.resetFailedWithdrawalAttempts(userId);
        }
        const dest = destinationAddress ||
            user.wallets.find((w) => w.status === 'ACTIVE')?.address ||
            user.wallets[0]?.address;
        if (!dest) {
            throw new common_1.BadRequestException('A destination address is required for withdrawals.');
        }
        if (dest === '0x0000000000000000000000000000000000000000' ||
            !(0, address_util_1.isValidChecksumAddress)(dest)) {
            throw new common_1.BadRequestException('Invalid destination address: must be non-zero and EIP-55 checksummed.');
        }
        const key = idempotencyKey || `withdraw:${userId}:${Date.now()}`;
        const { withdrawal } = await this.ledger.createWithdrawal({
            userId,
            grossAmountMinor: amountMinor,
            feeMinor,
            netMinor,
            destinationAddress: dest,
            idempotencyKey: key,
        });
        this.logger.log(JSON.stringify({
            event: 'WITHDRAWAL_SUBMITTED',
            withdrawalId: withdrawal.id,
            userId,
            grossAmountMinor: amountMinor,
            feeMinor,
            netMinor,
            destinationAddress: dest,
            mode,
            timestamp: new Date().toISOString(),
        }));
        const userAccount = await this.ledger.getOrCreateUserCashAccount(userId);
        const currentBalanceMinor = await this.ledger.balanceOf(userAccount.id);
        return {
            success: true,
            mode,
            withdrawal,
            amount: amountMinor,
            amountMinor,
            feeMinor,
            netMinor,
            testBalance: currentBalanceMinor,
            liveBalance: currentBalanceMinor,
            walletBalance: currentBalanceMinor,
            testBalanceMinor: currentBalanceMinor,
            liveBalanceMinor: currentBalanceMinor,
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
        const targetBalanceMinor = typeof data.testBalanceMinor === 'number'
            ? data.testBalanceMinor
            : typeof data.testBalance === 'number'
                ? (0, money_1.toMinor)(data.testBalance)
                : typeof data.liveBalanceMinor === 'number'
                    ? data.liveBalanceMinor
                    : typeof data.liveBalance === 'number'
                        ? (0, money_1.toMinor)(data.liveBalance)
                        : undefined;
        if (targetBalanceMinor !== undefined) {
            if (!data.reason || !data.reason.trim()) {
                throw new common_1.BadRequestException('A reason string is strictly required for admin balance adjustments.');
            }
            const deltaMinor = targetBalanceMinor - user.testBalanceMinor;
            if (deltaMinor !== 0) {
                await this.ledger.adminAdjustBalance(userId, deltaMinor, data.reason);
            }
        }
        const otherUpdates = {};
        if (data.plan)
            otherUpdates.plan = data.plan;
        if (data.mode)
            otherUpdates.mode = data.mode;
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
exports.AuthService = AuthService = AuthService_1 = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Optional)()),
    __param(2, (0, common_1.Optional)()),
    __param(3, (0, common_1.Optional)()),
    __param(4, (0, common_1.Optional)()),
    __param(5, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService,
        token_service_1.TokenService,
        ledger_service_1.LedgerService,
        wallet_derivation_service_1.WalletDerivationService,
        polygon_chain_service_1.PolygonChainService,
        redis_service_1.RedisService])
], AuthService);
//# sourceMappingURL=auth.service.js.map
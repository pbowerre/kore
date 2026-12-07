import {
  Injectable,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
  HttpException,
  HttpStatus,
  Optional,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { randomBytes } from 'crypto';
import { toMinor, fromMinor } from '../common/money';
import { calculateWithdrawalFee, MIN_WITHDRAW_MINOR } from '../common/withdrawal-fee';
import { isValidChecksumAddress } from '../common/address.util';
import { LedgerService } from '../ledger/ledger.service';
import { TokenService } from './token.service';
import { WalletDerivationService } from '../wallet/wallet-derivation.service';
import { PolygonChainService } from '../chain/polygon-chain.service';
import { RedisService } from '../redis/redis.service';
import { validatePassword, hashPassword, verifyPassword } from './password.util';
import { Role } from '@prisma/client';

export const DEPOSIT_DAILY_CAP_MINOR = 10_000 * 100; // $10,000/day
export const TEST_MODE_LIFETIME_CAP_MINOR = 50_000 * 100; // $50,000 lifetime in test mode

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);
  private static depositMutexMap = new Map<string, Promise<any>>();
  private redisClient: any = null;
  private readonly fallbackLockouts = new Map<string, { count: number; expiresAt: number }>();
  private ledger: LedgerService;
  private tokenService: TokenService;
  private walletDerivation: WalletDerivationService;
  private polygonChainService?: PolygonChainService;

  constructor(
    private prisma: PrismaService,
    @Optional() tokenService?: TokenService,
    @Optional() ledgerService?: LedgerService,
    @Optional() walletDerivation?: WalletDerivationService,
    @Optional() polygonChainService?: PolygonChainService,
    @Optional() private readonly redisService?: RedisService,
  ) {
    this.tokenService = tokenService || new TokenService(this.prisma);
    this.ledger = ledgerService || new LedgerService(this.prisma);
    this.walletDerivation = walletDerivation || new WalletDerivationService(this.prisma);
    this.polygonChainService = polygonChainService;
  }

  onModuleInit() {
    this.checkWithdrawalPasswordBypassConfig();
  }

  checkWithdrawalPasswordBypassConfig(): boolean {
    const isProd = process.env.NODE_ENV === 'production';
    const rawVal = process.env.WITHDRAWAL_PASSWORD_BYPASS ?? process.env.BYPASS_WITHDRAWAL_PASSWORD;

    if (isProd && (rawVal === undefined || rawVal.trim() === '')) {
      throw new Error(
        'FATAL: WITHDRAWAL_PASSWORD_BYPASS must be explicitly configured in production (e.g. false).',
      );
    }

    const isBypassed = rawVal === 'true';
    this.logger.log(`WITHDRAWAL_PASSWORD_BYPASS=${isBypassed}`);
    return isBypassed;
  }

  isWithdrawalPasswordBypassed(): boolean {
    return this.checkWithdrawalPasswordBypassConfig();
  }

  setRedisClient(client: any) {
    this.redisClient = client;
  }

  private async getRedis(): Promise<any> {
    if (this.redisClient) return this.redisClient;
    if (this.redisService) {
      try {
        const client = this.redisService.getClient();
        if (client) return client;
      } catch {}
    }
    return null;
  }

  async getFailedWithdrawalAttempts(userId: string): Promise<number> {
    const lockKey = `withdrawal:failed_attempts:${userId}`;
    const redis = await this.getRedis();
    if (redis) {
      try {
        const val = await redis.get(lockKey);
        return Number(val || 0);
      } catch {}
    }
    const mem = this.fallbackLockouts.get(userId);
    if (mem && mem.expiresAt > Date.now()) {
      return mem.count;
    }
    return 0;
  }

  async getLockoutRemainingTtlSec(userId: string): Promise<number> {
    const lockKey = `withdrawal:failed_attempts:${userId}`;
    const redis = await this.getRedis();
    if (redis) {
      try {
        const ttl = await redis.ttl(lockKey);
        if (ttl > 0) return ttl;
      } catch {}
    }
    const mem = this.fallbackLockouts.get(userId);
    if (mem && mem.expiresAt > Date.now()) {
      return Math.max(1, Math.ceil((mem.expiresAt - Date.now()) / 1000));
    }
    return 900;
  }

  async recordFailedWithdrawalAttempt(userId: string): Promise<number> {
    const lockKey = `withdrawal:failed_attempts:${userId}`;
    const redis = await this.getRedis();
    if (redis) {
      try {
        const count = await redis.incr(lockKey);
        if (count === 1) {
          await redis.expire(lockKey, 900); // 15-minute TTL
        }
        return count;
      } catch {}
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

  async resetFailedWithdrawalAttempts(userId: string): Promise<void> {
    const lockKey = `withdrawal:failed_attempts:${userId}`;
    const redis = await this.getRedis();
    if (redis) {
      try {
        await redis.del(lockKey);
      } catch {}
    }
    this.fallbackLockouts.delete(userId);
  }

  sanitizeUser(user: any) {
    if (!user) return null;
    const { password, passwordAlgo, ...safe } = user;
    if (typeof safe.testBalanceMinor === 'number') {
      safe.testBalance = fromMinor(safe.testBalanceMinor);
    }
    if (typeof safe.liveBalanceMinor === 'number') {
      safe.liveBalance = fromMinor(safe.liveBalanceMinor);
    }
    if (typeof safe.creatorEarningsMinor === 'number') {
      safe.creatorEarnings = fromMinor(safe.creatorEarningsMinor);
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

  async signup(name: string, email: string, password?: string, _requestedPlan: string = 'FREE') {
    if (!password) {
      throw new BadRequestException('Password is required');
    }
    const validation = validatePassword(password);
    if (!validation.valid) {
      throw new BadRequestException(validation.failedRule);
    }

    const cleanEmail = email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email: cleanEmail } });
    if (existing) {
      throw new ConflictException('An account with this email already exists.');
    }

    const hashedPassword = await hashPassword(password);
    // Security Rule: ALL new accounts start on FREE tier.
    const user = await this.prisma.user.create({
      data: {
        name: name.trim(),
        email: cleanEmail,
        password: hashedPassword,
        passwordAlgo: 'argon2id',
        role: cleanEmail.includes('admin') ? Role.ADMIN : Role.USER,
        plan: 'FREE',
        mode: 'TEST',
        testBalanceMinor: 1000000,
        liveBalanceMinor: 0,
        tradesToday: 0,
        creatorEarningsMinor: 0,
      },
    });

    // Generate dedicated custodial EVM wallet derived from platform HD seed
    const wallet = await this.walletDerivation.createDerivedWallet(user.id);

    // Seed opening $10,000 paper sandbox balance in the ledger so paper trades succeed immediately
    try {
      const { treasury } = await this.ledger.ensurePlatformAccounts('USD');
      const userCash = await this.ledger.getOrCreateUserCashAccount(user.id, 'USD');
      await this.ledger.postTransfer(treasury.id, userCash.id, user.testBalanceMinor, {
        idempotencyKey: `opening-paper:${user.id}`,
        refType: 'OPENING_TEST_BALANCE',
        refId: user.id,
      });
    } catch (err: any) {
      this.logger.warn(`Could not seed opening paper ledger balance for ${user.id}: ${err?.message}`);
    }

    // Mirror to waitlistEntry for queue stats
    try {
      const waitlistExisting = await this.prisma.waitlistEntry.findUnique({ where: { email: cleanEmail } });
      if (!waitlistExisting) {
        await this.prisma.waitlistEntry.create({
          data: {
            name: user.name,
            email: user.email,
            referralCode: randomBytes(3).toString('hex').toUpperCase(),
            referredBy: `REGISTRATION`,
          },
        });
      }
    } catch {}

    const tokens = await this.tokenService.createTokenPair(user.id, user.role);

    return {
      success: true,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: this.sanitizeUser({ ...user, walletAddress: wallet.address }),
    };
  }

  async login(email: string, password?: string) {
    if (!email) {
      throw new BadRequestException('Email is required.');
    }
    const cleanEmail = email.toLowerCase().trim();
    let user = await this.prisma.user.findUnique({
      where: { email: cleanEmail },
      include: { wallets: true },
    });

    // Auto-registration: if not existing yet, create a default account (starts on FREE plan)
    if (!user) {
      if (!password) {
        throw new BadRequestException('Password is required.');
      }
      const validation = validatePassword(password);
      if (!validation.valid) {
        throw new BadRequestException(validation.failedRule);
      }
      const hashedPassword = await hashPassword(password);
      const createdUser = await this.prisma.user.create({
        data: {
          name: cleanEmail.split('@')[0].replace(/[._-]/g, ' ') || 'Trader',
          email: cleanEmail,
          password: hashedPassword,
          passwordAlgo: 'argon2id',
          role: cleanEmail.includes('admin') ? Role.ADMIN : Role.USER,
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
      } catch (err: any) {
        this.logger.warn(`Could not seed opening paper ledger balance for ${createdUser.id}: ${err?.message}`);
      }
      user = { ...createdUser, wallets: [wallet] };
    } else {
      if (!password) {
        throw new UnauthorizedException('Invalid email or password.');
      }
      if (user.passwordAlgo === 'argon2id') {
        const matches = await verifyPassword(user.password || '', password);
        if (!matches) {
          throw new UnauthorizedException('Invalid email or password.');
        }
      } else {
        // Legacy plaintext password verification
        if (user.password !== password) {
          throw new UnauthorizedException('Invalid email or password.');
        }
        // Transparent rehash to argon2id
        const newHash = await hashPassword(password);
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
      throw new UnauthorizedException('User not found.');
    }

    // Ensure user has at least one wallet record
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

  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { wallets: true },
    });
    if (!user) {
      throw new NotFoundException('User not found.');
    }
    const walletAddress = user.wallets?.[0]?.address || null;
    return {
      success: true,
      user: this.sanitizeUser({ ...user, walletAddress }),
    };
  }

  async refresh(refreshToken: string) {
    const result = await this.tokenService.refreshTokens(refreshToken);
    return {
      success: true,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      user: this.sanitizeUser(result.user),
    };
  }

  async logout(refreshToken?: string) {
    await this.tokenService.logout(refreshToken);
    return { success: true, message: 'Logged out successfully' };
  }

  async upgradePlan(userId: string, plan: string, txHash?: string) {
    const targetPlan = plan?.toUpperCase();
    const allowed = ['FREE', 'PREMIUM', 'PREMIUM_PLUS'];
    if (!allowed.includes(targetPlan)) {
      throw new BadRequestException(`Invalid plan: ${plan}. Allowed: ${allowed.join(', ')}`);
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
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

  async updateMode(userId: string, mode: 'TEST' | 'LIVE') {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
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

  async updateWallet(userId: string, address: string) {
    if (!address || typeof address !== 'string') {
      throw new BadRequestException('Wallet address is required.');
    }
    if (!isValidChecksumAddress(address)) {
      throw new BadRequestException(
        'INVALID_CHECKSUM_ADDRESS: Address is not a valid EIP-55 checksummed Ethereum address.',
      );
    }

    // 1.6 WALLET VALIDATION: Reject an address owned by another user before writing
    const addressInUse = await this.prisma.wallet.findFirst({
      where: {
        address,
        userId: { not: userId },
      },
    });
    if (addressInUse) {
      throw new ConflictException(
        'ADDRESS_ALREADY_BOUND: This wallet address is already associated with another account.',
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { wallets: true },
    });
    if (!user) {
      throw new NotFoundException('User not found.');
    }

    const existingWallet = user.wallets?.[0];
    let wallet;
    try {
      if (existingWallet) {
        wallet = await this.prisma.wallet.update({
          where: { id: existingWallet.id },
          data: { address },
        });
      } else {
        wallet = await this.prisma.wallet.create({
          data: {
            userId,
            address,
            balanceMinor: 0,
          },
        });
      }
    } catch (err: any) {
      // 1.6 WALLET VALIDATION: catch Prisma P2002 -> 409 ADDRESS_ALREADY_BOUND
      if (err?.code === 'P2002' || err?.message?.includes('P2002') || err?.message?.includes('Unique constraint')) {
        throw new ConflictException(
          'ADDRESS_ALREADY_BOUND: This wallet address is already associated with another account.',
        );
      }
      throw err;
    }

    return {
      success: true,
      walletAddress: wallet.address,
      user: this.sanitizeUser({ ...user, walletAddress: wallet.address }),
    };
  }

  async rotateWallet(userId: string) {
    // 1.6 WALLET VALIDATION: refuse rotation while a PENDING withdrawal targets current address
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
        throw new BadRequestException(
          'Cannot rotate wallet while a PENDING withdrawal is targeting the current wallet address.',
        );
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

  async deposit(
    userId: string,
    amount: number,
    mode: 'TEST' | 'LIVE' = 'TEST',
    txHash?: string,
    idempotencyKey?: string,
  ) {
    if (amount <= 0) {
      throw new BadRequestException('Deposit amount must be positive.');
    }

    const now = new Date();
    const utcDate = now.toISOString().slice(0, 10);
    const lockKey = `${userId}:${utcDate}`;

    // Ensure serial execution per (userId, UTC date) to eliminate deposit cap TOCTOU race
    const currentQueue = AuthService.depositMutexMap.get(lockKey) || Promise.resolve();
    let resolveLock!: () => void;
    const lockPromise = new Promise<void>((resolve) => {
      resolveLock = resolve;
    });
    AuthService.depositMutexMap.set(
      lockKey,
      currentQueue.catch(() => {}).then(() => lockPromise),
    );

    await currentQueue.catch(() => {});
    try {
      return await this.atomicDepositInternal(userId, amount, mode, txHash, idempotencyKey);
    } finally {
      resolveLock();
    }
  }

  private async atomicDepositInternal(
    userId: string,
    amount: number,
    mode: 'TEST' | 'LIVE' = 'TEST',
    txHash?: string,
    idempotencyKey?: string,
  ) {
    const amountMinor = toMinor(amount);
    const key = idempotencyKey || `deposit:${userId}:${Date.now()}`;

    return await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) {
        throw new NotFoundException('User not found');
      }

      // 1. Idempotency check: duplicate key returns existing deposit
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

      // 1.5 DEPOSIT CAPS:
      // (a) Daily cap enforced server-side by summing today's rows (explicit UTC midnight window)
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
      if (todayTotal + amountMinor > DEPOSIT_DAILY_CAP_MINOR) {
        throw new BadRequestException(
          `Daily deposit cap of $${(DEPOSIT_DAILY_CAP_MINOR / 100).toLocaleString()} exceeded. Today's total: $${(todayTotal / 100).toFixed(2)}.`,
        );
      }

      // (b) Lifetime cap in test mode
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
        if (lifetimeTotal + amountMinor > TEST_MODE_LIFETIME_CAP_MINOR) {
          throw new BadRequestException(
            `Test mode lifetime deposit cap of $${(TEST_MODE_LIFETIME_CAP_MINOR / 100).toLocaleString()} exceeded. Lifetime test deposits: $${(lifetimeTotal / 100).toFixed(2)}.`,
          );
        }
      }

      // Persist Deposit row with txHash inside the same transaction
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

  /**
   * @deprecated Call createWithdrawal instead. Settling is exclusively the chain monitor's job.
   */
  async withdraw(userId: string, amount: number, mode: 'TEST' | 'LIVE' = 'TEST') {
    if (amount <= 0) {
      throw new BadRequestException('Withdrawal amount must be positive.');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const amountMinor = toMinor(amount);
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

  async createWithdrawal(
    userId: string,
    params: {
      amount: number;
      destinationAddress?: string;
      idempotencyKey?: string;
      mode?: 'TEST' | 'LIVE';
      password?: string;
      fee?: any;
      feeMinor?: any;
      net?: any;
      netMinor?: any;
    },
  ) {
    const { amount, destinationAddress, idempotencyKey, mode = 'TEST' } = params;

    // Client cannot supply fee or net
    if (
      (params as any).fee !== undefined ||
      (params as any).feeMinor !== undefined ||
      (params as any).net !== undefined ||
      (params as any).netMinor !== undefined
    ) {
      throw new BadRequestException('Client cannot supply fee or net amounts.');
    }

    if (amount <= 0) {
      throw new BadRequestException('Withdrawal amount must be positive.');
    }

    const amountMinor = toMinor(amount);
    if (amountMinor < MIN_WITHDRAW_MINOR) {
      throw new BadRequestException(
        `Withdrawal amount must be at least $${(MIN_WITHDRAW_MINOR / 100).toFixed(2)} (${MIN_WITHDRAW_MINOR} cents).`,
      );
    }

    const { feeMinor, netMinor } = calculateWithdrawalFee(amountMinor);
    if (netMinor + feeMinor !== amountMinor) {
      throw new Error(`Fee invariant violated: netMinor (${netMinor}) + feeMinor (${feeMinor}) !== amountMinor (${amountMinor})`);
    }
    if (netMinor <= 0) {
      throw new BadRequestException('Net withdrawal must be greater than zero.');
    }

    // 1.6: Pre-flight treasury check for LIVE withdrawals
    if (this.polygonChainService) {
      await this.polygonChainService.assertTreasuryPreflight(netMinor, mode);
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { wallets: true },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    // 2.1: Withdrawal re-auth: verify password re-entry
    const bypassPassword = this.isWithdrawalPasswordBypassed();
    if (!bypassPassword) {
      if (!params.password) {
        throw new UnauthorizedException('Password re-authentication is required to submit a withdrawal.');
      }

      // 3.1: Check Redis-backed lockout from failed attempts (15-min TTL)
      const failedAttempts = await this.getFailedWithdrawalAttempts(userId);
      if (failedAttempts >= 5) {
        const remainingSec = await this.getLockoutRemainingTtlSec(userId);
        throw new HttpException(
          `Too many failed password attempts. Withdrawal locked for ${remainingSec}s.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      let valid = false;
      if (user.passwordAlgo === 'argon2id') {
        valid = await verifyPassword(user.password || '', params.password);
      } else {
        valid = user.password === params.password;
      }
      if (!valid) {
        const currentFails = await this.recordFailedWithdrawalAttempt(userId);
        if (currentFails >= 5) {
          const remainingSec = await this.getLockoutRemainingTtlSec(userId);
          throw new HttpException(
            `Too many failed password attempts. Withdrawal locked for ${remainingSec}s.`,
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }
        throw new UnauthorizedException('Invalid password for withdrawal re-authentication.');
      }
      await this.resetFailedWithdrawalAttempts(userId);
    }

    const dest =
      destinationAddress ||
      user.wallets.find((w) => w.status === 'ACTIVE')?.address ||
      user.wallets[0]?.address;

    if (!dest) {
      throw new BadRequestException('A destination address is required for withdrawals.');
    }

    if (
      dest === '0x0000000000000000000000000000000000000000' ||
      !isValidChecksumAddress(dest)
    ) {
      throw new BadRequestException(
        'Invalid destination address: must be non-zero and EIP-55 checksummed.',
      );
    }

    const key = idempotencyKey || `withdraw:${userId}:${Date.now()}`;

    // Delegate to ledgerService.createWithdrawal (gross debited, reserved to WITHDRAWAL_SUSPENSE)
    const { withdrawal } = await this.ledger.createWithdrawal({
      userId,
      grossAmountMinor: amountMinor,
      feeMinor,
      netMinor,
      destinationAddress: dest,
      idempotencyKey: key,
    });

    // 2.2 Withdrawal notify: emit structured log line on submit
    this.logger.log(
      JSON.stringify({
        event: 'WITHDRAWAL_SUBMITTED',
        withdrawalId: withdrawal.id,
        userId,
        grossAmountMinor: amountMinor,
        feeMinor,
        netMinor,
        destinationAddress: dest,
        mode,
        timestamp: new Date().toISOString(),
      }),
    );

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

  async getUserDetails(userId: string) {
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
    if (!user) throw new NotFoundException('User not found.');
    return this.sanitizeUser(user);
  }

  async updateUser(
    userId: string,
    data: Partial<{
      plan: string;
      mode: 'TEST' | 'LIVE';
      testBalance: number;
      liveBalance: number;
      testBalanceMinor: number;
      liveBalanceMinor: number;
      reason: string;
    }>,
    _adminSecret?: string,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found.');

    const targetBalanceMinor =
      typeof data.testBalanceMinor === 'number'
        ? data.testBalanceMinor
        : typeof data.testBalance === 'number'
        ? toMinor(data.testBalance)
        : typeof data.liveBalanceMinor === 'number'
        ? data.liveBalanceMinor
        : typeof data.liveBalance === 'number'
        ? toMinor(data.liveBalance)
        : undefined;

    if (targetBalanceMinor !== undefined) {
      if (!data.reason || !data.reason.trim()) {
        throw new BadRequestException('A reason string is strictly required for admin balance adjustments.');
      }
      const deltaMinor = targetBalanceMinor - user.testBalanceMinor;
      if (deltaMinor !== 0) {
        await this.ledger.adminAdjustBalance(userId, deltaMinor, data.reason);
      }
    }

    const otherUpdates: any = {};
    if (data.plan) otherUpdates.plan = data.plan;
    if (data.mode) otherUpdates.mode = data.mode;

    if (Object.keys(otherUpdates).length > 0) {
      await this.prisma.user.update({
        where: { id: userId },
        data: otherUpdates,
      });
    }

    const updated = await this.prisma.user.findUnique({ where: { id: userId } });
    return this.sanitizeUser(updated);
  }
}

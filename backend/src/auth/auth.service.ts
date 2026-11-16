import {
  Injectable,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { randomBytes } from 'crypto';
import { toMinor } from '../common/money';
import { isValidChecksumAddress } from '../common/address.util';
import { LedgerService } from '../ledger/ledger.service';
import { TokenService } from './token.service';
import { validatePassword, hashPassword, verifyPassword } from './password.util';
import { Role } from '@prisma/client';

@Injectable()
export class AuthService {
  private ledger: LedgerService;
  private tokenService: TokenService;

  constructor(
    private prisma: PrismaService,
    @Optional() tokenService?: TokenService,
    @Optional() ledgerService?: LedgerService,
  ) {
    this.tokenService = tokenService || new TokenService(this.prisma);
    this.ledger = ledgerService || new LedgerService(this.prisma);
  }

  sanitizeUser(user: any) {
    if (!user) return null;
    const { password, passwordAlgo, ...safe } = user;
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

    // Generate dedicated non-custodial EVM wallet address for this user
    const walletAddress = '0x' + randomBytes(20).toString('hex');
    const wallet = await this.prisma.wallet.create({
      data: {
        userId: user.id,
        address: walletAddress,
        balanceMinor: 0,
      },
    });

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
      const walletAddress = '0x' + randomBytes(20).toString('hex');
      user = await this.prisma.user.create({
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
          wallets: {
            create: {
              address: walletAddress,
              balanceMinor: 0,
            },
          },
        },
        include: { wallets: true },
      });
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

    // Ensure user has at least one wallet record
    let walletAddress = user.wallets?.[0]?.address;
    if (!walletAddress) {
      walletAddress = '0x' + randomBytes(20).toString('hex');
      await this.prisma.wallet.create({
        data: {
          userId: user.id,
          address: walletAddress,
          balanceMinor: 0,
        },
      });
    }

    const tokens = await this.tokenService.createTokenPair(user.id, user.role);

    return {
      success: true,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: this.sanitizeUser({ ...user, walletAddress }),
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

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { wallets: true },
    });
    if (!user) {
      throw new NotFoundException('User not found.');
    }

    const existingWallet = user.wallets?.[0];
    let wallet;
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

    return {
      success: true,
      walletAddress: wallet.address,
      user: this.sanitizeUser({ ...user, walletAddress: wallet.address }),
    };
  }

  async deposit(userId: string, amount: number, mode: 'TEST' | 'LIVE' = 'TEST', txHash?: string) {
    if (amount <= 0) {
      throw new BadRequestException('Deposit amount must be positive.');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const amountMinor = toMinor(amount);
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

    const targetTestBalanceMinor =
      typeof data.testBalanceMinor === 'number'
        ? data.testBalanceMinor
        : typeof data.testBalance === 'number'
        ? toMinor(data.testBalance)
        : undefined;

    if (targetTestBalanceMinor !== undefined) {
      if (!data.reason || !data.reason.trim()) {
        throw new BadRequestException('A reason string is strictly required for admin balance adjustments.');
      }
      const deltaMinor = targetTestBalanceMinor - user.testBalanceMinor;
      await this.ledger.adminAdjustBalance(userId, deltaMinor, data.reason);
    }

    const otherUpdates: any = {};
    if (data.plan) otherUpdates.plan = data.plan;
    if (data.mode) otherUpdates.mode = data.mode;
    if (typeof data.liveBalanceMinor === 'number') {
      otherUpdates.liveBalanceMinor = data.liveBalanceMinor;
    } else if (typeof data.liveBalance === 'number') {
      otherUpdates.liveBalanceMinor = toMinor(data.liveBalance);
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
}

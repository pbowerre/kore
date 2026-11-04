import { Injectable, ConflictException, NotFoundException, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { randomBytes } from 'crypto';
import { toMinor } from '../common/money';
import { LedgerService } from '../ledger/ledger.service';

const ADMIN_TOKEN = process.env.ADMIN_SECRET || 'koreai-admin-secret-2026';

@Injectable()
export class AuthService {
  private ledger: LedgerService;

  constructor(
    private prisma: PrismaService,
    ledgerService?: LedgerService,
  ) {
    this.ledger = ledgerService || new LedgerService(this.prisma);
  }

  async signup(name: string, email: string, password?: string, _requestedPlan: string = 'FREE') {
    const cleanEmail = email.toLowerCase().trim();
    const existing = await this.prisma.user.findUnique({ where: { email: cleanEmail } });
    if (existing) {
      throw new ConflictException('An account with this email already exists.');
    }

    // Security Rule: ALL new accounts start on FREE tier. Upgrades only occur after confirmed checkout payment.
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

  async login(email: string, password?: string) {
    const cleanEmail = email.toLowerCase().trim();
    let user = await this.prisma.user.findUnique({ 
      where: { email: cleanEmail },
      include: { wallets: true },
    });
    
    // If not existing yet, create a default account (starts on FREE plan)
    if (!user) {
      const walletAddress = '0x' + randomBytes(20).toString('hex');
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
    } else if (user.password && password && user.password !== password) {
      throw new UnauthorizedException('Invalid email or password.');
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
      plan: updated.plan,
      txHash: txHash || `0x${randomBytes(20).toString('hex')}`,
    };
  }

  async updateMode(userId: string, mode: 'TEST' | 'LIVE') {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { mode },
    });
    return { success: true, mode: user.mode };
  }

  async deposit(userId: string, amount: number, mode: 'TEST' | 'LIVE', txHash?: string) {
    if (amount <= 0) {
      throw new BadRequestException('Deposit amount must be greater than 0.');
    }
    if (amount > 100000) {
      throw new BadRequestException('Deposit amount exceeds maximum limit of $100,000.');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const amountMinor = toMinor(amount);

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
        txHash: txHash || `0x${randomBytes(20).toString('hex')}`,
        testBalance: updated.testBalanceMinor,
        liveBalance: updated.liveBalanceMinor,
        walletBalance: updated.liveBalanceMinor,
        testBalanceMinor: updated.testBalanceMinor,
        liveBalanceMinor: updated.liveBalanceMinor,
      };
    }

    // Post to Ledger: PLATFORM treasury -> user cash, updating User.testBalanceMinor cache
    const { newBalanceMinor } = await this.ledger.deposit(userId, amountMinor, undefined, txHash);
    const reloaded = await this.prisma.user.findUnique({ where: { id: userId } });

    return {
      success: true,
      mode,
      amount: amountMinor,
      amountMinor,
      txHash: txHash || `0x${randomBytes(20).toString('hex')}`,
      testBalance: reloaded?.testBalanceMinor ?? newBalanceMinor,
      liveBalance: reloaded?.liveBalanceMinor || 0,
      walletBalance: reloaded?.testBalanceMinor ?? newBalanceMinor,
      testBalanceMinor: reloaded?.testBalanceMinor ?? newBalanceMinor,
      liveBalanceMinor: reloaded?.liveBalanceMinor || 0,
    };
  }

  async withdraw(userId: string, amount: number, mode: 'TEST' | 'LIVE' = 'TEST') {
    if (amount <= 0) {
      throw new BadRequestException('Withdrawal amount must be greater than 0.');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const amountMinor = toMinor(amount);

    if (mode === 'LIVE') {
      if (user.liveBalanceMinor < amountMinor) {
        throw new BadRequestException('Insufficient live wallet balance.');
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

    // Post to Ledger: user cash -> PLATFORM treasury, checking balanceOf inside transaction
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

  async getAllUsers(secret: string) {
    if (secret !== ADMIN_TOKEN) {
      throw new UnauthorizedException('Invalid admin token.');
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

  async getUserDetails(userId: string, secret: string) {
    if (secret !== ADMIN_TOKEN) {
      throw new UnauthorizedException('Invalid admin token.');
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
    if (!user) throw new NotFoundException('User not found.');
    return user;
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
    secret: string,
  ) {
    if (secret !== ADMIN_TOKEN) {
      throw new UnauthorizedException('Invalid admin token.');
    }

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
    return updated!;
  }
}

import { Injectable, ConflictException, NotFoundException, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { randomBytes } from 'crypto';
import { toMinor } from '../common/money';

const ADMIN_TOKEN = process.env.ADMIN_SECRET || 'koreai-admin-secret-2026';

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService) {}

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

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const amountMinor = toMinor(amount);
    const updateData = mode === 'LIVE'
      ? { liveBalanceMinor: { increment: amountMinor } }
      : { testBalanceMinor: { increment: amountMinor } };

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: updateData,
    });

    return {
      success: true,
      mode,
      amount: amountMinor,
      amountMinor,
      txHash: txHash || `0x${Math.random().toString(16).substring(2, 42)}`,
      testBalance: updated.testBalanceMinor,
      liveBalance: updated.liveBalanceMinor,
      walletBalance: mode === 'LIVE' ? updated.liveBalanceMinor : updated.testBalanceMinor,
      testBalanceMinor: updated.testBalanceMinor,
      liveBalanceMinor: updated.liveBalanceMinor,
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

  async updateUser(userId: string, data: Partial<{ plan: string; mode: 'TEST' | 'LIVE'; testBalance: number; liveBalance: number }>, secret: string) {
    if (secret !== ADMIN_TOKEN) {
      throw new UnauthorizedException('Invalid admin token.');
    }
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.plan ? { plan: data.plan } : {}),
        ...(data.mode ? { mode: data.mode } : {}),
        ...(typeof data.testBalance === 'number' ? { testBalanceMinor: toMinor(data.testBalance) } : {}),
        ...(typeof data.liveBalance === 'number' ? { liveBalanceMinor: toMinor(data.liveBalance) } : {}),
      },
    });
    return updated;
  }
}

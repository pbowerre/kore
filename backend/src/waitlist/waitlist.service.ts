import { Injectable, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { randomBytes } from 'crypto';

const BASE_COUNT = 500; // Base offset + authentic signups (e.g. 500 + 34 = 534+)

@Injectable()
export class WaitlistService {
  constructor(private prisma: PrismaService) {}

  private generateReferralCode(): string {
    return randomBytes(6).toString('hex').toUpperCase();
  }

  async join(name: string, email: string, referredBy?: string) {
    const existing = await this.prisma.waitlistEntry.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('This email is already on the waitlist.');
    }

    const referralCode = this.generateReferralCode();
    const entry = await this.prisma.waitlistEntry.create({
      data: { name, email: email.toLowerCase().trim(), referralCode, referredBy },
    });

    const count = await this.prisma.waitlistEntry.count();
    const position = BASE_COUNT + count;

    return {
      id: entry.id,
      name: entry.name,
      email: entry.email,
      referralCode: entry.referralCode,
      position,
      totalCount: position,
    };
  }

  async getCount() {
    const realCount = await this.prisma.waitlistEntry.count();
    return { count: BASE_COUNT + realCount };
  }

  // Admin: return all entries
  async getAll() {
    const entries = await this.prisma.waitlistEntry.findMany({
      orderBy: { createdAt: 'desc' },
    });
    const total = BASE_COUNT + entries.length;
    return { total, entries };
  }
}

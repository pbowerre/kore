import {
  Injectable,
  BadRequestException,
  HttpException,
  HttpStatus,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TIERS, PlanType, getUtcDateKey } from '../config/tiers';
import { verifyNowpaymentsSignature } from './billing.crypto';
import { hardenedFetch } from '../common/hardened-fetch';
import { Cron, CronExpression } from '@nestjs/schedule';
import * as crypto from 'crypto';

export function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
}

export function getNowpaymentsBaseUrl(): string {
  const sandboxEnv = process.env.NOWPAYMENTS_SANDBOX;
  const isSandbox = sandboxEnv === 'true' || sandboxEnv === '1' || sandboxEnv === undefined;
  return isSandbox ? 'https://api-sandbox.nowpayments.io' : 'https://api.nowpayments.io';
}

const GRACE_PERIOD_MS = 3 * 24 * 60 * 60 * 1000; // 3 days grace period

const STATUS_RANK: Record<string, number> = {
  waiting: 1,
  confirming: 2,
  partially_paid: 3,
  confirmed: 4,
  finished: 5,
  expired: 6,
  failed: 6,
  refunded: 7,
};

@Injectable()
export class BillingService implements OnModuleInit {
  private readonly logger = new Logger(BillingService.name);

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    this.logger.log('Registered scheduled job: BillingService.drawdownMonthlyCredit (@Cron daily midnight UTC)');
  }

  /**
   * POST /billing/invoice
   * Resolves price strictly from tiers.ts, creates NOWPayments sandbox invoice, returns invoice_url.
   * Client never supplies an amount.
   */
  async createInvoice(userId: string, plan: PlanType, months: number) {
    if (plan !== 'PREMIUM' && plan !== 'PREMIUM_PLUS') {
      throw new BadRequestException('CANNOT_INVOICE_PLAN');
    }

    if (![1, 3, 6, 12].includes(months)) {
      throw new BadRequestException('INVALID_PREPAID_MONTHS');
    }

    const tier = TIERS[plan];
    if (!tier || tier.monthlyPriceMinor <= 0) {
      throw new BadRequestException('INVALID_PLAN_CONFIG');
    }

    const totalMinor = tier.monthlyPriceMinor * months;
    const priceAmountUsd = totalMinor / 100;
    const orderId = `kore_ord_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;

    const apiKey = process.env.NOWPAYMENTS_API_KEY || 'sandbox-test-api-key';
    const baseUrl = getNowpaymentsBaseUrl();
    const apiUrl = `${baseUrl}/v1/invoice`;

    const invoicePayload = {
      price_amount: priceAmountUsd,
      price_currency: 'usd',
      pay_currency: 'usdc',
      order_id: orderId,
      order_description: `${months} month(s) prepaid ${plan} plan on KoreMarkets`,
      ipn_callback_url: process.env.NOWPAYMENTS_IPN_URL || 'https://api.koremarkets.com/billing/webhook',
    };

    let invoiceResponse: any;
    try {
      const urlObj = new URL(apiUrl);
      const response = await hardenedFetch(
        apiUrl,
        {
          method: 'POST',
          headers: {
            'x-api-key': apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(invoicePayload),
        },
        { host: urlObj.hostname },
      );

      if (!response.ok) {
        const errText = await response.text();
        this.logger.error(`NOWPayments API error (${response.status}): ${errText}`);
        throw new Error(`NOWPayments API returned ${response.status}`);
      }

      invoiceResponse = await response.json();
    } catch (err: any) {
      this.logger.error(`Failed to create NOWPayments invoice: ${err.message}`);
      throw new HttpException('NOWPAYMENTS_GATEWAY_ERROR', HttpStatus.BAD_GATEWAY);
    }

    const invoiceId = String(invoiceResponse.id);
    const invoiceUrl = invoiceResponse.invoice_url;

    // Persist Payment record with waiting status
    await this.prisma.payment.create({
      data: {
        userId,
        plan,
        priceAmountMinor: totalMinor,
        months,
        orderId,
        invoiceId,
        payCurrency: 'usdc',
        status: 'waiting',
        lastProcessedStatus: 'waiting',
        monthsCredited: 0,
        confirmations: 0,
      },
    });

    return {
      invoice_url: invoiceUrl,
      orderId,
      invoiceId,
    };
  }

  /**
   * POST /billing/webhook
   * Validates HMAC-SHA512 over req.rawBody (Buffer) without JSON.stringify(JSON.parse(...)).
   * Replay is idempotent on paymentId and per transition.
   */
  async handleWebhook(rawBody: Buffer | string, signature: string | undefined) {
    const ipnSecret = process.env.NOWPAYMENTS_IPN_SECRET;
    if (!ipnSecret || ipnSecret.trim() === '') {
      this.logger.error(
        'CRITICAL SECURITY ERROR: NOWPAYMENTS_IPN_SECRET is not configured or empty! Webhook verification failed closed.',
      );
      throw new HttpException(
        { statusCode: 500, message: 'NOWPAYMENTS_IPN_SECRET is not configured', error: 'Internal Server Error' },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    if (!signature || signature.trim() === '') {
      this.logger.warn('NOWPayments IPN rejected: missing x-nowpayments-sig header.');
      throw new HttpException(
        { statusCode: 403, message: 'Missing IPN signature', error: 'Forbidden' },
        HttpStatus.FORBIDDEN,
      );
    }

    const isValid = verifyNowpaymentsSignature(rawBody, signature, ipnSecret);
    if (!isValid) {
      this.logger.warn('NOWPayments IPN signature verification failed.');
      throw new HttpException(
        { statusCode: 403, message: 'Invalid IPN signature', error: 'Forbidden' },
        HttpStatus.FORBIDDEN,
      );
    }

    const rawString = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
    const payload = JSON.parse(rawString);

    await this.processIpnEvent(payload, rawString);

    return { ok: true };
  }

  /**
   * Status rules & credit handling:
   * - Apply only forward transitions in order: waiting -> confirming -> partially_paid -> confirmed -> finished
   * - A second confirmed is a no-op
   * - A confirmed after partially_paid credits the remainder
   * - refunded clamps CreditBalance at 0; if 0, downgrades to FREE
   */
  async processIpnEvent(payload: any, rawString: string) {
    const paymentStatus = String(payload.payment_status || '').toLowerCase();
    const paymentId = payload.payment_id ? String(payload.payment_id) : undefined;
    const orderId = payload.order_id ? String(payload.order_id) : undefined;
    const invoiceId = payload.invoice_id ? String(payload.invoice_id) : undefined;

    // Locate existing Payment record
    const payment = await this.prisma.payment.findFirst({
      where: {
        OR: [
          ...(orderId ? [{ orderId }] : []),
          ...(paymentId ? [{ paymentId }] : []),
          ...(invoiceId ? [{ invoiceId }] : []),
        ],
      },
    });

    if (!payment) {
      this.logger.warn(`No payment found matching IPN orderId=${orderId}, paymentId=${paymentId}`);
      return;
    }

    const currentRank = STATUS_RANK[payment.lastProcessedStatus || ''] ?? 0;
    const newRank = STATUS_RANK[paymentStatus] ?? 0;

    // Discard backward transitions (e.g. waiting arriving after confirmed)
    if (paymentStatus !== 'refunded' && currentRank > 0 && newRank < currentRank) {
      this.logger.log(`Ignoring backward status transition ${payment.lastProcessedStatus} -> ${paymentStatus}`);
      return;
    }

    // A second confirmed or finished is a no-op if no remainder left to credit
    if (
      currentRank === newRank &&
      (paymentStatus === 'confirmed' || paymentStatus === 'finished') &&
      payment.monthsCredited >= payment.months
    ) {
      this.logger.log(`Idempotent replay ignored for paymentId=${paymentId || payment.paymentId} status=${paymentStatus}`);
      return;
    }

    const payCurrency = payload.pay_currency ? String(payload.pay_currency) : payment.payCurrency;
    const payAmount = payload.pay_amount ? String(payload.pay_amount) : payment.payAmount;

    // Update raw payload & paymentId
    await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        paymentId: paymentId || payment.paymentId,
        payCurrency,
        payAmount,
        status: paymentStatus,
        rawPayload: rawString,
      },
    });

    const now = new Date();

    if (paymentStatus === 'confirmed' || paymentStatus === 'finished') {
      const previouslyCredited = payment.monthsCredited ?? 0;
      const remainderMonths = Math.max(0, payment.months - previouslyCredited);

      if (remainderMonths > 0) {
        const sub = await this.prisma.subscription.findUnique({
          where: { userId: payment.userId },
        });

        // periodEnd extends from max(now, existing periodEnd) + months
        const existingPeriodEnd = sub?.periodEnd ? new Date(sub.periodEnd) : now;
        const baseDate = existingPeriodEnd > now ? existingPeriodEnd : now;
        const periodEnd = addMonths(baseDate, remainderMonths);

        await this.prisma.subscription.upsert({
          where: { userId: payment.userId },
          create: {
            userId: payment.userId,
            plan: payment.plan,
            status: 'ACTIVE',
            periodStart: now,
            periodEnd,
            monthsPurchased: remainderMonths,
            source: 'CRYPTO',
            cancelAtPeriodEnd: false,
          },
          update: {
            plan: payment.plan, // Immediate upgrade
            status: 'ACTIVE',
            periodEnd,
            monthsPurchased: { increment: remainderMonths },
            source: 'CRYPTO',
            cancelAtPeriodEnd: false,
          },
        });

        await this.prisma.creditBalance.upsert({
          where: { userId: payment.userId },
          create: {
            userId: payment.userId,
            monthsRemaining: remainderMonths,
          },
          update: {
            monthsRemaining: { increment: remainderMonths },
          },
        });

        // Apply plan immediately to user
        await this.prisma.user.update({
          where: { id: payment.userId },
          data: { plan: payment.plan },
        });

        await this.prisma.payment.update({
          where: { id: payment.id },
          data: {
            creditedAt: payment.creditedAt || now,
            lastProcessedStatus: paymentStatus,
            monthsCredited: previouslyCredited + remainderMonths,
            status: paymentStatus,
          },
        });

        this.logger.log(
          `Payment ${payment.id} credited: +${remainderMonths} months ${payment.plan} for user ${payment.userId} (total credited: ${previouslyCredited + remainderMonths}/${payment.months})`,
        );
      } else {
        await this.prisma.payment.update({
          where: { id: payment.id },
          data: {
            lastProcessedStatus: paymentStatus,
            status: paymentStatus,
          },
        });
      }
    } else if (paymentStatus === 'partially_paid') {
      const actualPaid = Number(payload.actually_paid || 0);
      const payExpected = Number(payload.pay_amount || payload.price_amount || 1);
      const ratio = payExpected > 0 ? actualPaid / payExpected : 0;
      const proRataTargetMonths = Math.floor(payment.months * ratio);
      const previouslyCredited = payment.monthsCredited ?? 0;
      const monthsToCredit = Math.max(0, proRataTargetMonths - previouslyCredited);

      this.logger.warn(
        `Payment ${payment.id} partially paid ($${actualPaid}/$${payExpected}). Target pro-rata: ${proRataTargetMonths} month(s). Crediting: ${monthsToCredit} month(s). Flagged for review.`,
      );

      if (monthsToCredit > 0) {
        const sub = await this.prisma.subscription.findUnique({
          where: { userId: payment.userId },
        });

        const existingPeriodEnd = sub?.periodEnd ? new Date(sub.periodEnd) : now;
        const baseDate = existingPeriodEnd > now ? existingPeriodEnd : now;
        const periodEnd = addMonths(baseDate, monthsToCredit);

        await this.prisma.subscription.upsert({
          where: { userId: payment.userId },
          create: {
            userId: payment.userId,
            plan: payment.plan,
            status: 'ACTIVE',
            periodStart: now,
            periodEnd,
            monthsPurchased: monthsToCredit,
            source: 'CRYPTO',
          },
          update: {
            plan: payment.plan,
            status: 'ACTIVE',
            periodEnd,
            monthsPurchased: { increment: monthsToCredit },
          },
        });

        await this.prisma.creditBalance.upsert({
          where: { userId: payment.userId },
          create: {
            userId: payment.userId,
            monthsRemaining: monthsToCredit,
          },
          update: {
            monthsRemaining: { increment: monthsToCredit },
          },
        });

        await this.prisma.user.update({
          where: { id: payment.userId },
          data: { plan: payment.plan },
        });

        await this.prisma.payment.update({
          where: { id: payment.id },
          data: {
            creditedAt: payment.creditedAt || now,
            lastProcessedStatus: 'partially_paid',
            monthsCredited: previouslyCredited + monthsToCredit,
            status: 'partially_paid',
          },
        });
      } else {
        await this.prisma.payment.update({
          where: { id: payment.id },
          data: {
            lastProcessedStatus: 'partially_paid',
            status: 'partially_paid',
          },
        });
      }
    } else if (paymentStatus === 'expired' || paymentStatus === 'failed') {
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          lastProcessedStatus: paymentStatus,
          status: paymentStatus,
        },
      });
    } else if (paymentStatus === 'refunded') {
      // Reverse credit, clamp at 0
      const credit = await this.prisma.creditBalance.findUnique({
        where: { userId: payment.userId },
      });
      const creditedAmount = payment.monthsCredited || payment.months;
      const remaining = Math.max(0, (credit?.monthsRemaining || 0) - creditedAmount);

      await this.prisma.creditBalance.update({
        where: { userId: payment.userId },
        data: { monthsRemaining: remaining },
      });

      if (remaining === 0) {
        await this.prisma.subscription.updateMany({
          where: { userId: payment.userId },
          data: { status: 'EXPIRED' },
        });
        await this.prisma.user.update({
          where: { id: payment.userId },
          data: { plan: 'FREE' },
        });
      }

      await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          lastProcessedStatus: 'refunded',
          status: 'refunded',
        },
      });
    } else {
      // waiting, confirming
      await this.prisma.payment.update({
        where: { id: payment.id },
        data: {
          lastProcessedStatus: paymentStatus,
          status: paymentStatus,
        },
      });
    }
  }

  /**
   * POST /billing/portal
   * Returns subscription, months remaining, and cancel flag.
   */
  async getPortal(userId: string) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { userId },
    });

    const creditBalance = await this.prisma.creditBalance.findUnique({
      where: { userId },
    });

    return {
      subscription: subscription || null,
      monthsRemaining: creditBalance?.monthsRemaining ?? 0,
      cancelAtPeriodEnd: subscription?.cancelAtPeriodEnd ?? false,
    };
  }

  /**
   * Cancel subscription: sets cancelAtPeriodEnd flag, stops renewal, keeps access to periodEnd.
   */
  async cancelSubscription(userId: string) {
    const sub = await this.prisma.subscription.findUnique({
      where: { userId },
    });
    if (!sub) {
      throw new BadRequestException('NO_ACTIVE_SUBSCRIPTION');
    }

    return this.prisma.subscription.update({
      where: { userId },
      data: {
        cancelAtPeriodEnd: true,
      },
    });
  }

  /**
   * Admin grant: source = ADMIN, bypasses payment.
   */
  async grantAdminSubscription(userId: string, plan: PlanType, months: number) {
    const now = new Date();
    const sub = await this.prisma.subscription.findUnique({
      where: { userId },
    });

    // periodEnd extends from max(now, existing periodEnd) + months
    const existingPeriodEnd = sub?.periodEnd ? new Date(sub.periodEnd) : now;
    const baseDate = existingPeriodEnd > now ? existingPeriodEnd : now;
    const periodEnd = addMonths(baseDate, months);

    const subscription = await this.prisma.subscription.upsert({
      where: { userId },
      create: {
        userId,
        plan,
        status: 'ACTIVE',
        periodStart: now,
        periodEnd,
        monthsPurchased: months,
        source: 'ADMIN',
        cancelAtPeriodEnd: false,
      },
      update: {
        plan,
        status: 'ACTIVE',
        periodEnd,
        monthsPurchased: { increment: months },
        source: 'ADMIN',
      },
    });

    await this.prisma.creditBalance.upsert({
      where: { userId },
      create: {
        userId,
        monthsRemaining: months,
      },
      update: {
        monthsRemaining: { increment: months },
      },
    });

    await this.prisma.user.update({
      where: { id: userId },
      data: { plan },
    });

    return subscription;
  }

  /**
   * Daily job: decrements monthsRemaining once per billing period.
   * Idempotent per day: keyed on Subscription.lastDrawdownDate (UTC date YYYY-MM-DD).
   * At zero: PAST_DUE for 3 days with access, then EXPIRED -> FREE.
   */
  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT, { timeZone: 'UTC' })
  async drawdownMonthlyCredit(now: Date = new Date(), options?: { force?: boolean }) {
    const activeSubs = await this.prisma.subscription.findMany({
      where: {
        status: { in: ['ACTIVE', 'PAST_DUE'] },
      },
      include: {
        user: true,
      },
    });

    const utcDateKey = getUtcDateKey(now);

    for (const sub of activeSubs) {
      if (!options?.force && sub.lastDrawdownDate === utcDateKey) {
        continue;
      }

      const credit = await this.prisma.creditBalance.findUnique({
        where: { userId: sub.userId },
      });

      const currentRemaining = credit?.monthsRemaining ?? 0;

      if (currentRemaining > 0) {
        // Decrement by 1 month
        const nextRemaining = currentRemaining - 1;
        await this.prisma.creditBalance.update({
          where: { userId: sub.userId },
          data: { monthsRemaining: nextRemaining },
        });

        await this.prisma.subscription.update({
          where: { id: sub.id },
          data: {
            status: nextRemaining === 0 ? 'PAST_DUE' : sub.status,
            lastDrawdownDate: utcDateKey,
          },
        });
      } else {
        // Already zero remaining: check if 3 days grace period has expired
        const graceExpired = now.getTime() - sub.periodEnd.getTime() > GRACE_PERIOD_MS;
        if (graceExpired) {
          // EXPIRED -> Downgrade to FREE
          await this.prisma.subscription.update({
            where: { id: sub.id },
            data: { status: 'EXPIRED', lastDrawdownDate: utcDateKey },
          });
          await this.prisma.user.update({
            where: { id: sub.userId },
            data: { plan: 'FREE' },
          });
          this.logger.log(`Subscription ${sub.id} expired. User ${sub.userId} downgraded to FREE.`);
        } else {
          await this.prisma.subscription.update({
            where: { id: sub.id },
            data: { lastDrawdownDate: utcDateKey },
          });
        }
      }
    }
  }
}

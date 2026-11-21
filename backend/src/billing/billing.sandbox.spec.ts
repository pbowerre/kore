import { createTestDb, withTestDb, TestDbContext } from '../../test/test-db';
import { BillingService, addMonths, getNowpaymentsBaseUrl } from './billing.service';
import { BillingController } from './billing.controller';
import { BillingModule } from './billing.module';
import { LedgerService } from '../ledger/ledger.service';
import { computeNowpaymentsSig, verifyNowpaymentsSignature } from './billing.crypto';
import { HttpException, BadRequestException, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { configureAppMiddleware } from '../common/middleware.config';
import * as supertestLib from 'supertest';
const request = ((typeof supertestLib === 'function' ? supertestLib : (supertestLib as any).default) || supertestLib) as typeof supertestLib;
import { TIERS } from '../config/tiers';

describe('Phase C — NOWPayments Billing (Sandbox End-to-End Suite)', () => {
  let testCtx: TestDbContext;
  let prisma: any;
  let billingService: BillingService;
  let billingController: BillingController;
  let ledgerService: LedgerService;
  let app: INestApplication;
  const ipnSecret = 'sandbox-test-ipn-secret';

  beforeAll(async () => {
    process.env.NOWPAYMENTS_IPN_SECRET = ipnSecret;
    process.env.NOWPAYMENTS_API_KEY = 'sandbox-test-api-key';
    process.env.NOWPAYMENTS_SANDBOX = 'true';

    testCtx = await createTestDb();
    prisma = testCtx.prisma;

    // Fix 3: Mock fetch in unit run so it never makes live network calls
    jest.spyOn(global, 'fetch').mockImplementation(async (input: any, init: any) => {
      const urlStr = typeof input === 'string' ? input : input?.url || String(input);
      let parsedBody: any = {};
      try {
        if (typeof init?.body === 'string') {
          parsedBody = JSON.parse(init.body);
        } else if (init?.body) {
          parsedBody = init.body;
        }
      } catch {
        parsedBody = {};
      }

      const invoiceId = `now_inv_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      return new Response(
        JSON.stringify({
          id: invoiceId,
          order_id: parsedBody.order_id || 'test_order',
          order_description: parsedBody.order_description || 'Subscription',
          price_amount: parsedBody.price_amount || 40,
          price_currency: parsedBody.price_currency || 'usd',
          pay_currency: parsedBody.pay_currency || 'usdc',
          ipn_callback_url: parsedBody.ipn_callback_url,
          invoice_url: `https://api-sandbox.nowpayments.io/v1/invoice/${invoiceId}`,
          created_at: new Date().toISOString(),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    billingService = new BillingService(prisma);
    billingController = new BillingController(billingService);
    ledgerService = new LedgerService(prisma);

    // Setup real HTTP stack for testing middleware
    const moduleRef = await Test.createTestingModule({
      imports: [BillingModule],
    })
      .overrideProvider(BillingService)
      .useValue(billingService)
      .compile();

    app = moduleRef.createNestApplication({ bodyParser: false });
    configureAppMiddleware(app);
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    await testCtx.cleanup();
  });

  beforeEach(async () => {
    await prisma.creditBalance.deleteMany({});
    await prisma.subscription.deleteMany({});
    await prisma.payment.deleteMany({});
    await prisma.ledgerEntry.deleteMany({});
    await prisma.ledgerTransaction.deleteMany({});
    await prisma.ledgerAccount.deleteMany({});
    await prisma.user.deleteMany({});
    await ledgerService.onModuleInit();
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Fix 1: Real HTTP stack test driving POST /billing/webhook through middleware
  // ─────────────────────────────────────────────────────────────────────────────
  it('Fix 1: Drives POST /billing/webhook through real HTTP stack with raw body middleware', async () => {
    const user = await prisma.user.create({
      data: {
        email: `http-stack-${Date.now()}@kore.test`,
        name: 'HTTP Stack User',
        plan: 'FREE',
      },
    });

    const invoice = await billingService.createInvoice(user.id, 'PREMIUM', 1);

    const ipnPayload = {
      actually_paid: 40,
      order_id: invoice.orderId,
      pay_amount: 40,
      pay_currency: 'usdc',
      payment_id: 888001,
      payment_status: 'confirmed',
      price_amount: 40,
      price_currency: 'usd',
    };

    const validSig = computeNowpaymentsSig(ipnPayload, ipnSecret);
    const rawPayloadString = JSON.stringify(ipnPayload);

    // Send HTTP POST through supertest over real express middleware stack
    const res = await request(app.getHttpServer())
      .post('/billing/webhook')
      .set('x-nowpayments-sig', validSig)
      .set('Content-Type', 'application/json')
      .send(rawPayloadString);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });

    // Assert credit took place through HTTP stack
    const updatedUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(updatedUser.plan).toBe('PREMIUM');

    const credit = await prisma.creditBalance.findUnique({ where: { userId: user.id } });
    expect(credit.monthsRemaining).toBe(1);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Section 1 Verification Tests: Env, Fail-Closed, Raw Body & timingSafeEqual
  // ─────────────────────────────────────────────────────────────────────────────
  it('Section 1: Fails closed with 500 when NOWPAYMENTS_IPN_SECRET is unset or empty', async () => {
    const originalSecret = process.env.NOWPAYMENTS_IPN_SECRET;
    try {
      delete process.env.NOWPAYMENTS_IPN_SECRET;

      await expect(
        billingController.handleWebhook(
          { body: Buffer.from('{"test": true}', 'utf8') },
          'dummy-sig',
        ),
      ).rejects.toThrow(HttpException);

      try {
        await billingController.handleWebhook(
          { body: Buffer.from('{"test": true}', 'utf8') },
          'dummy-sig',
        );
      } catch (err: any) {
        expect(err.getStatus()).toBe(500);
        expect(err.getResponse()).toEqual(
          expect.objectContaining({
            statusCode: 500,
            message: 'NOWPAYMENTS_IPN_SECRET is not configured',
          }),
        );
      }
    } finally {
      process.env.NOWPAYMENTS_IPN_SECRET = originalSecret;
    }
  });

  it('Section 1: Directly verifies HMAC-SHA512 over req.rawBody Buffer and rejects invalid signature with 403', async () => {
    const rawBuffer = Buffer.from('{"order_id":"raw_test_123","status":"waiting"}', 'utf8');
    const validDirectSig = computeNowpaymentsSig(rawBuffer, ipnSecret);

    // Timing-safe equal check on unequal lengths returns false cleanly
    const unequalLengthSig = 'tooshort';
    await expect(
      billingController.handleWebhook({ body: rawBuffer }, unequalLengthSig),
    ).rejects.toThrow(HttpException);

    try {
      await billingController.handleWebhook({ body: rawBuffer }, unequalLengthSig);
    } catch (err: any) {
      expect(err.getStatus()).toBe(403);
    }

    // Direct buffer verification without JSON.stringify(JSON.parse)
    const isValid = verifyNowpaymentsSignature(rawBuffer, validDirectSig, ipnSecret);
    expect(isValid).toBe(true);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Fix 2: Full transition sequence (waiting -> confirming -> confirmed -> finished)
  // ─────────────────────────────────────────────────────────────────────────────
  it('Fix 2: Full forward sequence waiting -> confirming -> confirmed -> finished credits exactly once', async () => {
    const user = await prisma.user.create({
      data: {
        email: `seq-test-${Date.now()}@kore.test`,
        name: 'Sequence User',
        plan: 'FREE',
      },
    });

    const invoice = await billingService.createInvoice(user.id, 'PREMIUM', 3);
    const orderId = invoice.orderId;
    const paymentId = 777002;

    const basePayload = {
      actually_paid: 120,
      order_id: orderId,
      pay_amount: 120,
      pay_currency: 'usdc',
      payment_id: paymentId,
      price_amount: 120,
      price_currency: 'usd',
    };

    // 1. waiting
    const p1 = { ...basePayload, payment_status: 'waiting', actually_paid: 0 };
    await billingController.handleWebhook(
      { body: Buffer.from(JSON.stringify(p1), 'utf8') },
      computeNowpaymentsSig(p1, ipnSecret),
    );
    let payment = await prisma.payment.findUnique({ where: { orderId } });
    expect(payment.lastProcessedStatus).toBe('waiting');
    expect(payment.monthsCredited).toBe(0);

    // 2. confirming
    const p2 = { ...basePayload, payment_status: 'confirming' };
    await billingController.handleWebhook(
      { body: Buffer.from(JSON.stringify(p2), 'utf8') },
      computeNowpaymentsSig(p2, ipnSecret),
    );
    payment = await prisma.payment.findUnique({ where: { orderId } });
    expect(payment.lastProcessedStatus).toBe('confirming');
    expect(payment.monthsCredited).toBe(0);

    // 3. confirmed -> credits 3 months
    const p3 = { ...basePayload, payment_status: 'confirmed' };
    await billingController.handleWebhook(
      { body: Buffer.from(JSON.stringify(p3), 'utf8') },
      computeNowpaymentsSig(p3, ipnSecret),
    );
    payment = await prisma.payment.findUnique({ where: { orderId } });
    expect(payment.lastProcessedStatus).toBe('confirmed');
    expect(payment.monthsCredited).toBe(3);

    let credit = await prisma.creditBalance.findUnique({ where: { userId: user.id } });
    expect(credit.monthsRemaining).toBe(3);

    // 4. finished -> forward transition, but no double-crediting
    const p4 = { ...basePayload, payment_status: 'finished' };
    await billingController.handleWebhook(
      { body: Buffer.from(JSON.stringify(p4), 'utf8') },
      computeNowpaymentsSig(p4, ipnSecret),
    );
    payment = await prisma.payment.findUnique({ where: { orderId } });
    expect(payment.lastProcessedStatus).toBe('finished');
    expect(payment.monthsCredited).toBe(3);

    credit = await prisma.creditBalance.findUnique({ where: { userId: user.id } });
    expect(credit.monthsRemaining).toBe(3); // EXACTLY ONE CREDIT

    // 5. Out-of-order backward transition (e.g. late confirming) is ignored
    await billingController.handleWebhook(
      { body: Buffer.from(JSON.stringify(p2), 'utf8') },
      computeNowpaymentsSig(p2, ipnSecret),
    );
    payment = await prisma.payment.findUnique({ where: { orderId } });
    expect(payment.lastProcessedStatus).toBe('finished');
  });

  it('Fix 2b: confirmed after partially_paid credits the remainder', async () => {
    const user = await prisma.user.create({
      data: {
        email: `partial-rem-${Date.now()}@kore.test`,
        name: 'Partial Remainder User',
        plan: 'FREE',
      },
    });

    const invoice = await billingService.createInvoice(user.id, 'PREMIUM', 12);
    const orderId = invoice.orderId;
    const paymentId = 777003;

    // 1. partially_paid for 6 months (240 / 480)
    const p1 = {
      actually_paid: 240,
      order_id: orderId,
      pay_amount: 480,
      pay_currency: 'usdc',
      payment_id: paymentId,
      payment_status: 'partially_paid',
      price_amount: 480,
      price_currency: 'usd',
    };
    await billingController.handleWebhook(
      { body: Buffer.from(JSON.stringify(p1), 'utf8') },
      computeNowpaymentsSig(p1, ipnSecret),
    );

    let payment = await prisma.payment.findUnique({ where: { orderId } });
    expect(payment.monthsCredited).toBe(6);
    let credit = await prisma.creditBalance.findUnique({ where: { userId: user.id } });
    expect(credit.monthsRemaining).toBe(6);

    // 2. confirmed arrives after full amount settled -> credits remainder 6 months
    const p2 = {
      actually_paid: 480,
      order_id: orderId,
      pay_amount: 480,
      pay_currency: 'usdc',
      payment_id: paymentId,
      payment_status: 'confirmed',
      price_amount: 480,
      price_currency: 'usd',
    };
    await billingController.handleWebhook(
      { body: Buffer.from(JSON.stringify(p2), 'utf8') },
      computeNowpaymentsSig(p2, ipnSecret),
    );

    payment = await prisma.payment.findUnique({ where: { orderId } });
    expect(payment.monthsCredited).toBe(12);
    credit = await prisma.creditBalance.findUnique({ where: { userId: user.id } });
    expect(credit.monthsRemaining).toBe(12); // FULL 12 MONTHS
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Fix 4: Sandbox base URL switching & PeriodEnd extension
  // ─────────────────────────────────────────────────────────────────────────────
  it('Fix 4: NOWPAYMENTS_SANDBOX switches base URL (sandbox host when true, live when false)', () => {
    process.env.NOWPAYMENTS_SANDBOX = 'true';
    expect(getNowpaymentsBaseUrl()).toBe('https://api-sandbox.nowpayments.io');

    process.env.NOWPAYMENTS_SANDBOX = 'false';
    expect(getNowpaymentsBaseUrl()).toBe('https://api.nowpayments.io');

    // Reset back to sandbox
    process.env.NOWPAYMENTS_SANDBOX = 'true';
  });

  it('Fix 4: periodEnd extends from max(now, existing periodEnd) + months', async () => {
    const user = await prisma.user.create({
      data: {
        email: `period-ext-${Date.now()}@kore.test`,
        name: 'Period Ext User',
        plan: 'FREE',
      },
    });

    const now = new Date();
    // Pre-existing active subscription expiring 60 days in the future
    const futureEnd = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000);
    await prisma.subscription.create({
      data: {
        userId: user.id,
        plan: 'PREMIUM',
        status: 'ACTIVE',
        periodStart: now,
        periodEnd: futureEnd,
        monthsPurchased: 2,
        source: 'CRYPTO',
      },
    });

    // Grant 1 additional month
    const updatedSub = await billingService.grantAdminSubscription(user.id, 'PREMIUM', 1);

    // periodEnd must be futureEnd + 1 month, NOT now + 1 month!
    const expectedEnd = addMonths(futureEnd, 1);
    expect(Math.abs(updatedSub.periodEnd.getTime() - expectedEnd.getTime())).toBeLessThan(5000);
  });

  it('Fix 4: refunded clamps CreditBalance at 0; if it reaches 0, downgrades to FREE', async () => {
    const user = await prisma.user.create({
      data: {
        email: `refund-clamp-${Date.now()}@kore.test`,
        name: 'Refund Clamp User',
        plan: 'FREE',
      },
    });

    const invoice = await billingService.createInvoice(user.id, 'PREMIUM', 1);
    const orderId = invoice.orderId;
    const paymentId = 666004;

    const confirmedPayload = {
      actually_paid: 40,
      order_id: orderId,
      pay_amount: 40,
      pay_currency: 'usdc',
      payment_id: paymentId,
      payment_status: 'confirmed',
      price_amount: 40,
      price_currency: 'usd',
    };
    await billingController.handleWebhook(
      { body: Buffer.from(JSON.stringify(confirmedPayload), 'utf8') },
      computeNowpaymentsSig(confirmedPayload, ipnSecret),
    );

    // Refunded webhook arrives
    const refundPayload = { ...confirmedPayload, payment_status: 'refunded' };
    await billingController.handleWebhook(
      { body: Buffer.from(JSON.stringify(refundPayload), 'utf8') },
      computeNowpaymentsSig(refundPayload, ipnSecret),
    );

    const credit = await prisma.creditBalance.findUnique({ where: { userId: user.id } });
    expect(credit.monthsRemaining).toBe(0); // Clamped at 0

    const updatedUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(updatedUser.plan).toBe('FREE'); // Downgraded to FREE
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Core Requirements: Signature, Tamper, Idempotency, Drawdowns, Reconcile
  // ─────────────────────────────────────────────────────────────────────────────
  it('Requirement 1: Valid signature credits; one byte mutated -> 403', async () => {
    const user = await prisma.user.create({
      data: {
        email: `sig-test-${Date.now()}@kore.test`,
        name: 'Sig Test User',
        plan: 'FREE',
      },
    });

    const invoice = await billingService.createInvoice(user.id, 'PREMIUM', 1);

    const ipnPayload = {
      actually_paid: 40,
      order_id: invoice.orderId,
      pay_amount: 40,
      pay_currency: 'usdc',
      payment_id: 991001,
      payment_status: 'confirmed',
      price_amount: 40,
      price_currency: 'usd',
    };

    const validSig = computeNowpaymentsSig(ipnPayload, ipnSecret);
    const validRawBody = Buffer.from(JSON.stringify(ipnPayload), 'utf8');

    const res = await billingController.handleWebhook({ body: validRawBody }, validSig);
    expect(res).toEqual({ ok: true });

    const updatedUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(updatedUser.plan).toBe('PREMIUM');

    // Mutate one byte
    const mutatedPayload = { ...ipnPayload, payment_status: 'partially_paid' };
    const mutatedRawBody = Buffer.from(JSON.stringify(mutatedPayload), 'utf8');

    try {
      await billingController.handleWebhook({ body: mutatedRawBody }, validSig);
      fail('Expected 403 Forbidden on mutated payload');
    } catch (err: any) {
      expect(err).toBeInstanceOf(HttpException);
      expect(err.getStatus()).toBe(403);
    }
  });

  it('Requirement 4: Forged plan cannot select a cheaper price', async () => {
    const user = await prisma.user.create({
      data: {
        email: `forged-${Date.now()}@kore.test`,
        name: 'Forged User',
        plan: 'FREE',
      },
    });

    const premInvoice = await billingService.createInvoice(user.id, 'PREMIUM', 1);
    const premPayment = await prisma.payment.findUnique({ where: { orderId: premInvoice.orderId } });
    expect(premPayment.priceAmountMinor).toBe(TIERS.PREMIUM.monthlyPriceMinor);

    const plusInvoice = await billingService.createInvoice(user.id, 'PREMIUM_PLUS', 1);
    const plusPayment = await prisma.payment.findUnique({ where: { orderId: plusInvoice.orderId } });
    expect(plusPayment.priceAmountMinor).toBe(TIERS.PREMIUM_PLUS.monthlyPriceMinor);

    await expect(billingService.createInvoice(user.id, 'FREE' as any, 1)).rejects.toThrow(BadRequestException);
    await expect(billingService.createInvoice(user.id, 'PREMIUM', 2 as any)).rejects.toThrow(BadRequestException);
  });

  it('Requirement 6: Three months survives three drawdowns -> PAST_DUE -> EXPIRED on day 3', async () => {
    const user = await prisma.user.create({
      data: {
        email: `drawdown-${Date.now()}@kore.test`,
        name: 'Drawdown User',
        plan: 'FREE',
      },
    });

    await billingService.grantAdminSubscription(user.id, 'PREMIUM', 3);

    // Drawdown 1 & 2 across monthly dates
    await billingService.drawdownMonthlyCredit(new Date('2026-01-01'));
    await billingService.drawdownMonthlyCredit(new Date('2026-02-01'));
    let credit = await prisma.creditBalance.findUnique({ where: { userId: user.id } });
    expect(credit.monthsRemaining).toBe(1);

    // Drawdown 3: enters PAST_DUE
    await billingService.drawdownMonthlyCredit(new Date('2026-03-01'));
    credit = await prisma.creditBalance.findUnique({ where: { userId: user.id } });
    let sub = await prisma.subscription.findUnique({ where: { userId: user.id } });
    expect(credit.monthsRemaining).toBe(0);
    expect(sub.status).toBe('PAST_DUE');

    // Day 3 + 1h expires
    const day3Expired = new Date(sub.periodEnd.getTime() + (3 * 24 + 1) * 60 * 60 * 1000);
    await billingService.drawdownMonthlyCredit(day3Expired);
    sub = await prisma.subscription.findUnique({ where: { userId: user.id } });
    expect(sub.status).toBe('EXPIRED');
  });

  it('drawdown cron: subscription expiring today -> decrement -> PAST_DUE with access intact; advance 3 days -> EXPIRED and plan FREE', async () => {
    const user = await prisma.user.create({
      data: {
        email: `cron-drawdown-${Date.now()}@kore.test`,
        name: 'Expiring User',
        plan: 'FREE',
      },
    });

    // 1 prepaid month granted (monthsRemaining = 1)
    await billingService.grantAdminSubscription(user.id, 'PREMIUM', 1);

    let dbUser = await prisma.user.findUnique({ where: { id: user.id } });
    expect(dbUser.plan).toBe('PREMIUM');

    // Run drawdown today: decrements 1 -> 0, enters PAST_DUE
    const today = new Date('2026-06-01T12:00:00Z');
    await billingService.drawdownMonthlyCredit(today);

    let credit = await prisma.creditBalance.findUnique({ where: { userId: user.id } });
    let sub = await prisma.subscription.findUnique({ where: { userId: user.id } });
    dbUser = await prisma.user.findUnique({ where: { id: user.id } });

    expect(credit.monthsRemaining).toBe(0);
    expect(sub.status).toBe('PAST_DUE');
    // Access intact: plan is still PREMIUM during PAST_DUE grace period!
    expect(dbUser.plan).toBe('PREMIUM');

    // Advance 3 days + 1 hour (past grace period)
    const threeDaysLater = new Date(sub.periodEnd.getTime() + (3 * 24 + 1) * 60 * 60 * 1000);
    await billingService.drawdownMonthlyCredit(threeDaysLater);

    sub = await prisma.subscription.findUnique({ where: { userId: user.id } });
    dbUser = await prisma.user.findUnique({ where: { id: user.id } });

    expect(sub.status).toBe('EXPIRED');
    // Plan downgraded to FREE
    expect(dbUser.plan).toBe('FREE');
  });

  it('drawdown cron: running twice same day decrements once, next day decrements again, keying on Subscription.lastDrawdownDate', async () => {
    const user = await prisma.user.create({
      data: {
        email: `idempotent-cron-${Date.now()}@kore.test`,
        name: 'Idempotent User',
        plan: 'FREE',
      },
    });

    // 3 months prepaid
    await billingService.grantAdminSubscription(user.id, 'PREMIUM', 3);

    const sameDayRun1 = new Date('2026-07-15T08:00:00Z');
    const sameDayRun2 = new Date('2026-07-15T18:30:00Z');
    const nextDayRun = new Date('2026-07-16T09:00:00Z');

    // First run on 2026-07-15 decrements 3 -> 2 and sets lastDrawdownDate
    await billingService.drawdownMonthlyCredit(sameDayRun1);

    let credit = await prisma.creditBalance.findUnique({ where: { userId: user.id } });
    let sub = await prisma.subscription.findUnique({ where: { userId: user.id } });
    expect(credit.monthsRemaining).toBe(2);
    expect(sub.lastDrawdownDate).toBe('2026-07-15');

    // Second run on the same UTC day must NOT decrement again
    await billingService.drawdownMonthlyCredit(sameDayRun2);

    credit = await prisma.creditBalance.findUnique({ where: { userId: user.id } });
    sub = await prisma.subscription.findUnique({ where: { userId: user.id } });
    expect(credit.monthsRemaining).toBe(2); // Still 2!
    expect(sub.lastDrawdownDate).toBe('2026-07-15');

    // Third run on NEXT UTC day (2026-07-16) decrements 2 -> 1
    await billingService.drawdownMonthlyCredit(nextDayRun);

    credit = await prisma.creditBalance.findUnique({ where: { userId: user.id } });
    sub = await prisma.subscription.findUnique({ where: { userId: user.id } });
    expect(credit.monthsRemaining).toBe(1);
    expect(sub.lastDrawdownDate).toBe('2026-07-16');

    // Verify MigrationRecord was NOT used for daily job bookkeeping
    const migrationCount = await prisma.migrationRecord.count({
      where: { key: { startsWith: 'drawdown:' } },
    });
    expect(migrationCount).toBe(0);
  });

  it('Requirement 7: Cancel preserves access to periodEnd', async () => {
    const user = await prisma.user.create({
      data: {
        email: `cancel-${Date.now()}@kore.test`,
        name: 'Cancel User',
        plan: 'FREE',
      },
    });

    await billingService.grantAdminSubscription(user.id, 'PREMIUM', 6);
    await billingController.cancelSubscription({ user: { sub: user.id } });

    const sub = await prisma.subscription.findUnique({ where: { userId: user.id } });
    expect(sub.cancelAtPeriodEnd).toBe(true);
    expect(sub.status).toBe('ACTIVE');
  });

  it('confirms fetch is mocked and never makes live network calls', () => {
    expect(jest.isMockFunction(global.fetch)).toBe(true);
  });

  it('Requirement 8: Reconcile still returns zero mismatches after a full billing cycle', async () => {
    const user = await prisma.user.create({
      data: {
        email: `reconcile-billing-${Date.now()}@kore.test`,
        name: 'Reconcile Billing User',
        plan: 'FREE',
        testBalance: 0,
        testBalanceMinor: 0,
      },
    });

    const initialReport = await ledgerService.reconcile();
    expect(initialReport.mismatches.length).toBe(0);

    const initialLedgerCount = await prisma.ledgerTransaction.count();

    const invoice = await billingService.createInvoice(user.id, 'PREMIUM', 1);
    const ipnPayload = {
      actually_paid: 40,
      order_id: invoice.orderId,
      pay_amount: 40,
      pay_currency: 'usdc',
      payment_id: 998008,
      payment_status: 'confirmed',
      price_amount: 40,
      price_currency: 'usd',
    };
    const sig = computeNowpaymentsSig(ipnPayload, ipnSecret);
    await billingController.handleWebhook(
      { body: Buffer.from(JSON.stringify(ipnPayload), 'utf8') },
      sig,
    );

    await billingService.drawdownMonthlyCredit(new Date());

    const finalLedgerCount = await prisma.ledgerTransaction.count();
    expect(finalLedgerCount).toBe(initialLedgerCount);

    const finalReport = await ledgerService.reconcile();
    expect(finalReport.mismatches.length).toBe(0);
  });
});

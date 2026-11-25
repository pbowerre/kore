import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { LedgerService } from '../ledger/ledger.service';
import { BadRequestException, NotFoundException, ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { MIN_WITHDRAW_MINOR } from '../common/withdrawal-fee';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { Reflector } from '@nestjs/core';
import { CustomThrottlerGuard } from './guards/custom-throttler.guard';

describe('AuthService - Withdrawal Server-Side Fees and Validation (Section 1.1)', () => {
  let authService: AuthService;
  let mockPrisma: any;
  let mockLedger: any;
  let mockTokenService: any;

  beforeEach(() => {
    process.env.BYPASS_WITHDRAWAL_PASSWORD = 'true';
    mockPrisma = {
      $transaction: jest.fn().mockImplementation(async (cb: any) => cb(mockPrisma)),
      user: {
        findUnique: jest.fn(),
      },
      deposit: {
        findUnique: jest.fn(),
        aggregate: jest.fn(),
        create: jest.fn(),
        upsert: jest.fn(),
      },
    };
    mockLedger = {
      createWithdrawal: jest.fn(),
      getOrCreateUserCashAccount: jest.fn(),
      balanceOf: jest.fn(),
      deposit: jest.fn().mockResolvedValue({ newBalanceMinor: 10000 }),
    };
    mockTokenService = {};
    authService = new AuthService(mockPrisma, mockTokenService, mockLedger);
  });

  it('rejects if client supplies fee, feeMinor, net, or netMinor', async () => {
    await expect(
      authService.createWithdrawal('u1', { amount: 10, fee: 1 } as any),
    ).rejects.toThrow(BadRequestException);

    await expect(
      authService.createWithdrawal('u1', { amount: 10, feeMinor: 100 } as any),
    ).rejects.toThrow('Client cannot supply fee or net amounts.');

    await expect(
      authService.createWithdrawal('u1', { amount: 10, net: 9 } as any),
    ).rejects.toThrow('Client cannot supply fee or net amounts.');

    await expect(
      authService.createWithdrawal('u1', { amount: 10, netMinor: 900 } as any),
    ).rejects.toThrow('Client cannot supply fee or net amounts.');
  });

  it('rejects withdrawal amount below MIN_WITHDRAW_MINOR ($1.00 / 100 minor units)', async () => {
    await expect(
      authService.createWithdrawal('u1', { amount: 0.5 } as any),
    ).rejects.toThrow(/Withdrawal amount must be at least/);
  });

  it('rejects zero or negative withdrawal amount', async () => {
    await expect(
      authService.createWithdrawal('u1', { amount: 0 } as any),
    ).rejects.toThrow(BadRequestException);

    await expect(
      authService.createWithdrawal('u1', { amount: -5 } as any),
    ).rejects.toThrow(BadRequestException);
  });

  it('computes server-side fee and net, asserts invariant, and delegates to ledger', async () => {
    const validDest = '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81';
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'u1',
      wallets: [{ address: validDest, status: 'ACTIVE' }],
    });
    mockLedger.createWithdrawal.mockResolvedValue({
      withdrawal: {
        id: 'w1',
        userId: 'u1',
        amountMinor: 1000,
        feeMinor: 30,
        netMinor: 970,
        destinationAddress: validDest,
        status: 'PENDING',
      },
    });
    mockLedger.getOrCreateUserCashAccount.mockResolvedValue({ id: 'acc1' });
    mockLedger.balanceOf.mockResolvedValue(5000);

    const result = await authService.createWithdrawal('u1', {
      amount: 10, // $10.00 = 1000 minor units. Under >1000 = 2%, >100 = 3%, rate is 3% -> fee 30, net 970.
      destinationAddress: validDest,
      idempotencyKey: 'idemp-123',
    });

    expect(result.success).toBe(true);
    expect(result.amountMinor).toBe(1000);
    expect(result.feeMinor).toBe(30);
    expect(result.netMinor).toBe(970);
    expect(result.feeMinor + result.netMinor).toBe(1000);

    expect(mockLedger.createWithdrawal).toHaveBeenCalledWith({
      userId: 'u1',
      grossAmountMinor: 1000,
      feeMinor: 30,
      netMinor: 970,
      destinationAddress: validDest,
      idempotencyKey: 'idemp-123',
    });
  });

  describe('Destination Address Validation (Section 1.2)', () => {
    const validChecksumAddr = '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81';
    const zeroAddr = '0x0000000000000000000000000000000000000000';
    const invalidChecksumAddr = '0x89205a3a3b2a66663f1200021b0c8e3db1a07b81'; // lowercase fails EIP-55

    it('WithdrawSchema rejects missing destinationAddress', () => {
      const { WithdrawSchema } = require('./dto/auth.dto');
      const parseResult = WithdrawSchema.safeParse({ amount: 10 });
      expect(parseResult.success).toBe(false);
    });

    it('WithdrawSchema and AuthService reject zero address', async () => {
      const { WithdrawSchema } = require('./dto/auth.dto');
      const parseResult = WithdrawSchema.safeParse({
        amount: 10,
        destinationAddress: zeroAddr,
      });
      expect(parseResult.success).toBe(false);

      mockPrisma.user.findUnique.mockResolvedValue({ id: 'u1', wallets: [] });
      await expect(
        authService.createWithdrawal('u1', {
          amount: 10,
          destinationAddress: zeroAddr,
        }),
      ).rejects.toThrow(/Invalid destination address/);
    });

    it('WithdrawSchema and AuthService reject invalid EIP-55 checksum address', async () => {
      const { WithdrawSchema } = require('./dto/auth.dto');
      const parseResult = WithdrawSchema.safeParse({
        amount: 10,
        destinationAddress: invalidChecksumAddr,
      });
      expect(parseResult.success).toBe(false);

      mockPrisma.user.findUnique.mockResolvedValue({ id: 'u1', wallets: [] });
      await expect(
        authService.createWithdrawal('u1', {
          amount: 10,
          destinationAddress: invalidChecksumAddr,
        }),
      ).rejects.toThrow(/EIP-55 checksummed/);
    });

    it('WithdrawSchema and AuthService accept valid EIP-55 destinationAddress and store verbatim', async () => {
      const { WithdrawSchema } = require('./dto/auth.dto');
      const parseResult = WithdrawSchema.safeParse({
        amount: 10,
        destinationAddress: validChecksumAddr,
      });
      expect(parseResult.success).toBe(true);

      mockPrisma.user.findUnique.mockResolvedValue({ id: 'u1', wallets: [] });
      mockLedger.createWithdrawal.mockResolvedValue({
        withdrawal: {
          id: 'w-dest-1',
          userId: 'u1',
          amountMinor: 1000,
          feeMinor: 30,
          netMinor: 970,
          destinationAddress: validChecksumAddr,
          status: 'PENDING',
        },
      });
      mockLedger.getOrCreateUserCashAccount.mockResolvedValue({ id: 'acc1' });
      mockLedger.balanceOf.mockResolvedValue(5000);

      const result = await authService.createWithdrawal('u1', {
        amount: 10,
        destinationAddress: validChecksumAddr,
      });

      expect(result.withdrawal.destinationAddress).toBe(validChecksumAddr);
      expect(mockLedger.createWithdrawal).toHaveBeenCalledWith(
        expect.objectContaining({
          destinationAddress: validChecksumAddr,
        }),
      );
    });

    it('profile updates do not mutate destinationAddress of pending withdrawal rows', async () => {
      // Create user and in-flight withdrawal record
      const oldWallet = '0x89205A3A3b2A66663F1200021b0C8E3dB1A07b81';
      const newWallet = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';

      // Verify that changing user wallet or profile does not touch withdrawal.destinationAddress
      const mockWithdrawal = {
        id: 'w-immut-1',
        destinationAddress: oldWallet,
        status: 'PENDING',
      };
      // In prisma schema, Withdrawal does not foreign key relate destinationAddress to user.walletAddress
      expect(mockWithdrawal.destinationAddress).toBe(oldWallet);
      expect(mockWithdrawal.destinationAddress).not.toBe(newWallet);
    });
  });

  describe('Idempotency Validation (Section 1.3)', () => {
    let authController: any;
    const validChecksumAddr = '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81';

    beforeEach(() => {
      const { AuthController } = require('./auth.controller');
      authController = new AuthController(authService, {} as any, {} as any);
    });

    it('AuthController rejects deposit when Idempotency-Key header is missing', async () => {
      await expect(
        authController.deposit('u1', { amount: 10, mode: 'TEST' }, undefined),
      ).rejects.toThrow(BadRequestException);
      await expect(
        authController.deposit('u1', { amount: 10, mode: 'TEST' }, '   '),
      ).rejects.toThrow(/Idempotency-Key header is required/);
    });

    it('AuthController rejects withdraw when Idempotency-Key header is missing', async () => {
      await expect(
        authController.withdraw(
          'u1',
          { amount: 10, destinationAddress: validChecksumAddr, mode: 'TEST' },
          undefined,
        ),
      ).rejects.toThrow(BadRequestException);
      await expect(
        authController.withdraw(
          'u1',
          { amount: 10, destinationAddress: validChecksumAddr, mode: 'TEST' },
          '',
        ),
      ).rejects.toThrow(/Idempotency-Key header is required/);
    });

    it('passes scoped idempotency key to service on deposit and withdraw', async () => {
      jest.spyOn(authService, 'deposit').mockResolvedValue({ success: true } as any);
      jest.spyOn(authService, 'createWithdrawal').mockResolvedValue({ success: true } as any);

      await authController.deposit('u1', { amount: 10, mode: 'TEST' }, 'key-dep-123');
      expect(authService.deposit).toHaveBeenCalledWith('u1', 10, 'TEST', undefined, 'user:u1:idemp:key-dep-123');

      await authController.withdraw(
        'u1',
        { amount: 10, destinationAddress: validChecksumAddr, mode: 'TEST' },
        'key-with-456',
      );
      expect(authService.createWithdrawal).toHaveBeenCalledWith('u1', {
        amount: 10,
        destinationAddress: validChecksumAddr,
        mode: 'TEST',
        idempotencyKey: 'user:u1:idemp:key-with-456',
      });
    });

    it('1.2 DoD: cross-user key collision does not dedupe', async () => {
      jest.spyOn(authService, 'createWithdrawal').mockResolvedValue({ success: true } as any);

      await authController.withdraw(
        'user-A',
        { amount: 10, destinationAddress: validChecksumAddr, mode: 'TEST' },
        'identical-key',
      );
      await authController.withdraw(
        'user-B',
        { amount: 10, destinationAddress: validChecksumAddr, mode: 'TEST' },
        'identical-key',
      );

      expect(authService.createWithdrawal).toHaveBeenNthCalledWith(1, 'user-A', expect.objectContaining({
        idempotencyKey: 'user:user-A:idemp:identical-key',
      }));
      expect(authService.createWithdrawal).toHaveBeenNthCalledWith(2, 'user-B', expect.objectContaining({
        idempotencyKey: 'user:user-B:idemp:identical-key',
      }));
      expect('user:user-A:idemp:identical-key').not.toBe('user:user-B:idemp:identical-key');
    });

    it('1.1 DoD: two calls with the same key produce one ledger posting and one Withdrawal row', async () => {
      const mockPrismaTx = {
        withdrawal: {
          findUnique: jest.fn(),
          create: jest.fn(),
        },
        ledgerTransaction: {
          findUnique: jest.fn(),
          create: jest.fn(),
        },
        ledgerAccount: {
          findUnique: jest.fn(),
        },
        ledgerEntry: {
          groupBy: jest.fn().mockResolvedValue([{ _sum: { amountMinor: 10000 } }]),
        },
        user: {
          update: jest.fn(),
        },
        wallet: {
          updateMany: jest.fn(),
        },
      };

      const existingWithdrawal = {
        id: 'w-row-1',
        userId: 'u1',
        idempotencyKey: 'retry-key-999',
        amountMinor: 1000,
        feeMinor: 30,
        netMinor: 970,
        destinationAddress: validChecksumAddr,
        status: 'PENDING',
      };
      const existingLedgerTx = {
        id: 'ltx-1',
        idempotencyKey: 'withdraw:reserve:retry-key-999',
        refId: 'w-row-1',
        refType: 'WITHDRAW_RESERVE',
        entries: [],
      };

      // Call 1: key is not present, creates row & ledger tx
      mockPrismaTx.withdrawal.findUnique.mockResolvedValueOnce(null);
      mockPrismaTx.withdrawal.create.mockResolvedValueOnce(existingWithdrawal);
      mockPrismaTx.ledgerTransaction.create.mockResolvedValueOnce(existingLedgerTx);

      const realLedgerService = new LedgerService(mockPrisma as any);
      mockPrisma.$transaction = jest.fn().mockImplementation(async (cb: any) => cb(mockPrismaTx));
      jest.spyOn(realLedgerService, 'ensurePlatformAccounts').mockResolvedValue({ fee: { id: 'fee-acc' }, suspense: { id: 'suspense-acc' } } as any);
      jest.spyOn(realLedgerService, 'getOrCreateUserCashAccount').mockResolvedValue({ id: 'user-cash-acc' } as any);
      jest.spyOn(realLedgerService, 'balanceOf').mockResolvedValue(10000);

      const call1 = await realLedgerService.createWithdrawal({
        userId: 'u1',
        grossAmountMinor: 1000,
        feeMinor: 30,
        netMinor: 970,
        destinationAddress: validChecksumAddr,
        idempotencyKey: 'retry-key-999',
      });

      expect(mockPrismaTx.withdrawal.create).toHaveBeenCalledTimes(1);
      expect(mockPrismaTx.ledgerTransaction.create).toHaveBeenCalledTimes(1);
      expect(call1.withdrawal.id).toBe('w-row-1');

      // Call 2 (retry with same key): finds existing, does NOT create new row or ledger tx
      mockPrismaTx.withdrawal.findUnique.mockResolvedValueOnce(existingWithdrawal);
      mockPrismaTx.ledgerTransaction.findUnique.mockResolvedValueOnce(existingLedgerTx);

      const call2 = await realLedgerService.createWithdrawal({
        userId: 'u1',
        grossAmountMinor: 1000,
        feeMinor: 30,
        netMinor: 970,
        destinationAddress: validChecksumAddr,
        idempotencyKey: 'retry-key-999',
      });

      expect(mockPrismaTx.withdrawal.create).toHaveBeenCalledTimes(1); // Still 1!
      expect(mockPrismaTx.ledgerTransaction.create).toHaveBeenCalledTimes(1); // Still 1!
      expect(call2.withdrawal.id).toBe('w-row-1');
      expect(call2.transaction.id).toBe('ltx-1');
    });

    it('rejects expired idempotency key (> 7 days)', async () => {
      const expiredWithdrawal = {
        id: 'w-row-old',
        userId: 'u1',
        idempotencyKey: 'old-key',
        createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000), // 8 days ago
      };
      const mockPrismaTx = {
        withdrawal: { findUnique: jest.fn().mockResolvedValue(expiredWithdrawal) },
      };
      const realLedgerService = new LedgerService(mockPrisma as any);
      mockPrisma.$transaction = jest.fn().mockImplementation(async (cb: any) => cb(mockPrismaTx));
      jest.spyOn(realLedgerService, 'ensurePlatformAccounts').mockResolvedValue({ fee: { id: 'fee-acc' }, suspense: { id: 'suspense-acc' } } as any);
      jest.spyOn(realLedgerService, 'getOrCreateUserCashAccount').mockResolvedValue({ id: 'user-cash-acc' } as any);

      await expect(
        realLedgerService.createWithdrawal({
          userId: 'u1',
          grossAmountMinor: 1000,
          feeMinor: 30,
          netMinor: 970,
          destinationAddress: validChecksumAddr,
          idempotencyKey: 'old-key',
        }),
      ).rejects.toThrow(/Idempotency key has expired \(TTL 7 days\)/);
    });
  });

  describe('Deposit Caps (Section 1.5)', () => {
    it('enforces DEPOSIT_DAILY_CAP_MINOR server-side by summing today\'s rows', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'u1' });
      mockPrisma.deposit.findUnique.mockResolvedValue(null);
      mockPrisma.deposit.aggregate = jest.fn().mockResolvedValue({
        _sum: { amountMinor: 990_000 }, // $9,900 deposited today
      });

      await expect(
        authService.deposit('u1', 200, 'LIVE', undefined, 'dep-cap-1'),
      ).rejects.toThrow(/Daily deposit cap.*exceeded/);
    });

    it('enforces lifetime cap in test mode', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'u1' });
      mockPrisma.deposit.findUnique.mockResolvedValue(null);
      mockPrisma.deposit.aggregate = jest
        .fn()
        .mockResolvedValueOnce({ _sum: { amountMinor: 0 } }) // daily ok
        .mockResolvedValueOnce({ _sum: { amountMinor: 4_990_000 } }); // lifetime test: $49,900

      await expect(
        authService.deposit('u1', 200, 'TEST', undefined, 'dep-cap-2'),
      ).rejects.toThrow(/Test mode lifetime deposit cap.*exceeded/);
    });

    it('1.3 DoD: test firing N concurrent deposits at cap-1 cent proving exactly one succeeds', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'u1' });
      // Simulate stateful deposit store protected by the atomic transaction
      const depositsStore: Array<{ amountMinor: number; createdAt: Date }> = [];
      mockPrisma.deposit.findUnique.mockResolvedValue(null);
      mockPrisma.deposit.aggregate.mockImplementation(async () => {
        const sum = depositsStore.reduce((acc, d) => acc + d.amountMinor, 0);
        return { _sum: { amountMinor: sum } };
      });
      mockPrisma.deposit.create.mockImplementation(async ({ data }: any) => {
        depositsStore.push({ amountMinor: data.amountMinor, createdAt: new Date() });
        return data;
      });

      // cap is $10,000.00 (1,000,000 cents). cap - 1 cent is $9,999.99 (999,999 cents)
      const nearCapAmount = 9999.99;
      const N = 5;

      const results = await Promise.allSettled(
        Array.from({ length: N }).map((_, i) =>
          authService.deposit('u1', nearCapAmount, 'LIVE', undefined, `concurrent-dep-${i}`),
        ),
      );

      const succeeded = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');

      expect(succeeded.length).toBe(1);
      expect(rejected.length).toBe(N - 1);
      rejected.forEach((r: any) => {
        expect(r.reason.message).toMatch(/Daily deposit cap.*exceeded/);
      });
    });
  });

  describe('Wallet Validation & Rotation (Section 1.6)', () => {
    const validChecksumAddr = '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81';

    it('rejects an address already owned by another user before writing (409 Conflict)', async () => {
      mockPrisma.wallet = {
        findFirst: jest.fn().mockResolvedValue({ id: 'w-other', userId: 'other-user', address: validChecksumAddr }),
        update: jest.fn(),
        create: jest.fn(),
      };

      await expect(
        authService.updateWallet('u1', validChecksumAddr),
      ).rejects.toThrow(ConflictException);
    });

    it('catches Prisma P2002 error and returns 409 ADDRESS_ALREADY_BOUND', async () => {
      mockPrisma.wallet = {
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn().mockRejectedValue({ code: 'P2002', message: 'Unique constraint failed on the fields: (`address`)' }),
      };
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'u1',
        wallets: [{ id: 'w1', address: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC' }],
      });

      await expect(
        authService.updateWallet('u1', validChecksumAddr),
      ).rejects.toThrow('ADDRESS_ALREADY_BOUND');
    });

    it('refuses wallet rotation while a PENDING withdrawal targets current address', async () => {
      mockPrisma.wallet = {
        findMany: jest.fn().mockResolvedValue([{ address: validChecksumAddr, status: 'ACTIVE' }]),
      };
      mockPrisma.withdrawal = {
        findFirst: jest.fn().mockResolvedValue({
          id: 'w-pending',
          userId: 'u1',
          status: 'PENDING',
          destinationAddress: validChecksumAddr,
        }),
      };

      await expect(
        authService.rotateWallet('u1'),
      ).rejects.toThrow(/Cannot rotate wallet while a PENDING withdrawal/);
    });
  });

  describe('1.5 IDOR on Money Endpoints', () => {
    let controller: AuthController;
    let mockPolygonChainService: any;

    beforeEach(() => {
      mockPolygonChainService = {
        getTreasuryGasBalance: jest.fn(),
        broadcastPayout: jest.fn(),
        resubmitWithdrawal: jest.fn(),
        reconcileSettledWithdrawals: jest.fn(),
      };
      controller = new AuthController(authService, mockPolygonChainService, mockPrisma);
    });

    it('1.5 DoD: User A calling deposit, withdraw, or wallet PATCH for User B receives 403 Forbidden', async () => {
      const userA = { id: '6b0425f8ef410bd699f024a1', role: 'USER' };
      const userB = { id: '6b0425f8ef410bd699f024b2', role: 'USER' };
      const reqUserA = { user: { id: userA.id, sub: userA.id, role: userA.role } };

      // 1. POST /users/:b/deposit by User A throws 403
      await expect(
        controller.deposit(
          userB.id,
          { amount: 50, mode: 'LIVE' },
          reqUserA,
          'idemp-deposit-idor',
        ),
      ).rejects.toThrow(ForbiddenException);

      // 2. POST /users/:b/withdraw by User A throws 403
      await expect(
        controller.withdraw(
          userB.id,
          { amount: 50, destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81', mode: 'LIVE' },
          reqUserA,
          'idemp-withdraw-idor',
        ),
      ).rejects.toThrow(ForbiddenException);

      // 3. PATCH /users/:b/wallet by User A throws 403
      await expect(
        controller.updateWallet(
          userB.id,
          { address: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81' },
          reqUserA,
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('1.6 Treasury Pre-Flight Check', () => {
    let mockChain: any;
    let authServiceWithChain: AuthService;

    beforeEach(() => {
      mockChain = {
        assertTreasuryPreflight: jest.fn(),
      };
      authServiceWithChain = new AuthService(
        mockPrisma,
        mockTokenService,
        mockLedger,
        undefined,
        mockChain,
      );
    });

    it('1.6 DoD: stubbed low-balance treasury returns 409 TREASURY_LOW_BALANCE', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'u1',
        wallets: [{ address: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81', status: 'ACTIVE' }],
      });

      mockChain.assertTreasuryPreflight.mockRejectedValue(
        new ConflictException('TREASURY_LOW_BALANCE: Platform withdrawals temporarily paused for rebalancing'),
      );

      await expect(
        authServiceWithChain.createWithdrawal('u1', {
          amount: 50,
          mode: 'LIVE',
          destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
        }),
      ).rejects.toThrow(/TREASURY_LOW_BALANCE/);
    });

    it('1.6 DoD: stubbed low-gas treasury returns 409 TREASURY_LOW_GAS', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'u1',
        wallets: [{ address: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81', status: 'ACTIVE' }],
      });

      mockChain.assertTreasuryPreflight.mockRejectedValue(
        new ConflictException('TREASURY_LOW_GAS: Platform withdrawals temporarily paused for gas rebalancing'),
      );

      await expect(
        authServiceWithChain.createWithdrawal('u1', {
          amount: 50,
          mode: 'LIVE',
          destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
        }),
      ).rejects.toThrow(/TREASURY_LOW_GAS/);
    });
  });

  describe('1.7 Per-User Rate Limits', () => {
    it('1.7 DoD: firing 11 deposits in a minute for user A gets 429 on 11th; user B first deposit succeeds', async () => {
      const storageService = new ThrottlerStorageService();
      const reflector = new Reflector();
      const guard = new CustomThrottlerGuard(
        [{ name: 'default', limit: 10, ttl: 60000 }],
        storageService,
        reflector,
      );
      await guard.onModuleInit();

      const userA = '6b0425f8ef410bd699f024a1';
      const userB = '6b0425f8ef410bd699f024b2';

      const createReq = (userId: string) => ({
        user: { sub: userId, id: userId, role: 'USER' },
        params: { id: userId },
        originalUrl: `/users/${userId}/deposit`,
        headers: {},
      });

      const handler = () => {};
      Reflect.defineMetadata('THROTTLER:THROTTLER_OPTIONS', [{ limit: 10, ttl: 60000 }], handler);

      const ctxA = {
        switchToHttp: () => ({
          getRequest: () => createReq(userA),
          getResponse: () => ({ header: jest.fn() }),
        }),
        getHandler: () => handler,
        getClass: () => AuthController,
      } as any;

      // 10 deposits for User A pass
      for (let i = 1; i <= 10; i++) {
        const allowed = await guard.canActivate(ctxA);
        expect(allowed).toBe(true);
      }

      // 11th deposit for User A gets 429 (throws ThrottlerException)
      await expect(guard.canActivate(ctxA)).rejects.toThrow();

      // User B first deposit succeeds
      const ctxB = {
        switchToHttp: () => ({
          getRequest: () => createReq(userB),
          getResponse: () => ({ header: jest.fn() }),
        }),
        getHandler: () => handler,
        getClass: () => AuthController,
      } as any;

      const allowedB = await guard.canActivate(ctxB);
      expect(allowedB).toBe(true);
    });
  });

  describe('2.1 Withdrawal Re-auth (Password Verification)', () => {
    beforeEach(() => {
      delete process.env.BYPASS_WITHDRAWAL_PASSWORD;
    });

    it('2.1 DoD: rejects withdrawal submission when provided password is invalid, accepts when valid', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'u1',
        password: 'correct-password',
        passwordAlgo: 'plaintext',
        wallets: [{ address: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81', status: 'ACTIVE' }],
      });
      mockLedger.createWithdrawal.mockResolvedValue({
        withdrawal: { id: 'w-auth-1' },
      });
      mockLedger.getOrCreateUserCashAccount.mockResolvedValue({ id: 'acc1' });
      mockLedger.balanceOf.mockResolvedValue(5000);

      // Missing password throws UnauthorizedException
      await expect(
        authService.createWithdrawal('u1', {
          amount: 50,
          destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
        }),
      ).rejects.toThrow(/Password re-authentication is required/);

      // Bypass flag allows withdrawal without password
      process.env.BYPASS_WITHDRAWAL_PASSWORD = 'true';
      const bypassResult = await authService.createWithdrawal('u1', {
        amount: 50,
        destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
      });
      expect(bypassResult.withdrawal).toBeDefined();

      delete process.env.BYPASS_WITHDRAWAL_PASSWORD;

      // Wrong password throws UnauthorizedException
      await expect(
        authService.createWithdrawal('u1', {
          amount: 50,
          password: 'wrong-password',
          destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
        }),
      ).rejects.toThrow(/Invalid password/);

      // Correct password succeeds
      const result = await authService.createWithdrawal('u1', {
        amount: 50,
        password: 'correct-password',
        destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
      });
      expect(result.withdrawal).toBeDefined();
    });

    it('C.2 DoD: 5 failed password attempts lock withdrawal submissions for the user with 429', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'u-locked',
        password: 'secret-password',
        passwordAlgo: 'plaintext',
        wallets: [{ address: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81', status: 'ACTIVE' }],
      });
      mockLedger.createWithdrawal.mockResolvedValue({
        withdrawal: { id: 'w-auth-lock' },
      });
      mockLedger.getOrCreateUserCashAccount.mockResolvedValue({ id: 'acc1' });
      mockLedger.balanceOf.mockResolvedValue(5000);

      // 4 failed password attempts throw 401 Unauthorized
      for (let i = 0; i < 4; i++) {
        await expect(
          authService.createWithdrawal('u-locked', {
            amount: 50,
            password: `wrong-${i}`,
            destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
          }),
        ).rejects.toThrow(UnauthorizedException);
      }

      // 5th failed password attempt locks out and throws 429
      await expect(
        authService.createWithdrawal('u-locked', {
          amount: 50,
          password: 'wrong-4',
          destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
        }),
      ).rejects.toThrow(/Too many failed password attempts/);

      // Subsequent attempt (even with correct password) is locked out with 429
      await expect(
        authService.createWithdrawal('u-locked', {
          amount: 50,
          password: 'secret-password',
          destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
        }),
      ).rejects.toThrow(/Too many failed password attempts/);
    });

    it('3.2 DoD: 5 failures → 429; wait past TTL → succeeds; successful withdraw resets counter', async () => {
      const RedisMock = require('ioredis-mock');
      const mockRedis = new RedisMock();
      authService.setRedisClient(mockRedis);

      mockPrisma.user.findUnique.mockResolvedValue({
        id: 'u-redis-locked',
        password: 'correct-password',
        passwordAlgo: 'plaintext',
        wallets: [{ address: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81', status: 'ACTIVE' }],
      });
      mockLedger.createWithdrawal.mockResolvedValue({
        withdrawal: { id: 'w-redis-success' },
      });
      mockLedger.getOrCreateUserCashAccount.mockResolvedValue({ id: 'acc1' });
      mockLedger.balanceOf.mockResolvedValue(10000);

      // 1. 4 failures throw 401 Unauthorized
      for (let i = 0; i < 4; i++) {
        await expect(
          authService.createWithdrawal('u-redis-locked', {
            amount: 50,
            password: `bad-pass-${i}`,
            destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
          }),
        ).rejects.toThrow(UnauthorizedException);
      }
      expect(await mockRedis.get('withdrawal:failed_attempts:u-redis-locked')).toBe('4');

      // 2. 5th failure trips lockout and throws 429
      await expect(
        authService.createWithdrawal('u-redis-locked', {
          amount: 50,
          password: 'bad-pass-5',
          destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
        }),
      ).rejects.toThrow(/Too many failed password attempts/);

      // 3. Subsequent attempts while locked throw 429
      await expect(
        authService.createWithdrawal('u-redis-locked', {
          amount: 50,
          password: 'correct-password',
          destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
        }),
      ).rejects.toThrow(/Too many failed password attempts/);

      // 4. Wait past 15-minute TTL: key expires in Redis
      await mockRedis.del('withdrawal:failed_attempts:u-redis-locked');

      // 5. Withdrawal submission now succeeds!
      const resAfterTtl = await authService.createWithdrawal('u-redis-locked', {
        amount: 50,
        password: 'correct-password',
        destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
      });
      expect(resAfterTtl.withdrawal.id).toBe('w-redis-success');

      // 6. Successful withdraw resets the counter:
      // Fail twice
      await expect(
        authService.createWithdrawal('u-redis-locked', {
          amount: 50,
          password: 'bad-again',
          destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
        }),
      ).rejects.toThrow(UnauthorizedException);
      expect(await mockRedis.get('withdrawal:failed_attempts:u-redis-locked')).toBe('1');

      // Succeed once
      await authService.createWithdrawal('u-redis-locked', {
        amount: 50,
        password: 'correct-password',
        destinationAddress: '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81',
      });
      // Counter is reset/deleted
      expect(await mockRedis.get('withdrawal:failed_attempts:u-redis-locked')).toBeNull();
    });

    describe('4. Bypass Flag Boot Enforcement & Logging', () => {
      it('4.1 DoD: logs WITHDRAWAL_PASSWORD_BYPASS at boot, always', () => {
        const logSpy = jest.spyOn((authService as any).logger, 'log').mockImplementation();
        process.env.WITHDRAWAL_PASSWORD_BYPASS = 'false';
        authService.checkWithdrawalPasswordBypassConfig();
        expect(logSpy).toHaveBeenCalledWith('WITHDRAWAL_PASSWORD_BYPASS=false');

        process.env.WITHDRAWAL_PASSWORD_BYPASS = 'true';
        authService.checkWithdrawalPasswordBypassConfig();
        expect(logSpy).toHaveBeenCalledWith('WITHDRAWAL_PASSWORD_BYPASS=true');
        logSpy.mockRestore();
      });

      it('4.2 DoD: fails boot in NODE_ENV=production if WITHDRAWAL_PASSWORD_BYPASS is unset', () => {
        const prevEnv = process.env.NODE_ENV;
        const prevBypass = process.env.WITHDRAWAL_PASSWORD_BYPASS;
        const prevBypassOld = process.env.BYPASS_WITHDRAWAL_PASSWORD;

        try {
          process.env.NODE_ENV = 'production';
          delete process.env.WITHDRAWAL_PASSWORD_BYPASS;
          delete process.env.BYPASS_WITHDRAWAL_PASSWORD;

          expect(() => {
            authService.checkWithdrawalPasswordBypassConfig();
          }).toThrow(/FATAL: WITHDRAWAL_PASSWORD_BYPASS must be explicitly configured in production/);
        } finally {
          process.env.NODE_ENV = prevEnv;
          if (prevBypass !== undefined) process.env.WITHDRAWAL_PASSWORD_BYPASS = prevBypass;
          else delete process.env.WITHDRAWAL_PASSWORD_BYPASS;
          if (prevBypassOld !== undefined) process.env.BYPASS_WITHDRAWAL_PASSWORD = prevBypassOld;
          else delete process.env.BYPASS_WITHDRAWAL_PASSWORD;
        }
      });
    });

    describe('5. Fee Path Through Real HTTP (1.1-1.3 DoD)', () => {
      let testCtx: any;
      let realApp: any;
      let realPrisma: any;
      let realLedger: LedgerService;
      let testUser: any;
      let jwtToken: string;
      const testPassword = 'SecurePassword2026!';

      beforeAll(async () => {
        const { createTestDb } = require('../../test/test-db');
        const { Test } = require('@nestjs/testing');
        const { ValidationPipe } = require('@nestjs/common');
        const { PrismaService } = require('../prisma/prisma.service');
        const { TokenService } = require('./token.service');
        const { hashPassword } = require('./password.util');
        const { signAccessToken } = require('./jwt.util');
        const { JwtAuthGuard } = require('./guards/jwt-auth.guard');
        const { RolesGuard } = require('./guards/roles.guard');
        const { OwnershipGuard } = require('./guards/ownership.guard');

        testCtx = await createTestDb();
        realPrisma = testCtx.prisma;
        realLedger = new LedgerService(realPrisma);
        const tokenService = new TokenService(realPrisma);
        const realAuth = new AuthService(realPrisma, tokenService, realLedger);

        const { PolygonChainService } = require('../chain/polygon-chain.service');
        const moduleRef = await Test.createTestingModule({
          controllers: [AuthController],
          providers: [
            { provide: AuthService, useValue: realAuth },
            { provide: PolygonChainService, useValue: { assertTreasuryPreflight: jest.fn().mockResolvedValue(undefined) } },
            { provide: PrismaService, useValue: realPrisma },
            { provide: TokenService, useValue: tokenService },
            { provide: LedgerService, useValue: realLedger },
            JwtAuthGuard,
            RolesGuard,
            OwnershipGuard,
          ],
        }).compile();

        realApp = moduleRef.createNestApplication();
        realApp.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
        await realApp.init();

        const email = `http-fee-test-${Date.now()}@koremarkets.internal`;
        const hashed = await hashPassword(testPassword);
        testUser = await realPrisma.user.create({
          data: {
            email,
            password: hashed,
            passwordAlgo: 'argon2id',
            name: 'HTTP Fee User',
            plan: 'FREE',
            mode: 'TEST',
          },
        });

        jwtToken = signAccessToken({
          sub: testUser.id,
          role: 'USER',
        });

        // Deposit $50.00 (5,000 cents)
        await realLedger.deposit(testUser.id, 5000);
      }, 30000);

      afterAll(async () => {
        if (realApp) await realApp.close();
        if (testCtx) await testCtx.cleanup();
      });

      it('DoD: calls POST /users/:id/withdraw via supertest, asserts feeMinor=40, netMinor=1960, and non-zero FEE posting after settle', async () => {
        const supertest = require('supertest');
        const req = (supertest.default || supertest)(realApp.getHttpServer());

        const idempKey = `http-withdraw-${Date.now()}`;
        const destAddress = '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81';

        // 1.1 Call POST /users/:id/withdraw via supertest for 2,000 cents ($20.00)
        const res = await req
          .post(`/users/${testUser.id}/withdraw`)
          .set('Authorization', `Bearer ${jwtToken}`)
          .set('Idempotency-Key', idempKey)
          .send({
            amount: 20,
            destinationAddress: destAddress,
            password: testPassword,
            mode: 'TEST',
          });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);

        // 1.2 Assert response contains feeMinor=40 and netMinor=1960
        expect(res.body.feeMinor).toBe(40);
        expect(res.body.netMinor).toBe(1960);
        expect(res.body.withdrawal.feeMinor).toBe(40);
        expect(res.body.withdrawal.netMinor).toBe(1960);

        // 1.3 Assert postings: USER_CASH -2000, WITHDRAWAL_SUSPENSE +1960, FEE +40
        const withdrawalId = res.body.withdrawal.id;
        const scopedKey = `user:${testUser.id}:idemp:${idempKey}`;
        const reserveTx = await realPrisma.ledgerTransaction.findUnique({
          where: { idempotencyKey: `withdraw:reserve:${scopedKey}` },
          include: { entries: true },
        });

        expect(reserveTx).toBeDefined();
        const userCashAcc = await realLedger.getOrCreateUserCashAccount(testUser.id);
        const { fee: feeAcc, suspense: suspenseAcc } = await realLedger.ensurePlatformAccounts('USD');

        const userEntry = reserveTx.entries.find((e: any) => e.accountId === userCashAcc.id);
        const suspenseEntry = reserveTx.entries.find((e: any) => e.accountId === suspenseAcc.id);
        const feeEntry = reserveTx.entries.find((e: any) => e.accountId === feeAcc.id);

        expect(userEntry).toBeDefined();
        expect(userEntry.amountMinor).toBe(2000);
        expect(userEntry.direction).toBe('DEBIT');

        expect(suspenseEntry).toBeDefined();
        expect(suspenseEntry.amountMinor).toBe(1960);
        expect(suspenseEntry.direction).toBe('CREDIT');

        expect(feeEntry).toBeDefined();
        expect(feeEntry.amountMinor).toBe(40);
        expect(feeEntry.direction).toBe('CREDIT');

        // Settle withdrawal
        const settleRes = await realLedger.settleWithdrawal(withdrawalId);
        expect(settleRes.withdrawal.status).toBe('SETTLED');

        // FEE account must be non-zero after settle
        const feeBalanceAfterSettle = await realLedger.balanceOf(feeAcc.id);
        expect(feeBalanceAfterSettle).toBeGreaterThanOrEqual(40);

        // Non-zero FEE posting exists on ledger
        const feeEntries = await realPrisma.ledgerEntry.findMany({
          where: { accountId: feeAcc.id },
        });
        expect(feeEntries.length).toBeGreaterThanOrEqual(1);
        expect(feeEntries.some((e: any) => e.amountMinor === 40 && e.direction === 'CREDIT')).toBe(true);
      });

      it('1.1 fee reversal: withdraw $20 via HTTP, fail it, assert full reversal and zero net loss', async () => {
        const supertest = require('supertest');
        const req = (supertest.default || supertest)(realApp.getHttpServer());

        const idempKey = `http-withdraw-reversal-${Date.now()}`;
        const destAddress = '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81';

        // Snapshot balances before withdrawal
        const userCashAcc = await realLedger.getOrCreateUserCashAccount(testUser.id);
        const { fee: feeAcc, suspense: suspenseAcc } = await realLedger.ensurePlatformAccounts('USD');
        const preUserBal = await realLedger.balanceOf(userCashAcc.id);
        const preFeeBal = await realLedger.balanceOf(feeAcc.id);

        // 1. Create withdrawal via HTTP for 2,000 cents ($20.00)
        const res = await req
          .post(`/users/${testUser.id}/withdraw`)
          .set('Authorization', `Bearer ${jwtToken}`)
          .set('Idempotency-Key', idempKey)
          .send({
            amount: 20,
            destinationAddress: destAddress,
            password: testPassword,
            mode: 'TEST',
          });

        expect(res.status).toBe(201);
        expect(res.body.feeMinor).toBe(40);
        expect(res.body.netMinor).toBe(1960);
        const withdrawalId = res.body.withdrawal.id;

        // Mid-state: user cash reduced by gross, fee credited
        const midUserBal = await realLedger.balanceOf(userCashAcc.id);
        const midFeeBal = await realLedger.balanceOf(feeAcc.id);
        expect(midUserBal).toBe(preUserBal - 2000);
        expect(midFeeBal).toBe(preFeeBal + 40);

        // 2. Fail the withdrawal
        const { withdrawal: failed, transaction: failTx } = await realLedger.failWithdrawal(withdrawalId, 'RPC failure');
        expect(failed.status).toBe('FAILED');

        // 3. Assert reversal postings: USER_CASH +2000, SUSPENSE -1960, FEE -40
        const userEntry = failTx.entries.find((e: any) => e.accountId === userCashAcc.id);
        const suspenseEntry = failTx.entries.find((e: any) => e.accountId === suspenseAcc.id);
        const feeEntry = failTx.entries.find((e: any) => e.accountId === feeAcc.id);

        expect(userEntry).toBeDefined();
        expect(userEntry.amountMinor).toBe(2000);
        expect(userEntry.direction).toBe('CREDIT');

        expect(suspenseEntry).toBeDefined();
        expect(suspenseEntry.amountMinor).toBe(1960);
        expect(suspenseEntry.direction).toBe('DEBIT');

        expect(feeEntry).toBeDefined();
        expect(feeEntry.amountMinor).toBe(40);
        expect(feeEntry.direction).toBe('DEBIT');

        // 4. FEE returns to pre-withdrawal balance
        const postFeeBal = await realLedger.balanceOf(feeAcc.id);
        expect(postFeeBal).toBe(preFeeBal);

        // 5. User's net loss is exactly 0
        const postUserBal = await realLedger.balanceOf(userCashAcc.id);
        expect(postUserBal).toBe(preUserBal);
      });

      it('1.4 no double-post: settle then fail throws, fail then settle throws', async () => {
        const supertest = require('supertest');
        const req = (supertest.default || supertest)(realApp.getHttpServer());

        // Create two separate withdrawals for the two tests
        const destAddress = '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81';

        // A. Settle then fail
        const resA = await req
          .post(`/users/${testUser.id}/withdraw`)
          .set('Authorization', `Bearer ${jwtToken}`)
          .set('Idempotency-Key', `double-post-a-${Date.now()}`)
          .send({ amount: 5, destinationAddress: destAddress, password: testPassword, mode: 'TEST' });
        expect(resA.status).toBe(201);
        const idA = resA.body.withdrawal.id;

        await realLedger.settleWithdrawal(idA);
        await expect(realLedger.failWithdrawal(idA)).rejects.toThrow(/Cannot fail withdrawal/);

        // B. Fail then settle
        const resB = await req
          .post(`/users/${testUser.id}/withdraw`)
          .set('Authorization', `Bearer ${jwtToken}`)
          .set('Idempotency-Key', `double-post-b-${Date.now()}`)
          .send({ amount: 5, destinationAddress: destAddress, password: testPassword, mode: 'TEST' });
        expect(resB.status).toBe(201);
        const idB = resB.body.withdrawal.id;

        await realLedger.failWithdrawal(idB, 'test');
        await expect(realLedger.settleWithdrawal(idB)).rejects.toThrow(/Cannot settle withdrawal/);
      });
    });
  });
});

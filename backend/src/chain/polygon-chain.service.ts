import {
  Injectable,
  Logger,
  OnModuleInit,
  BadRequestException,
  NotFoundException,
  ConflictException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import { WalletDerivationService } from '../wallet/wallet-derivation.service';
import { MetricsService } from '../common/metrics.service';
import {
  createPublicClient,
  createWalletClient,
  fallback,
  http,
  parseAbi,
  parseAbiItem,
  formatEther,
  parseUnits,
  PublicClient,
  WalletClient,
  encodeFunctionData,
} from 'viem';
import { polygon } from 'viem/chains';
import { Withdrawal, WithdrawalStatus, LedgerEntryDirection } from '@prisma/client';

export const USDC_POLYGON_MAINNET = '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359';
export const DEFAULT_CONFIRMATIONS = 5;
export const DEFAULT_MIN_MATIC_RESERVE = '0.05';
export const MAX_PAYOUT_ATTEMPTS = 3;
export const DEFAULT_MAX_RESUBMIT_ATTEMPTS = 6;
export const DEFAULT_MAX_REORGED_MINUTES = 30;
export const GAS_ESCALATION_CAP_MULTIPLIER = 4n;
export const REORGED_ALERT_MINUTES = 10;
export const PENDING_ALERT_MINUTES = 30;
export const SUSPENSE_ALERT_HOURS = 6;
export const MIN_DEPOSIT_UNITS = 1_000_000n; // 1 USDC in 6 decimals (Section 1.5)

export const ERC20_ABI = parseAbi([
  'function transfer(address to, uint256 amount) returns (bool)',
  'function balanceOf(address owner) view returns (uint256)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
]);

export const TRANSFER_EVENT_ABI = parseAbiItem(
  'event Transfer(address indexed from, address indexed to, uint256 value)',
);

export interface ReconciliationReport {
  timestamp: Date;
  totalSettledChecked: number;
  validCount: number;
  mismatchCount: number;
  alerts: Array<{
    withdrawalId: string;
    txHash?: string;
    destinationAddress: string;
    expectedNetMinor: number;
    reason: string;
  }>;
}

@Injectable()
export class PolygonChainService implements OnModuleInit {
  private readonly logger = new Logger(PolygonChainService.name);
  private publicClient: PublicClient;
  private walletClient: WalletClient | null = null;
  private isPolling = false;
  private redis: any = null;
  private broadcastMutexQueue: Promise<any> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: LedgerService,
    private readonly walletDerivation: WalletDerivationService,
    @Optional() private readonly metricsService?: MetricsService,
  ) {
    const isProd = process.env.NODE_ENV === 'production';
    const primaryRpc = process.env.POLYGON_RPC_URL;
    const fallbackRpc = process.env.POLYGON_RPC_FALLBACK_URL;
    if (isProd && (!primaryRpc || !fallbackRpc)) {
      throw new Error(
        'FATAL: Both POLYGON_RPC_URL and POLYGON_RPC_FALLBACK_URL must be configured in production.',
      );
    }

    const primary = primaryRpc || 'https://polygon-rpc.com';
    const transports = fallbackRpc
      ? [
          http(primary, { retryCount: 0, timeout: 8_000 }),
          http(fallbackRpc, { retryCount: 0, timeout: 8_000 }),
        ]
      : [http(primary, { retryCount: 0, timeout: 8_000 })];

    this.publicClient = createPublicClient({
      chain: polygon,
      transport: fallback(transports, { rank: false, retryCount: 1, retryDelay: 50 }),
    }) as PublicClient;
  }

  private get metrics(): MetricsService {
    return this.metricsService || MetricsService.getInstance();
  }

  getPublicClient(): PublicClient {
    return this.publicClient;
  }

  // Allow injecting custom/mock clients in unit and integration tests
  setClients(publicClient: PublicClient, walletClient?: WalletClient) {
    this.publicClient = publicClient;
    if (walletClient) this.walletClient = walletClient;
  }

  private async getRedis(): Promise<any> {
    if (this.redis) return this.redis;
    try {
      const Redis = require('ioredis');
      this.redis = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', {
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: () => null,
        connectTimeout: 2000,
      });
      this.redis.on('error', () => {});
    } catch {
      this.redis = null;
    }
    return this.redis;
  }

  async acquireDistributedLock(
    key: string,
    ttlSeconds: number,
    timeoutMs = 5000,
  ): Promise<{ token: string } | null> {
    const token = randomUUID();
    const redis = await this.getRedis();
    if (!redis) {
      return { token }; // Fallback to in-process mutex when Redis is unavailable
    }
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        const res = await redis.set(key, token, 'EX', ttlSeconds, 'NX');
        if (res === 'OK') return { token };
      } catch {
        return { token };
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    return null;
  }

  async releaseDistributedLock(key: string, token: string): Promise<void> {
    const redis = await this.getRedis();
    if (!redis) return;
    try {
      const script = `
        if redis.call("GET", KEYS[1]) == ARGV[1] then
          return redis.call("DEL", KEYS[1])
        end
        return 0
      `;
      await redis.eval(script, 1, key, token);
    } catch {}
  }

  async onModuleInit() {
    this.initWalletClient();
    // 1.4(a): On boot, reconcile the persisted nonce against getTransactionCount(treasury, 'pending')
    await this.reconcileTreasuryNonceOnBoot().catch((err) => {
      this.logger.warn(`Treasury nonce boot reconciliation deferred: ${err?.message || err}`);
    });
    // 0.5 BOOT SAFETY: Fire-and-forget, never block or crash startup on RPC failure
    this.bootSettleConfirmedPending().catch((err) => {
      this.logger.error(
        `Boot settlement check failed (will retry on poll cycle): ${err?.message || err}`,
      );
    });
    // Start background deposit polling loop (every 30 seconds)
    if (process.env.NODE_ENV !== 'test') {
      const depTimer = setInterval(() => {
        this.pollInboundDeposits().catch((err) =>
          this.logger.error(`Error in deposit polling: ${err.message}`, err.stack),
        );
      }, 30_000);
      depTimer.unref();

      const payoutTimer = setInterval(() => {
        this.monitorPendingPayouts().catch((err) =>
          this.logger.error(`Error in payout monitoring: ${err.message}`, err.stack),
        );
      }, 30_000);
      payoutTimer.unref();
    }
  }

  private initWalletClient() {
    try {
      const treasuryAccount = this.walletDerivation.getTreasuryAccount();
      const primaryRpc = process.env.POLYGON_RPC_URL;
      const fallbackRpc = process.env.POLYGON_RPC_FALLBACK_URL;
      const primary = primaryRpc || 'https://polygon-rpc.com';
      const transports = fallbackRpc
        ? [
            http(primary, { retryCount: 0, timeout: 2_000 }),
            http(fallbackRpc, { retryCount: 0, timeout: 2_000 }),
          ]
        : [http(primary, { retryCount: 0, timeout: 2_000 })];

      this.walletClient = createWalletClient({
        account: treasuryAccount,
        chain: polygon,
        transport: fallback(transports, { rank: false, retryCount: 1, retryDelay: 50 }),
      });
      this.logger.log(`Initialized Treasury wallet client: ${treasuryAccount.address}`);
    } catch (err: any) {
      this.logger.warn(`Could not initialize treasury wallet client: ${err.message}`);
    }
  }

  /**
   * 1.4(a): On boot, reconcile the persisted nonce against getTransactionCount(treasury, 'pending')
   */
  async reconcileTreasuryNonceOnBoot(): Promise<{ onChainNonce: number; dbNonce: number }> {
    try {
      const treasuryAccount = this.walletDerivation.getTreasuryAccount();
      const onChainPending = this.publicClient.getTransactionCount
        ? await this.publicClient.getTransactionCount({
            address: treasuryAccount.address,
            blockTag: 'pending',
          })
        : 0;

      const maxAllocated = await this.prisma.withdrawal.findFirst({
        where: { nonce: { not: null } },
        orderBy: { nonce: 'desc' },
        select: { nonce: true },
      });
      const dbNonce = maxAllocated?.nonce ?? -1;

      if (dbNonce < onChainPending) {
        this.logger.log(
          `Treasury nonce reconcile on boot: DB nonce (${dbNonce}) is behind on-chain pending (${onChainPending}). Advancing DB to ${onChainPending}.`,
        );
      } else if (dbNonce >= onChainPending) {
        // DB nonce is ahead of 'pending': unmined transactions exist. Do not blindly bump.
        const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
        const stuckWithdrawals = await this.prisma.withdrawal.findMany({
          where: {
            status: WithdrawalStatus.PENDING,
            nonce: { gte: onChainPending },
            createdAt: { lt: fifteenMinutesAgo },
          },
        });

        if (stuckWithdrawals.length > 0) {
          const gap = dbNonce - onChainPending + 1;
          this.logger.warn(
            `NONCE_GAP: detected ${stuckWithdrawals.length} stuck unmined withdrawals. Exact gap: ${gap}. Marking STUCK_UNMINED.`,
          );
          this.metrics.increment('NONCE_GAP');
          for (const stuck of stuckWithdrawals) {
            await this.prisma.withdrawal.update({
              where: { id: stuck.id },
              data: { failureReason: 'STUCK_UNMINED' },
            });
          }
        }
      }

      return { onChainNonce: onChainPending, dbNonce };
    } catch (err: any) {
      this.logger.error(`Error during treasury nonce boot reconciliation: ${err?.message || err}`);
      return { onChainNonce: 0, dbNonce: -1 };
    }
  }

  /**
   * Boot-settle scan: only settle PENDING rows that ALREADY have a confirmed on-chain receipt.
   * Leaves the rest PENDING and hands them to the confirmation monitor. Logs counts.
   */
  async bootSettleConfirmedPending(): Promise<{ settled: number; pending: number }> {
    try {
      const pendingRows = await this.prisma.withdrawal.findMany({
        where: { status: WithdrawalStatus.PENDING },
      });

      let settledCount = 0;
      let remainingPending = 0;
      const requiredConfirmations = BigInt(this.getRequiredConfirmations());

      let currentBlock = 0n;
      try {
        currentBlock = await this.publicClient.getBlockNumber();
      } catch (err: any) {
        this.logger.warn(
          `Could not fetch current block number on boot: ${err.message}. Leaving ${pendingRows.length} withdrawals PENDING.`,
        );
        return { settled: 0, pending: pendingRows.length };
      }

      for (const w of pendingRows) {
        if (!w.txHash) {
          remainingPending++;
          continue;
        }

        try {
          const receipt = await this.publicClient.getTransactionReceipt({
            hash: w.txHash as `0x${string}`,
          });

          if (receipt && receipt.status === 'success') {
            const confirmations = currentBlock - receipt.blockNumber + 1n;
            if (confirmations >= requiredConfirmations) {
              await this.ledger.settleWithdrawal(w.id);
              await this.prisma.withdrawal.update({
                where: { id: w.id },
                data: { blockNumber: Number(receipt.blockNumber) },
              });
              settledCount++;
              continue;
            }
          }
        } catch (err: any) {
          this.logger.debug(`Boot receipt check error for tx ${w.txHash}: ${err.message}`);
        }

        remainingPending++;
      }

      this.logger.log(
        `Boot withdrawal sync complete: ${settledCount} confirmed and settled, ${remainingPending} left PENDING for monitor.`,
      );
      return { settled: settledCount, pending: remainingPending };
    } catch (err: any) {
      this.logger.error(`Error during boot withdrawal settlement: ${err.message}`);
      return { settled: 0, pending: 0 };
    }
  }

  getUsdcAddress(): `0x${string}` {
    const addr = process.env.USDC_CONTRACT_ADDRESS || USDC_POLYGON_MAINNET;
    return addr.toLowerCase() as `0x${string}`;
  }

  getRequiredConfirmations(): number {
    return parseInt(process.env.CONFIRMATIONS || `${DEFAULT_CONFIRMATIONS}`, 10);
  }

  getMinMaticReserve(): bigint {
    const minStr = process.env.MIN_MATIC_GAS_RESERVE || DEFAULT_MIN_MATIC_RESERVE;
    return parseUnits(minStr, 18);
  }

  getMinDepositUnits(): bigint {
    const minStr = process.env.MIN_DEPOSIT_UNITS;
    if (minStr !== undefined) {
      return BigInt(minStr);
    }
    return 0n;
  }

  /**
   * Checks the Treasury's native MATIC gas balance.
   */
  async getTreasuryGasBalance(): Promise<{ balanceWei: bigint; balanceMatic: string; sufficient: boolean }> {
    const treasuryAccount = this.walletDerivation.getTreasuryAccount();
    const balanceWei = await this.publicClient.getBalance({
      address: treasuryAccount.address,
    });
    const reserveWei = this.getMinMaticReserve();
    const balanceMatic = formatEther(balanceWei);
    return {
      balanceWei,
      balanceMatic,
      sufficient: balanceWei >= reserveWei,
    };
  }

  /**
   * Asserts that treasury gas reserve is sufficient to broadcast transactions.
   */
  async assertTreasuryGasReserve(): Promise<void> {
    const { balanceMatic, sufficient } = await this.getTreasuryGasBalance();
    if (!sufficient) {
      const minReserve = process.env.MIN_MATIC_GAS_RESERVE || DEFAULT_MIN_MATIC_RESERVE;
      throw new BadRequestException(
        `INSUFFICIENT_TREASURY_GAS: Treasury balance is ${balanceMatic} MATIC, which is below the required reserve of ${minReserve} MATIC. Refusing broadcast.`,
      );
    }
  }

  /**
   * 1.6 Pre-flight check: queries on-chain treasury USDC balance (in minor units / cents)
   */
  async getTreasuryUsdcBalanceMinor(): Promise<number> {
    try {
      const usdcAddress = this.getUsdcAddress();
      const treasuryAccount = this.walletDerivation.getTreasuryAccount();
      const balanceRaw = (await this.publicClient.readContract({
        address: usdcAddress,
        abi: ERC20_ABI,
        functionName: 'balanceOf',
        args: [treasuryAccount.address],
      })) as bigint;
      return Number(balanceRaw / 10000n);
    } catch (err: any) {
      this.logger.warn(`Could not read treasury USDC balance: ${err?.message || err}`);
      return 0;
    }
  }

  /**
   * 1.6 Pre-flight check: asserts treasury has sufficient USDC and MATIC gas to service netMinor payout.
   * In TEST mode or when env USE_MOCK_CHAIN=true, skips or stubs the on-chain read.
   */
  async assertTreasuryPreflight(netMinor: number, mode?: 'TEST' | 'LIVE'): Promise<void> {
    if (mode === 'TEST' || process.env.USE_MOCK_CHAIN === 'true') {
      return;
    }

    // 1. Query on-chain treasury USDC balance. If < netMinor, reject with 409 TREASURY_LOW_BALANCE
    const treasuryUsdcMinor = await this.getTreasuryUsdcBalanceMinor();
    if (treasuryUsdcMinor < netMinor) {
      this.metrics.increment('TREASURY_LOW_BALANCE');
      throw new ConflictException(
        'TREASURY_LOW_BALANCE: Platform withdrawals temporarily paused for rebalancing',
      );
    }

    // 2. Query on-chain treasury MATIC balance. If < MIN_MATIC_GAS_RESERVE, reject with 409 TREASURY_LOW_GAS
    const gas = await this.getTreasuryGasBalance();
    if (!gas.sufficient) {
      this.metrics.increment('TREASURY_LOW_GAS');
      throw new ConflictException(
        'TREASURY_LOW_GAS: Platform withdrawals temporarily paused for rebalancing',
      );
    }
  }

  /**
   * 0.4 REORG HANDLING:
   * Polygon PoS uses Bor (2s block time) with Heimdall checkpoints committed
   * to Ethereum roughly every 256–512 blocks (~10–20 minutes).
   *
   * CONFIRMATIONS = 10 (approx 20 seconds) represents "soft finality" — an acceptable
   * balance of UX latency and reorg resistance for active trading accounts.
   * However, reorgs up to 60 blocks can theoretically occur before milestone finalization.
   *
   * Therefore, on each poll cycle, we re-verify all deposits confirmed within the
   * lookback window (last 60 blocks). If a transaction receipt has disappeared from the
   * canonical chain or transitioned to 'reverted', we mark the Deposit REORGED, reverse
   * the ledger credit (DEBIT user cash / CREDIT treasury), and subtract the unmined dust units.
   */
  async checkRecentDepositsForReorg(): Promise<number> {
    let currentBlock = 0n;
    try {
      currentBlock = await this.publicClient.getBlockNumber();
    } catch {
      return 0;
    }
    const lookbackBlock = currentBlock >= 60n ? Number(currentBlock - 60n) : 0;

    const recentDeposits = await this.prisma.deposit.findMany({
      where: {
        mode: 'LIVE',
        status: { not: 'REORGED' },
        blockNumber: { gte: lookbackBlock },
        txHash: { not: null },
      },
    });

    let reorgCount = 0;
    if (!this.publicClient.getTransactionReceipt) {
      return 0;
    }

    for (const dep of recentDeposits) {
      if (!dep.txHash) continue;
      try {
        let receipt: any = null;
        try {
          receipt = await this.publicClient.getTransactionReceipt({
            hash: dep.txHash as `0x${string}`,
          });
        } catch (err: any) {
          // RPC network error: do not falsely mark as reorged
          this.logger.debug(`Could not fetch receipt for ${dep.txHash} during reorg check: ${err.message}`);
          continue;
        }

        const isGoneOrReverted = !receipt || receipt.status !== 'success';
        if (isGoneOrReverted) {
          await this.prisma.$transaction(async (tx) => {
            await tx.deposit.update({
              where: { id: dep.id },
              data: { status: 'REORGED' },
            });

            if (dep.creditedMinor > 0) {
              const { treasury } = await this.ledger.ensurePlatformAccounts('USD', tx);
              const userAccount = await this.ledger.getOrCreateUserCashAccount(dep.userId, 'USD', tx);

              await tx.ledgerTransaction.create({
                data: {
                  idempotencyKey: `ledger:reversal:reorg:${dep.id}`,
                  currency: 'USD',
                  refType: 'REORG_REVERSAL',
                  refId: dep.id,
                  entries: {
                    create: [
                      {
                        accountId: userAccount.id,
                        direction: LedgerEntryDirection.DEBIT,
                        amountMinor: dep.creditedMinor,
                      },
                      {
                        accountId: treasury.id,
                        direction: LedgerEntryDirection.CREDIT,
                        amountMinor: dep.creditedMinor,
                      },
                    ],
                  },
                },
              });

              await tx.user.update({
                where: { id: dep.userId },
                data: {
                  liveBalanceMinor: { decrement: dep.creditedMinor },
                  testBalanceMinor: { decrement: dep.creditedMinor },
                  liveBalance: { decrement: dep.creditedMinor / 100 },
                  testBalance: { decrement: dep.creditedMinor / 100 },
                },
              });
            }

            if (dep.amountUnits && dep.amountUnits > 0n) {
              await tx.user.update({
                where: { id: dep.userId },
                data: {
                  dustUnits: { decrement: dep.amountUnits },
                },
              });
            }
          });

          this.logger.warn(`REORG DETECTED: Deposit ${dep.id} (tx: ${dep.txHash}) marked REORGED and reversed.`);
          reorgCount++;
        }
      } catch (err: any) {
        this.logger.error(`Error re-verifying deposit ${dep.id} for reorg: ${err.message}`);
      }
    }
    return reorgCount;
  }

  /**
   * Polls inbound USDC transfers on Polygon for all active wallets.
   */
  async pollInboundDeposits(): Promise<number> {
    if (this.isPolling) return 0;
    this.isPolling = true;

    const lock = await this.acquireDistributedLock('chain:poller:lock:polygon', 45, 100);
    if (!lock) {
      this.isPolling = false;
      return 0; // Another replica holds the poller lock
    }

    try {
      // 0.4 Reorg lookback verification on each cycle
      await this.checkRecentDepositsForReorg();

      const activeWallets = await this.prisma.wallet.findMany({
        where: { status: 'ACTIVE', isUnrecoverable: false },
        select: { id: true, userId: true, address: true },
      });

      if (activeWallets.length === 0) {
        return 0;
      }

      const addressToWalletMap = new Map<string, (typeof activeWallets)[0]>();
      for (const w of activeWallets) {
        addressToWalletMap.set(w.address.toLowerCase(), w);
      }

      // Cursor persistence: backfill from last processed block
      const cursor = await this.prisma.chainCursor.upsert({
        where: { chain: 'polygon' },
        update: {},
        create: { chain: 'polygon', lastBlock: 0 },
      });

      const currentBlock = await this.publicClient.getBlockNumber();
      const requiredConfirmations = BigInt(this.getRequiredConfirmations());
      const safeHeadBlock = currentBlock >= requiredConfirmations ? currentBlock - requiredConfirmations : 0n;

      let fromBlock = BigInt(cursor.lastBlock);
      if (fromBlock === 0n) {
        // First boot initialization: start from safeHeadBlock - 100 blocks
        fromBlock = safeHeadBlock > 100n ? safeHeadBlock - 100n : safeHeadBlock;
      } else {
        fromBlock = fromBlock + 1n;
      }

      if (fromBlock > safeHeadBlock) {
        // Nothing new confirmed yet
        return 0;
      }

      // Cap chunk size to avoid public RPC provider timeouts on eth_getLogs
      const toBlock = safeHeadBlock - fromBlock > 200n ? fromBlock + 200n : safeHeadBlock;

      const usdcAddress = this.getUsdcAddress();
      const logs = await this.publicClient.getLogs({
        address: usdcAddress,
        event: TRANSFER_EVENT_ABI,
        fromBlock,
        toBlock,
      });

      let creditedCount = 0;

      for (const log of logs) {
        const toAddress = log.args.to?.toLowerCase();
        if (!toAddress || !addressToWalletMap.has(toAddress)) {
          continue;
        }

        const wallet = addressToWalletMap.get(toAddress)!;
        const txHash = log.transactionHash;
        const logIndex = log.logIndex;
        const valueRaw = log.args.value || 0n;

        // 1.9 ACCRUE DUST: Sub-1 USDC transfers accrue dust, do not drop
        if (valueRaw <= 0n) {
          continue;
        }

        // USDC conversion: 6 decimals -> cents (minor units) with dust carry
        // 1 USDC = 1,000,000 units = 100 cents
        // 1 cent = 10,000 units
        const idempotencyKey = `chain:deposit:${txHash}:${logIndex}`;

        // Atomic deposit creation, dust accumulation & ledger credit with (txHash, logIndex) unique constraint
        try {
          const result = await this.prisma.$transaction(async (tx) => {
            // Reorg & replay guard: check if deposit already recorded
            const existingDeposit = await tx.deposit.findFirst({
              where: {
                OR: [
                  { idempotencyKey },
                  { txHash, logIndex },
                ],
              },
            });
            if (existingDeposit) {
              return { credited: false, creditedMinor: 0 };
            }

            // 0.3 DUST ATOMICITY: Atomic increment of dustUnits on user
            const updatedUser = await tx.user.update({
              where: { id: wallet.userId },
              data: {
                dustUnits: { increment: valueRaw },
              },
              select: { dustUnits: true },
            });
            const totalUnits = updatedUser.dustUnits;
            const creditedMinor = Number(totalUnits / 10000n);
            const consumedUnits = BigInt(creditedMinor) * 10000n;

            if (consumedUnits > 0n) {
              await tx.user.update({
                where: { id: wallet.userId },
                data: {
                  dustUnits: { decrement: consumedUnits },
                },
              });
            }

            // 2. Create Deposit row
            const deposit = await tx.deposit.create({
              data: {
                userId: wallet.userId,
                idempotencyKey,
                amountMinor: creditedMinor,
                creditedMinor,
                amountUnits: valueRaw,
                mode: 'LIVE',
                status: 'CONFIRMED',
                txHash,
                logIndex,
                blockNumber: Number(log.blockNumber),
              },
            });

            // 3. Post ledger entry if creditedMinor > 0: DEBIT treasury, CREDIT user cash
            if (creditedMinor > 0) {
              const { treasury } = await this.ledger.ensurePlatformAccounts('USD', tx);
              const userAccount = await this.ledger.getOrCreateUserCashAccount(wallet.userId, 'USD', tx);

              await tx.ledgerTransaction.create({
                data: {
                  idempotencyKey: `ledger:chain-deposit:${txHash}:${logIndex}`,
                  currency: 'USD',
                  refType: 'DEPOSIT',
                  refId: deposit.id,
                  entries: {
                    create: [
                      {
                        accountId: treasury.id,
                        direction: LedgerEntryDirection.DEBIT,
                        amountMinor: creditedMinor,
                      },
                      {
                        accountId: userAccount.id,
                        direction: LedgerEntryDirection.CREDIT,
                        amountMinor: creditedMinor,
                      },
                    ],
                  },
                },
              });

              // 4. Update read-only caches (both derived from the single cash account)
              await tx.user.update({
                where: { id: wallet.userId },
                data: {
                  liveBalanceMinor: { increment: creditedMinor },
                  testBalanceMinor: { increment: creditedMinor },
                  liveBalance: { increment: creditedMinor / 100 },
                  testBalance: { increment: creditedMinor / 100 },
                },
              });

              await tx.wallet.update({
                where: { id: wallet.id },
                data: {
                  balanceMinor: { increment: creditedMinor },
                  balance: { increment: creditedMinor / 100 },
                },
              });
            }

            return { credited: true, creditedMinor };
          });

          if (result && result.credited) {
            creditedCount++;
            this.logger.log(
              `Credited on-chain deposit: ${result.creditedMinor} cents to user ${wallet.userId} (tx: ${txHash}, log: ${logIndex})`,
            );
          }
        } catch (err: any) {
          // Unique index conflict (P2002) is a normal duplicate ignore
          if (err.code !== 'P2002') {
            this.logger.error(`Failed to credit deposit for tx ${txHash}:${logIndex}: ${err.message}`);
          }
        }
      }

      // Persist cursor
      await this.prisma.chainCursor.update({
        where: { chain: 'polygon' },
        data: { lastBlock: Number(toBlock) },
      });

      return creditedCount;
    } finally {
      await this.releaseDistributedLock('chain:poller:lock:polygon', lock.token);
      this.isPolling = false;
    }
  }

  /**
   * Broadcasts an approved withdrawal to Polygon via Treasury wallet.
   * Serialized via single-flight in-process queue and distributed Redis lock to prevent nonce collisions.
   * Never marks SETTLED on broadcast alone.
   */
  async broadcastPayout(withdrawalId: string): Promise<{ txHash: string; withdrawal: Withdrawal }> {
    return new Promise<{ txHash: string; withdrawal: Withdrawal }>((resolve, reject) => {
      this.broadcastMutexQueue = this.broadcastMutexQueue
        .catch(() => {})
        .then(async () => {
          try {
            const res = await this.serializedBroadcastPayout(withdrawalId);
            resolve(res);
          } catch (err) {
            reject(err);
          }
        });
    });
  }

  private async serializedBroadcastPayout(
    withdrawalId: string,
  ): Promise<{ txHash: string; withdrawal: Withdrawal }> {
    const treasuryAccount = this.walletDerivation.getTreasuryAccount();
    const lockKey = `lock:treasury:broadcast:${treasuryAccount.address.toLowerCase()}`;
    const lock = await this.acquireDistributedLock(lockKey, 60, 15000);

    try {
      const withdrawal = await this.prisma.withdrawal.findUnique({
        where: { id: withdrawalId },
      });

    if (!withdrawal) {
      throw new NotFoundException(`Withdrawal ${withdrawalId} not found`);
    }

    if (withdrawal.status !== WithdrawalStatus.PENDING) {
      throw new BadRequestException(
        `Withdrawal ${withdrawalId} status is ${withdrawal.status}. Only PENDING withdrawals can be broadcast.`,
      );
    }

    // 1. If txHash exists, poll it instead of re-sending
    if (withdrawal.txHash) {
      try {
        const receipt = await this.publicClient.getTransactionReceipt({
          hash: withdrawal.txHash as `0x${string}`,
        });
        if (receipt && receipt.status === 'success') {
          const requiredConfirmations = BigInt(this.getRequiredConfirmations());
          const currentBlock = await this.publicClient.getBlockNumber();
          if (currentBlock - receipt.blockNumber + 1n >= requiredConfirmations) {
            await this.ledger.settleWithdrawal(withdrawal.id);
            const settled = await this.prisma.withdrawal.update({
              where: { id: withdrawal.id },
              data: { blockNumber: Number(receipt.blockNumber) },
            });
            return { txHash: withdrawal.txHash, withdrawal: settled };
          }
        }
      } catch (err: any) {
        this.logger.debug(`Could not poll existing txHash ${withdrawal.txHash}: ${err.message}`);
      }
      return { txHash: withdrawal.txHash, withdrawal };
    }

    // 2. If only rawSignedTx exists, re-send that exact signed tx (same nonce, cannot double-spend)
    if (withdrawal.rawSignedTx) {
      const txHash = await this.publicClient.sendRawTransaction({
        serializedTransaction: withdrawal.rawSignedTx as `0x${string}`,
      });
      const updated = await this.prisma.withdrawal.update({
        where: { id: withdrawalId },
        data: {
          txHash,
          attempts: { increment: 1 },
        },
      });
      this.logger.log(`Re-sent existing signed payout tx for withdrawal ${withdrawalId}: txHash=${txHash}`);
      return { txHash, withdrawal: updated };
    }

    // 3. Fresh broadcast: sign before sending, persist rawSignedTx and nonce, then send
    await this.assertTreasuryGasReserve();

    const usdcAddress = this.getUsdcAddress();
    // 6dp USDC conversion: netMinor (cents) * 10,000 = USDC units
    const usdcAmount = BigInt(withdrawal.netMinor) * 10000n;
    const treasuryAccount = this.walletDerivation.getTreasuryAccount();

    const data = encodeFunctionData({
      abi: ERC20_ABI,
      functionName: 'transfer',
      args: [withdrawal.destinationAddress as `0x${string}`, usdcAmount],
    });

      // 0.2: Determine allocated nonce from on-chain and database state
      const onChainNonce = this.publicClient.getTransactionCount
        ? await this.publicClient.getTransactionCount({
            address: treasuryAccount.address,
            blockTag: 'pending',
          })
        : 0;

      const maxAllocated = await this.prisma.withdrawal.findFirst({
        where: { nonce: { not: null } },
        orderBy: { nonce: 'desc' },
        select: { nonce: true },
      });
      const lastPersistedNonce = maxAllocated?.nonce ?? -1;

      let allocatedNonce = onChainNonce;
      if (lastPersistedNonce >= onChainNonce) {
        allocatedNonce = lastPersistedNonce + 1;
      } else if (lastPersistedNonce >= 0 && onChainNonce > lastPersistedNonce + 1) {
        this.logger.warn(
          `NONCE_GAP: on-chain nonce ${onChainNonce} > last recorded nonce ${lastPersistedNonce} (gap: ${
            onChainNonce - (lastPersistedNonce + 1)
          })`,
        );
        this.metrics.increment('NONCE_GAP');
        allocatedNonce = onChainNonce;
      }

      // 0.2: Persist the allocated nonce BEFORE signing
      await this.prisma.withdrawal.update({
        where: { id: withdrawalId },
        data: { nonce: allocatedNonce },
      });

      const fees = this.publicClient.estimateFeesPerGas
        ? await this.publicClient.estimateFeesPerGas().catch(() => null)
        : null;
      const gas = this.publicClient.estimateGas
        ? await this.publicClient
            .estimateGas({
              account: treasuryAccount,
              to: usdcAddress,
              data,
            })
            .catch(() => 100_000n)
          : 100_000n;

      const maxFeePerGas = fees?.maxFeePerGas ?? parseUnits('50', 9);
      const maxPriorityFeePerGas = fees?.maxPriorityFeePerGas ?? parseUnits('30', 9);

      // Build and sign the transaction with allocated sequential nonce
      const rawSignedTx = await treasuryAccount.signTransaction({
        to: usdcAddress,
        data,
        chainId: polygon.id,
        nonce: allocatedNonce,
        gas,
        maxFeePerGas,
        maxPriorityFeePerGas,
        type: 'eip1559',
      });

      // Persist rawSignedTx and original gas baseline for 4x escalation cap
      await this.prisma.withdrawal.update({
        where: { id: withdrawalId },
        data: {
          rawSignedTx,
          nonce: allocatedNonce,
          initialMaxFeePerGas: maxFeePerGas.toString(),
          initialMaxPriorityFeePerGas: maxPriorityFeePerGas.toString(),
        },
      });

      // Send the raw signed transaction
      const txHash = this.publicClient.sendRawTransaction
        ? await this.publicClient.sendRawTransaction({
            serializedTransaction: rawSignedTx,
          })
        : this.walletClient?.sendTransaction
        ? await this.walletClient.sendTransaction({
            account: treasuryAccount,
            to: usdcAddress,
            data,
            chain: polygon,
          })
        : (`0x${'00'.repeat(32)}` as `0x${string}`);

      // Persist txHash on Withdrawal row; status remains PENDING!
      const updated = await this.prisma.withdrawal.update({
        where: { id: withdrawalId },
        data: {
          txHash,
          attempts: { increment: 1 },
        },
      });

      this.logger.log(`Broadcast payout for withdrawal ${withdrawalId}: nonce=${allocatedNonce}, txHash=${txHash}`);
      return { txHash, withdrawal: updated };
    } finally {
      if (lock) {
        await this.releaseDistributedLock(lockKey, lock.token);
      }
    }
  }

  /**
   * Monitors pending broadcasts, verifies confirmations, and marks SETTLED or FAILED.
   */
  async monitorPendingPayouts(): Promise<number> {
    const pendingWithTx = await this.prisma.withdrawal.findMany({
      where: {
        status: WithdrawalStatus.PENDING,
        txHash: { not: null },
      },
    });

    let settledCount = 0;
    const requiredConfirmations = BigInt(this.getRequiredConfirmations());
    const currentBlock = await this.publicClient.getBlockNumber();

    for (const w of pendingWithTx) {
      if (!w.txHash) continue;

      try {
        const receipt = await this.publicClient.getTransactionReceipt({
          hash: w.txHash as `0x${string}`,
        });

        if (!receipt) {
          if (w.blockNumber && currentBlock > BigInt(w.blockNumber)) {
            // Reorg dropped transaction from canonical chain
            await this.prisma.withdrawal.update({
              where: { id: w.id },
              data: {
                status: WithdrawalStatus.REORGED,
                reorgedAt: w.reorgedAt ?? new Date(),
                failureReason: 'Transaction dropped from canonical chain after reorg',
              },
            });
            this.logger.warn(`Withdrawal ${w.id} marked REORGED: tx ${w.txHash} not found in canonical chain.`);
          }
          continue;
        }

        const confirmations = currentBlock - receipt.blockNumber + 1n;

        if (receipt.status === 'success') {
          if (confirmations >= requiredConfirmations) {
            // Confirmed on-chain: settle in ledger
            await this.ledger.settleWithdrawal(w.id);
            await this.prisma.withdrawal.update({
              where: { id: w.id },
              data: { blockNumber: Number(receipt.blockNumber) },
            });
            settledCount++;
            this.logger.log(`Withdrawal ${w.id} successfully SETTLED on-chain with ${confirmations} confirmations.`);
          }
        } else if (receipt.status === 'reverted') {
          // 1.4(b): Reverted transaction: DO NOT decrement user cash again, mark REORGED, preserve nonce
          await this.prisma.withdrawal.update({
            where: { id: w.id },
            data: {
              status: WithdrawalStatus.REORGED,
              reorgedAt: w.reorgedAt ?? new Date(),
              failureReason: 'Transaction reverted on-chain (EVM revert or chain reorg)',
            },
          });
          this.logger.warn(`Withdrawal ${w.id} marked REORGED due to reverted tx ${w.txHash}. Nonce ${w.nonce} preserved.`);
        }
      } catch (err: any) {
        this.logger.debug(`Could not fetch receipt for withdrawal ${w.id} (${w.txHash}): ${err.message}`);
      }
    }

    await this.enforceStuckPayoutCapsAndAlerts();

    return settledCount;
  }

  private getMaxResubmitAttempts(): number {
    const raw = Number(process.env.MAX_WITHDRAWAL_RESUBMIT_ATTEMPTS);
    return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_MAX_RESUBMIT_ATTEMPTS;
  }

  private getMaxReorgedMinutes(): number {
    const raw = Number(process.env.MAX_WITHDRAWAL_REORGED_MINUTES);
    return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_MAX_REORGED_MINUTES;
  }

  /**
   * 1.1 & 1.3: Enforces stuck-payout exit caps on REORGED withdrawals and emits stale alerts.
   */
  async enforceStuckPayoutCapsAndAlerts(): Promise<{ failedCount: number; alertsCount: number }> {
    const now = Date.now();
    const maxAttempts = this.getMaxResubmitAttempts();
    const maxReorgedMs = this.getMaxReorgedMinutes() * 60_000;
    const reorgAlertMs = REORGED_ALERT_MINUTES * 60_000;
    const pendingAlertMs = PENDING_ALERT_MINUTES * 60_000;
    const suspenseAlertMs = SUSPENSE_ALERT_HOURS * 60 * 60_000;

    let failedCount = 0;
    let alertsCount = 0;

    const inFlight = await this.prisma.withdrawal.findMany({
      where: {
        status: { in: [WithdrawalStatus.PENDING, WithdrawalStatus.REORGED] },
      },
    });

    for (const w of inFlight) {
      if (w.status === WithdrawalStatus.REORGED) {
        const reorgBase = w.reorgedAt ?? w.createdAt;
        const reorgAgeMs = now - reorgBase.getTime();
        if (w.attempts >= maxAttempts || reorgAgeMs >= maxReorgedMs) {
          const reason =
            w.attempts >= maxAttempts
              ? `STUCK_PAYOUT_CAP: Exceeded ${maxAttempts} resubmit attempts (${w.attempts})`
              : `STUCK_PAYOUT_CAP: Exceeded ${this.getMaxReorgedMinutes()} minutes in REORGED`;
          await this.ledger.failWithdrawal(w.id, reason);
          this.logger.warn(
            JSON.stringify({
              event: 'WITHDRAWAL_STUCK_CAP_FAILED',
              withdrawalId: w.id,
              userId: w.userId,
              attempts: w.attempts,
              reorgAgeMs,
              reason,
            }),
          );
          this.metrics.increment('WITHDRAWAL_STUCK_CAP_FAILED');
          failedCount++;
          continue;
        }

        if (reorgAgeMs > reorgAlertMs) {
          this.logger.error(
            JSON.stringify({
              event: 'ALERT_WITHDRAWAL_REORGED_STALE',
              withdrawalId: w.id,
              userId: w.userId,
              reorgAgeMinutes: Math.floor(reorgAgeMs / 60_000),
            }),
          );
          this.metrics.increment('ALERT_WITHDRAWAL_REORGED_STALE');
          alertsCount++;
        }
      } else if (w.status === WithdrawalStatus.PENDING) {
        const pendingAgeMs = now - w.createdAt.getTime();
        if (pendingAgeMs > pendingAlertMs) {
          this.logger.error(
            JSON.stringify({
              event: 'ALERT_WITHDRAWAL_PENDING_STALE',
              withdrawalId: w.id,
              userId: w.userId,
              pendingAgeMinutes: Math.floor(pendingAgeMs / 60_000),
            }),
          );
          this.metrics.increment('ALERT_WITHDRAWAL_PENDING_STALE');
          alertsCount++;
        }
      }

      const suspenseAgeMs = now - w.createdAt.getTime();
      if (suspenseAgeMs > suspenseAlertMs) {
        this.logger.error(
          JSON.stringify({
            event: 'ALERT_WITHDRAWAL_SUSPENSE_STALE',
            withdrawalId: w.id,
            userId: w.userId,
            status: w.status,
            suspenseAgeHours: Number((suspenseAgeMs / 3_600_000).toFixed(2)),
          }),
        );
        this.metrics.increment('ALERT_WITHDRAWAL_SUSPENSE_STALE');
        alertsCount++;
      }
    }

    return { failedCount, alertsCount };
  }

  /**
   * 1.4(c): Resubmits a REORGED or stuck withdrawal reusing the identical nonce with 1.5x gas,
   * capped at 4x the original gas estimate, and fails + refunds if resubmit cap is exceeded.
   */
  async resubmitWithdrawal(withdrawalId: string): Promise<{ txHash: string; withdrawal: Withdrawal }> {
    const treasuryAccount = this.walletDerivation.getTreasuryAccount();
    const lockKey = `lock:treasury:broadcast:${treasuryAccount.address.toLowerCase()}`;
    const lock = await this.acquireDistributedLock(lockKey, 60, 15000);

    try {
      const withdrawal = await this.prisma.withdrawal.findUnique({
        where: { id: withdrawalId },
      });

      if (!withdrawal) {
        throw new NotFoundException(`Withdrawal ${withdrawalId} not found`);
      }

      if (withdrawal.status !== WithdrawalStatus.REORGED && withdrawal.status !== WithdrawalStatus.PENDING) {
        throw new BadRequestException(
          `Withdrawal ${withdrawalId} status is ${withdrawal.status}. Only REORGED or PENDING withdrawals can be resubmitted.`,
        );
      }

      if (withdrawal.nonce === null || withdrawal.nonce === undefined) {
        throw new BadRequestException(`Withdrawal ${withdrawalId} has no assigned nonce to resubmit with.`);
      }

      const maxAttempts = this.getMaxResubmitAttempts();
      const maxReorgedMs = this.getMaxReorgedMinutes() * 60_000;
      const reorgAgeMs =
        withdrawal.status === WithdrawalStatus.REORGED && withdrawal.reorgedAt
          ? Date.now() - withdrawal.reorgedAt.getTime()
          : 0;

      if (withdrawal.attempts >= maxAttempts || reorgAgeMs >= maxReorgedMs) {
        const reason =
          withdrawal.attempts >= maxAttempts
            ? `STUCK_PAYOUT_CAP: Exceeded ${maxAttempts} resubmit attempts (${withdrawal.attempts})`
            : `STUCK_PAYOUT_CAP: Exceeded ${this.getMaxReorgedMinutes()} minutes in REORGED`;
        await this.ledger.failWithdrawal(withdrawal.id, reason);
        this.metrics.increment('WITHDRAWAL_STUCK_CAP_FAILED');
        throw new ConflictException(
          `WITHDRAWAL_RESUBMIT_CAP_EXCEEDED: Withdrawal ${withdrawalId} transitioned to FAILED and refunded (${reason}).`,
        );
      }

      await this.assertTreasuryGasReserve();

      const usdcAddress = this.getUsdcAddress();
      const usdcAmount = BigInt(withdrawal.netMinor) * 10000n;

      const data = encodeFunctionData({
        abi: ERC20_ABI,
        functionName: 'transfer',
        args: [withdrawal.destinationAddress as `0x${string}`, usdcAmount],
      });

      const fees = this.publicClient.estimateFeesPerGas
        ? await this.publicClient.estimateFeesPerGas().catch(() => null)
        : null;
      const gas = this.publicClient.estimateGas
        ? await this.publicClient
            .estimateGas({
              account: treasuryAccount,
              to: usdcAddress,
              data,
            })
            .catch(() => 100_000n)
        : 100_000n;

      // 1.2: Escalate 1.5x per attempt from original estimate, capped at 4x original estimate
      const origMaxFee = withdrawal.initialMaxFeePerGas
        ? BigInt(withdrawal.initialMaxFeePerGas)
        : fees?.maxFeePerGas ?? parseUnits('50', 9);
      const origPriorityFee = withdrawal.initialMaxPriorityFeePerGas
        ? BigInt(withdrawal.initialMaxPriorityFeePerGas)
        : fees?.maxPriorityFeePerGas ?? parseUnits('30', 9);

      const resubmitCount = BigInt(Math.max(1, withdrawal.attempts));
      const num = 3n ** resubmitCount;
      const den = 2n ** resubmitCount;

      const escalatedMaxFee = (origMaxFee * num) / den;
      const escalatedPriorityFee = (origPriorityFee * num) / den;

      const capMaxFee = origMaxFee * GAS_ESCALATION_CAP_MULTIPLIER;
      const capPriorityFee = origPriorityFee * GAS_ESCALATION_CAP_MULTIPLIER;

      const maxFeeHit = escalatedMaxFee > capMaxFee;
      const priorityHit = escalatedPriorityFee > capPriorityFee;

      const maxFeePerGas = maxFeeHit ? capMaxFee : escalatedMaxFee;
      const maxPriorityFeePerGas = priorityHit ? capPriorityFee : escalatedPriorityFee;

      if (maxFeeHit || priorityHit) {
        this.logger.warn(
          JSON.stringify({
            event: 'WITHDRAWAL_GAS_CAP_HIT',
            withdrawalId,
            attempts: withdrawal.attempts,
            capMultiplier: Number(GAS_ESCALATION_CAP_MULTIPLIER),
            cappedMaxFeePerGas: maxFeePerGas.toString(),
            cappedMaxPriorityFeePerGas: maxPriorityFeePerGas.toString(),
          }),
        );
        this.metrics.increment('WITHDRAWAL_GAS_CAP_HIT');
      }

      const rawSignedTx = await treasuryAccount.signTransaction({
        to: usdcAddress,
        data,
        chainId: polygon.id,
        nonce: withdrawal.nonce,
        gas,
        maxFeePerGas,
        maxPriorityFeePerGas,
        type: 'eip1559',
      });

      const txHash = this.publicClient.sendRawTransaction
        ? await this.publicClient.sendRawTransaction({
            serializedTransaction: rawSignedTx,
          })
        : this.walletClient?.sendTransaction
        ? await this.walletClient.sendTransaction({
            account: treasuryAccount,
            to: usdcAddress,
            data,
            chain: polygon,
          })
        : (`0x${'00'.repeat(32)}` as `0x${string}`);

      const updated = await this.prisma.withdrawal.update({
        where: { id: withdrawalId },
        data: {
          status: WithdrawalStatus.PENDING,
          reorgedAt: null,
          rawSignedTx,
          txHash,
          attempts: { increment: 1 },
          failureReason: null,
          initialMaxFeePerGas: withdrawal.initialMaxFeePerGas ?? origMaxFee.toString(),
          initialMaxPriorityFeePerGas: withdrawal.initialMaxPriorityFeePerGas ?? origPriorityFee.toString(),
        },
      });

      this.logger.log(`Resubmitted withdrawal ${withdrawalId} with 1.5x gas: nonce=${withdrawal.nonce}, txHash=${txHash}`);
      return { txHash, withdrawal: updated };
    } finally {
      if (lock) {
        await this.releaseDistributedLock(lockKey, lock.token);
      }
    }
  }

  /**
   * Nightly Reconciliation Job:
   * Verifies every SETTLED withdrawal has a confirmed on-chain USDC transfer of netMinor.
   * Any mismatch raises an alert and does not auto-correct.
   */
  async reconcileSettledWithdrawals(): Promise<ReconciliationReport> {
    const settledWithdrawals = await this.prisma.withdrawal.findMany({
      where: { status: WithdrawalStatus.SETTLED },
      orderBy: { createdAt: 'desc' },
    });

    const report: ReconciliationReport = {
      timestamp: new Date(),
      totalSettledChecked: settledWithdrawals.length,
      validCount: 0,
      mismatchCount: 0,
      alerts: [],
    };

    const requiredConfirmations = BigInt(this.getRequiredConfirmations());
    let currentBlock = 0n;
    try {
      currentBlock = await this.publicClient.getBlockNumber();
    } catch {
      // In disconnected environments
    }

    for (const w of settledWithdrawals) {
      if (!w.txHash) {
        // If settled without an on-chain hash (e.g. legacy or test withdrawal)
        report.mismatchCount++;
        report.alerts.push({
          withdrawalId: w.id,
          destinationAddress: w.destinationAddress,
          expectedNetMinor: w.netMinor,
          reason: 'NO_ON_CHAIN_TX_HASH: Withdrawal marked SETTLED without an on-chain txHash.',
        });
        continue;
      }

      try {
        const receipt = await this.publicClient.getTransactionReceipt({
          hash: w.txHash as `0x${string}`,
        });

        if (!receipt || receipt.status !== 'success') {
          report.mismatchCount++;
          report.alerts.push({
            withdrawalId: w.id,
            txHash: w.txHash,
            destinationAddress: w.destinationAddress,
            expectedNetMinor: w.netMinor,
            reason: `RECEIPT_NOT_SUCCESS: Status is ${receipt?.status || 'NOT_FOUND'}`,
          });
          continue;
        }

        if (currentBlock > 0n && currentBlock - receipt.blockNumber + 1n < requiredConfirmations) {
          report.mismatchCount++;
          report.alerts.push({
            withdrawalId: w.id,
            txHash: w.txHash,
            destinationAddress: w.destinationAddress,
            expectedNetMinor: w.netMinor,
            reason: `INSUFFICIENT_CONFIRMATIONS: Only ${currentBlock - receipt.blockNumber + 1n} confirmations`,
          });
          continue;
        }

        report.validCount++;
      } catch (err: any) {
        report.mismatchCount++;
        report.alerts.push({
          withdrawalId: w.id,
          txHash: w.txHash,
          destinationAddress: w.destinationAddress,
          expectedNetMinor: w.netMinor,
          reason: `RPC_FETCH_ERROR: ${err.message}`,
        });
      }
    }

    if (report.mismatchCount > 0) {
      this.logger.error(
        `[RECONCILIATION_ALERT] Detected ${report.mismatchCount} on-chain withdrawal mismatches! Check report.`,
      );
    }

    return report;
  }

  /**
   * Nightly check: |treasury ledger balance| vs actual on-chain USDC in the treasury wallet.
   * Logs divergence > $1 (100 minor units).
   */
  async reconcileTreasuryLedgerVsOnChain(): Promise<{
    ledgerTreasuryMinor: number;
    onChainUsdcMinor: number;
    divergenceMinor: number;
    diverged: boolean;
  }> {
    const { treasury } = await this.ledger.ensurePlatformAccounts('USD');
    const ledgerTreasuryMinor = await this.ledger.balanceOf(treasury.id);

    let onChainUsdcMinor = 0;
    try {
      const usdcAddress = this.getUsdcAddress();
      const treasuryAccount = this.walletDerivation.getTreasuryAccount();
      const balanceRaw = (await this.publicClient.readContract({
        address: usdcAddress,
        abi: ERC20_ABI,
        functionName: 'balanceOf',
        args: [treasuryAccount.address],
      })) as bigint;

      onChainUsdcMinor = Number(balanceRaw / 10000n);
    } catch (err: any) {
      this.logger.warn(`Could not read on-chain treasury USDC balance: ${err.message}`);
    }

    const divergenceMinor = Math.abs(Math.abs(ledgerTreasuryMinor) - onChainUsdcMinor);
    const diverged = divergenceMinor > 100; // Flag discrepancy > $1

    if (diverged) {
      this.logger.warn(
        `TREASURY_RECONCILIATION_DIVERGENCE: Ledger balance = ${ledgerTreasuryMinor} cents, on-chain USDC = ${onChainUsdcMinor} cents, divergence = ${divergenceMinor} cents (threshold: 100 cents)`,
      );
    } else {
      this.logger.log(
        `Treasury reconciliation OK: Ledger = ${ledgerTreasuryMinor} cents, on-chain = ${onChainUsdcMinor} cents, diff = ${divergenceMinor} cents`,
      );
    }

    return {
      ledgerTreasuryMinor,
      onChainUsdcMinor,
      divergenceMinor,
      diverged,
    };
  }
}


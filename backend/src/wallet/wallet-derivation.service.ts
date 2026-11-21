import { Injectable, Logger, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { mnemonicToAccount, privateKeyToAccount, PrivateKeyAccount, HDAccount } from 'viem/accounts';
import { Wallet, Prisma } from '@prisma/client';
import { encryptPrivateKey, decryptPrivateKey } from './wallet-crypto';

export const DEFAULT_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
export const DEFAULT_DERIVATION_BASE = "m/44'/60'/0'/0";

@Injectable()
export class WalletDerivationService {
  private readonly logger = new Logger(WalletDerivationService.name);

  constructor(private readonly prisma: PrismaService) {}

  getMnemonic(): string {
    return process.env.WALLET_MNEMONIC || DEFAULT_MNEMONIC;
  }

  getBasePath(): string {
    return process.env.WALLET_DERIVATION_BASE || DEFAULT_DERIVATION_BASE;
  }

  async getNextDerivationIndex(tx?: Prisma.TransactionClient): Promise<number> {
    const client = tx || this.prisma;
    const counter = await client.walletCounter.upsert({
      where: { name: 'wallet_derivation' },
      update: { lastIndex: { increment: 1 } },
      create: { name: 'wallet_derivation', lastIndex: 1 },
    });
    return counter.lastIndex;
  }

  deriveKeypair(index: number): { address: string; privateKeyHex: string; derivationIndex: number } {
    const mnemonic = this.getMnemonic();
    const basePath = this.getBasePath();
    const path = `${basePath}/${index}`;

    const account = mnemonicToAccount(mnemonic, { path: path as any });
    const hdKey = account.getHdKey();
    if (!hdKey || !hdKey.privateKey) {
      throw new Error(`Failed to derive private key for path ${path}`);
    }

    const privateKeyHex = `0x${Buffer.from(hdKey.privateKey).toString('hex')}`;
    return {
      address: account.address,
      privateKeyHex,
      derivationIndex: index,
    };
  }

  async createDerivedWallet(userId: string, tx?: Prisma.TransactionClient): Promise<Wallet> {
    const client = tx || this.prisma;
    const index = await this.getNextDerivationIndex(client);
    const { address, privateKeyHex, derivationIndex } = this.deriveKeypair(index);

    const encryptedPrivateKey = encryptPrivateKey(privateKeyHex);

    const wallet = await client.wallet.create({
      data: {
        userId,
        address,
        derivationIndex,
        encryptedPrivateKey,
        isUnrecoverable: false,
        status: 'ACTIVE',
        balanceMinor: 0,
      },
    });

    return wallet;
  }

  async rotateWallet(userId: string): Promise<Wallet> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { wallets: true },
    });
    if (!user) {
      throw new NotFoundException(`User ${userId} not found`);
    }

    const index = await this.getNextDerivationIndex();
    const { address, privateKeyHex, derivationIndex } = this.deriveKeypair(index);
    const encryptedPrivateKey = encryptPrivateKey(privateKeyHex);

    const existingWallet = user.wallets?.[0];
    let wallet: Wallet;

    if (existingWallet) {
      wallet = await this.prisma.wallet.update({
        where: { id: existingWallet.id },
        data: {
          address,
          derivationIndex,
          encryptedPrivateKey,
          isUnrecoverable: false,
          status: 'ACTIVE',
        },
      });
    } else {
      wallet = await this.prisma.wallet.create({
        data: {
          userId,
          address,
          derivationIndex,
          encryptedPrivateKey,
          isUnrecoverable: false,
          status: 'ACTIVE',
          balanceMinor: 0,
        },
      });
    }

    return wallet;
  }

  async getDecryptedPrivateKey(walletIdOrAddress: string): Promise<string> {
    const wallet = await this.prisma.wallet.findFirst({
      where: {
        OR: [{ id: walletIdOrAddress }, { address: walletIdOrAddress }],
      },
    });

    if (!wallet) {
      throw new NotFoundException(`Wallet not found: ${walletIdOrAddress}`);
    }

    if (wallet.isUnrecoverable || !wallet.encryptedPrivateKey) {
      throw new BadRequestException(
        `DEPOSIT_ADDRESS_UNRECOVERABLE: Wallet ${wallet.address} private key is unrecoverable. Rotate address before signing.`,
      );
    }

    return decryptPrivateKey(wallet.encryptedPrivateKey);
  }

  getTreasuryAccount(): HDAccount | PrivateKeyAccount {
    const customKey = process.env.TREASURY_PRIVATE_KEY;
    if (customKey && customKey.startsWith('0x') && customKey.length === 66) {
      return privateKeyToAccount(customKey as `0x${string}`);
    }

    // Default treasury derivation path: index 0
    const mnemonic = this.getMnemonic();
    const basePath = this.getBasePath();
    const path = `${basePath}/0`;
    return mnemonicToAccount(mnemonic, { path: path as any });
  }
}

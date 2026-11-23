import { z } from 'zod';
import { isValidChecksumAddress } from '../../common/address.util';

export const SignupSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  email: z.string().email('Invalid email address'),
  password: z.string().optional(),
  plan: z.string().optional(),
});
export type SignupDto = z.infer<typeof SignupSchema>;

export const LoginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().optional(),
});
export type LoginDto = z.infer<typeof LoginSchema>;

export const RefreshSchema = z.object({
  refreshToken: z.string().optional(),
}).optional();
export type RefreshDto = z.infer<typeof RefreshSchema>;

export const LogoutSchema = z.object({
  refreshToken: z.string().optional(),
}).optional();
export type LogoutDto = z.infer<typeof LogoutSchema>;

export const UpdateModeSchema = z.object({
  mode: z.enum(['TEST', 'LIVE']),
});
export type UpdateModeDto = z.infer<typeof UpdateModeSchema>;

export const UpdatePlanSchema = z.object({
  plan: z.string().min(1, 'Plan is required'),
  txHash: z.string().optional(),
});
export type UpdatePlanDto = z.infer<typeof UpdatePlanSchema>;

export const DepositSchema = z.object({
  amount: z.number().positive('Deposit amount must be positive'),
  mode: z.enum(['TEST', 'LIVE']),
  txHash: z.string().optional(),
});
export type DepositDto = z.infer<typeof DepositSchema>;

export const WithdrawSchema = z.object({
  amount: z.number().positive('Withdrawal amount must be positive'),
  destinationAddress: z
    .string()
    .min(1, 'destinationAddress is required')
    .refine((val) => val !== '0x0000000000000000000000000000000000000000', {
      message: 'Zero address is not permitted as a withdrawal destination',
    })
    .refine((val) => isValidChecksumAddress(val), {
      message: 'destinationAddress must be a valid EIP-55 checksummed Ethereum/Polygon address',
    }),
  mode: z.enum(['TEST', 'LIVE']).optional(),
  password: z.string().optional(),
});
export type WithdrawDto = z.infer<typeof WithdrawSchema>;

export const AdminUpdateUserSchema = z.object({
  plan: z.string().optional(),
  mode: z.enum(['TEST', 'LIVE']).optional(),
  testBalance: z.number().optional(),
  liveBalance: z.number().optional(),
  testBalanceMinor: z.number().int().optional(),
  liveBalanceMinor: z.number().int().optional(),
  reason: z.string().optional(),
});
export type AdminUpdateUserDto = z.infer<typeof AdminUpdateUserSchema>;

export const ConnectWalletSchema = z.object({
  address: z.string().min(1, 'Wallet address is required'),
});
export type ConnectWalletDto = z.infer<typeof ConnectWalletSchema>;

import { z } from 'zod';

export const CreateInvoiceSchema = z.object({
  plan: z.enum(['PREMIUM', 'PREMIUM_PLUS'], {
    message: 'Plan must be either PREMIUM or PREMIUM_PLUS',
  }),
  months: z
    .union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)])
    .refine((val) => [1, 3, 6, 12].includes(val), {
      message: 'Prepaid months must be 1, 3, 6, or 12',
    }),
});

export type CreateInvoiceDto = z.infer<typeof CreateInvoiceSchema>;

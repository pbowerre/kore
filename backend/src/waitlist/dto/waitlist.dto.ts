import { z } from 'zod';

export const JoinWaitlistSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  email: z.string().email('Invalid email address'),
  referredBy: z.string().optional(),
});

export type JoinWaitlistDto = z.infer<typeof JoinWaitlistSchema>;

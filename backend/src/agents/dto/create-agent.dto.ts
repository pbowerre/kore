import { z } from 'zod';

export const CreateAgentSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  slug: z.string().optional(),
  description: z.string().optional(),
  role: z.enum(['TRADING', 'ANALYSIS', 'ARBITRAGE', 'SENTINEL']).optional(),
  specialty: z.enum(['PREDICTION', 'ARBITRAGE', 'MOMENTUM', 'VALUE', 'RISK']).optional(),
  marketCategories: z.union([z.string(), z.array(z.string())]).optional(),
  minProbabilityEdge: z.number().min(0).max(100).optional(),
  minConfidence: z.number().min(0).max(100).optional(),
  liquidityPreference: z.string().optional(),
  maxPositionSize: z.number().positive().optional(),
  maxDailyLoss: z.number().positive().optional(),
  maxDrawdown: z.number().min(0).max(100).optional(),
  maxOpenPositions: z.number().int().positive().optional(),
  ownerId: z.string().optional(),
  userId: z.string().optional(),
});

export type CreateAgentDto = z.infer<typeof CreateAgentSchema>;

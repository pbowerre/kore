import { z } from 'zod';

export const SimulateAgentSchema = z.object({
  userId: z.string().optional(),
  idempotencyKey: z.string().optional(),
}).optional();

export type SimulateAgentDto = z.infer<typeof SimulateAgentSchema>;

export const DeployAgentSchema = z.object({
  allocatedCapital: z.number().positive('Allocated capital must be a positive number'),
  maxPositionSize: z.number().positive().optional(),
  executionMode: z.enum(['PAPER', 'LIVE']).optional(),
  userId: z.string().optional(),
});

export type DeployAgentDto = z.infer<typeof DeployAgentSchema>;

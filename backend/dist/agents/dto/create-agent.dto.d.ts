import { z } from 'zod';
export declare const CreateAgentSchema: z.ZodObject<{
    name: z.ZodString;
    slug: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodString>;
    role: z.ZodOptional<z.ZodEnum<{
        TRADING: "TRADING";
        ARBITRAGE: "ARBITRAGE";
        ANALYSIS: "ANALYSIS";
        SENTINEL: "SENTINEL";
    }>>;
    specialty: z.ZodOptional<z.ZodEnum<{
        ARBITRAGE: "ARBITRAGE";
        MOMENTUM: "MOMENTUM";
        PREDICTION: "PREDICTION";
        VALUE: "VALUE";
        RISK: "RISK";
    }>>;
    marketCategories: z.ZodOptional<z.ZodUnion<readonly [z.ZodString, z.ZodArray<z.ZodString>]>>;
    minProbabilityEdge: z.ZodOptional<z.ZodNumber>;
    minConfidence: z.ZodOptional<z.ZodNumber>;
    liquidityPreference: z.ZodOptional<z.ZodString>;
    maxPositionSize: z.ZodOptional<z.ZodNumber>;
    maxDailyLoss: z.ZodOptional<z.ZodNumber>;
    maxDrawdown: z.ZodOptional<z.ZodNumber>;
    maxOpenPositions: z.ZodOptional<z.ZodNumber>;
    ownerId: z.ZodOptional<z.ZodString>;
    userId: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export type CreateAgentDto = z.infer<typeof CreateAgentSchema>;

import { z } from 'zod';

export const envSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z
    .string({ error: 'REDIS_URL is required. Start Redis with: docker compose up -d' })
    .min(1, 'REDIS_URL is required. Start Redis with: docker compose up -d'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET is required and must be at least 32 characters long'),
  PORT: z.string().optional().default('3000'),
  ADMIN_SECRET: z.string().optional().default('koreai-admin-secret-2026'),
  CORS_ORIGIN: z.string().optional(),
  COOKIE_CROSS_SITE: z.string().optional().default('false'),
  NODE_ENV: z.string().optional().default('development'),
  GROQ_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  LLM_PRIMARY: z.string().optional(),
  LLM_SECONDARY: z.string().optional(),
  LLM_TERTIARY: z.string().optional(),
  NOWPAYMENTS_API_KEY: z.string().optional().default('sandbox-test-api-key'),
  NOWPAYMENTS_IPN_SECRET: z.string().optional().default('sandbox-test-ipn-secret'),
  NOWPAYMENTS_SANDBOX: z.string().optional().default('true'),
  NOWPAYMENTS_IPN_URL: z.string().url().optional(),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(env: Record<string, any> = process.env): EnvConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const formatted = result.error.issues.map((e) => `${e.path.join('.')}: ${e.message}`).join(', ');
    throw new Error(`Environment validation failed: ${formatted}`);
  }
  return result.data;
}

import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { CircuitBreaker } from '../common/circuit-breaker';

export const AgentDecisionSchema = z.object({
  action: z.enum(['BUY_YES', 'BUY_NO', 'HOLD']),
  confidence: z.number().min(0).max(100),
  estimatedProbability: z.number().min(0).max(1),
  rationale: z.string().max(300),
});

export type AgentDecision = z.infer<typeof AgentDecisionSchema>;

/**
 * Formats Zod validation issues into clean field-level error messages:
 * e.g. "confidence": expected number, got string
 * (not a stringified ZodError)
 */
export function formatZodFieldErrors(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const field = issue.path.join('.') || 'root';
      if (issue.code === 'invalid_type') {
        const received =
          (issue as any).received ||
          issue.message.match(/received (\w+)/)?.[1] ||
          'unknown';
        return `"${field}": expected ${issue.expected}, got ${received}`;
      }
      return `"${field}": ${issue.message}`;
    })
    .join('\n');
}

export interface StructuredCallResult {
  decision: AgentDecision | null;
  failureCode?: 'LLM_SCHEMA_FAILURE' | 'LLM_UNAVAILABLE';
  fieldErrors?: string;
  attempts: number;
}

@Injectable()
export class StructuredOutputService {
  private readonly logger = new Logger(StructuredOutputService.name);

  /**
   * Generates a structured AgentDecision from an LLM with Zod validation,
   * single retry with field-level errors on Zod failure, and fallback to deterministic.
   */
  async generateDecision(
    model: string,
    systemPrompt: string,
    userPrompt: string,
    circuitBreaker?: CircuitBreaker,
    timeoutMs: number = 8000,
  ): Promise<StructuredCallResult> {
    const isGoogle = model.includes('gemini');
    const provider = isGoogle ? 'google' : 'groq';

    if (circuitBreaker && !circuitBreaker.canExecute(provider, model)) {
      return { decision: null, failureCode: 'LLM_UNAVAILABLE', attempts: 0 };
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Attempt 1: Schema-constrained structured output
    // Groq: json_schema without strict
    // Gemini: native responseSchema with responseMimeType
    // ─────────────────────────────────────────────────────────────────────────
    let firstRawText: string | null = null;
    try {
      firstRawText = isGoogle
        ? await this.callGemini(model, systemPrompt, userPrompt, { useSchema: true }, timeoutMs)
        : await this.callGroq(model, systemPrompt, userPrompt, { mode: 'json_schema' }, timeoutMs);
    } catch (err: any) {
      this.logger.warn(`Attempt 1 failed for [${provider}/${model}]: ${err.message}`);
      if (circuitBreaker) circuitBreaker.recordFailure(provider, model);
      return { decision: null, failureCode: 'LLM_UNAVAILABLE', attempts: 1 };
    }

    if (!firstRawText) {
      if (circuitBreaker) circuitBreaker.recordFailure(provider, model);
      return { decision: null, failureCode: 'LLM_UNAVAILABLE', attempts: 1 };
    }

    // Parse JSON
    let parsed1: any;
    try {
      parsed1 = JSON.parse(firstRawText);
    } catch {
      parsed1 = null;
    }

    // Validate with Zod
    if (parsed1) {
      const zodResult1 = AgentDecisionSchema.safeParse(parsed1);
      if (zodResult1.success) {
        if (circuitBreaker) circuitBreaker.recordSuccess(provider, model);
        return { decision: zodResult1.data, attempts: 1 };
      }

      // Zod validation failed — extract field-level errors
      const fieldErrors = formatZodFieldErrors(zodResult1.error);
      this.logger.warn(`Zod schema validation failed on attempt 1 for [${provider}/${model}]:\n${fieldErrors}`);

      // ───────────────────────────────────────────────────────────────────────
      // Attempt 2 (Retry): Swap to json_object and append field-level errors
      // ───────────────────────────────────────────────────────────────────────
      const retryUserPrompt = `${userPrompt}\n\nPrevious response failed validation with errors:\n${fieldErrors}\nRespond with valid JSON strictly matching the schema.`;

      let retryRawText: string | null = null;
      try {
        retryRawText = isGoogle
          ? await this.callGemini(model, systemPrompt, retryUserPrompt, { useSchema: false }, timeoutMs)
          : await this.callGroq(model, systemPrompt, retryUserPrompt, { mode: 'json_object' }, timeoutMs);
      } catch (err: any) {
        this.logger.warn(`Attempt 2 retry failed for [${provider}/${model}]: ${err.message}`);
        if (circuitBreaker) circuitBreaker.recordFailure(provider, model);
        return { decision: null, failureCode: 'LLM_SCHEMA_FAILURE', fieldErrors, attempts: 2 };
      }

      if (!retryRawText) {
        if (circuitBreaker) circuitBreaker.recordFailure(provider, model);
        return { decision: null, failureCode: 'LLM_SCHEMA_FAILURE', fieldErrors, attempts: 2 };
      }

      let parsed2: any;
      try {
        parsed2 = JSON.parse(retryRawText);
      } catch {
        parsed2 = null;
      }

      if (parsed2) {
        const zodResult2 = AgentDecisionSchema.safeParse(parsed2);
        if (zodResult2.success) {
          if (circuitBreaker) circuitBreaker.recordSuccess(provider, model);
          return { decision: zodResult2.data, attempts: 2 };
        }
        const fieldErrors2 = formatZodFieldErrors(zodResult2.error);
        return { decision: null, failureCode: 'LLM_SCHEMA_FAILURE', fieldErrors: fieldErrors2, attempts: 2 };
      }

      return { decision: null, failureCode: 'LLM_SCHEMA_FAILURE', fieldErrors, attempts: 2 };
    }

    return { decision: null, failureCode: 'LLM_SCHEMA_FAILURE', attempts: 1 };
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Groq Call
  // ─────────────────────────────────────────────────────────────────────────────
  private async callGroq(
    model: string,
    systemPrompt: string,
    userPrompt: string,
    options: { mode: 'json_schema' | 'json_object' },
    timeoutMs: number,
  ): Promise<string | null> {
    const apiKey = process.env.GROQ_API_KEY || process.env.groq_api_key;
    if (!apiKey) return null;

    let response_format: any;
    if (options.mode === 'json_schema') {
      // Groq json_schema WITHOUT strict
      response_format = {
        type: 'json_schema',
        json_schema: {
          name: 'agent_decision',
          schema: {
            type: 'object',
            properties: {
              action: { type: 'string', enum: ['BUY_YES', 'BUY_NO', 'HOLD'] },
              confidence: { type: 'number' },
              estimatedProbability: { type: 'number' },
              rationale: { type: 'string' },
            },
            required: ['action', 'confidence', 'estimatedProbability', 'rationale'],
            additionalProperties: false,
          },
        },
      };
    } else {
      // Retry swaps to json_object
      response_format = { type: 'json_object' };
    }

    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        response_format,
        max_tokens: 200,
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      throw new Error(`Groq HTTP ${res.status}`);
    }

    const data = await res.json();
    return data.choices?.[0]?.message?.content?.trim() || null;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Gemini Call (native responseSchema with responseMimeType)
  // ─────────────────────────────────────────────────────────────────────────────
  private async callGemini(
    model: string,
    systemPrompt: string,
    userPrompt: string,
    options: { useSchema: boolean },
    timeoutMs: number,
  ): Promise<string | null> {
    const apiKey = process.env.GEMINI_API_KEY || process.env.gemini_api_key;
    if (!apiKey) return null;

    const generationConfig: any = {
      responseMimeType: 'application/json',
      maxOutputTokens: 200,
      temperature: 0.2,
    };

    if (options.useSchema) {
      generationConfig.responseSchema = {
        type: 'OBJECT',
        properties: {
          action: { type: 'STRING', enum: ['BUY_YES', 'BUY_NO', 'HOLD'] },
          confidence: { type: 'NUMBER' },
          estimatedProbability: { type: 'NUMBER' },
          rationale: { type: 'STRING' },
        },
        required: ['action', 'confidence', 'estimatedProbability', 'rationale'],
      };
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }],
          },
        ],
        generationConfig,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      throw new Error(`Gemini HTTP ${res.status}`);
    }

    const data = await res.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
  }
}

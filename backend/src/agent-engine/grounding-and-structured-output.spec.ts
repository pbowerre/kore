import { createTestDb, TestDbContext } from '../../test/test-db';
import { setupExecutionFixture } from './execution-fixture';
import { ReasoningContextService, buildSystemPrompt, countTokens } from './reasoning-context.service';
import { StructuredOutputService, formatZodFieldErrors, AgentDecisionSchema } from './structured-output.service';
import { CircuitBreaker } from '../common/circuit-breaker';
import * as fs from 'fs';
import * as path from 'path';

describe('Phase 3.2 — Grounding & Phase 3.3 — Structured Output', () => {
  let testCtx: TestDbContext;
  let prisma: any;
  let user: any;
  let agent: any;
  let market: any;
  let reasoningService: ReasoningContextService;
  let structuredOutputService: StructuredOutputService;

  beforeAll(async () => {
    testCtx = await createTestDb();
    prisma = testCtx.prisma;
    const fixture = await setupExecutionFixture(prisma);
    user = fixture.user;
    agent = fixture.agent;
    market = fixture.market;

    reasoningService = new ReasoningContextService(prisma);
    structuredOutputService = new StructuredOutputService();
  });

  afterAll(async () => {
    await testCtx.cleanup();
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3.2 Grounding Tests
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Phase 3.2 — Grounding (ReasoningContextService)', () => {
    it('builds payload field-for-field equal to DB rows with token discipline', async () => {
      // 1. Create 2 open positions for agent in DB
      await prisma.position.create({
        data: {
          agentId: agent.id,
          marketId: market.id,
          userId: user.id,
          outcome: 'YES',
          qtyMilli: 10000,
          costMinor: 650,
          sizeMinor: 650,
          averageEntryPriceMillis: 650,
          currentPriceMillis: 650,
          status: 'OPEN',
        },
      });
      await prisma.position.create({
        data: {
          agentId: agent.id,
          marketId: market.id,
          userId: user.id,
          outcome: 'NO',
          qtyMilli: 5000,
          costMinor: 175,
          sizeMinor: 175,
          averageEntryPriceMillis: 350,
          currentPriceMillis: 350,
          status: 'OPEN',
        },
      });

      // 2. Persist orderbook snapshot with multi-level depth
      await prisma.bookSnapshot.create({
        data: {
          marketId: market.id,
          staleAfterMs: 60000,
          capturedAt: new Date(),
          bids: {
            create: [
              { side: 'BID', priceMillis: 640, qty: 500, sizeMinor: 32000 },
              { side: 'BID', priceMillis: 630, qty: 1000, sizeMinor: 63000 },
              { side: 'BID', priceMillis: 620, qty: 1500, sizeMinor: 93000 },
              { side: 'BID', priceMillis: 610, qty: 2000, sizeMinor: 122000 },
            ],
          },
          asks: {
            create: [
              { side: 'ASK', priceMillis: 660, qty: 800, sizeMinor: 52800 },
              { side: 'ASK', priceMillis: 670, qty: 1200, sizeMinor: 80400 },
              { side: 'ASK', priceMillis: 680, qty: 1600, sizeMinor: 108800 },
              { side: 'ASK', priceMillis: 690, qty: 2000, sizeMinor: 138000 },
            ],
          },
        },
      });

      const fixedIsoNow = '2026-11-05T12:00:00.000Z';
      const payload = await reasoningService.build(market.id, agent.id, fixedIsoNow);
      const agentDb = await prisma.agent.findUnique({
        where: { id: agent.id },
        include: { riskConfig: true },
      });

      // Verify field-for-field equality with DB rows
      expect(payload.t).toBe(fixedIsoNow);
      expect(payload.m).toBe(market.title);
      expect(payload.v).toBe(market.volumeUsd);
      expect(payload.b).toBe(user.testBalanceMinor);
      expect(payload.o).toBe(2); // 2 open positions

      // Agent limits
      expect(payload.l.s).toBe(agentDb!.riskConfig!.maxPositionSizeMinor);
      expect(payload.l.d).toBe(agentDb!.riskConfig!.maxDailyLossMinor);
      expect(payload.l.p).toBe(agentDb!.riskConfig!.maxOpenPositions);

      // YES Orderbook: Best bid & ask + top 3 levels
      expect(payload.y.bb).toBe(640);
      expect(payload.y.ba).toBe(660);
      expect(payload.y.b).toEqual([
        [640, 500],
        [630, 1000],
        [620, 1500],
      ]);
      expect(payload.y.a).toEqual([
        [660, 800],
        [670, 1200],
        [680, 1600],
      ]);

      // NO Orderbook: Implied best bid & ask
      expect(payload.n.bb).toBe(1000 - 660); // 340
      expect(payload.n.ba).toBe(1000 - 640); // 360
      expect(payload.n.b).toEqual([
        [340, 800],
        [330, 1200],
        [320, 1600],
      ]);
      expect(payload.n.a).toEqual([
        [360, 500],
        [370, 1000],
        [380, 1500],
      ]);
    });

    it('asserts serialized payload is well under 900 tokens via countTokens helper', async () => {
      const payload = await reasoningService.build(market.id, agent.id);
      const tokenCount = countTokens(payload);

      // Grounding token budget requirement: must be under 900 tokens
      expect(tokenCount).toBeLessThan(900);
      expect(tokenCount).toBeGreaterThan(0);
      // Typically 80-120 tokens with single-letter keys!
      expect(tokenCount).toBeLessThan(200);
    });

    it('builds system prompt with current date, authority rule, no recalled facts, schema response only', () => {
      const testDate = '2026-11-05T12:30:00.000Z';
      const prompt = buildSystemPrompt(testDate);

      expect(prompt).toContain(`Current date: ${testDate}`);
      expect(prompt).toContain('The payload is authoritative');
      expect(prompt).toContain('No recalled facts');
      expect(prompt).toContain('No invented probability shifts');
      expect(prompt).toContain('Respond only via schema');
    });

    it('measures token count on real market probe fixture (docs/probes/2026-11-05/book-sample.json)', async () => {
      const fixturePath = path.resolve(__dirname, '../../../docs/probes/2026-11-05/book-sample.json');
      const sample = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

      // Create snapshot using real Polymarket probe levels
      await prisma.bookSnapshot.create({
        data: {
          marketId: market.id,
          staleAfterMs: 60000,
          capturedAt: new Date(Number(sample.timestamp)),
          bids: {
            create: sample.bids.slice(-5).map((b: any) => ({
              side: 'BID',
              priceMillis: Math.round(parseFloat(b.price) * 1000),
              qty: Math.round(parseFloat(b.size)),
              sizeMinor: Math.round((Math.round(parseFloat(b.size)) * Math.round(parseFloat(b.price) * 1000)) / 10),
            })),
          },
          asks: {
            create: sample.asks.slice(-5).map((a: any) => ({
              side: 'ASK',
              priceMillis: Math.round(parseFloat(a.price) * 1000),
              qty: Math.round(parseFloat(a.size)),
              sizeMinor: Math.round((Math.round(parseFloat(a.size)) * Math.round(parseFloat(a.price) * 1000)) / 10),
            })),
          },
        },
      });

      const realPayload = await reasoningService.build(market.id, agent.id);
      const tokenCount = countTokens(realPayload);

      console.log(`[Token Probe 3.2] Real Market Payload Token Count: ${tokenCount} tokens (JSON length: ${JSON.stringify(realPayload).length} chars)`);

      expect(tokenCount).toBeLessThan(900);
      expect(tokenCount).toBeLessThan(200);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // 3.3 Structured Output Tests
  // ─────────────────────────────────────────────────────────────────────────────
  describe('Phase 3.3 — Structured Output (StructuredOutputService)', () => {
    const originalEnv = { ...process.env };
    const originalFetch = global.fetch;

    beforeEach(() => {
      process.env.GROQ_API_KEY = 'gsk_mock_groq_key';
      process.env.GEMINI_API_KEY = 'mock_gemini_key';
    });

    afterEach(() => {
      process.env = { ...originalEnv };
      global.fetch = originalFetch;
      jest.restoreAllMocks();
    });

    it('Groq: calls json_schema WITHOUT strict on first attempt and validates with Zod', async () => {
      const model = 'qwen/qwen3.8-27b';
      let capturedBody: any = null;

      global.fetch = jest.fn().mockImplementation(async (url: string, opts: any) => {
        capturedBody = JSON.parse(opts.body);
        return {
          ok: true,
          json: async () => ({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    action: 'BUY_YES',
                    confidence: 85.5,
                    estimatedProbability: 0.72,
                    rationale: 'Positive edge of 7.0% exceeds spread with deep book.',
                  }),
                },
              },
            ],
          }),
        };
      });

      const result = await structuredOutputService.generateDecision(
        model,
        'System Prompt',
        'User Prompt',
      );

      expect(result.decision).not.toBeNull();
      expect(result.decision!.action).toBe('BUY_YES');
      expect(result.decision!.confidence).toBe(85.5);
      expect(result.attempts).toBe(1);

      // Verify Groq payload shape: json_schema without strict
      expect(capturedBody.response_format.type).toBe('json_schema');
      expect(capturedBody.response_format.json_schema.name).toBe('agent_decision');
      expect(capturedBody.response_format.json_schema.schema.properties.action).toBeDefined();
      expect(capturedBody.response_format.json_schema.strict).toBeUndefined(); // MUST NOT HAVE strict: true
    });

    it('Gemini: calls native responseSchema with responseMimeType on first attempt and validates with Zod', async () => {
      const model = 'gemini-3.5-flash';
      let capturedBody: any = null;

      global.fetch = jest.fn().mockImplementation(async (url: string, opts: any) => {
        capturedBody = JSON.parse(opts.body);
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        action: 'BUY_NO',
                        confidence: 90.0,
                        estimatedProbability: 0.30,
                        rationale: 'Overpriced YES contract presents asymmetric downside.',
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        };
      });

      const result = await structuredOutputService.generateDecision(
        model,
        'System Prompt',
        'User Prompt',
      );

      expect(result.decision).not.toBeNull();
      expect(result.decision!.action).toBe('BUY_NO');
      expect(result.attempts).toBe(1);

      // Verify Gemini payload shape
      expect(capturedBody.generationConfig.responseMimeType).toBe('application/json');
      expect(capturedBody.generationConfig.responseSchema).toBeDefined();
      expect(capturedBody.generationConfig.responseSchema.type).toBe('OBJECT');
      expect(capturedBody.generationConfig.responseSchema.properties.confidence).toBeDefined();
    });

    it('On Zod failure: retries once with field-level errors ("confidence": expected number, got string) and swaps Groq to json_object', async () => {
      const model = 'qwen/qwen3.8-27b';
      const bodies: any[] = [];

      global.fetch = jest.fn().mockImplementation(async (url: string, opts: any) => {
        const body = JSON.parse(opts.body);
        bodies.push(body);

        if (bodies.length === 1) {
          // Attempt 1 returns schema-invalid response: confidence is string "high" instead of number
          return {
            ok: true,
            json: async () => ({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      action: 'BUY_YES',
                      confidence: 'high', // INVALID TYPE!
                      estimatedProbability: 0.70,
                      rationale: 'Confidence returned as string.',
                    }),
                  },
                },
              ],
            }),
          };
        } else {
          // Attempt 2 (Retry) returns corrected valid JSON
          return {
            ok: true,
            json: async () => ({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      action: 'BUY_YES',
                      confidence: 88.0, // Corrected!
                      estimatedProbability: 0.70,
                      rationale: 'Corrected confidence to number.',
                    }),
                  },
                },
              ],
            }),
          };
        }
      });

      const result = await structuredOutputService.generateDecision(
        model,
        'System Prompt',
        'User Prompt',
      );

      expect(result.decision).not.toBeNull();
      expect(result.decision!.confidence).toBe(88.0);
      expect(result.attempts).toBe(2);
      expect(bodies.length).toBe(2);

      // Attempt 1: json_schema
      expect(bodies[0].response_format.type).toBe('json_schema');

      // Attempt 2 (Retry): swaps to json_object
      expect(bodies[1].response_format.type).toBe('json_object');

      // Verify field-level errors present in retry user prompt
      const retryUserMessage = bodies[1].messages.find((m: any) => m.role === 'user').content;
      expect(retryUserMessage).toContain('"confidence": expected number, got string');
    });

    it('Second failure -> records LLM_SCHEMA_FAILURE and falls back to deterministic path', async () => {
      const model = 'qwen/qwen3.8-27b';
      const cb = new CircuitBreaker();

      // Mock both attempt 1 and attempt 2 returning invalid schema (action is invalid enum "YOLO")
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  action: 'YOLO', // INVALID ENUM!
                  confidence: 50,
                  estimatedProbability: 0.5,
                  rationale: 'Invalid action.',
                }),
              },
            },
          ],
        }),
      });

      const result = await structuredOutputService.generateDecision(
        model,
        'System Prompt',
        'User Prompt',
        cb,
      );

      // Failed on attempt 2 -> returns null decision with LLM_SCHEMA_FAILURE code
      expect(result.decision).toBeNull();
      expect(result.failureCode).toBe('LLM_SCHEMA_FAILURE');
      expect(result.attempts).toBe(2);
      expect(result.fieldErrors).toBeDefined();
    });
  });
});

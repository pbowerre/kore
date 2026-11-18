import { CircuitBreaker } from '../common/circuit-breaker';

describe('CircuitBreaker (Phase 3.0d)', () => {
  let cb: CircuitBreaker;

  beforeEach(() => {
    // 3 failures to trip, 100ms cooldown for fast test execution
    cb = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 100 });
  });

  it('allows execution when closed', () => {
    expect(cb.canExecute('groq', 'model-a')).toBe(true);
    expect(cb.canExecute('google', 'model-b')).toBe(true);
  });

  it('trips a model breaker after failure threshold without affecting sibling model on same provider', () => {
    const provider = 'groq';
    const modelA = 'qwen/qwen3.8-27b';
    const modelB = 'openai/gpt-oss-20b';

    // Model A fails 3 times
    cb.recordFailure(provider, modelA);
    expect(cb.canExecute(provider, modelA)).toBe(true);
    cb.recordFailure(provider, modelA);
    expect(cb.canExecute(provider, modelA)).toBe(true);
    cb.recordFailure(provider, modelA);

    // Model A is now OPEN (tripped)
    expect(cb.canExecute(provider, modelA)).toBe(false);
    expect(cb.isModelOpen(modelA)).toBe(true);

    // Sibling Model B on the SAME provider Groq is completely unaffected and still can execute!
    expect(cb.canExecute(provider, modelB)).toBe(true);
    expect(cb.isModelOpen(modelB)).toBe(false);

    // Provider Groq is NOT open because failures were model-specific
    expect(cb.isProviderOpen(provider)).toBe(false);
  });

  it('half-opens and resets after cooldown passes', async () => {
    const provider = 'groq';
    const model = 'qwen/qwen3.8-27b';

    for (let i = 0; i < 3; i++) {
      cb.recordFailure(provider, model);
    }
    expect(cb.canExecute(provider, model)).toBe(false);

    // Wait for cooldown
    await new Promise((resolve) => setTimeout(resolve, 120));

    // Cooldown passed — canExecute allows a trial call
    expect(cb.canExecute(provider, model)).toBe(true);

    // On success, resets failure count and closes breaker
    cb.recordSuccess(provider, model);
    expect(cb.canExecute(provider, model)).toBe(true);
    expect(cb.isModelOpen(model)).toBe(false);
  });

  it('trips provider breaker on credential / provider-level failure, which blocks all models of that provider', () => {
    const provider = 'groq';
    const modelA = 'qwen/qwen3.8-27b';
    const modelB = 'openai/gpt-oss-20b';

    // Provider-level failure (e.g. 401 Unauthorized API key)
    cb.recordFailure(provider, modelA, { isProviderFailure: true });
    cb.recordFailure(provider, modelA, { isProviderFailure: true });
    cb.recordFailure(provider, modelA, { isProviderFailure: true });

    expect(cb.isProviderOpen(provider)).toBe(true);

    // Both model A and sibling model B cannot execute because provider is open
    expect(cb.canExecute(provider, modelA)).toBe(false);
    expect(cb.canExecute(provider, modelB)).toBe(false);

    // Other provider (google) is unaffected
    expect(cb.canExecute('google', 'gemini-3.5-flash')).toBe(true);
  });
});

describe('AgentEngineService Chain Order (Phase 3.0d)', () => {
  let service: any;

  beforeEach(() => {
    // Construct lightweight mock instance of AgentEngineService
    const { AgentEngineService } = require('./agent-engine.service');
    service = new AgentEngineService({} as any, {} as any, {} as any, {} as any);
  });

  it('follows chain order: primary -> secondary -> tertiary -> deterministic', async () => {
    process.env.LLM_PRIMARY = 'qwen/qwen3.8-27b';
    process.env.LLM_SECONDARY = 'gemini-3.5-flash';
    process.env.LLM_TERTIARY = 'openai/gpt-oss-20b';

    const callOrder: string[] = [];

    // Mock executeLlmTier to record model call sequence
    service.executeLlmTier = jest.fn().mockImplementation(async (model: string) => {
      callOrder.push(model);
      if (model === 'openai/gpt-oss-20b') {
        return 'Rationale from tertiary Groq model';
      }
      return null; // primary & secondary fail
    });

    const rationale = await service.generateAgentReasoningWithLLM(
      'TestBot',
      'Scalper',
      'Fed Rate Cut',
      0.65,
      'BUY_YES',
      5.2,
    );

    // Assert that Primary was called first, then Secondary, then Tertiary
    expect(callOrder).toEqual([
      'qwen/qwen3.8-27b',
      'gemini-3.5-flash',
      'openai/gpt-oss-20b',
    ]);
    expect(rationale).toBe('Rationale from tertiary Groq model');
  });

  it('falls back to deterministic quantitative rationale when all 3 LLM tiers fail', async () => {
    process.env.LLM_PRIMARY = 'qwen/qwen3.8-27b';
    process.env.LLM_SECONDARY = 'gemini-3.5-flash';
    process.env.LLM_TERTIARY = 'openai/gpt-oss-20b';

    // Mock executeLlmTier to return null for all models
    service.executeLlmTier = jest.fn().mockResolvedValue(null);

    const rationale = await service.generateAgentReasoningWithLLM(
      'FallbackBot',
      'Arbitrage',
      'Election Market',
      0.55,
      'BUY_NO',
      3.8,
    );

    expect(service.executeLlmTier).toHaveBeenCalledTimes(3);
    expect(rationale).toContain('Arbitrage pattern confirmed: BUY_NO edge of +3.8%');
  });

  it('skips open breakers in the chain', async () => {
    process.env.GROQ_API_KEY = 'test-groq-key';
    process.env.LLM_PRIMARY = 'qwen/qwen3.8-27b';
    process.env.LLM_SECONDARY = 'gemini-3.5-flash';
    process.env.LLM_TERTIARY = 'openai/gpt-oss-20b';

    // Trip primary model breaker
    service.circuitBreaker.recordFailure('groq', 'qwen/qwen3.8-27b');
    service.circuitBreaker.recordFailure('groq', 'qwen/qwen3.8-27b');
    service.circuitBreaker.recordFailure('groq', 'qwen/qwen3.8-27b');
    expect(service.circuitBreaker.isModelOpen('qwen/qwen3.8-27b')).toBe(true);

    // Trip secondary model breaker
    service.circuitBreaker.recordFailure('google', 'gemini-3.5-flash');
    service.circuitBreaker.recordFailure('google', 'gemini-3.5-flash');
    service.circuitBreaker.recordFailure('google', 'gemini-3.5-flash');
    expect(service.circuitBreaker.isModelOpen('gemini-3.5-flash')).toBe(true);

    // Sibling Groq model breaker is still closed!
    expect(service.circuitBreaker.isModelOpen('openai/gpt-oss-20b')).toBe(false);

    // Mock fetch to succeed for tertiary model
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockImplementation(async (url: string, opts: any) => {
      const body = JSON.parse(opts.body);
      if (body.model === 'openai/gpt-oss-20b') {
        return {
          ok: true,
          json: async () => ({
            choices: [{ message: { content: 'Tertiary executed while primary was broken' } }],
          }),
        };
      }
      return { ok: false, status: 500 };
    });

    try {
      const rationale = await service.generateAgentReasoningWithLLM(
        'Bot3',
        'Momentum',
        'Crypto Volatility',
        0.70,
        'BUY_YES',
        4.0,
      );

      expect(rationale).toBe('Tertiary executed while primary was broken');
    } finally {
      global.fetch = originalFetch;
    }
  });
});


import { CircuitBreaker, defaultHostCircuitBreaker } from './circuit-breaker';

export interface HardenedFetchConfig {
  host: string;
  perAttemptTimeoutMs?: number; // default 2000
  maxRetries?: number;          // default 3
  totalCeilingMs?: number;      // default 6000
  breaker?: CircuitBreaker;     // default defaultHostCircuitBreaker
}

export class CircuitBreakerOpenError extends Error {
  constructor(public readonly host: string) {
    super(`CIRCUIT_BREAKER_OPEN: Host ${host} circuit breaker is OPEN`);
    this.name = 'CircuitBreakerOpenError';
  }
}

export class HardenedFetchError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly isCallerError?: boolean,
  ) {
    super(message);
    this.name = 'HardenedFetchError';
  }
}

/**
 * Performs an HTTP request with:
 * - Pre-flight host circuit breaker check (<1ms)
 * - 2s per-attempt timeout via AbortSignal.timeout
 * - 3 retries with exponential backoff and 50-150ms jitter
 * - Strict 6s total ceiling across all attempts
 * - Breaker failure tracking (only timeouts, 5xx, and network errors count; 4xx does not)
 */
export async function hardenedFetch(
  url: string,
  init?: RequestInit,
  config?: HardenedFetchConfig,
): Promise<Response> {
  const urlObj = new URL(url);
  const host = config?.host || urlObj.hostname;
  const breaker = config?.breaker || defaultHostCircuitBreaker;
  const perAttemptTimeoutMs = config?.perAttemptTimeoutMs ?? 2000;
  const maxRetries = config?.maxRetries ?? 3;
  const totalCeilingMs = config?.totalCeilingMs ?? 6000;

  // 1. Fast circuit breaker check (<1ms, no network call)
  if (!breaker.canExecuteHost(host)) {
    throw new CircuitBreakerOpenError(host);
  }

  const startTime = Date.now();
  let lastError: any = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const elapsed = Date.now() - startTime;
    if (elapsed >= totalCeilingMs) {
      lastError = new Error(`TOTAL_CEILING_EXCEEDED: 6s total ceiling exceeded (${elapsed}ms)`);
      break;
    }

    const remainingCeiling = totalCeilingMs - elapsed;
    const timeoutMs = Math.min(perAttemptTimeoutMs, remainingCeiling);
    if (timeoutMs <= 0) {
      lastError = new Error(`TOTAL_CEILING_EXCEEDED: No time left under 6s ceiling`);
      break;
    }

    try {
      const response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });

      // 4xx is a caller error: DO NOT retry, and DO NOT count as a breaker failure
      if (response.status >= 400 && response.status < 500) {
        return response;
      }

      // 5xx is an upstream failure: counts toward breaker failure
      if (response.status >= 500) {
        throw new HardenedFetchError(
          `HTTP ${response.status} from ${host}`,
          response.status,
          false,
        );
      }

      // Success (2xx / 3xx): record success to close/reset the breaker
      breaker.recordHostSuccess(host);
      return response;
    } catch (err: any) {
      lastError = err;

      // If the error was a 4xx that got thrown, don't retry and don't record breaker failure
      if (err instanceof HardenedFetchError && err.isCallerError) {
        throw err;
      }

      // If we have retries remaining and time under the ceiling, wait and retry
      if (attempt < maxRetries) {
        const baseBackoff = 100 * Math.pow(2, attempt);
        const jitter = 50 + Math.random() * 100; // 50-150ms jitter
        const delayMs = baseBackoff + jitter;

        const currentElapsed = Date.now() - startTime;
        if (currentElapsed + delayMs < totalCeilingMs) {
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        } else {
          break; // Not enough time under ceiling to retry
        }
      }
    }
  }

  // All retries failed or ceiling exceeded due to timeout, 5xx, or network error:
  // Increment the host failure count
  breaker.recordHostFailure(host);
  throw lastError;
}


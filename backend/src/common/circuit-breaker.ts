export interface BreakerConfig {
  failureThreshold?: number;
  cooldownMs?: number;
  failureWindowMs?: number;
}

export interface BreakerState {
  consecutiveFailures: number;
  isOpen: boolean;
  openedAt?: number;
  failureTimestamps?: number[];
  halfOpenInFlight?: boolean;
}

export class CircuitBreaker {
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly failureWindowMs: number;

  private providerBreakers = new Map<string, BreakerState>();
  private modelBreakers = new Map<string, BreakerState>();
  private hostBreakers = new Map<string, BreakerState>();

  constructor(config: BreakerConfig = {}) {
    this.failureThreshold = config.failureThreshold ?? 3;
    this.cooldownMs = config.cooldownMs ?? 60_000;
    this.failureWindowMs = config.failureWindowMs ?? 30_000;
  }

  private getState(map: Map<string, BreakerState>, key: string): BreakerState {
    let state = map.get(key);
    if (!state) {
      state = { consecutiveFailures: 0, isOpen: false, failureTimestamps: [] };
      map.set(key, state);
    }
    return state;
  }

  canExecute(provider: string, model: string): boolean {
    const now = Date.now();

    // 1. Check provider breaker
    const providerState = this.getState(this.providerBreakers, provider);
    if (providerState.isOpen) {
      if (providerState.openedAt && now - providerState.openedAt >= this.cooldownMs) {
        // Cooldown passed — allow probe (half-open)
      } else {
        return false;
      }
    }

    // 2. Check model breaker
    const modelState = this.getState(this.modelBreakers, model);
    if (modelState.isOpen) {
      if (modelState.openedAt && now - modelState.openedAt >= this.cooldownMs) {
        // Cooldown passed — allow probe (half-open)
      } else {
        return false;
      }
    }

    return true;
  }

  recordSuccess(provider: string, model: string): void {
    const providerState = this.getState(this.providerBreakers, provider);
    providerState.consecutiveFailures = 0;
    providerState.isOpen = false;
    providerState.openedAt = undefined;

    const modelState = this.getState(this.modelBreakers, model);
    modelState.consecutiveFailures = 0;
    modelState.isOpen = false;
    modelState.openedAt = undefined;
  }

  recordFailure(provider: string, model: string, options?: { isProviderFailure?: boolean }): void {
    const now = Date.now();

    // Always increment model failure count
    const modelState = this.getState(this.modelBreakers, model);
    modelState.consecutiveFailures++;
    if (modelState.consecutiveFailures >= this.failureThreshold) {
      modelState.isOpen = true;
      modelState.openedAt = now;
    }

    // Only increment provider failure count if explicitly a provider-level issue
    if (options?.isProviderFailure) {
      const providerState = this.getState(this.providerBreakers, provider);
      providerState.consecutiveFailures++;
      if (providerState.consecutiveFailures >= this.failureThreshold) {
        providerState.isOpen = true;
        providerState.openedAt = now;
      }
    }
  }

  isModelOpen(model: string): boolean {
    const state = this.modelBreakers.get(model);
    if (!state?.isOpen) return false;
    if (state.openedAt && Date.now() - state.openedAt >= this.cooldownMs) return false;
    return true;
  }

  isProviderOpen(provider: string): boolean {
    const state = this.providerBreakers.get(provider);
    if (!state?.isOpen) return false;
    if (state.openedAt && Date.now() - state.openedAt >= this.cooldownMs) return false;
    return true;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Host-level breaker methods (for external APIs: Polymarket Gamma, NOWPayments)
  // ─────────────────────────────────────────────────────────────────────────────

  canExecuteHost(host: string): boolean {
    const now = Date.now();
    const state = this.getState(this.hostBreakers, host);

    if (state.isOpen) {
      if (state.openedAt && now - state.openedAt >= this.cooldownMs) {
        // Cooldown passed — allow a single half-open probe
        if (!state.halfOpenInFlight) {
          state.halfOpenInFlight = true;
          return true;
        }
        return false;
      }
      return false;
    }

    return true;
  }

  recordHostSuccess(host: string): void {
    const state = this.getState(this.hostBreakers, host);
    state.consecutiveFailures = 0;
    state.isOpen = false;
    state.openedAt = undefined;
    state.failureTimestamps = [];
    state.halfOpenInFlight = false;
  }

  recordHostFailure(host: string): void {
    const now = Date.now();
    const state = this.getState(this.hostBreakers, host);

    // If a half-open probe failed, immediately re-open for another cooldown period
    if (state.isOpen && state.halfOpenInFlight) {
      state.openedAt = now;
      state.halfOpenInFlight = false;
      return;
    }

    // Clean timestamps outside the sliding window
    state.failureTimestamps = (state.failureTimestamps || []).filter(
      (t) => now - t <= this.failureWindowMs,
    );
    state.failureTimestamps.push(now);
    state.consecutiveFailures = state.failureTimestamps.length;

    if (state.consecutiveFailures >= this.failureThreshold) {
      state.isOpen = true;
      state.openedAt = now;
      state.halfOpenInFlight = false;
    }
  }

  isHostOpen(host: string): boolean {
    const state = this.hostBreakers.get(host);
    if (!state?.isOpen) return false;
    if (state.openedAt && Date.now() - state.openedAt >= this.cooldownMs) return false;
    return true;
  }

  getHostState(host: string): BreakerState {
    return this.getState(this.hostBreakers, host);
  }

  getAllHostStates(): Record<string, { isOpen: boolean; failures: number; openedAt?: number }> {
    const result: Record<string, { isOpen: boolean; failures: number; openedAt?: number }> = {};
    for (const [host, state] of this.hostBreakers.entries()) {
      result[host] = {
        isOpen: this.isHostOpen(host),
        failures: state.consecutiveFailures,
        openedAt: state.openedAt,
      };
    }
    return result;
  }

  reset(): void {
    this.providerBreakers.clear();
    this.modelBreakers.clear();
    this.hostBreakers.clear();
  }
}

export const defaultHostCircuitBreaker = new CircuitBreaker({
  failureThreshold: 5,
  cooldownMs: 60_000,
  failureWindowMs: 30_000,
});

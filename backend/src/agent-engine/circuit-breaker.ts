export interface BreakerConfig {
  failureThreshold?: number;
  cooldownMs?: number;
}

export interface BreakerState {
  consecutiveFailures: number;
  isOpen: boolean;
  openedAt?: number;
}

export class CircuitBreaker {
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;

  private providerBreakers = new Map<string, BreakerState>();
  private modelBreakers = new Map<string, BreakerState>();

  constructor(config: BreakerConfig = {}) {
    this.failureThreshold = config.failureThreshold ?? 3;
    this.cooldownMs = config.cooldownMs ?? 60_000;
  }

  private getState(map: Map<string, BreakerState>, key: string): BreakerState {
    let state = map.get(key);
    if (!state) {
      state = { consecutiveFailures: 0, isOpen: false };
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

  reset(): void {
    this.providerBreakers.clear();
    this.modelBreakers.clear();
  }
}

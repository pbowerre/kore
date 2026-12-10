export const API_URL = import.meta.env.VITE_API_URL || '';

export const TOKEN_STORAGE_KEY = 'kore_access_token';

// In-memory access token cache with LocalStorage and SessionStorage persistence
let inMemoryAccessToken: string | null = null;
let onAuthFailureCallback: (() => void) | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setAccessToken(token: string | null) {
  inMemoryAccessToken = token;
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {}
}

export function getAccessToken(): string | null {
  if (inMemoryAccessToken) return inMemoryAccessToken;
  try {
    const stored = localStorage.getItem(TOKEN_STORAGE_KEY) || sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (stored) {
      inMemoryAccessToken = stored;
      return stored;
    }
  } catch {}
  return null;
}

export function registerAuthFailureHandler(callback: () => void) {
  onAuthFailureCallback = callback;
}

export async function silentRefresh(): Promise<string | null> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const response = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      });

      if (!response.ok) {
        setAccessToken(null);
        return null;
      }

      const data = await response.json();
      if (data.accessToken) {
        setAccessToken(data.accessToken);
        return data.accessToken;
      }
      return null;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export const TRADE_CLIENT_TIMEOUT_MS = 125_000;

export async function authFetch(
  input: RequestInfo | URL,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const { timeoutMs = TRADE_CLIENT_TIMEOUT_MS, ...fetchInit } = init;
  const headers = new Headers(fetchInit.headers || {});
  if (inMemoryAccessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }
  fetchInit.credentials = 'include';
  fetchInit.headers = headers;

  const fetchWithTimeout = async (reqInit: RequestInit): Promise<Response> => {
    if (reqInit.signal || timeoutMs <= 0) {
      return fetch(input, reqInit);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(input, { ...reqInit, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  let response = await fetchWithTimeout(fetchInit);

  if (response.status === 401) {
    // Attempt one silent refresh
    const newToken = await silentRefresh();
    if (newToken) {
      // Replay the original request once
      const retryHeaders = new Headers(fetchInit.headers || {});
      retryHeaders.set('Authorization', `Bearer ${newToken}`);
      fetchInit.headers = retryHeaders;
      response = await fetchWithTimeout(fetchInit);
    } else {
      // Redirect to login if silent refresh fails
      if (onAuthFailureCallback) {
        onAuthFailureCallback();
      } else if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
  }

  return response;
}

if (typeof window !== 'undefined') {
  (window as any).setAccessToken = setAccessToken;
  (window as any).getAccessToken = getAccessToken;
  (window as any).authFetch = authFetch;
}

export async function fetchMe() {
  const response = await authFetch(`${API_URL}/auth/me`);
  if (!response.ok) {
    throw new Error('Failed to fetch user profile');
  }
  return response.json();
}

export async function createAgent(data: any) {
  const response = await authFetch(`${API_URL}/agents`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data),
  });
  
  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(errorData?.message || 'Failed to create agent');
  }
  return response.json();
}

export async function fetchAgents(role?: string) {
  const url = role && role !== 'ALL' ? `${API_URL}/agents?role=${role}` : `${API_URL}/agents`;
  const response = await authFetch(url);
  if (!response.ok) throw new Error('Failed to fetch agents');
  return response.json();
}

export async function fetchGlobalReasoningFeed() {
  const response = await fetch(`${API_URL}/agents/feed/global`, { credentials: 'include' });
  if (!response.ok) throw new Error('Failed to fetch feed');
  return response.json();
}

export async function fetchSystemSummary() {
  const response = await fetch(`${API_URL}/system/summary`, { credentials: 'include' });
  if (!response.ok) throw new Error('Failed to fetch system summary');
  return response.json();
}

export async function fetchPositions() {
  const response = await authFetch(`${API_URL}/portfolio/positions`);
  if (!response.ok) throw new Error('Failed to fetch positions');
  return response.json();
}

export async function closePositionApi(positionId: string) {
  const response = await authFetch(`${API_URL}/portfolio/positions/${positionId}/close`, {
    method: 'POST',
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(errorData?.message || 'Failed to close position');
  }
  return response.json();
}

export async function fetchTrades() {
  const response = await authFetch(`${API_URL}/portfolio/trades`);
  if (!response.ok) throw new Error('Failed to fetch trades');
  return response.json();
}

export async function triggerAllCycles() {
  const response = await authFetch(`${API_URL}/agents/run-cycle`, {
    method: 'POST',
  });
  if (!response.ok) throw new Error('Failed to trigger agent cycles');
  return response.json();
}

export async function triggerAgentCycle(agentId: string) {
  const response = await authFetch(`${API_URL}/agents/${agentId}/simulate`, {
    method: 'POST',
  });
  if (!response.ok) throw new Error('Failed to simulate agent cycle');
  return response.json();
}

export async function pauseAgent(id: string) {
  const response = await authFetch(`${API_URL}/agents/${id}/pause`, {
    method: 'POST',
  });
  if (!response.ok) throw new Error('Failed to pause agent');
  return response.json();
}

export async function resumeAgent(id: string) {
  const response = await authFetch(`${API_URL}/agents/${id}/resume`, {
    method: 'POST',
  });
  if (!response.ok) throw new Error('Failed to resume agent');
  return response.json();
}

export async function stopAgent(id: string) {
  const response = await authFetch(`${API_URL}/agents/${id}/stop`, {
    method: 'POST',
  });
  if (!response.ok) throw new Error('Failed to stop agent');
  return response.json();
}

export async function depositFundsApi(
  userId: string,
  data: { amount: number; mode: 'TEST' | 'LIVE'; txHash?: string },
  idempotencyKey?: string,
) {
  const key =
    idempotencyKey ||
    (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `dep-${Date.now()}-${Math.random()}`);
  const response = await authFetch(`${API_URL}/users/${userId}/deposit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
    },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(errorData?.message || 'Deposit failed');
  }
  return response.json();
}

export async function deployAgentApi(
  agentId: string,
  data: { userId?: string; allocatedCapital: number; maxPositionSize?: number; executionMode?: 'PAPER' | 'LIVE' }
) {
  const response = await authFetch(`${API_URL}/agents/${agentId}/deploy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(errorData?.message || 'Failed to deploy agent');
  }
  return response.json();
}

export async function upgradePlanApi(
  userId: string,
  data: { plan: string; txHash?: string }
) {
  const response = await authFetch(`${API_URL}/users/${userId}/plan`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(errorData?.message || 'Failed to upgrade plan');
  }
  return response.json();
}

export async function connectWalletApi(
  userId: string,
  address: string
) {
  const response = await authFetch(`${API_URL}/users/${userId}/wallet`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address }),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(errorData?.message || 'Failed to connect wallet');
  }
  return response.json();
}

export async function rotateWalletApi() {
  const response = await authFetch(`${API_URL}/auth/wallet/rotate`, {
    method: 'POST',
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(errorData?.message || 'Failed to rotate wallet address');
  }
  return response.json();
}

export async function getUserWithdrawalsApi() {
  const response = await authFetch(`${API_URL}/auth/wallet/withdrawals`);
  if (!response.ok) {
    throw new Error('Failed to fetch withdrawals');
  }
  return response.json();
}

export async function getUserDepositsApi() {
  const response = await authFetch(`${API_URL}/auth/wallet/deposits`);
  if (!response.ok) {
    throw new Error('Failed to fetch deposits');
  }
  return response.json();
}

export async function withdrawFundsApi(
  userId: string,
  data: { amount: number; mode: 'TEST' | 'LIVE'; destinationAddress?: string; password?: string },
  idempotencyKey: string,
) {
  if (!idempotencyKey || typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
    throw new Error('Idempotency-Key is required for withdrawFundsApi');
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Idempotency-Key': idempotencyKey.trim(),
  };
  const response = await authFetch(`${API_URL}/users/${userId}/withdraw`, {
    method: 'POST',
    headers,
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(errorData?.message || 'Withdrawal failed');
  }
  return response.json();
}

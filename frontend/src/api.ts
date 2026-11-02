export const API_URL = import.meta.env.VITE_API_URL !== undefined && import.meta.env.VITE_API_URL !== ''
  ? import.meta.env.VITE_API_URL
  : (import.meta.env.DEV ? '' : 'http://localhost:3500');
export async function createAgent(data: any) {
  const response = await fetch(`${API_URL}/agents`, {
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
  const response = await fetch(url);
  if (!response.ok) throw new Error('Failed to fetch agents');
  return response.json();
}

export async function fetchGlobalReasoningFeed() {
  const response = await fetch(`${API_URL}/agents/feed/global`);
  if (!response.ok) throw new Error('Failed to fetch feed');
  return response.json();
}

export async function fetchSystemSummary() {
  const response = await fetch(`${API_URL}/system/summary`);
  if (!response.ok) throw new Error('Failed to fetch system summary');
  return response.json();
}

export async function fetchPositions(userId?: string) {
  const url = userId ? `${API_URL}/portfolio/positions?userId=${encodeURIComponent(userId)}` : `${API_URL}/portfolio/positions`;
  const response = await fetch(url);
  if (!response.ok) throw new Error('Failed to fetch positions');
  return response.json();
}

export async function fetchTrades(userId?: string) {
  const url = userId ? `${API_URL}/portfolio/trades?userId=${encodeURIComponent(userId)}` : `${API_URL}/portfolio/trades`;
  const response = await fetch(url);
  if (!response.ok) throw new Error('Failed to fetch trades');
  return response.json();
}

export async function triggerAllCycles() {
  const response = await fetch(`${API_URL}/agents/run-cycle`, {
    method: 'POST',
  });
  if (!response.ok) throw new Error('Failed to trigger agent cycles');
  return response.json();
}

export async function triggerAgentCycle(agentId: string) {
  const response = await fetch(`${API_URL}/agents/${agentId}/simulate`, {
    method: 'POST',
  });
  if (!response.ok) throw new Error('Failed to simulate agent cycle');
  return response.json();
}

export async function pauseAgent(id: string) {
  const response = await fetch(`${API_URL}/agents/${id}/pause`, {
    method: 'POST',
  });
  if (!response.ok) throw new Error('Failed to pause agent');
  return response.json();
}

export async function resumeAgent(id: string) {
  const response = await fetch(`${API_URL}/agents/${id}/resume`, {
    method: 'POST',
  });
  if (!response.ok) throw new Error('Failed to resume agent');
  return response.json();
}

export async function stopAgent(id: string) {
  const response = await fetch(`${API_URL}/agents/${id}/stop`, {
    method: 'POST',
  });
  if (!response.ok) throw new Error('Failed to stop agent');
  return response.json();
}

export async function depositFundsApi(
  userId: string,
  data: { amount: number; mode: 'TEST' | 'LIVE'; txHash?: string }
) {
  const response = await fetch(`${API_URL}/users/${userId}/deposit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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
  const response = await fetch(`${API_URL}/agents/${agentId}/deploy`, {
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
  const response = await fetch(`${API_URL}/users/${userId}/plan`, {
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

export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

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

export async function fetchAgents() {
  const response = await fetch(`${API_URL}/agents`);
  if (!response.ok) throw new Error('Failed to fetch agents');
  return response.json();
}

export async function fetchGlobalReasoningFeed() {
  const response = await fetch(`${API_URL}/agents/feed/global`);
  if (!response.ok) throw new Error('Failed to fetch feed');
  return response.json();
}

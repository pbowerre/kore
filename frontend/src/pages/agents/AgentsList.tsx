import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Play, Pause, Square, Loader2, CircleAlert, Cpu } from 'lucide-react';
import { fetchAgents } from '../../api';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
async function agentAction(id: string, action: 'pause' | 'stop') {
  const res = await fetch(`${API_URL}/agents/${id}/${action}`, { method: 'POST' });
  if (!res.ok) throw new Error('Action failed');
  return res.json();
}
async function triggerSimulate(id: string) {
  const res = await fetch(`${API_URL}/agents/${id}/simulate`, { method: 'POST' });
  if (!res.ok) throw new Error('Simulation failed');
  return res.json();
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    ACTIVE: 'badge-green', PAPER_TRADING: 'badge-blue',
    PAUSED: 'badge-amber', STOPPED: 'badge-red', DRAFT: 'badge-quiet', ERROR: 'badge-red',
  };
  return <span className={`badge ${map[status] || 'badge-quiet'}`}>{status.replace('_', ' ')}</span>;
}

export function AgentsList() {
  const [search, setSearch] = useState('');
  const qc = useQueryClient();

  const { data: agents = [], isLoading, isError } = useQuery({
    queryKey: ['agents'], queryFn: fetchAgents,
  });

  const simulate = useMutation({
    mutationFn: triggerSimulate,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['global-feed'] }); },
  });
  const action = useMutation({
    mutationFn: ({ id, act }: { id: string; act: 'pause' | 'stop' }) => agentAction(id, act),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['agents'] }); },
  });

  const filtered = agents.filter((a: any) =>
    `${a.name} ${a.status}`.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <>
      <header className="page-title">
        <div>
          <div className="eyebrow mono">STRATEGY REGISTRY</div>
          <h1>Agents</h1>
          <p>Autonomous trading strategies and their current state.</p>
        </div>
        <div className="title-actions">
          <Link to="/agents/create" className="button button-solid"><Plus size={14} /> Create Agent</Link>
        </div>
      </header>

      <div className="toolbar">
        <label className="search-field">
          <Cpu size={14} />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search agents…"
          />
        </label>
        <span className="result-count">{filtered.length} AGENTS</span>
      </div>

      {isLoading && <div className="skeleton-stack"><div className="skeleton" /><div className="skeleton" /><div className="skeleton" /></div>}
      {isError && (
        <div className="panel">
          <div className="empty-state">
            <div className="empty-mark"><CircleAlert size={18} /></div>
            <h3>Could not load agents</h3>
            <p>Make sure the backend API is running on port 3000.</p>
          </div>
        </div>
      )}

      {!isLoading && !isError && filtered.length === 0 && (
        <div className="panel">
          <div className="empty-state">
            <div className="empty-mark"><Cpu size={18} /></div>
            <h3>{search ? 'No matching agents' : 'No agents yet'}</h3>
            <p>{search ? 'Try a different search.' : 'Create your first autonomous trading strategy.'}</p>
            {!search && <Link to="/agents/create" className="button button-outline button-sm">Create agent</Link>}
          </div>
        </div>
      )}

      {filtered.length > 0 && (
        <div className="panel">
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>AGENT</th>
                  <th>STATUS</th>
                  <th>MIN EDGE</th>
                  <th>MAX POSITION</th>
                  <th>MAX DRAWDOWN</th>
                  <th>MAX DAILY LOSS</th>
                  <th>CONTROLS</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((agent: any) => (
                  <tr key={agent.id}>
                    <td>
                      <strong>{agent.name}</strong>
                      <small className="mono">{agent.slug}</small>
                    </td>
                    <td><StatusBadge status={agent.status} /></td>
                    <td className="mono">{agent.strategy?.minProbabilityEdge ?? '—'}%</td>
                    <td className="mono">${agent.riskConfig?.maxPositionSize ?? '—'}</td>
                    <td className="mono">{agent.riskConfig?.maxDrawdown ?? '—'}%</td>
                    <td className="mono">${agent.riskConfig?.maxDailyLoss ?? '—'}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          className="button button-ghost button-icon button-sm"
                          title="Run simulation cycle"
                          disabled={simulate.isPending}
                          onClick={() => simulate.mutate(agent.id)}
                        >
                          {simulate.isPending ? <Loader2 size={13} /> : <Play size={13} />}
                        </button>
                        <button
                          className="button button-ghost button-icon button-sm"
                          title="Pause agent"
                          onClick={() => action.mutate({ id: agent.id, act: 'pause' })}
                        >
                          <Pause size={13} />
                        </button>
                        <button
                          className="button button-ghost button-icon button-sm"
                          title="⚠ Stop agent — emergency kill switch"
                          style={{ color: 'var(--destructive)' }}
                          onClick={() => action.mutate({ id: agent.id, act: 'stop' })}
                        >
                          <Square size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}

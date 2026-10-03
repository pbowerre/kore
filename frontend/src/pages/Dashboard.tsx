import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { BarChart3, Activity, Cpu, ArrowRight, Play, Pause, Square, Loader2, CircleAlert } from 'lucide-react';
import { fetchAgents, fetchGlobalReasoningFeed } from '../api';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

async function triggerSimulate(id: string) {
  const res = await fetch(`${API_URL}/agents/${id}/simulate`, { method: 'POST' });
  if (!res.ok) throw new Error('Simulation failed');
  return res.json();
}
async function agentAction(id: string, action: 'pause' | 'stop') {
  const res = await fetch(`${API_URL}/agents/${id}/${action}`, { method: 'POST' });
  if (!res.ok) throw new Error('Action failed');
  return res.json();
}

const money = (n?: number | null) =>
  n == null ? '—' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    ACTIVE: 'badge-green', PAPER_TRADING: 'badge-blue',
    PAUSED: 'badge-amber', STOPPED: 'badge-red', DRAFT: 'badge-quiet',
  };
  return <span className={`badge ${map[status] || 'badge-quiet'}`}>{status.replace('_', ' ')}</span>;
}

function EventTypeIcon({ type }: { type: string }) {
  const icons: Record<string, { color: string; label: string }> = {
    MARKET_SCANNED:  { color: '#7ba8e8', label: '⊙' },
    NO_TRADE:        { color: '#8c99a5', label: '◌' },
    TRADE_PROPOSED:  { color: '#e6aa57', label: '◈' },
    RISK_CHECK:      { color: '#67d1a4', label: '◇' },
    TRADE_EXECUTED:  { color: '#67d1a4', label: '◆' },
    TRADE_REJECTED:  { color: '#df766d', label: '✕' },
  };
  const m = icons[type] || { color: '#8c99a5', label: '·' };
  return (
    <div className="event-icon" style={{ color: m.color, borderColor: `${m.color}28`, background: `${m.color}10`, fontFamily: 'var(--app-font-mono)', fontSize: 15 }}>
      {m.label}
    </div>
  );
}

export function Dashboard() {
  const qc = useQueryClient();

  const { data: agents = [], isLoading: agentsLoading, isError: agentsError } = useQuery({
    queryKey: ['agents'], queryFn: fetchAgents,
  });
  const { data: events = [] } = useQuery({
    queryKey: ['global-feed'], queryFn: fetchGlobalReasoningFeed, refetchInterval: 5000,
  });

  const simulate = useMutation({
    mutationFn: triggerSimulate,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['global-feed'] }); },
  });
  const action = useMutation({
    mutationFn: ({ id, act }: { id: string; act: 'pause' | 'stop' }) => agentAction(id, act),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['agents'] }); },
  });

  const activeAgents = agents.filter((a: any) => ['ACTIVE', 'PAPER_TRADING'].includes(a.status));

  return (
    <>
      <header className="page-title">
        <div>
          <div className="eyebrow mono">PAPER ACCOUNT / OVERVIEW</div>
          <h1>Dashboard</h1>
          <p>Platform state and live agent activity.</p>
        </div>
        <div className="title-actions">
          <span className="badge badge-amber">SIMULATED ONLY</span>
          <Link to="/agents/create" className="button button-solid"><Cpu size={14} /> New Agent</Link>
        </div>
      </header>

      {/* System strip */}
      <div className="system-strip">
        <span className="live-dot" />
        <strong>PAPER ENVIRONMENT</strong>
        <span>Execution provider: Mock · AI provider: Mock</span>
        <span className="strip-right mono">NO REAL FUNDS AT RISK</span>
      </div>

      {/* Metrics */}
      <div className="metric-grid">
        <div className="metric-panel">
          <div className="metric-label"><Cpu size={12} /> Total Agents</div>
          <div>
            <div className="metric-value">{agents.length}</div>
            <div className="metric-note">All registered strategies</div>
          </div>
        </div>
        <div className="metric-panel">
          <div className="metric-label"><Activity size={12} /> Active Now</div>
          <div>
            <div className="metric-value positive">{activeAgents.length}</div>
            <div className="metric-note">Paper trading or active</div>
          </div>
        </div>
        <div className="metric-panel">
          <div className="metric-label"><BarChart3 size={12} /> Events</div>
          <div>
            <div className="metric-value">{events.length}</div>
            <div className="metric-note">Reasoning events recorded</div>
          </div>
        </div>
        <div className="metric-panel">
          <div className="metric-label"><ArrowRight size={12} /> Execution</div>
          <div>
            <div className="metric-value amber">PAPER</div>
            <div className="metric-note">Simulated capital only</div>
          </div>
        </div>
      </div>

      {/* Dashboard grid */}
      <div className="dashboard-grid">
        {/* Agents panel */}
        <section className="panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow mono">STRATEGY REGISTRY</div>
              <h2>Agents</h2>
            </div>
            <Link to="/agents" className="button button-ghost button-sm">View all <ArrowRight size={12} /></Link>
          </div>

          {agentsLoading && <div style={{ padding: 24 }}><div className="skeleton-stack"><div className="skeleton" /><div className="skeleton" /></div></div>}
          {agentsError && (
            <div className="empty-state">
              <div className="empty-mark"><CircleAlert size={18} /></div>
              <h3>Could not load agents</h3>
              <p>Check the API connection.</p>
            </div>
          )}
          {!agentsLoading && agents.length === 0 && (
            <div className="empty-state">
              <div className="empty-mark"><Cpu size={18} /></div>
              <h3>No agents yet</h3>
              <p>Create your first autonomous strategy to get started.</p>
              <Link to="/agents/create" className="button button-outline button-sm">Create agent</Link>
            </div>
          )}

          {agents.map((agent: any) => (
            <div key={agent.id} style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                    <span style={{ fontWeight: 700, fontSize: 14 }}>{agent.name}</span>
                    <StatusBadge status={agent.status} />
                  </div>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)', display: 'flex', gap: 12 }}>
                    <span>EDGE ≥ {agent.strategy?.minProbabilityEdge ?? '—'}%</span>
                    <span>MAX ${agent.riskConfig?.maxPositionSize ?? '—'}</span>
                    <span>MAX DD {agent.riskConfig?.maxDrawdown ?? '—'}%</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button className="button button-ghost button-icon button-sm" title="Run cycle"
                    disabled={simulate.isPending}
                    onClick={() => simulate.mutate(agent.id)}>
                    {simulate.isPending ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
                  </button>
                  <button className="button button-ghost button-icon button-sm" title="Pause"
                    onClick={() => action.mutate({ id: agent.id, act: 'pause' })}>
                    <Pause size={13} />
                  </button>
                  <button className="button button-ghost button-icon button-sm" title="Stop — kill switch"
                    style={{ color: 'var(--destructive)' }}
                    onClick={() => action.mutate({ id: agent.id, act: 'stop' })}>
                    <Square size={13} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </section>

        {/* Activity panel */}
        <section className="panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow mono">AUDIT / EVENT STREAM</div>
              <h2>Live Activity</h2>
            </div>
            <Link to="/activity" className="button button-ghost button-sm">Full feed <ArrowRight size={12} /></Link>
          </div>

          {events.length === 0 ? (
            <div className="empty-state">
              <div className="empty-mark"><Activity size={18} /></div>
              <h3>No activity yet</h3>
              <p>Click ▶ on an agent to run a simulation cycle and see reasoning events here.</p>
            </div>
          ) : (
            events.slice(0, 10).map((e: any) => (
              <div key={e.id} className="event-row">
                <EventTypeIcon type={e.type} />
                <div className="event-body">
                  <div className="event-title">
                    <span>{e.agent?.name}</span>
                    <span className="badge badge-quiet">{e.type.replace(/_/g, ' ')}</span>
                  </div>
                  <div className="event-desc">{e.message}</div>
                </div>
                <div className="event-time">{new Date(e.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
              </div>
            ))
          )}
        </section>
      </div>
    </>
  );
}

import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { 
  Activity, BrainCircuit, TrendingUp, TrendingDown, 
  Loader2, AlertTriangle, Zap, Play, Pause, Square,
  Search, ShieldCheck, XCircle
} from 'lucide-react';
import { fetchAgents, fetchGlobalReasoningFeed } from '../api';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

async function simulateAgent(id: string) {
  const res = await fetch(`${API_URL}/agents/${id}/simulate`, { method: 'POST' });
  if (!res.ok) throw new Error('Simulation failed');
  return res.json();
}

async function agentAction(id: string, action: 'pause' | 'stop') {
  const res = await fetch(`${API_URL}/agents/${id}/${action}`, { method: 'POST' });
  if (!res.ok) throw new Error('Action failed');
  return res.json();
}

const MetricCard = ({ label, value, sub, positive }: { label: string, value: string, sub?: string, positive?: boolean }) => (
  <div className="bg-card border border-border rounded-xl p-5">
    <div className="text-sm text-zinc-500 mb-1">{label}</div>
    <div className={`text-2xl font-bold tabular-nums ${positive === true ? 'text-emerald-400' : positive === false ? 'text-rose-400' : 'text-zinc-100'}`}>
      {value}
    </div>
    {sub && <div className="text-xs text-zinc-500 mt-1">{sub}</div>}
  </div>
);

const EventIcon = ({ type }: { type: string }) => {
  switch (type) {
    case 'MARKET_SCANNED': return <Search className="w-4 h-4 text-blue-400" />;
    case 'NO_TRADE':       return <XCircle className="w-4 h-4 text-zinc-500" />;
    case 'TRADE_PROPOSED': return <Zap className="w-4 h-4 text-amber-400" />;
    case 'RISK_CHECK':     return <ShieldCheck className="w-4 h-4 text-emerald-400" />;
    case 'TRADE_EXECUTED': return <Activity className="w-4 h-4 text-emerald-400" />;
    case 'TRADE_REJECTED': return <AlertTriangle className="w-4 h-4 text-rose-400" />;
    default:               return <Activity className="w-4 h-4 text-zinc-400" />;
  }
};

const StatusBadge = ({ status }: { status: string }) => {
  const styles: Record<string, string> = {
    ACTIVE:       'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    PAPER_TRADING:'bg-blue-500/10 text-blue-400 border-blue-500/20',
    PAUSED:       'bg-amber-500/10 text-amber-400 border-amber-500/20',
    DRAFT:        'bg-zinc-500/10 text-zinc-400 border-zinc-500/20',
    STOPPED:      'bg-rose-500/10 text-rose-400 border-rose-500/20',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border ${styles[status] || styles.DRAFT}`}>
      {status.replace('_', ' ')}
    </span>
  );
};

export function Dashboard() {
  const queryClient = useQueryClient();

  const { data: agents = [], isLoading: agentsLoading } = useQuery({
    queryKey: ['agents'],
    queryFn: fetchAgents,
  });

  const { data: events = [] } = useQuery({
    queryKey: ['global-feed'],
    queryFn: fetchGlobalReasoningFeed,
    refetchInterval: 5000,
  });

  const simulateMutation = useMutation({
    mutationFn: simulateAgent,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['global-feed'] });
      queryClient.invalidateQueries({ queryKey: ['agents'] });
    },
  });

  const actionMutation = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'pause' | 'stop' }) =>
      agentAction(id, action),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['agents'] });
    },
  });

  const activeAgents = agents.filter((a: any) => ['ACTIVE', 'PAPER_TRADING'].includes(a.status));
  const recentEvents = events.slice(0, 8);

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
          <p className="text-zinc-400 mt-1">Platform overview and live activity.</p>
        </div>
        <Link to="/agents/create" className="flex items-center gap-2 bg-primary hover:bg-blue-600 text-primary-foreground px-4 py-2 rounded-lg font-medium transition-colors text-sm">
          <BrainCircuit className="w-4 h-4" /> New Agent
        </Link>
      </div>

      {/* Metrics row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <MetricCard label="Total Agents" value={String(agents.length)} sub="All time" />
        <MetricCard label="Active / Paper" value={String(activeAgents.length)} sub="Currently running" />
        <MetricCard label="Events Today" value={String(events.length)} sub="Reasoning events" />
        <MetricCard label="Execution Mode" value="PAPER" sub="No real funds at risk" />
      </div>

      {/* Main two-column layout */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">

        {/* Agents Panel */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-bold text-zinc-100">Agents</h2>
            <Link to="/agents" className="text-sm text-primary hover:underline">View all</Link>
          </div>

          {agentsLoading ? (
            <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 text-primary animate-spin" /></div>
          ) : agents.length === 0 ? (
            <div className="bg-card border border-border rounded-xl p-8 text-center">
              <BrainCircuit className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
              <p className="text-zinc-400 text-sm">No agents yet.</p>
              <Link to="/agents/create" className="text-primary text-sm hover:underline mt-2 inline-block">Create your first agent →</Link>
            </div>
          ) : (
            <div className="space-y-3">
              {agents.map((agent: any) => (
                <div key={agent.id} className="bg-card border border-border rounded-xl p-5 hover:border-zinc-700 transition-colors">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                        <BrainCircuit className="w-5 h-5 text-primary" />
                      </div>
                      <div>
                        <div className="font-semibold text-zinc-100">{agent.name}</div>
                        <StatusBadge status={agent.status} />
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => simulateMutation.mutate(agent.id)}
                        disabled={simulateMutation.isPending}
                        title="Run simulation cycle"
                        className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-emerald-400 transition-colors disabled:opacity-50"
                      >
                        {simulateMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                      </button>
                      <button
                        onClick={() => actionMutation.mutate({ id: agent.id, action: 'pause' })}
                        title="Pause agent"
                        className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-amber-400 transition-colors"
                      >
                        <Pause className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => actionMutation.mutate({ id: agent.id, action: 'stop' })}
                        title="Stop agent — kill switch"
                        className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-rose-400 transition-colors"
                      >
                        <Square className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-3 text-sm">
                    <div>
                      <div className="text-zinc-500 mb-0.5">Max Risk</div>
                      <div className="font-medium">${agent.riskConfig?.maxPositionSize ?? '—'}</div>
                    </div>
                    <div>
                      <div className="text-zinc-500 mb-0.5">Max Draw.</div>
                      <div className="font-medium">{agent.riskConfig?.maxDrawdown ?? '—'}%</div>
                    </div>
                    <div>
                      <div className="text-zinc-500 mb-0.5">Edge ≥</div>
                      <div className="font-medium">{agent.strategy?.minProbabilityEdge ?? '—'}%</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Activity Feed Panel */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-bold text-zinc-100">Live Activity</h2>
            <Link to="/activity" className="text-sm text-primary hover:underline">Full feed</Link>
          </div>

          <div className="space-y-2">
            {recentEvents.length === 0 ? (
              <div className="bg-card border border-border rounded-xl p-8 text-center">
                <Activity className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
                <p className="text-zinc-400 text-sm">No activity yet.</p>
                <p className="text-zinc-500 text-xs mt-1">Run a simulation cycle on any agent to see reasoning events here.</p>
              </div>
            ) : (
              recentEvents.map((event: any) => (
                <div key={event.id} className="bg-card border border-border rounded-xl px-4 py-3 flex items-start gap-3 hover:border-zinc-700 transition-colors">
                  <div className="mt-0.5"><EventIcon type={event.type} /></div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-zinc-200">{event.agent?.name}</span>
                      <span className="text-xs text-zinc-500 shrink-0">
                        {new Date(event.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 mt-0.5 truncate">{event.message}</p>
                    <span className="text-xs px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-500 mt-1 inline-block">
                      {event.type.replace(/_/g, ' ')}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Risk alerts strip */}
      <section>
        <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-5 flex items-start gap-4">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-medium text-amber-100 mb-1">Paper Trading Mode Active</div>
            <p className="text-sm text-amber-200/70">
              All agents are running in paper trading mode. No real funds are at risk. 
              The deterministic risk engine is enforcing all configured limits on simulated capital.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

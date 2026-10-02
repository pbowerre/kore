import React from 'react';
import { Link } from 'react-router-dom';
import { Plus, Play, Pause, Square, TrendingUp, AlertTriangle, Loader2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { fetchAgents } from '../../api';

const StatusBadge = ({ status, mode }: { status: string; mode: string }) => {
  if (status === 'ACTIVE') {
    return <span className="inline-flex items-center px-2 py-1 rounded text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">{mode === 'PAPER' ? 'PAPER TRADING' : 'LIVE'}</span>;
  }
  if (status === 'PAUSED') {
    return <span className="inline-flex items-center px-2 py-1 rounded text-xs font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20">PAUSED</span>;
  }
  return <span className="inline-flex items-center px-2 py-1 rounded text-xs font-medium bg-zinc-500/10 text-zinc-400 border border-zinc-500/20">{status}</span>;
};

export function AgentsList() {
  const { data: agents = [], isLoading, isError } = useQuery({
    queryKey: ['agents'],
    queryFn: fetchAgents,
  });

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight mb-2">Agents</h1>
          <p className="text-zinc-400">Discover and manage your autonomous trading strategies.</p>
        </div>
        <Link to="/agents/create" className="flex items-center gap-2 bg-primary hover:bg-blue-600 text-primary-foreground px-4 py-2 rounded-lg font-medium transition-colors">
          <Plus className="w-5 h-5" />
          Create Agent
        </Link>
      </div>

      {isLoading && (
        <div className="flex items-center justify-center p-12">
          <Loader2 className="w-8 h-8 text-primary animate-spin" />
        </div>
      )}

      {isError && (
        <div className="p-4 bg-rose-500/10 border border-rose-500/20 text-rose-400 rounded-lg flex items-center gap-3 mb-6">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <p>Failed to load agents. Make sure the backend API is running.</p>
        </div>
      )}

      {!isLoading && !isError && agents.length === 0 && (
        <div className="text-center py-16 bg-card border border-border rounded-xl">
          <div className="w-16 h-16 bg-zinc-800 rounded-full flex items-center justify-center mx-auto mb-4">
            <Plus className="w-8 h-8 text-zinc-500" />
          </div>
          <h3 className="text-lg font-bold text-zinc-200 mb-2">No agents yet</h3>
          <p className="text-zinc-400 mb-6">Create your first autonomous strategy to get started.</p>
          <Link to="/agents/create" className="inline-flex items-center gap-2 bg-primary hover:bg-blue-600 text-primary-foreground px-4 py-2 rounded-lg font-medium transition-colors">
            Create Agent
          </Link>
        </div>
      )}

      {!isLoading && agents.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {agents.map((agent: any) => (
            <div key={agent.id} className="bg-card border border-border rounded-xl p-6 shadow-sm hover:border-zinc-700 transition-colors group cursor-pointer">
              <div className="flex justify-between items-start mb-6">
                <div>
                  <h3 className="font-bold text-lg text-zinc-100">{agent.name}</h3>
                  <div className="mt-2"><StatusBadge status={agent.status} mode={agent.executionMode} /></div>
                </div>
                <div className="flex gap-1 text-zinc-500 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button className="p-1 hover:text-emerald-400 transition-colors" title="Start Agent"><Play className="w-4 h-4" /></button>
                  <button className="p-1 hover:text-amber-400 transition-colors" title="Pause Agent"><Pause className="w-4 h-4" /></button>
                  <button className="p-1 hover:text-rose-400 transition-colors" title="Stop Agent"><Square className="w-4 h-4" /></button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 mb-6">
                <div>
                  <div className="text-sm text-zinc-500 flex items-center gap-1 mb-1"><TrendingUp className="w-3 h-3" /> Return</div>
                  <div className="font-semibold text-zinc-400">0.00%</div>
                </div>
                <div>
                  <div className="text-sm text-zinc-500 flex items-center gap-1 mb-1"><AlertTriangle className="w-3 h-3" /> Drawdown</div>
                  <div className="font-semibold text-zinc-400">0.00%</div>
                </div>
                <div>
                  <div className="text-sm text-zinc-500 mb-1">Max Risk</div>
                  <div className="font-semibold text-zinc-200">${agent.riskConfig?.maxPositionSize || 'N/A'}</div>
                </div>
                <div>
                  <div className="text-sm text-zinc-500 mb-1">Trades</div>
                  <div className="font-semibold text-zinc-200">0</div>
                </div>
              </div>
              
              <div className="pt-4 border-t border-border flex justify-between items-center text-sm text-primary font-medium">
                <span>View Details</span>
                <span className="opacity-0 group-hover:opacity-100 transition-opacity">→</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

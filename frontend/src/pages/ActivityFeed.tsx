import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchGlobalReasoningFeed } from '../api';
import { Loader2, AlertTriangle, Search, Activity, ShieldCheck, Zap, XCircle } from 'lucide-react';

const EventIcon = ({ type }: { type: string }) => {
  switch (type) {
    case 'MARKET_SCANNED': return <Search className="w-5 h-5 text-blue-400" />;
    case 'NO_TRADE': return <XCircle className="w-5 h-5 text-zinc-500" />;
    case 'TRADE_PROPOSED': return <Zap className="w-5 h-5 text-amber-400" />;
    case 'RISK_CHECK': return <ShieldCheck className="w-5 h-5 text-emerald-400" />;
    case 'TRADE_EXECUTED': return <Activity className="w-5 h-5 text-emerald-400" />;
    case 'TRADE_REJECTED': return <AlertTriangle className="w-5 h-5 text-rose-400" />;
    default: return <Activity className="w-5 h-5 text-zinc-400" />;
  }
};

const EventDetails = ({ type, metadata }: { type: string, metadata: any }) => {
  if (!metadata) return null;

  if (type === 'TRADE_PROPOSED' || type === 'NO_TRADE') {
    return (
      <div className="mt-4 grid grid-cols-2 gap-4 bg-zinc-900 rounded-lg p-4 border border-zinc-800">
        <div>
          <div className="text-xs text-zinc-500 mb-1">Market Prob.</div>
          <div className="font-semibold">{(metadata.marketProbability * 100).toFixed(1)}%</div>
        </div>
        <div>
          <div className="text-xs text-zinc-500 mb-1">Agent Estimate</div>
          <div className="font-semibold text-blue-400">{(metadata.estimatedProbability * 100).toFixed(1)}%</div>
        </div>
        <div>
          <div className="text-xs text-zinc-500 mb-1">Edge</div>
          <div className="font-semibold text-emerald-400">{metadata.edge?.toFixed(1)}%</div>
        </div>
        <div>
          <div className="text-xs text-zinc-500 mb-1">Confidence</div>
          <div className="font-semibold">{metadata.confidence?.toFixed(1)}%</div>
        </div>
      </div>
    );
  }

  if (type === 'RISK_CHECK') {
    return (
      <div className="mt-4 space-y-2 bg-zinc-900 rounded-lg p-4 border border-zinc-800">
        {metadata.checks?.map((check: any, i: number) => (
          <div key={i} className="flex items-center justify-between text-sm">
            <span className="text-zinc-400">{check.rule}</span>
            <span className={check.passed ? 'text-emerald-400' : 'text-rose-400'}>
              {check.passed ? 'PASS' : 'FAIL'} - {check.message}
            </span>
          </div>
        ))}
      </div>
    );
  }

  return null;
};

export function ActivityFeed() {
  const { data: events = [], isLoading, isError } = useQuery({
    queryKey: ['global-feed'],
    queryFn: fetchGlobalReasoningFeed,
    refetchInterval: 5000 // Poll every 5s for live updates
  });

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight mb-2">Live Activity</h1>
        <p className="text-zinc-400">Real-time reasoning and execution events across all agents.</p>
      </div>

      {isLoading && (
        <div className="flex justify-center p-12">
          <Loader2 className="w-8 h-8 text-primary animate-spin" />
        </div>
      )}

      {isError && (
        <div className="p-4 bg-rose-500/10 border border-rose-500/20 text-rose-400 rounded-lg flex items-center gap-3 mb-6">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <p>Failed to load activity feed.</p>
        </div>
      )}

      <div className="space-y-4">
        {events.map((event: any) => (
          <div key={event.id} className="bg-card border border-border rounded-xl p-6 shadow-sm">
            <div className="flex gap-4">
              <div className="pt-1">
                <EventIcon type={event.type} />
              </div>
              <div className="flex-1">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-zinc-100">{event.agent.name}</span>
                    <span className="text-xs px-2 py-0.5 rounded bg-zinc-800 text-zinc-400">
                      {event.type.replace('_', ' ')}
                    </span>
                  </div>
                  <span className="text-xs text-zinc-500">
                    {new Date(event.createdAt).toLocaleTimeString()}
                  </span>
                </div>
                
                <p className="text-zinc-300 text-sm leading-relaxed">
                  {event.message}
                </p>

                <EventDetails type={event.type} metadata={event.metadata} />
              </div>
            </div>
          </div>
        ))}

        {!isLoading && events.length === 0 && (
          <div className="text-center py-16 bg-card border border-border rounded-xl">
            <Activity className="w-12 h-12 text-zinc-600 mx-auto mb-4" />
            <h3 className="text-lg font-bold text-zinc-200 mb-2">No activity yet</h3>
            <p className="text-zinc-400">Trigger a simulation or wait for live agents to scan markets.</p>
          </div>
        )}
      </div>
    </div>
  );
}

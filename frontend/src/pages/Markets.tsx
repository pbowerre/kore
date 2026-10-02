import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, AlertTriangle, TrendingUp, Droplets, BarChart3 } from 'lucide-react';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

async function fetchMarkets() {
  const res = await fetch(`${API_URL}/markets`);
  if (!res.ok) throw new Error('Failed to fetch markets');
  return res.json();
}

async function seedMarkets() {
  const res = await fetch(`${API_URL}/markets/seed`, { method: 'POST' });
  if (!res.ok) throw new Error('Failed to seed markets');
  return res.json();
}

const CategoryBadge = ({ category }: { category: string }) => {
  const colors: Record<string, string> = {
    Crypto: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
    Finance: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    Politics: 'bg-purple-500/10 text-purple-400 border-purple-500/20',
  };
  return (
    <span className={`px-2 py-0.5 text-xs rounded border font-medium ${colors[category] || 'bg-zinc-500/10 text-zinc-400 border-zinc-500/20'}`}>
      {category}
    </span>
  );
};

function ProbabilityBar({ yes, no }: { yes: number; no: number }) {
  return (
    <div className="mt-3">
      <div className="flex justify-between text-xs mb-1">
        <span className="text-emerald-400 font-medium">YES {(yes * 100).toFixed(0)}¢</span>
        <span className="text-rose-400 font-medium">NO {(no * 100).toFixed(0)}¢</span>
      </div>
      <div className="h-2 rounded-full overflow-hidden bg-zinc-800 flex">
        <div className="bg-emerald-500/60 transition-all" style={{ width: `${yes * 100}%` }} />
        <div className="bg-rose-500/60 transition-all flex-1" />
      </div>
    </div>
  );
}

export function Markets() {
  const { data: markets = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['markets'],
    queryFn: fetchMarkets,
  });

  const handleSeed = async () => {
    await seedMarkets();
    refetch();
  };

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight mb-2">Markets</h1>
          <p className="text-zinc-400">Live prediction markets available for agent strategies.</p>
        </div>
        {markets.length === 0 && !isLoading && (
          <button onClick={handleSeed} className="text-sm bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-4 py-2 rounded-lg transition-colors">
            Seed Mock Markets
          </button>
        )}
      </div>

      {isLoading && (
        <div className="flex justify-center py-12"><Loader2 className="w-8 h-8 text-primary animate-spin" /></div>
      )}

      {isError && (
        <div className="p-4 bg-rose-500/10 border border-rose-500/20 text-rose-400 rounded-lg flex items-center gap-3 mb-6">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <p>Failed to load markets. Make sure the backend API is running.</p>
        </div>
      )}

      {!isLoading && markets.length === 0 && (
        <div className="text-center py-16 bg-card border border-border rounded-xl">
          <BarChart3 className="w-12 h-12 text-zinc-600 mx-auto mb-4" />
          <h3 className="text-lg font-bold text-zinc-200 mb-2">No markets available</h3>
          <p className="text-zinc-400 mb-6 text-sm">Click "Seed Mock Markets" above to populate development data.</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {markets.map((market: any) => (
          <div key={market.id} className="bg-card border border-border rounded-xl p-6 hover:border-zinc-700 transition-colors">
            <div className="flex items-start justify-between gap-3 mb-3">
              <h3 className="font-semibold text-zinc-100 leading-snug">{market.title}</h3>
              <CategoryBadge category={market.category} />
            </div>

            {market.description && (
              <p className="text-xs text-zinc-500 mb-4 leading-relaxed">{market.description}</p>
            )}

            <ProbabilityBar yes={market.yesPrice} no={market.noPrice} />

            <div className="grid grid-cols-2 gap-3 mt-4 pt-4 border-t border-border">
              <div className="flex items-center gap-1.5 text-sm">
                <BarChart3 className="w-3.5 h-3.5 text-zinc-500" />
                <span className="text-zinc-500">Vol:</span>
                <span className="text-zinc-200">${(market.volume / 1_000_000).toFixed(1)}M</span>
              </div>
              <div className="flex items-center gap-1.5 text-sm">
                <Droplets className="w-3.5 h-3.5 text-zinc-500" />
                <span className="text-zinc-500">Liq:</span>
                <span className="text-zinc-200">${(market.liquidity / 1_000).toFixed(0)}K</span>
              </div>
            </div>

            <div className="mt-3 text-xs text-zinc-600">
              Source: <span className="font-mono">{market.source}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

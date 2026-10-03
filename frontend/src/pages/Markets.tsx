import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, CircleAlert, BarChart3, Search } from 'lucide-react';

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

const money = (n: number) =>
  n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1)}M` :
  n >= 1_000 ? `$${(n / 1_000).toFixed(0)}K` : `$${n}`;

export function Markets() {
  const [search, setSearch] = useState('');
  const { data: markets = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['markets'], queryFn: fetchMarkets,
  });

  const filtered = markets.filter((m: any) =>
    `${m.title} ${m.description} ${m.category}`.toLowerCase().includes(search.toLowerCase())
  );

  const handleSeed = async () => { await seedMarkets(); refetch(); };

  return (
    <>
      <header className="page-title">
        <div>
          <div className="eyebrow mono">PREDICTION MARKETS / LIVE DATA</div>
          <h1>Markets</h1>
          <p>Active prediction markets available for agent strategies.</p>
        </div>
        <div className="title-actions">
          <span className="badge badge-quiet">DEV SAMPLE</span>
          {!isLoading && markets.length === 0 && (
            <button className="button button-outline" onClick={handleSeed}>Seed Mock Markets</button>
          )}
        </div>
      </header>

      <div className="toolbar">
        <label className="search-field">
          <Search size={14} />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search markets…"
          />
        </label>
        <span className="result-count">{filtered.length} MARKETS</span>
      </div>

      {isLoading && <div className="skeleton-stack"><div className="skeleton" /><div className="skeleton" /><div className="skeleton" /></div>}

      {isError && (
        <div className="panel">
          <div className="empty-state">
            <div className="empty-mark"><CircleAlert size={18} /></div>
            <h3>Could not load markets</h3>
            <p>Make sure the backend API is running on port 3000.</p>
            <button className="button button-outline button-sm" onClick={() => refetch()}>Retry</button>
          </div>
        </div>
      )}

      {!isLoading && !isError && filtered.length === 0 && (
        <div className="panel">
          <div className="empty-state">
            <div className="empty-mark"><BarChart3 size={18} /></div>
            <h3>{search ? 'No matching markets' : 'No markets available'}</h3>
            <p>{search ? 'Try a different search.' : 'Click "Seed Mock Markets" above to populate development data.'}</p>
          </div>
        </div>
      )}

      {filtered.length > 0 && (
        <div className="panel">
          <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', fontSize: 11, color: 'var(--muted-foreground)' }}>
            Sample values are displayed as received from the development API. They do not constitute a quote or recommendation.
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>MARKET</th>
                  <th>CATEGORY</th>
                  <th>YES PROB</th>
                  <th>VOLUME</th>
                  <th>LIQUIDITY</th>
                  <th>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((market: any) => (
                  <tr key={market.id}>
                    <td>
                      <div className="market-title-cell">
                        <strong>{market.title}</strong>
                        <small>{market.description}</small>
                        <span className="market-source mono">DEV_SAMPLE · {market.status}</span>
                      </div>
                    </td>
                    <td>
                      <span className={`badge ${market.category === 'Crypto' ? 'badge-blue' : market.category === 'Finance' ? 'badge-green' : 'badge-quiet'}`}>
                        {market.category}
                      </span>
                    </td>
                    <td>
                      <span className="prob-value mono">{(market.yesPrice * 100).toFixed(1)}%</span>
                      <span className="prob-track">
                        <i style={{ width: `${Math.max(0, Math.min(100, market.yesPrice * 100))}%` }} />
                      </span>
                    </td>
                    <td className="mono">{money(market.volume)}</td>
                    <td className="mono">{money(market.liquidity)}</td>
                    <td>
                      <span className={`badge ${market.status === 'ACTIVE' ? 'badge-green' : 'badge-quiet'}`}>{market.status}</span>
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

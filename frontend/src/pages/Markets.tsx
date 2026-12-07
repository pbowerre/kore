import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert, BarChart3, Search, RefreshCw } from 'lucide-react';
import { API_URL } from '../api';
import { toPercentString } from '../utils/money';

async function fetchMarkets() {
  const res = await fetch(`${API_URL}/markets`, { credentials: 'include' });
  if (!res.ok) throw new Error('Failed to fetch markets');
  return res.json();
}

async function syncLiveMarkets() {
  const res = await fetch(`${API_URL}/markets/seed`, { method: 'POST', credentials: 'include' });
  if (!res.ok) throw new Error('Failed to sync live markets');
  return res.json();
}

const money = (n: number) =>
  n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1)}M` :
  n >= 1_000 ? `$${(n / 1_000).toFixed(0)}K` : `$${n}`;

export function Markets() {
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);
  const { data: markets = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['markets'], queryFn: fetchMarkets,
  });

  const filtered = markets.filter((m: any) =>
    `${m.title} ${m.description} ${m.category}`.toLowerCase().includes(search.toLowerCase())
  );

  const handleSync = async () => { 
    setSyncing(true);
    try {
      await syncLiveMarkets(); 
      await refetch();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <>
      <header className="page-title">
        <div>
          <div className="eyebrow mono">PREDICTION MARKETS / LIVE PROTOCOL FEEDS</div>
          <h1>Markets</h1>
          <p>Active prediction markets monitored by autonomous arbitrage agents.</p>
        </div>
        <div className="title-actions" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <span className="badge badge-green" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span className="live-dot" /> LIVE PROTOCOL FEED
          </span>
          <button 
            className="button button-outline" 
            disabled={syncing} 
            onClick={handleSync}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}
          >
            <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} />
            <span>{syncing ? 'Syncing...' : 'Sync Live Markets'}</span>
          </button>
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
            <p>Make sure the backend API server is running.</p>
            <button className="button button-outline button-sm" onClick={() => refetch()}>Retry</button>
          </div>
        </div>
      )}

      {!isLoading && !isError && filtered.length === 0 && (
        <div className="panel">
          <div className="empty-state">
            <div className="empty-mark"><BarChart3 size={18} /></div>
            <h3>{search ? 'No matching markets' : 'No markets available'}</h3>
            <p>{search ? 'Try a different search term.' : 'Click "Sync Live Markets" to fetch current contracts from Polymarket & Kalshi.'}</p>
            <button className="button button-solid button-sm" style={{ marginTop: 12 }} onClick={handleSync}>
              Sync Live Markets
            </button>
          </div>
        </div>
      )}

      {filtered.length > 0 && (
        <div className="panel">
          <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', fontSize: 11, color: 'var(--muted-foreground)' }}>
            Real-time market probabilities and orderbook liquidity ingested from decentralized prediction protocol feeds.
          </div>
          <div className="table-scroll desktop-only-table">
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
                      <span className="prob-value mono">{toPercentString(market.yesPrice)}</span>
                      <span className="prob-track">
                        <i style={{ width: `${Math.max(0, Math.min(100, market.yesPrice * 1e2))}%` }} />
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

          <div className="mobile-only-cards">
            {filtered.map((market: any) => (
              <div key={market.id} className="mobile-market-card">
                <div className="mobile-market-card-top">
                  <span className={`badge ${market.category === 'Crypto' ? 'badge-blue' : market.category === 'Finance' ? 'badge-green' : 'badge-quiet'}`}>
                    {market.category}
                  </span>
                  <span className={`badge ${market.status === 'ACTIVE' ? 'badge-green' : 'badge-quiet'}`}>
                    {market.status}
                  </span>
                </div>
                <strong className="mobile-market-title">{market.title}</strong>
                {market.description && (
                  <p className="mobile-market-desc">{market.description}</p>
                )}
                <div className="mobile-market-stats">
                  <div>
                    <span className="mobile-market-stat-label">YES PROB</span>
                    <span className="prob-value mono">{toPercentString(market.yesPrice)}</span>
                    <span className="prob-track">
                      <i style={{ width: `${Math.max(0, Math.min(100, market.yesPrice * 1e2))}%` }} />
                    </span>
                  </div>
                  <div>
                    <span className="mobile-market-stat-label">VOLUME</span>
                    <span className="mono" style={{ fontSize: 13, fontWeight: 600 }}>{money(market.volume)}</span>
                  </div>
                  <div>
                    <span className="mobile-market-stat-label">LIQUIDITY</span>
                    <span className="mono" style={{ fontSize: 13, fontWeight: 600 }}>{money(market.liquidity)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

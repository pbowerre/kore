import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CircleAlert, Search, Activity } from 'lucide-react';
import { fetchGlobalReasoningFeed } from '../api';
import { toPercentString } from '../utils/money';

const EVENT_ICONS: Record<string, { char: string; color: string }> = {
  MARKET_SCANNED:  { char: '⊙', color: '#7ba8e8' },
  NO_TRADE:        { char: '◌', color: '#4a5568' },
  TRADE_PROPOSED:  { char: '◈', color: '#e6aa57' },
  RISK_CHECK:      { char: '◇', color: '#67d1a4' },
  TRADE_EXECUTED:  { char: '◆', color: '#67d1a4' },
  TRADE_REJECTED:  { char: '✕', color: '#df766d' },
};

function RiskDetails({ metadata }: { metadata: any }) {
  if (!metadata?.checks) return null;
  return (
    <div style={{ marginTop: 8, padding: '10px 12px', background: 'rgba(255,255,255,0.025)', borderRadius: 6, border: '1px solid var(--border)' }}>
      {metadata.checks.map((c: any, i: number) => (
        <div key={i} className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, padding: '3px 0', color: 'var(--muted-foreground)' }}>
          <span>{c.rule}</span>
          <span style={{ color: c.passed ? 'var(--primary)' : 'var(--destructive)' }}>
            {c.passed ? '✓ PASS' : '✕ FAIL'} — {c.message}
          </span>
        </div>
      ))}
    </div>
  );
}

export function ActivityFeed() {
  const [search, setSearch] = useState('');

  const { data: events = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['global-feed'],
    queryFn: fetchGlobalReasoningFeed,
    refetchInterval: 5000,
  });

  const filtered = events.filter((e: any) =>
    `${e.message} ${e.type} ${e.agent?.name}`.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <>
      <header className="page-title">
        <div>
          <div className="eyebrow mono">AUDIT / EVENT STREAM</div>
          <h1>Activity</h1>
          <p>Recorded agent decisions and risk evaluations, ordered by the persisted event feed.</p>
        </div>
        <div className="title-actions">
          <span className="badge badge-quiet">EVENT LOG</span>
        </div>
      </header>

      <div className="toolbar">
        <label className="search-field">
          <Search size={14} />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Filter event records…"
          />
        </label>
        <span className="result-count">{filtered.length} EVENTS</span>
      </div>

      {isLoading && <div className="skeleton-stack"><div className="skeleton" /><div className="skeleton" /><div className="skeleton" /><div className="skeleton" /></div>}

      {isError && (
        <div className="panel">
          <div className="empty-state">
            <div className="empty-mark"><CircleAlert size={18} /></div>
            <h3>Could not load activity</h3>
            <p>Make sure the backend is running.</p>
            <button className="button button-outline button-sm" onClick={() => refetch()}>Retry</button>
          </div>
        </div>
      )}

      <div className="panel">
        {!isLoading && filtered.length === 0 && (
          <div className="empty-state">
            <div className="empty-mark"><Activity size={18} /></div>
            <h3>{search ? 'No matching events' : 'No activity recorded'}</h3>
            <p>{search ? 'Try another search.' : 'Persisted events will appear here when an agent is evaluated or controlled.'}</p>
          </div>
        )}

        {filtered.map((e: any) => {
          const icon = EVENT_ICONS[e.type] || { char: '·', color: '#4a5568' };
          return (
            <div key={e.id} className="event-row">
              <div
                className="event-icon mono"
                style={{ color: icon.color, borderColor: `${icon.color}28`, background: `${icon.color}10`, fontSize: 15 }}
              >
                {icon.char}
              </div>
              <div className="event-body">
                <div className="event-title">
                  <span>{e.agent?.name}</span>
                  <span className="badge badge-quiet">{e.type.replace(/_/g, ' ')}</span>
                </div>
                <div className="event-desc">{e.message}</div>
                {e.metadata && e.type === 'RISK_CHECK' && <RiskDetails metadata={e.metadata} />}
                {e.metadata && (e.type === 'TRADE_PROPOSED' || e.type === 'NO_TRADE') && (
                  <div style={{ display: 'flex', gap: 16, marginTop: 8, fontSize: 11, fontFamily: 'var(--app-font-mono)' }}>
                    <span style={{ color: 'var(--muted-foreground)' }}>Market: <span style={{ color: 'var(--foreground)' }}>{toPercentString(e.metadata.marketProbability)}</span></span>
                    <span style={{ color: 'var(--muted-foreground)' }}>Agent Est.: <span style={{ color: 'var(--primary)' }}>{toPercentString(e.metadata.estimatedProbability)}</span></span>
                    <span style={{ color: 'var(--muted-foreground)' }}>Edge: <span style={{ color: 'var(--accent)' }}>{e.metadata.edge?.toFixed(1)}%</span></span>
                  </div>
                )}
              </div>
              <div className="event-time">{new Date(e.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</div>
            </div>
          );
        })}
      </div>
    </>
  );
}

// Portfolio page — Live Ledger & Positions
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { 
  BarChart3, ArrowRight, CircleAlert, Play, 
  Loader2, ArrowUpRight, ArrowDownRight, CheckCircle2, Wallet 
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fetchPositions, fetchTrades, triggerAllCycles, closePositionApi } from '../api';
import { formatMoney, toMinor } from '../utils/money';

const money = (n: number) => formatMoney(toMinor(n));

export function Portfolio() {
  const { user, setFundModalOpen, refreshUser } = useAuth();
  const qc = useQueryClient();
  const isLive = user.mode === 'LIVE';

  const { data: positions = [], isLoading: posLoading } = useQuery({
    queryKey: ['portfolio-positions'],
    queryFn: () => fetchPositions(),
    refetchInterval: 6000,
  });

  const { data: trades = [], isLoading: tradesLoading } = useQuery({
    queryKey: ['portfolio-trades'],
    queryFn: () => fetchTrades(),
    refetchInterval: 6000,
  });

  const runCycle = useMutation({
    mutationFn: triggerAllCycles,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['portfolio-positions'] });
      qc.invalidateQueries({ queryKey: ['portfolio-trades'] });
      qc.invalidateQueries({ queryKey: ['global-feed'] });
      qc.invalidateQueries({ queryKey: ['system-summary'] });
      refreshUser();
    },
  });

  const closePos = useMutation({
    mutationFn: (positionId: string) => closePositionApi(positionId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['portfolio-positions'] });
      qc.invalidateQueries({ queryKey: ['portfolio-trades'] });
      qc.invalidateQueries({ queryKey: ['global-feed'] });
      qc.invalidateQueries({ queryKey: ['system-summary'] });
      refreshUser();
    },
  });

  // Calculate live portfolio statistics
  const investedCapitalUsd = positions.reduce((sum: number, p: any) => sum + (p.size || 0), 0);
  const totalUnrealizedPnl = positions.reduce((sum: number, p: any) => sum + (p.unrealizedPnL || 0), 0);
  const totalRealizedPnl = trades.reduce((sum: number, t: any) => sum + (t.pnl || 0), 0);

  const baseCapital = isLive ? user.liveBalance : user.testBalance;
  const availableCapitalUsd = Math.max(0, baseCapital);
  const totalCapitalUsd = availableCapitalUsd + investedCapitalUsd + totalUnrealizedPnl;

  return (
    <>
      <header className="page-title">
        <div>
          <div className="eyebrow mono">{isLive ? 'LIVE ACCOUNT / LEDGER' : 'PAPER TEST ACCOUNT / LEDGER'}</div>
          <h1>Portfolio & Trading Ledger</h1>
          <p>{isLive ? 'Connected non-custodial smart wallet and live trade executions.' : 'Active positions, capital allocations, and simulated agent executions.'}</p>
        </div>
        <div className="title-actions" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <button 
            className="button button-solid"
            disabled={runCycle.isPending}
            onClick={() => runCycle.mutate()}
            style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}
            title="Scan prediction orderbooks and execute agent trades"
          >
            {runCycle.isPending ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
            <span>{runCycle.isPending ? 'Agents Executing...' : 'Run Trade Cycle'}</span>
          </button>
          <button 
            className="button button-outline"
            onClick={() => setFundModalOpen(true)}
            style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}
            title="Deposit funds into your wallet"
          >
            <Wallet size={14} />
            <span>+ Fund Wallet</span>
          </button>
          <span className={`badge ${isLive ? 'badge-green' : 'badge-amber'}`}>
            {isLive ? 'LIVE NON-CUSTODIAL' : 'SIMULATED MODE'}
          </span>
        </div>
      </header>

      <div className="system-strip">
        <span className="live-dot" style={{ background: isLive ? '#22c55e' : 'var(--accent)' }} />
        <strong>PORTFOLIO ENGINE</strong>
        <span>{isLive ? 'Live Non-Custodial Account' : 'Deterministic Sandbox'}</span>
        <span>USD</span>
        <span className="strip-right mono">
          {positions.length} ACTIVE POSITIONS · {trades.length} TRADES SETTLED
        </span>
      </div>

      <div className="metric-grid">
        <div className="metric-panel">
          <div className="metric-label"><BarChart3 size={12} /> Total Capital</div>
          <div>
            <div className="metric-value">{money(totalCapitalUsd)}</div>
            <div className="metric-note">{isLive ? 'Real non-custodial assets' : 'Persisted paper balance + PnL'}</div>
          </div>
        </div>

        <div className="metric-panel">
          <div className="metric-label"><ArrowRight size={12} /> Available Capital</div>
          <div>
            <div className="metric-value">{money(availableCapitalUsd)}</div>
            <div className="metric-note">Unallocated liquidity ready for agents</div>
          </div>
        </div>

        <div className="metric-panel">
          <div className="metric-label">Invested in Contracts</div>
          <div>
            <div className="metric-value">{money(investedCapitalUsd)}</div>
            <div className="metric-note">{positions.length} active binary positions</div>
          </div>
        </div>

        <div className="metric-panel">
          <div className="metric-label">Cumulative Agent P&L</div>
          <div>
            <div className="metric-value" style={{ color: (totalUnrealizedPnl + totalRealizedPnl) >= 0 ? '#4ade80' : '#f87171' }}>
              {(totalUnrealizedPnl + totalRealizedPnl) >= 0 ? '+' : ''}{money(totalUnrealizedPnl + totalRealizedPnl)}
            </div>
            <div className="metric-note">
              Realized: {money(totalRealizedPnl)} · Open: {money(totalUnrealizedPnl)}
            </div>
          </div>
        </div>
      </div>

      {positions.length === 0 && trades.length === 0 && (
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 14, padding: '14px 18px', background: 'rgba(230,170,87,0.07)', border: '1px solid rgba(230,170,87,0.2)', borderRadius: 'var(--radius)', marginBottom: 20, fontSize: 13 }}>
          <CircleAlert size={17} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <div>
            <strong style={{ color: 'var(--accent)', fontSize: 13, display: 'block' }}>No trade history recorded yet</strong>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--muted-foreground)' }}>Click <strong>"Run Trade Cycle"</strong> above to let your autonomous agents scan market edges and execute orders.</p>
          </div>
          <button 
            className="button button-outline button-sm mono" 
            style={{ marginLeft: 'auto', fontSize: 11 }}
            onClick={() => runCycle.mutate()}
            disabled={runCycle.isPending}
          >
            EXECUTE NOW
          </button>
        </div>
      )}

      {/* Open Positions Panel */}
      <div className="panel" style={{ marginBottom: 20 }}>
        <div className="panel-heading">
          <div>
            <div className="eyebrow mono">ACTIVE EXPOSURE & PREDICTIONS</div>
            <h2>Open Positions</h2>
          </div>
          <span className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
            {positions.length} ACTIVE CONTRACTS
          </span>
        </div>

        {posLoading ? (
          <div className="skeleton-stack" style={{ padding: 16 }}>
            <div className="skeleton" /><div className="skeleton" />
          </div>
        ) : positions.length === 0 ? (
          <div className="empty-state">
            <div className="empty-mark" style={{ fontFamily: 'var(--app-font-mono)', fontSize: 15, color: 'var(--muted-foreground)' }}>◌</div>
            <h3>No open positions</h3>
            <p>Positions opened by trading agents appear here with real-time unrealized PnL.</p>
            <button onClick={() => runCycle.mutate()} className="button button-outline button-sm" style={{ marginTop: 8 }}>
              Run Agent Scan
            </button>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>CONTRACT / PREDICTION</th>
                  <th>AGENT</th>
                  <th>OUTCOME</th>
                  <th>ALLOCATION</th>
                  <th>ENTRY PRICE</th>
                  <th>CURRENT PRICE</th>
                  <th>UNREALIZED P&L</th>
                  <th>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {positions.map((pos: any) => (
                  <tr key={pos.id}>
                    <td>
                      <strong>{pos.market?.title || 'Prediction Contract'}</strong>
                      <small className="mono" style={{ color: 'var(--muted-foreground)' }}>ID: {pos.id.slice(-8)}</small>
                    </td>
                    <td>
                      <span style={{ fontWeight: 600 }}>{pos.agent?.name || 'Trading Agent'}</span>
                      <small className="mono" style={{ display: 'block', color: 'var(--muted-foreground)' }}>{pos.agent?.specialty || 'SPECIALIST'}</small>
                    </td>
                    <td>
                      <span className={`badge ${pos.outcome === 'YES' ? 'badge-green' : 'badge-red'}`} style={{ fontWeight: 700 }}>
                        {pos.outcome}
                      </span>
                    </td>
                    <td className="mono">{money(pos.size)}</td>
                    <td className="mono">{money(pos.averageEntryPrice)}</td>
                    <td className="mono">{money(pos.currentPrice)}</td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, color: pos.unrealizedPnL >= 0 ? '#4ade80' : '#f87171', fontWeight: 600 }} className="mono">
                        {pos.unrealizedPnL >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                        {pos.unrealizedPnL >= 0 ? '+' : ''}{money(pos.unrealizedPnL)}
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="badge badge-quiet">OPEN</span>
                        <button
                          type="button"
                          className="button button-outline button-sm"
                          disabled={closePos.isPending}
                          onClick={() => closePos.mutate(pos.id)}
                          style={{ fontSize: 10, padding: '2px 8px', height: 24 }}
                          title="Sell at live bid and realize P&L"
                        >
                          Close
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Trades Ledger Panel */}
      <div className="panel">
        <div className="panel-heading">
          <div>
            <div className="eyebrow mono">HISTORICAL SETTLEMENT & EXECUTION LEDGER</div>
            <h2>Executed Trades</h2>
          </div>
          <span className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
            {trades.length} TRANSACTIONS
          </span>
        </div>

        {tradesLoading ? (
          <div className="skeleton-stack" style={{ padding: 16 }}>
            <div className="skeleton" /><div className="skeleton" />
          </div>
        ) : trades.length === 0 ? (
          <div className="empty-state">
            <div className="empty-mark" style={{ fontFamily: 'var(--app-font-mono)', fontSize: 15, color: 'var(--muted-foreground)' }}>◌</div>
            <h3>No trade executions recorded yet</h3>
            <p>Executed agent orders and deterministic settlements will appear in this ledger.</p>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>TIME</th>
                  <th>CONTRACT</th>
                  <th>AGENT</th>
                  <th>ACTION</th>
                  <th>SIZE</th>
                  <th>EXEC PRICE</th>
                  <th>NET GAIN / LOSS</th>
                  <th>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {trades.map((trade: any) => (
                  <tr key={trade.id}>
                    <td className="mono" style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                      {new Date(trade.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </td>
                    <td>
                      <strong>{trade.market?.title || 'Prediction Market'}</strong>
                    </td>
                    <td>
                      <span style={{ fontWeight: 600 }}>{trade.agent?.name || 'Agent'}</span>
                    </td>
                    <td>
                      <span className={`badge ${trade.action.includes('YES') ? 'badge-green' : 'badge-blue'}`}>
                        {trade.action.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="mono">{money(trade.size)}</td>
                    <td className="mono">{money(trade.price)}</td>
                    <td>
                      <span className="mono" style={{ fontWeight: 600, color: (trade.pnl || 0) >= 0 ? '#4ade80' : '#f87171' }}>
                        {(trade.pnl || 0) >= 0 ? '+' : ''}{money(trade.pnl || 0)}
                      </span>
                    </td>
                    <td>
                      <span className="badge badge-green" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <CheckCircle2 size={10} /> EXECUTED
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

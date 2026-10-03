import React from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, ArrowRight, CircleAlert } from 'lucide-react';

const money = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);

export function Portfolio() {
  const portfolio = {
    totalCapitalUsd: 0,
    availableCapitalUsd: 0,
    investedCapitalUsd: 0,
    realizedPnlUsd: 0,
    simulated: true,
    performanceAvailable: false,
    positions: [] as any[],
    trades: [] as any[],
  };

  return (
    <>
      <header className="page-title">
        <div>
          <div className="eyebrow mono">PAPER ACCOUNT / LEDGER</div>
          <h1>Portfolio</h1>
          <p>Persisted simulated capital, positions, and paper trade records.</p>
        </div>
        <div className="title-actions">
          <span className="badge badge-amber">SIMULATED ONLY</span>
        </div>
      </header>

      <div className="system-strip">
        <span className="live-dot" />
        <strong>ACCOUNT STATE</strong>
        <span>Simulated account</span>
        <span>USD</span>
        <span className="strip-right mono">PERFORMANCE NOT AVAILABLE</span>
      </div>

      <div className="metric-grid">
        <div className="metric-panel">
          <div className="metric-label"><BarChart3 size={12} /> Total Capital</div>
          <div>
            <div className="metric-value">{money(portfolio.totalCapitalUsd)}</div>
            <div className="metric-note">Persisted paper account</div>
          </div>
        </div>
        <div className="metric-panel">
          <div className="metric-label"><ArrowRight size={12} /> Available Capital</div>
          <div>
            <div className="metric-value">{money(portfolio.availableCapitalUsd)}</div>
            <div className="metric-note">Not currently invested</div>
          </div>
        </div>
        <div className="metric-panel">
          <div className="metric-label">Invested Capital</div>
          <div>
            <div className="metric-value">{money(portfolio.investedCapitalUsd)}</div>
            <div className="metric-note">Open paper positions</div>
          </div>
        </div>
        <div className="metric-panel">
          <div className="metric-label">Realized P&L</div>
          <div>
            <div className="metric-value">{money(portfolio.realizedPnlUsd)}</div>
            <div className="metric-note">Only if validated in records</div>
          </div>
        </div>
      </div>

      {!portfolio.performanceAvailable && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 18px', background: 'rgba(230,170,87,0.07)', border: '1px solid rgba(230,170,87,0.2)', borderRadius: 'var(--radius)', marginBottom: 20, fontSize: 13 }}>
          <CircleAlert size={17} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <div>
            <strong style={{ color: 'var(--accent)', fontSize: 13, display: 'block' }}>Performance not available</strong>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--muted-foreground)' }}>There is not enough validated paper history to report returns. No performance series is inferred.</p>
          </div>
          <span className="mono" style={{ marginLeft: 'auto', fontSize: 9, color: 'var(--muted-foreground)' }}>NO SYNTHETIC CHART</span>
        </div>
      )}

      {/* Open Positions */}
      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-heading">
          <div>
            <div className="eyebrow mono">OPEN EXPOSURE</div>
            <h2>Positions</h2>
          </div>
          <span className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{portfolio.positions.length} RECORDS</span>
        </div>
        <div className="empty-state">
          <div className="empty-mark" style={{ fontFamily: 'var(--app-font-mono)', fontSize: 15, color: 'var(--muted-foreground)' }}>◌</div>
          <h3>No open paper positions</h3>
          <p>Persisted positions will appear here. No positions are synthesized.</p>
          <Link to="/agents" className="button button-outline button-sm">View agents</Link>
        </div>
      </div>

      {/* Trades ledger */}
      <div className="panel">
        <div className="panel-heading">
          <div>
            <div className="eyebrow mono">EXECUTION RECORD</div>
            <h2>Paper Trades</h2>
          </div>
          <span className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{portfolio.trades.length} RECORDS</span>
        </div>
        <div className="empty-state">
          <div className="empty-mark" style={{ fontFamily: 'var(--app-font-mono)', fontSize: 15, color: 'var(--muted-foreground)' }}>◌</div>
          <h3>No paper trades recorded</h3>
          <p>User-initiated paper orders appear here after they are persisted.</p>
        </div>
      </div>
    </>
  );
}

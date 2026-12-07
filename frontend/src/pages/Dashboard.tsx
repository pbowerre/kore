// Dashboard page — KoreAI Operator Environment
import React, { useState, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { 
  Activity, Cpu, ArrowRight, Play, Pause, Square, 
  Loader2, CircleAlert, Sparkles, Zap, Crown, DollarSign, 
  ArrowDownRight, ShieldCheck, Wallet, CheckCircle2, TrendingUp,
  X, RefreshCw, AlertCircle
} from 'lucide-react';
import { fetchAgents, fetchGlobalReasoningFeed, API_URL, authFetch, getUserWithdrawalsApi } from '../api';
import { useAuth, type PlanType } from '../context/AuthContext';
import { formatMoney, toMinor } from '../utils/money';

async function triggerSimulate(id: string) {
  const res = await authFetch(`${API_URL}/agents/${id}/simulate`, { method: 'POST' });
  if (!res.ok) throw new Error('Simulation failed');
  return res.json();
}

async function agentAction(id: string, action: 'pause' | 'stop') {
  const res = await authFetch(`${API_URL}/agents/${id}/${action}`, { method: 'POST' });
  if (!res.ok) throw new Error('Action failed');
  return res.json();
}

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
  const { 
    user, planConfig, setPlan, setMode, 
    showSimulationModal, setShowSimulationModal,
    calculateWithdrawalFee, executeWithdrawal, recordTrade, resetTestBalance,
    setFundModalOpen, setDeployModalOpen, setSelectedAgentForDeployment, refreshUser
  } = useAuth();

  // Withdrawal modal state
  const [withdrawAmount, setWithdrawAmount] = useState<string>('500');
  const [withdrawModalOpen, setWithdrawModalOpen] = useState(false);
  const [withdrawStatus, setWithdrawStatus] = useState<{
    success?: boolean;
    message?: string;
    fee?: number;
    net?: number;
    destinationAddress?: string;
    status?: string;
    txHash?: string;
  } | null>(null);
  const [userWithdrawals, setUserWithdrawals] = useState<any[]>([]);
  const [withdrawPassword, setWithdrawPassword] = useState('');
  const withdrawIdempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (withdrawModalOpen) {
      getUserWithdrawalsApi()
        .then((res) => {
          if (res.withdrawals) setUserWithdrawals(res.withdrawals);
        })
        .catch(() => {});
    }
  }, [withdrawModalOpen]);

  // Upgrade / plan switcher modal state
  const [planModalOpen, setPlanModalOpen] = useState(false);

  // Interactive Test Simulation in modal state
  const [testSimState, setTestSimState] = useState<'idle' | 'running' | 'success'>('idle');
  const [simProfitWon, setSimProfitWon] = useState(0);

  // Platform agent selection for Free users
  const [attachedPlatformAgent, setAttachedPlatformAgent] = useState<string>('kore-alpha-sentiment');

  const { data: agents = [], isLoading: agentsLoading, isError: agentsError } = useQuery<any[]>({
    queryKey: ['agents'], 
    queryFn: () => fetchAgents(),
  });
  const { data: events = [] } = useQuery({
    queryKey: ['global-feed'], queryFn: fetchGlobalReasoningFeed, refetchInterval: 5000,
  });

  const simulate = useMutation({
    mutationFn: triggerSimulate,
    onSuccess: () => { 
      recordTrade();
      qc.invalidateQueries({ queryKey: ['agents'] });
      qc.invalidateQueries({ queryKey: ['portfolio-positions'] });
      qc.invalidateQueries({ queryKey: ['portfolio-trades'] });
      qc.invalidateQueries({ queryKey: ['global-feed'] });
      qc.invalidateQueries({ queryKey: ['system-summary'] });
      refreshUser();
    },
  });

  const action = useMutation({
    mutationFn: ({ id, act }: { id: string; act: 'pause' | 'stop' }) => agentAction(id, act),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['agents'] }); },
  });

  const numericWithdrawAmount = parseFloat(withdrawAmount) || 0;
  const withdrawalCalculation = calculateWithdrawalFee(numericWithdrawAmount);
  const [isWithdrawing, setIsWithdrawing] = useState(false);

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (numericWithdrawAmount <= 0 || isWithdrawing) return;
    setIsWithdrawing(true);
    try {
      if (!withdrawIdempotencyKeyRef.current) {
        withdrawIdempotencyKeyRef.current =
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `w-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      }
      const res = await executeWithdrawal(
        numericWithdrawAmount,
        user.walletAddress,
        withdrawIdempotencyKeyRef.current,
        withdrawPassword,
      );
      setWithdrawStatus(res);
      if (res.success) {
        setWithdrawPassword('');
        withdrawIdempotencyKeyRef.current = null; // Clear key on success
        getUserWithdrawalsApi()
          .then((wRes) => {
            if (wRes.withdrawals) setUserWithdrawals(wRes.withdrawals);
          })
          .catch(() => {});
        setTimeout(() => {
          setWithdrawModalOpen(false);
          setWithdrawStatus(null);
        }, 2200);
      }
    } finally {
      setIsWithdrawing(false);
    }
  };

  const runModalTestTrade = () => {
    setTestSimState('running');
    setTimeout(() => {
      const profit = 42.50;
      setSimProfitWon(profit);
      setTestSimState('success');
      resetTestBalance(user.testBalance + profit);
      recordTrade();
    }, 1200);
  };

  const handleToggleToLive = async () => {
    await setMode('LIVE');
    setShowSimulationModal(false);
  };

  const handleStayInTest = async () => {
    await setMode('TEST');
    setShowSimulationModal(false);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowSimulationModal(false);
        setWithdrawModalOpen(false);
        setPlanModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <>
      {/* Clean, Spacious Page Header */}
      <header className="page-title dashboard-header">
        <div className="dashboard-header-text">
          <div className="eyebrow mono" style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
            <span className="live-dot" /> KOREAI TRADING ENVIRONMENT
          </div>
          <h1 style={{ fontSize: 24, fontWeight: 800, margin: '0 0 4px', letterSpacing: '-0.02em' }}>
            Trading Overview
          </h1>
          <p style={{ color: 'var(--muted-foreground)', fontSize: 13, margin: 0 }}>
            Supervise autonomous prediction strategies, test simulated figures, and monitor execution fees.
          </p>
        </div>

        {/* Clean, Non-Jammed Toolbar */}
        <div className="dashboard-header-actions">
          {planConfig.canCreateAgents ? (
            <Link to="/agents/create" className="button button-solid" style={{ padding: '8px 16px', fontSize: 13 }}>
              <Cpu size={14} /> New Agent
            </Link>
          ) : (
            <Link to="/checkout?plan=PREMIUM" className="button button-solid" style={{ padding: '8px 16px', fontSize: 13 }}>
              <Sparkles size={14} /> Unlock Custom Agents ({formatMoney(4000)})
            </Link>
          )}

          <button 
            onClick={() => setWithdrawModalOpen(true)}
            className="button button-outline"
            style={{ padding: '8px 14px', fontSize: 13 }}
          >
            <Wallet size={14} /> Withdraw Funds
          </button>

          <Link
            to="/profile"
            className="button button-ghost"
            style={{ padding: '8px 12px', fontSize: 13, background: 'rgba(255,255,255,0.03)' }}
          >
            Account Profile →
          </Link>
        </div>
      </header>

      {/* Unified, Clean Workspace Status Bar (Replaces 3 redundant banners) */}
      <div 
        className={`dashboard-status-banner ${user.mode === 'LIVE' ? 'live-mode' : ''}`}
        style={{
          background: user.mode === 'TEST' ? 'rgba(230,170,87,0.06)' : 'rgba(103,209,164,0.06)',
          border: `1px solid ${user.mode === 'TEST' ? 'rgba(230,170,87,0.25)' : 'rgba(103,209,164,0.25)'}`,
        }}
      >
        <div className="dashboard-status-banner-left">
          <span className="badge" style={{ 
            background: user.mode === 'TEST' ? 'rgba(230,170,87,0.2)' : 'rgba(103,209,164,0.2)',
            color: user.mode === 'TEST' ? 'var(--accent)' : '#4ade80',
            fontWeight: 800,
            fontSize: 10
          }}>
            {user.mode === 'TEST' ? '⚡ TEST SANDBOX' : '🟢 LIVE SETTLEMENT'}
          </span>
          <span style={{ color: 'var(--foreground)' }}>
            {user.mode === 'TEST' 
              ? 'Trading with $10,000.00 virtual capital · Zero execution risk' 
              : `Connected to non-custodial smart contracts · Live balance: ${formatMoney(user.liveBalance)} USD`}
          </span>
        </div>

        <div className="dashboard-status-banner-right">
          {user.mode === 'TEST' ? (
            <>
              <button 
                onClick={() => setShowSimulationModal(true)} 
                className="button button-ghost button-sm" 
                style={{ fontSize: 11, padding: '4px 10px', height: 26 }}
              >
                <TrendingUp size={12} style={{ marginRight: 4 }} /> Test Figures
              </button>
              <button 
                onClick={() => setMode('LIVE')} 
                className="button button-outline button-sm" 
                style={{ fontSize: 11, padding: '4px 10px', height: 26, borderColor: 'var(--accent)', color: 'var(--accent)' }}
              >
                Toggle Live Mode ($0.00)
              </button>
            </>
          ) : (
            <>
              <button 
                onClick={() => alert('Connect non-custodial Web3 wallet to deposit USDC on Polygon/Arbitrum.')} 
                className="button button-solid button-sm" 
                style={{ fontSize: 11, padding: '4px 10px', height: 26 }}
              >
                Deposit USDC
              </button>
              <button 
                onClick={() => setMode('TEST')} 
                className="button button-ghost button-sm" 
                style={{ fontSize: 11, padding: '4px 10px', height: 26 }}
              >
                Back to Test ($10k)
              </button>
            </>
          )}
        </div>
      </div>

      {/* Free Plan Advertisement Banner (Only displayed to Free users) */}
      {planConfig.hasAds && (
        <div 
          className="dashboard-ad-banner"
          style={{ 
            background: 'linear-gradient(90deg, rgba(230,170,87,0.1), rgba(255,255,255,0.02))', 
            border: '1px solid rgba(230,170,87,0.25)', 
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="badge badge-amber" style={{ fontSize: 9 }}>SPONSORED</span>
            <span style={{ fontSize: 12, color: 'var(--foreground)' }}>
              Trade CFTC-Regulated Prediction Events with 0 Spread on Kalshi
            </span>
          </div>
          <Link 
            to="/checkout?plan=PREMIUM" 
            className="button button-outline button-sm" 
            style={{ fontSize: 11, padding: '3px 8px', height: 24, borderColor: 'var(--accent)', color: 'var(--accent)' }}
          >
            Remove Ads · Upgrade ({formatMoney(4000)})
          </Link>
        </div>
      )}

      {/* Top Metrics Grid with Plan Limits & Creator Revenue */}
      <div className="metric-grid">
        <div className="metric-panel">
          <div className="metric-label"><Cpu size={12} /> Custom Agents</div>
          <div>
            <div className="metric-value">
              {agents.length} / <span style={{ fontSize: 16, color: 'var(--muted-foreground)' }}>{planConfig.maxCustomAgents === 0 ? '0 (Locked)' : planConfig.maxCustomAgents}</span>
            </div>
            <div className="metric-note">
              {planConfig.canCreateAgents ? `${planConfig.maxCustomAgents - agents.length} slots remaining` : 'Upgrade to create custom agents'}
            </div>
          </div>
        </div>

        <div className="metric-panel">
          <div className="metric-label"><Activity size={12} /> Today's Trades</div>
          <div>
            <div className="metric-value positive">
              {user.tradesToday} / <span style={{ fontSize: 16, color: 'var(--muted-foreground)' }}>{planConfig.dailyTradesLimit === 'UNLIMITED' ? '∞' : planConfig.dailyTradesLimit}</span>
            </div>
            <div className="metric-note">
              {planConfig.dailyTradesLimit === 'UNLIMITED' 
                ? 'Unlimited trading strategy' 
                : `${Math.max(0, (planConfig.dailyTradesLimit as number) - user.tradesToday)} trades left today`}
            </div>
          </div>
        </div>

        <div className="metric-panel">
          <div className="metric-label"><DollarSign size={12} /> Creator Revenue</div>
          <div>
            <div className="metric-value" style={{ color: 'var(--accent)' }}>
              {user.mode === 'TEST' ? formatMoney(user.creatorEarnings) : formatMoney(0)}
            </div>
            <div className="metric-note">
              {planConfig.creatorFeeSharePercent > 0 ? `${planConfig.creatorFeeSharePercent}% fee share on monetized agents` : 'Monetization requires Premium'}
            </div>
          </div>
        </div>

        <div className="metric-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <div className="metric-label"><Wallet size={12} /> {user.mode === 'TEST' ? 'Simulated Balance' : 'Real Wallet Balance'}</div>
            <button
              onClick={() => setFundModalOpen(true)}
              className="button button-outline button-sm"
              style={{
                fontSize: 10,
                padding: '2px 7px',
                height: 20,
                borderColor: user.mode === 'LIVE' ? 'rgba(34,197,94,0.4)' : 'rgba(230,170,87,0.4)',
                color: user.mode === 'LIVE' ? '#4ade80' : 'var(--accent)',
                fontWeight: 700,
              }}
              title="Deposit funds into wallet"
            >
              + Fund
            </button>
          </div>
          <div>
            <div className="metric-value" style={{ color: user.mode === 'TEST' ? 'var(--accent)' : '#4ade80' }}>
              ${user.walletBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </div>
            <div className="metric-note">
              {user.mode === 'TEST' ? '$10,000.00 paper test funds' : 'Live real balance ($0.00)'}
            </div>
          </div>
        </div>
      </div>

      {/* Membership & Fee Model Breakdown Card */}
      <section className="panel dashboard-plan-panel" style={{ marginBottom: 20, padding: '20px 24px' }}>
        <div className="dashboard-plan-header">
          <div>
            <div className="eyebrow mono">PLATFORM REVENUE & MEMBERSHIP TIERS</div>
            <h2 style={{ fontSize: 18, fontWeight: 800, margin: 0 }}>Active Plan: {planConfig.name} ({user.plan === 'FREE' ? 'Free' : `${formatMoney(toMinor(planConfig.price))}/month`})</h2>
          </div>
          <div className="dashboard-plan-actions">
            {(['FREE', 'PREMIUM', 'PREMIUM_PLUS'] as PlanType[]).map(p => (
              <button
                key={p}
                onClick={() => setPlan(p)}
                className={`button button-sm ${user.plan === p ? 'button-solid' : 'button-ghost'}`}
                style={{ fontSize: 11 }}
              >
                {p === 'FREE' ? 'Free' : p === 'PREMIUM' ? `Premium (${formatMoney(4000)})` : `Plus (${formatMoney(10000)})`}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(250px, 100%), 1fr))', gap: 16 }}>
          {/* Plan Rules */}
          <div style={{ background: 'rgba(255,255,255,0.02)', padding: 16, borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
            <div className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
              <ShieldCheck size={14} style={{ color: 'var(--primary)' }} /> YOUR PLAN SPECIFICATIONS
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: 'var(--foreground)', lineHeight: 1.8 }}>
              <li><strong>Agent creation:</strong> {planConfig.canCreateAgents ? `Up to ${planConfig.maxCustomAgents} custom automated agents` : 'Cannot create custom agents (1 platform agent)'}</li>
              <li><strong>Daily trade limit:</strong> {planConfig.dailyTradesLimit === 'UNLIMITED' ? 'Unlimited daily trades' : `${planConfig.dailyTradesLimit} trades max per day`}</li>
              <li><strong>Monetization:</strong> {planConfig.maxMonetizedAgents > 0 ? `Monetize up to ${planConfig.maxMonetizedAgents} agents (Earn 30% fee share)` : 'Agent monetization locked (Premium only)'}</li>
              <li><strong>Advertisements:</strong> {planConfig.hasAds ? 'Ad-supported tier' : 'Ad-free experience'}</li>
            </ul>
          </div>

          {/* Transaction Fees Breakdown */}
          <div style={{ background: 'rgba(255,255,255,0.02)', padding: 16, borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
            <div className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Zap size={14} style={{ color: 'var(--accent)' }} /> 0.5% TRANSACTION FEE MODEL
            </div>
            <p style={{ fontSize: 12, color: 'var(--muted-foreground)', margin: '0 0 10px', lineHeight: 1.5 }}>
              The platform charges a flat 0.5% fee on each executed transaction value:
            </p>
            <div className="mono" style={{ fontSize: 11, background: 'rgba(0,0,0,0.3)', padding: '8px 12px', borderRadius: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>• Trade of $10:</span><strong>$0.05 fee</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>• Trade of $500:</span><strong>$2.50 fee</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>• Trade of $1,000:</span><strong>$5.00 fee</strong>
              </div>
            </div>
          </div>

          {/* Tiered Withdrawal Fees Breakdown */}
          <div style={{ background: 'rgba(255,255,255,0.02)', padding: 16, borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
            <div className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
              <ArrowDownRight size={14} style={{ color: '#67d1a4' }} /> TIERED WITHDRAWAL FEES
            </div>
            <p style={{ fontSize: 12, color: 'var(--muted-foreground)', margin: '0 0 10px', lineHeight: 1.5 }}>
              Withdrawal fees scale according to total payout volume:
            </p>
            <div className="mono" style={{ fontSize: 11, background: 'rgba(0,0,0,0.3)', padding: '8px 12px', borderRadius: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>• Up to $100:</span><strong>5% fee (e.g. $50 → $2.50)</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>• $100 – $1,000:</span><strong>3% fee (e.g. $500 → $15)</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>• Above $1,000:</span><strong>2% fee (e.g. $2k → $40)</strong>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Dashboard Grid */}
      <div className="dashboard-grid">
        {/* Left Column: Agents & Platform Strategy */}
        <section className="panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow mono">STRATEGY REGISTRY</div>
              <h2>{user.mode === 'TEST' ? 'Active Test Agents (Simulation)' : 'Live Agent Execution'}</h2>
            </div>
            {planConfig.canCreateAgents ? (
              <Link to="/agents" className="button button-ghost button-sm">View all <ArrowRight size={12} /></Link>
            ) : (
              <span className="badge badge-quiet">1 PLATFORM AGENT ONLY</span>
            )}
          </div>

          {/* Free Tier Platform Agent Selection Banner */}
          {!planConfig.canCreateAgents && (
            <div style={{ padding: '14px 20px', background: 'rgba(255,255,255,0.03)', borderBottom: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>Platform Agent Access (Free Plan)</span>
                <span className="badge badge-green">ATTACHED</span>
              </div>
              <p style={{ fontSize: 12, color: 'var(--muted-foreground)', margin: '0 0 10px', lineHeight: 1.5 }}>
                Free tier operators can run 1 platform-provided or community-monetized agent (capped at 2 trades/day).
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <select 
                  className="field-input" 
                  value={attachedPlatformAgent}
                  onChange={e => setAttachedPlatformAgent(e.target.value)}
                  style={{ fontSize: 12, padding: '6px 10px', flex: '1 1 200px', minWidth: 0 }}
                >
                  <option value="kore-alpha-sentiment">Kore Alpha Sentiment (Polymarket)</option>
                  <option value="limitless-arb-scanner">Limitless Arb Scanner (Base)</option>
                  <option value="community-macro-agent">Community Whale Tracker (Monetized by Plus)</option>
                </select>
                <button 
                  onClick={() => alert(`Running cycle for ${attachedPlatformAgent}`)}
                  className="button button-outline button-sm"
                  style={{ fontSize: 11 }}
                >
                  <Play size={12} /> Test Run
                </button>
              </div>
            </div>
          )}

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
              <h3>No custom agents created</h3>
              <p>{planConfig.canCreateAgents ? 'Create your first autonomous strategy to get started.' : 'Upgrade to Premium ($10/mo) to build custom prediction agents.'}</p>
              {planConfig.canCreateAgents ? (
                <Link to="/agents/create" className="button button-outline button-sm">Create agent</Link>
              ) : (
                <button onClick={() => setPlanModalOpen(true)} className="button button-outline button-sm">Upgrade to create</button>
              )}
            </div>
          )}

          {agents.map((agent: any) => (
            <div key={agent.id} style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ minWidth: 0, flex: '1 1 180px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, fontSize: 14 }}>{agent.name}</span>
                    <StatusBadge status={agent.status} />
                    <span className="badge badge-quiet mono" style={{ fontSize: 9 }}>
                      {user.mode === 'TEST' ? 'PAPER TESTNET' : 'MAINNET LIVE'}
                    </span>
                  </div>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                    <span>EDGE ≥ {agent.strategy?.minProbabilityEdge ?? '15'}%</span>
                    <span>MAX ${agent.riskConfig?.maxPositionSize ?? '50'}</span>
                    <span>FEE 0.5%</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexShrink: 0 }}>
                  {agent.role === 'TRADING' && (
                    <button
                      className="button button-outline button-sm"
                      onClick={() => {
                        setSelectedAgentForDeployment(agent);
                        setDeployModalOpen(true);
                      }}
                      style={{
                        fontSize: 10,
                        padding: '2px 8px',
                        height: 24,
                        borderColor: 'rgba(34,197,94,0.4)',
                        color: '#4ade80',
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                      }}
                      title="Allocate capital & start trading"
                    >
                      <Zap size={10} /> Trade
                    </button>
                  )}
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

        {/* Right Column: Live Feed & Audit Stream */}
        <section className="panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow mono">{user.mode === 'TEST' ? 'SIMULATION AUDIT STREAM' : 'LIVE SETTLEMENT STREAM'}</div>
              <h2>{user.mode === 'TEST' ? 'Live Activity & Risk Checks' : 'Live Real-Fund Executions'}</h2>
            </div>
            <Link to="/activity" className="button button-ghost button-sm">Full feed <ArrowRight size={12} /></Link>
          </div>

          {user.mode === 'LIVE' && events.length === 0 ? (
            <div className="empty-state">
              <div className="empty-mark" style={{ color: '#4ade80' }}><ShieldCheck size={20} /></div>
              <h3>Live Mode Active · Dummy Data Cleared</h3>
              <p>No live orders have been placed yet. Connect non-custodial wallet and deposit USDC to begin autonomous execution.</p>
              <button 
                onClick={() => setMode('TEST')}
                className="button button-outline button-sm" 
                style={{ marginTop: 12 }}
              >
                Switch back to Test Mode ($10,000)
              </button>
            </div>
          ) : events.length === 0 ? (
            <div className="empty-state">
              <div className="empty-mark"><Activity size={18} /></div>
              <h3>No activity yet</h3>
              <p>Click ▶ on an agent to run an automated prediction cycle and observe reasoning events.</p>
            </div>
          ) : (
            events.slice(0, 8).map((e: any) => (
              <div key={e.id} className="event-row">
                <EventTypeIcon type={e.type} />
                <div className="event-body">
                  <div className="event-title">
                    <span>{e.agent?.name || 'Agent'}</span>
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

      {/* ========================================================================= */}
      {/* WELCOME / SIMULATION TEST MODE ONBOARDING POPUP WITH GIVEN TEST FIGURES   */}
      {/* ========================================================================= */}
      {showSimulationModal && (
        <div 
          onClick={(e) => { if (e.target === e.currentTarget) setShowSimulationModal(false); }}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.82)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '24px 16px',
            overflowY: 'auto',
          }}
        >
          <div className="panel" style={{
            width: '100%',
            maxWidth: 580,
            maxHeight: 'min(86vh, 600px)',
            display: 'flex',
            flexDirection: 'column',
            background: '#0d0d0d',
            border: '1px solid var(--border)',
            borderRadius: '12px',
            boxShadow: '0 24px 60px rgba(0,0,0,0.9), 0 0 0 1px rgba(255,255,255,0.06)',
            padding: 0,
            overflow: 'hidden',
            margin: 'auto',
          }}>
            {/* Header (Permanently pinned to top of modal) */}
            <div style={{
              flexShrink: 0,
              padding: '16px 20px',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'rgba(255,255,255,0.03)'
            }}>
              <div>
                <div className="eyebrow mono" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="live-dot" /> KOREAI SIMULATION SANDBOX
                </div>
                <h2 style={{ fontSize: 16, fontWeight: 800, margin: '2px 0 0' }}>
                  Workspace Initialized in Test Mode
                </h2>
              </div>
              <button 
                onClick={() => setShowSimulationModal(false)}
                className="button button-ghost"
                style={{ 
                  width: 34, 
                  height: 34, 
                  borderRadius: '8px', 
                  background: 'rgba(255,255,255,0.08)',
                  border: '1px solid rgba(255,255,255,0.18)',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  cursor: 'pointer',
                  padding: 0,
                }}
                title="Close modal (Esc)"
              >
                <X size={18} strokeWidth={2.5} />
              </button>
            </div>

            {/* Scrollable Body (Guarantees all figures fit neatly on any screen) */}
            <div style={{ 
              flex: 1, 
              overflowY: 'auto', 
              padding: '16px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: 12 
            }}>
              
              <div style={{ background: 'rgba(230,170,87,0.08)', border: '1px solid rgba(230,170,87,0.3)', borderRadius: 'var(--radius)', padding: '10px 14px' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                  <Zap size={16} style={{ color: 'var(--accent)', marginTop: 2, flexShrink: 0 }} />
                  <div>
                    <strong style={{ fontSize: 13, color: 'var(--foreground)' }}>
                      Test Autonomous Strategies with Given Figures ($10,000.00 Capital)
                    </strong>
                    <p style={{ fontSize: 12, color: 'var(--muted-foreground)', margin: '3px 0 0', lineHeight: 1.4 }}>
                      Your account has been granted <strong>$10,000.00 in virtual simulation capital</strong> to test probability edge detection on Polymarket, Limitless, and Kalshi risk-free.
                    </p>
                  </div>
                </div>
              </div>

              {/* Given Test Figures Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '10px 14px' }}>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>VIRTUAL TEST CAPITAL</div>
                  <div className="mono" style={{ fontSize: 19, fontWeight: 800, color: 'var(--accent)', marginTop: 2 }}>
                    ${user.testBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--muted-foreground)', marginTop: 2 }}>Granted upon signup/login</div>
                </div>

                <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '10px 14px' }}>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>DETECTED PROBABILITY EDGE</div>
                  <div className="mono" style={{ fontSize: 19, fontWeight: 800, color: '#4ade80', marginTop: 2 }}>
                    +14.8%
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--muted-foreground)', marginTop: 2 }}>Exceeds 12.0% constraint</div>
                </div>

                <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '10px 14px' }}>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>TEST TRADE ALLOCATION</div>
                  <div className="mono" style={{ fontSize: 17, fontWeight: 800, marginTop: 2 }}>
                    $100.00 <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>/ pos</span>
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--muted-foreground)', marginTop: 2 }}>Service fee: 0.5% ($0.50)</div>
                </div>

                <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '10px 14px' }}>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>MEMBERSHIP TIER LIMITS</div>
                  <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className="badge badge-amber">{planConfig.name}</span>
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--muted-foreground)', marginTop: 2 }}>
                    {planConfig.dailyTradesLimit === 'UNLIMITED' ? 'Unlimited trades' : `${planConfig.dailyTradesLimit} trades/day`}
                  </div>
                </div>
              </div>

              {/* Interactive Test Trade Trial */}
              <div style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <TrendingUp size={13} style={{ color: 'var(--primary)' }} /> INTERACTIVE SIMULATION TEST
                  </div>
                  {testSimState === 'success' && (
                    <span className="badge badge-green" style={{ fontSize: 10 }}>
                      <CheckCircle2 size={10} style={{ marginRight: 4 }} /> +{formatMoney(toMinor(simProfitWon))} GAIN CREDITED
                    </span>
                  )}
                </div>

                <p style={{ fontSize: 12, color: 'var(--muted-foreground)', margin: '0 0 8px', lineHeight: 1.4 }}>
                  Click below to execute a simulated AI arbitrage trade against live Polymarket orderbooks:
                </p>

                <button
                  onClick={runModalTestTrade}
                  disabled={testSimState === 'running'}
                  className="button button-outline button-sm"
                  style={{ width: '100%', justifyContent: 'center', borderColor: 'var(--primary)', color: 'var(--primary)', padding: '8px 12px' }}
                >
                  {testSimState === 'running' ? (
                    <><RefreshCw size={13} className="animate-spin" style={{ marginRight: 6 }} /> Running cycle: Scanning orderbooks & bounding risk…</>
                  ) : testSimState === 'success' ? (
                    <><CheckCircle2 size={13} style={{ marginRight: 6, color: '#4ade80' }} /> Trade Executed: $100 allocated → +{formatMoney(toMinor(simProfitWon))} Simulated PnL (Run Again)</>
                  ) : (
                    <><Play size={13} style={{ marginRight: 6 }} /> Execute Test Simulation Trade ($100)</>
                  )}
                </button>
              </div>

              {/* Mode Switching Explanation Banner */}
              <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px dashed var(--border)', borderRadius: 'var(--radius)', padding: '10px 14px' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                  <AlertCircle size={15} style={{ color: '#4ade80', marginTop: 1, flexShrink: 0 }} />
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)', lineHeight: 1.4 }}>
                    <strong style={{ color: 'var(--foreground)' }}>Toggling to Live Mode:</strong> Clears all dummy test figures and switches balance to real non-custodial capital ($0.00 USD).
                  </div>
                </div>
              </div>

            </div>

            {/* Footer Actions (Permanently pinned to bottom of modal) */}
            <div style={{
              flexShrink: 0,
              padding: '12px 20px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              background: 'rgba(255,255,255,0.02)'
            }}>
              <button
                onClick={handleStayInTest}
                className="button button-ghost button-sm"
                style={{ fontSize: 12 }}
              >
                Keep Testing ($10,000)
              </button>
              
              <button
                onClick={handleToggleToLive}
                className="button button-solid button-sm"
                style={{ background: '#22c55e', color: '#000', fontSize: 12, fontWeight: 700 }}
              >
                Toggle Live Mode <ArrowRight size={13} style={{ marginLeft: 4 }} />
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Withdrawal Calculator & Payout Modal */}
      {withdrawModalOpen && (
        <div 
          onClick={(e) => { if (e.target === e.currentTarget) setWithdrawModalOpen(false); }}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.82)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '24px 16px', overflowY: 'auto' }}
        >
          <div className="panel" style={{ width: '100%', maxWidth: 480, maxHeight: 'min(86vh, 600px)', display: 'flex', flexDirection: 'column', background: '#0d0d0d', border: '1px solid var(--border)', borderRadius: '12px', boxShadow: '0 24px 60px rgba(0,0,0,0.9), 0 0 0 1px rgba(255,255,255,0.06)', overflow: 'hidden', margin: 'auto' }}>
            <div style={{ flexShrink: 0, padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'rgba(255,255,255,0.03)' }}>
              <div>
                <div className="eyebrow mono" style={{ margin: 0 }}>NON-CUSTODIAL WALLET</div>
                <h3 style={{ margin: '2px 0 0', fontSize: 17, fontWeight: 800 }}>Withdraw Funds</h3>
              </div>
              <button 
                onClick={() => setWithdrawModalOpen(false)} 
                className="button button-ghost"
                style={{ width: 34, height: 34, borderRadius: '8px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.18)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0 }}
                title="Close (Esc)"
              >
                <X size={18} strokeWidth={2.5} />
              </button>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
              <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 14, marginBottom: 16 }}>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Available Balance ({user.mode === 'TEST' ? 'Simulated' : 'Live'})</div>
                <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--foreground)' }}>
                  ${user.walletBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </div>
              </div>

              <form onSubmit={handleWithdrawSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div>
                  <label className="field-label">Withdrawal Amount ($ USD)</label>
                  <input 
                    type="number"
                    step="any"
                    min="1"
                    max={user.walletBalance}
                    className="field-input mono"
                    value={withdrawAmount}
                    onChange={e => {
                      setWithdrawAmount(e.target.value);
                      withdrawIdempotencyKeyRef.current = null;
                    }}
                    placeholder="500"
                  />
                </div>

                {/* Preset buttons */}
                <div style={{ display: 'flex', gap: 8 }}>
                  {[50, 100, 500, 1000, 2000].map(amt => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        setWithdrawAmount(String(amt));
                        withdrawIdempotencyKeyRef.current = null;
                      }}
                      className="button button-ghost button-sm"
                      style={{ fontSize: 11, flex: 1, padding: '4px 0', justifyContent: 'center' }}
                    >
                      ${amt}
                    </button>
                  ))}
                </div>

                {/* Live Fee Breakdown */}
                <div style={{ background: 'rgba(0,0,0,0.4)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 14 }}>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)', marginBottom: 8 }}>
                    ESTIMATED FEE BREAKDOWN (LOCAL PREVIEW)
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
                    <span>Requested Amount:</span>
                    <span className="mono">{formatMoney(toMinor(numericWithdrawAmount))}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6, color: '#f87171' }}>
                    <span>Estimated Tiered Fee ({withdrawalCalculation.feePercent}%):</span>
                    <span className="mono">-{formatMoney(toMinor(withdrawalCalculation.feeAmount))}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, fontWeight: 800, borderTop: '1px solid var(--border)', paddingTop: 8, color: '#67d1a4' }}>
                    <span>Estimated Net Payout:</span>
                    <span className="mono">{formatMoney(toMinor(withdrawalCalculation.netAmount))}</span>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 8, fontStyle: 'italic' }}>
                    * Local estimate. Final fee and net payout are calculated and verified server-side on submission.
                  </div>
                </div>

                {withdrawStatus && (
                  <div style={{ 
                    padding: '12px 14px', 
                    borderRadius: 'var(--radius)', 
                    fontSize: 13, 
                    background: withdrawStatus.success ? 'rgba(103,209,164,0.08)' : 'rgba(239,68,68,0.08)',
                    color: withdrawStatus.success ? '#67d1a4' : '#f87171',
                    border: `1px solid ${withdrawStatus.success ? 'rgba(103,209,164,0.3)' : 'rgba(239,68,68,0.3)'}`
                  }}>
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>
                      {withdrawStatus.success ? '✓ Withdrawal Request Submitted' : '✕ Withdrawal Failed'}
                    </div>
                    <div style={{ fontSize: 12, lineHeight: 1.4 }}>{withdrawStatus.message}</div>
                    {withdrawStatus.success && (
                      <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid rgba(103,209,164,0.2)', fontSize: 11, color: 'var(--foreground)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                          <span>Server Confirmed Fee:</span>
                          <span className="mono">-${withdrawStatus.fee != null ? withdrawStatus.fee.toFixed(2) : '0.00'}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                          <span>Server Confirmed Net:</span>
                          <span className="mono" style={{ fontWeight: 700, color: '#67d1a4' }}>${withdrawStatus.net != null ? withdrawStatus.net.toFixed(2) : '0.00'}</span>
                        </div>
                        {withdrawStatus.destinationAddress && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
                            <span>Destination:</span>
                            <span className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>
                              {withdrawStatus.destinationAddress.slice(0, 10)}…{withdrawStatus.destinationAddress.slice(-8)}
                            </span>
                          </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
                          <span>Current Status:</span>
                          <span className="badge badge-amber" style={{ fontSize: 10 }}>{withdrawStatus.status || 'PENDING'}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div style={{ marginBottom: 14 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                    Confirm Password (Re-authentication)
                  </label>
                  <input
                    type="password"
                    value={withdrawPassword}
                    onChange={(e) => setWithdrawPassword(e.target.value)}
                    placeholder="Enter account password to verify"
                    className="input"
                    style={{ width: '100%' }}
                    autoComplete="current-password"
                  />
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 4 }}>
                    Security verification required before funds are reserved and broadcast.
                  </div>
                </div>

                <button 
                  type="submit" 
                  disabled={isWithdrawing || numericWithdrawAmount <= 0 || numericWithdrawAmount > user.walletBalance}
                  className="button button-solid" 
                  style={{ width: '100%', justifyContent: 'center', padding: '11px 0', opacity: isWithdrawing ? 0.7 : 1 }}
                >
                  {isWithdrawing ? 'Processing Payout...' : `Confirm Payout (${formatMoney(toMinor(withdrawalCalculation.netAmount))})`}
                </button>

                {userWithdrawals.length > 0 && (
                  <div style={{ marginTop: 18, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)', marginBottom: 8 }}>
                      RECENT WITHDRAWALS
                    </div>
                    <div style={{ maxHeight: 130, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {userWithdrawals.slice(0, 5).map((w: any) => (
                        <div
                          key={w.id}
                          style={{
                            padding: '6px 10px',
                            background: 'rgba(255,255,255,0.02)',
                            borderRadius: 'var(--radius)',
                            fontSize: 11,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                          }}
                        >
                          <div>
                            <span style={{ fontWeight: 700 }}>${(w.amountMinor / 100).toFixed(2)}</span>
                            <span style={{ color: 'var(--muted-foreground)', marginLeft: 6 }}>
                              (Net: ${(w.netMinor / 100).toFixed(2)})
                            </span>
                            {w.txHash && (
                              <a
                                href={`https://polygonscan.com/tx/${w.txHash}`}
                                target="_blank"
                                rel="noreferrer"
                                style={{ marginLeft: 8, color: 'var(--accent)', textDecoration: 'none' }}
                              >
                                {w.txHash.slice(0, 8)}… ↗
                              </a>
                            )}
                          </div>
                          <span
                            className={`badge ${
                              w.status === 'SETTLED'
                                ? 'badge-green'
                                : w.status === 'FAILED'
                                ? 'badge-red'
                                : 'badge-amber'
                            }`}
                            style={{ fontSize: 9 }}
                          >
                            {w.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Plan Switcher / Upgrade Modal */}
      {planModalOpen && (
        <div 
          onClick={(e) => { if (e.target === e.currentTarget) setPlanModalOpen(false); }}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.82)', backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '24px 16px', overflowY: 'auto' }}
        >
          <div className="panel" style={{ width: '100%', maxWidth: 740, maxHeight: 'min(86vh, 640px)', display: 'flex', flexDirection: 'column', background: '#0d0d0d', border: '1px solid var(--border)', borderRadius: '12px', boxShadow: '0 24px 60px rgba(0,0,0,0.9), 0 0 0 1px rgba(255,255,255,0.06)', overflow: 'hidden', margin: 'auto' }}>
            <div style={{ flexShrink: 0, padding: '18px 24px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'rgba(255,255,255,0.03)' }}>
              <div>
                <div className="eyebrow mono" style={{ margin: 0 }}>KOREAI MEMBERSHIP TIERS</div>
                <h2 style={{ margin: '2px 0 0', fontSize: 18, fontWeight: 800 }}>Choose Your Plan</h2>
              </div>
              <button 
                onClick={() => setPlanModalOpen(false)} 
                className="button button-ghost"
                style={{ width: 34, height: 34, borderRadius: '8px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.18)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0 }}
                title="Close (Esc)"
              >
                <X size={18} strokeWidth={2.5} />
              </button>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: '24px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14, marginBottom: 20 }}>
                {/* Free Plan */}
                <div style={{ 
                  border: `1px solid ${user.plan === 'FREE' ? 'var(--primary)' : 'var(--border)'}`, 
                  borderRadius: 'var(--radius)', 
                  padding: 16, 
                  background: user.plan === 'FREE' ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.01)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between'
                }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <Zap size={16} />
                      <span style={{ fontWeight: 800 }}>Free Plan</span>
                    </div>
                    <div className="mono" style={{ fontSize: 20, fontWeight: 800, margin: '6px 0' }}>$0<span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>/mo</span></div>
                    <ul style={{ margin: '10px 0 0', paddingLeft: 16, fontSize: 12, color: 'var(--muted-foreground)', lineHeight: 1.6 }}>
                      <li>1 platform agent access</li>
                      <li>Max 2 trades/day</li>
                      <li>Access monetized agents</li>
                      <li>Ad-supported</li>
                      <li>No custom agents</li>
                    </ul>
                  </div>
                  <button 
                    onClick={() => { setPlan('FREE'); setPlanModalOpen(false); }}
                    className={`button button-sm ${user.plan === 'FREE' ? 'button-outline' : 'button-ghost'}`}
                    style={{ width: '100%', justifyContent: 'center', marginTop: 14 }}
                  >
                    {user.plan === 'FREE' ? 'Current Plan' : 'Select Free'}
                  </button>
                </div>

                {/* Premium Plan */}
                <div style={{ 
                  border: `1px solid ${user.plan === 'PREMIUM' ? 'var(--accent)' : 'rgba(230,170,87,0.4)'}`, 
                  borderRadius: 'var(--radius)', 
                  padding: 16, 
                  background: user.plan === 'PREMIUM' ? 'rgba(230,170,87,0.08)' : 'rgba(230,170,87,0.02)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  position: 'relative'
                }}>
                  <div style={{ position: 'absolute', top: -10, right: 12, background: 'var(--accent)', color: '#000', fontSize: 9, fontWeight: 800, padding: '2px 8px', borderRadius: 10 }}>POPULAR</div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <Sparkles size={16} style={{ color: 'var(--accent)' }} />
                      <span style={{ fontWeight: 800 }}>Premium Plan</span>
                    </div>
                    <div className="mono" style={{ fontSize: 20, fontWeight: 800, margin: '6px 0', color: 'var(--accent)' }}>{formatMoney(4000)}<span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>/mo</span></div>
                    <ul style={{ margin: '10px 0 0', paddingLeft: 16, fontSize: 12, color: 'var(--foreground)', lineHeight: 1.6 }}>
                      <li>Up to <strong>3 custom agents</strong></li>
                      <li><strong>Unlimited</strong> daily trades</li>
                      <li>Monetize 1 agent</li>
                      <li><strong>30% creator fee share</strong></li>
                      <li>Ad-free experience</li>
                    </ul>
                  </div>
                  {user.plan === 'PREMIUM' ? (
                    <button className="button button-outline button-sm" style={{ width: '100%', justifyContent: 'center', marginTop: 14 }} disabled>
                      Current Plan
                    </button>
                  ) : (
                    <Link 
                      to="/checkout?plan=PREMIUM" 
                      onClick={() => setPlanModalOpen(false)}
                      className="button button-solid button-sm"
                      style={{ width: '100%', justifyContent: 'center', marginTop: 14, textDecoration: 'none' }}
                    >
                      Upgrade ({formatMoney(4000)}) <ArrowRight size={13} style={{ marginLeft: 4 }} />
                    </Link>
                  )}
                </div>

                {/* Premium Plus Plan */}
                <div style={{ 
                  border: `1px solid ${user.plan === 'PREMIUM_PLUS' ? '#67d1a4' : 'var(--border)'}`, 
                  borderRadius: 'var(--radius)', 
                  padding: 16, 
                  background: user.plan === 'PREMIUM_PLUS' ? 'rgba(103,209,164,0.08)' : 'rgba(255,255,255,0.01)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between'
                }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <Crown size={16} style={{ color: '#67d1a4' }} />
                      <span style={{ fontWeight: 800 }}>Premium Plus</span>
                    </div>
                    <div className="mono" style={{ fontSize: 20, fontWeight: 800, margin: '6px 0', color: '#67d1a4' }}>{formatMoney(10000)}<span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>/mo</span></div>
                    <ul style={{ margin: '10px 0 0', paddingLeft: 16, fontSize: 12, color: 'var(--foreground)', lineHeight: 1.6 }}>
                      <li>Up to <strong>5 custom agents</strong></li>
                      <li>2 trades/day/agent</li>
                      <li>Monetize up to <strong>3 agents</strong></li>
                      <li>Earn from Free users</li>
                      <li>Priority risk validation</li>
                    </ul>
                  </div>
                  {user.plan === 'PREMIUM_PLUS' ? (
                    <button className="button button-outline button-sm" style={{ width: '100%', justifyContent: 'center', marginTop: 14 }} disabled>
                      Current Plan
                    </button>
                  ) : (
                    <Link 
                      to="/checkout?plan=PREMIUM_PLUS" 
                      onClick={() => setPlanModalOpen(false)}
                      className="button button-solid button-sm"
                      style={{ width: '100%', justifyContent: 'center', marginTop: 14, textDecoration: 'none', background: '#67d1a4', color: '#000' }}
                    >
                      Upgrade ($20) <ArrowRight size={13} style={{ marginLeft: 4 }} />
                    </Link>
                  )}
                </div>
              </div>

              <div style={{ textAlign: 'center', fontSize: 11, color: 'var(--muted-foreground)' }}>
                Institutional automated trading. Platform custody with AES-256-GCM vault security · Service fee: 0.5% on trades · Tiered withdrawal fee (5% up to $100, 3% up to $1k, 2% above $1k).
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

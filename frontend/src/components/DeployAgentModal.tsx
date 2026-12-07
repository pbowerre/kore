import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { 
  X, Play, Zap, 
  ArrowRight, AlertCircle, Loader2, CheckCircle2, Sparkles 
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { deployAgentApi } from '../api';
import { formatMoney, toMinor } from '../utils/money';

export function DeployAgentModal() {
  const { 
    user, deployModalOpen, setDeployModalOpen, 
    selectedAgentForDeployment, setFundModalOpen, refreshUser 
  } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const [allocatedCapital, setAllocatedCapital] = useState<number>(500);
  const [maxPositionSize, setMaxPositionSize] = useState<number>(100);
  const executionMode: 'PAPER' | 'LIVE' = user.mode === 'LIVE' ? 'LIVE' : 'PAPER';
  const [isLoading, setIsLoading] = useState(false);
  const [deployProgress, setDeployProgress] = useState(0);
  const [deployResult, setDeployResult] = useState<{ success: boolean; message: string } | null>(null);

  if (!deployModalOpen || !selectedAgentForDeployment) return null;

  const agent = selectedAgentForDeployment;
  const currentBalance = user.mode === 'LIVE' ? user.liveBalance : user.testBalance;
  const hasSufficientFunds = currentBalance >= allocatedCapital;
  // Free plan allows trialing system agents in PAPER mode (subject to daily trade cap). Secondary LIVE/custom agents require Premium.
  const isPlanRestricted =
    user.plan === 'FREE' &&
    executionMode === 'LIVE' &&
    agent.slug !== 'kore-arbitrage-sentinel' &&
    agent.status !== 'ACTIVE';

  const handleDeploy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPlanRestricted) {
      setDeployResult({
        success: false,
        message: 'Free tier includes 1 active trading agent. Please upgrade to Premium to deploy additional specialist agents.',
      });
      return;
    }

    if (!hasSufficientFunds) {
      setDeployResult({
        success: false,
        message: `Insufficient wallet balance (${formatMoney(toMinor(currentBalance))} available). Please fund your wallet first.`,
      });
      return;
    }

    setIsLoading(true);
    setDeployProgress(10);
    setDeployResult(null);

    const progressTimer = setInterval(() => {
      setDeployProgress((prev) => (prev < 90 ? prev + 10 : prev));
    }, 450);

    try {
      const res = await deployAgentApi(agent.id, {
        userId: user.id,
        allocatedCapital,
        maxPositionSize,
        executionMode,
      });

      clearInterval(progressTimer);
      setDeployProgress(100);

      // Invalidate queries and refresh user profile so balance & tradesToday sync immediately
      qc.invalidateQueries({ queryKey: ['agents'] });
      qc.invalidateQueries({ queryKey: ['portfolio-positions'] });
      qc.invalidateQueries({ queryKey: ['portfolio-trades'] });
      qc.invalidateQueries({ queryKey: ['global-feed'] });
      qc.invalidateQueries({ queryKey: ['system-summary'] });
      await refreshUser();

      setDeployResult({
        success: res.tradeExecuted !== false && res.cycleResult?.tradeExecuted !== false,
        message: res.message || `Agent ${agent.name} deployed successfully! Trade order executed.`,
      });
    } catch (err: any) {
      clearInterval(progressTimer);
      setDeployResult({
        success: false,
        message: err.message || 'Failed to deploy agent. Please check parameters.',
      });
    } finally {
      clearInterval(progressTimer);
      setIsLoading(false);
    }
  };

  return (
    <div
      onClick={(e) => { if (e.target === e.currentTarget && !isLoading) setDeployModalOpen(false); }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.85)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '20px 16px',
        overflowY: 'auto',
      }}
    >
      <div
        className="panel"
        style={{
          width: '100%',
          maxWidth: 540,
          background: '#0d0d0d',
          border: '1px solid var(--border)',
          borderRadius: '12px',
          boxShadow: '0 24px 64px rgba(0,0,0,0.8), 0 0 40px rgba(34,197,94,0.1)',
          position: 'relative',
          padding: 0,
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div style={{
          padding: '20px 24px',
          borderBottom: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'rgba(255, 255, 255, 0.02)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{
              width: 36,
              height: 36,
              borderRadius: '8px',
              background: 'rgba(34, 197, 94, 0.12)',
              border: '1px solid rgba(34, 197, 94, 0.3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#4ade80',
            }}>
              <Play size={18} />
            </div>
            <div>
              <div className="eyebrow mono" style={{ fontSize: 10, color: 'var(--accent)' }}>
                CAPITAL ALLOCATION & DEPLOYMENT
              </div>
              <h2 style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>
                Deploy {agent.name}
              </h2>
            </div>
          </div>
          <button
            onClick={() => setDeployModalOpen(false)}
            className="button button-ghost button-icon button-sm"
            style={{ borderRadius: '50%', color: 'var(--muted-foreground)' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Form Body */}
        <div style={{ padding: '22px 24px' }}>
          {deployResult?.success ? (
            /* ======================================================= */
            /* SUCCESS STATE AFTER DEPLOYMENT                          */
            /* ======================================================= */
            <div style={{ textAlign: 'center', padding: '16px 8px' }}>
              <div style={{
                width: 52,
                height: 52,
                borderRadius: '50%',
                background: 'rgba(34, 197, 94, 0.15)',
                border: '1px solid rgba(34, 197, 94, 0.35)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#4ade80',
                margin: '0 auto 16px auto',
              }}>
                <CheckCircle2 size={28} />
              </div>

              <h3 style={{ fontSize: 19, fontWeight: 800, margin: '0 0 8px 0', color: '#4ade80' }}>
                Agent Activated & Trading!
              </h3>
              <p style={{ fontSize: 13, color: 'var(--muted-foreground)', margin: '0 0 24px 0', lineHeight: 1.5 }}>
                {deployResult.message}
              </p>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
                <button
                  onClick={() => {
                    setDeployModalOpen(false);
                    navigate('/portfolio');
                  }}
                  className="button button-solid"
                  style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                >
                  <span>View Open Positions</span>
                  <ArrowRight size={14} />
                </button>
                <button
                  onClick={() => {
                    setDeployModalOpen(false);
                    navigate('/activity');
                  }}
                  className="button button-outline"
                >
                  Watch Live Audit Feed
                </button>
              </div>
            </div>
          ) : (
            /* ======================================================= */
            /* CONFIGURATION FORM                                      */
            /* ======================================================= */
            <form onSubmit={handleDeploy}>
              {deployResult && !deployResult.success && (
                <div style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius)',
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  color: '#f87171',
                  fontSize: 13,
                  marginBottom: 16,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}>
                  <AlertCircle size={16} />
                  <span>{deployResult.message}</span>
                </div>
              )}

              {/* Agent Overview Summary Card */}
              <div style={{
                background: 'rgba(255,255,255,0.02)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)',
                padding: '12px 16px',
                marginBottom: 18,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}>
                <div>
                  <span className="badge badge-green" style={{ fontSize: 10, marginBottom: 4 }}>
                    {agent.specialty || 'ARBITRAGE'} SPECIALIST
                  </span>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{agent.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                    Min Edge: ≥{agent.strategy?.minProbabilityEdge ?? '10'}% · Win Rate: {agent.winRate}%
                  </div>
                </div>

                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>AVAILABLE WALLET</div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: user.mode === 'LIVE' ? '#4ade80' : 'var(--accent)' }}>
                    ${currentBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </div>
                </div>
              </div>

              {/* Capital Allocation Slider / Pills */}
              <div style={{ marginBottom: 18 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--foreground)' }}>
                    CAPITAL TO ALLOCATE TO THIS AGENT
                  </label>
                  <span className="mono" style={{ fontSize: 14, fontWeight: 800, color: 'var(--accent)' }}>
                    ${allocatedCapital.toLocaleString()} USD
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 10 }}>
                  {[100, 250, 500, 1000].map(amt => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setAllocatedCapital(amt)}
                      className={`button button-sm ${allocatedCapital === amt ? 'button-solid' : 'button-outline'}`}
                      style={{ justifyContent: 'center', fontSize: 12 }}
                    >
                      ${amt}
                    </button>
                  ))}
                </div>

                <input
                  type="range"
                  min="50"
                  max={Math.max(2000, currentBalance)}
                  step="50"
                  value={allocatedCapital}
                  onChange={(e) => setAllocatedCapital(parseFloat(e.target.value))}
                  style={{ width: '100%', accentColor: 'var(--accent)' }}
                />
              </div>

              {/* Max Position Size per Trade */}
              <div style={{ marginBottom: 18 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--foreground)', display: 'block', marginBottom: 6 }}>
                  MAX POSITION SIZE PER TRADE
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                  {[50, 100, 200].map(size => (
                    <button
                      key={size}
                      type="button"
                      onClick={() => setMaxPositionSize(size)}
                      className={`button button-sm ${maxPositionSize === size ? 'button-solid' : 'button-outline'}`}
                      style={{ justifyContent: 'center', fontSize: 12 }}
                    >
                      ${size} / trade
                    </button>
                  ))}
                </div>
              </div>

              {/* Autonomous Execution Cadence */}
              <div style={{
                background: 'rgba(230,170,87,0.05)',
                border: '1px solid rgba(230,170,87,0.2)',
                borderRadius: 'var(--radius)',
                padding: '12px 14px',
                marginBottom: 16,
                fontSize: 12,
                color: 'var(--muted-foreground)',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
              }}>
                <Zap size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                <span>
                  <strong>Autonomous 60s Scanning:</strong> Agent will continuously monitor Polymarket & Kalshi orderbooks and auto-execute when model edge exceeds <strong>{agent.strategy?.minProbabilityEdge ?? '10'}%</strong>.
                </span>
              </div>

              {/* Free Plan Limit Notice */}
              {isPlanRestricted && (
                <div style={{
                  background: 'rgba(230,170,87,0.08)',
                  border: '1px solid rgba(230,170,87,0.3)',
                  borderRadius: 'var(--radius)',
                  padding: '12px 14px',
                  marginBottom: 16,
                  fontSize: 12,
                  color: 'var(--foreground)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                }}>
                  <AlertCircle size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                  <span>
                    <strong>Free Plan Quota (1/1 active):</strong> Your Free plan includes Kore Arbitrage Sentinel. Upgrade to Premium ($10/mo) to unlock {agent.name} and deploy multiple agents.
                  </span>
                </div>
              )}

              {/* Progress Bar during deployment */}
              {isLoading && (
                <div style={{ marginBottom: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 6, color: 'var(--muted-foreground)' }} className="mono">
                    <span>SCANNING ORDERBOOKS & EXECUTING...</span>
                    <span style={{ color: 'var(--accent)', fontWeight: 700 }}>{deployProgress}%</span>
                  </div>
                  <div style={{ width: '100%', height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${deployProgress}%`,
                        height: '100%',
                        background: 'var(--accent)',
                        transition: 'width 0.35s ease',
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Bottom Actions */}
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                {isPlanRestricted ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDeployModalOpen(false);
                      navigate('/checkout?plan=PREMIUM');
                    }}
                    className="button button-solid"
                    style={{ flex: 1, justifyContent: 'center', background: 'var(--accent)', color: '#000', fontWeight: 800, fontSize: 14, height: 40 }}
                  >
                    <Sparkles size={15} style={{ marginRight: 6 }} />
                    Upgrade to Premium to Unlock ($10/mo)
                  </button>
                ) : !hasSufficientFunds ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDeployModalOpen(false);
                      setFundModalOpen(true);
                    }}
                    className="button button-solid"
                    style={{ flex: 1, justifyContent: 'center', background: 'var(--accent)', color: '#000' }}
                  >
                    Fund Wallet (Insufficient Balance)
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="button button-solid"
                    style={{ flex: 1, justifyContent: 'center', fontSize: 14, height: 40 }}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 size={15} className="animate-spin" style={{ marginRight: 6 }} />
                        Deploying & Executing... {deployProgress}%
                      </>
                    ) : (
                      <>
                        <Play size={15} style={{ marginRight: 6 }} />
                        Deploy Agent & Start Trading
                      </>
                    )}
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

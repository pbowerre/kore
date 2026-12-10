import React, { useState, useEffect } from 'react';
import { 
  X, Wallet, Sparkles,
  ShieldCheck, RefreshCw, AlertCircle, Zap
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getUserDepositsApi } from '../api';

export function FundWalletModal() {
  const { user, fundModalOpen, setFundModalOpen, depositFunds, resetTestBalance, setMode, rotateWallet } = useAuth();
  const [activeTab, setActiveTab] = useState<'TEST' | 'LIVE'>(user.mode);
  const [customAmount, setCustomAmount] = useState<string>('1000');
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [recentDeposits, setRecentDeposits] = useState<any[]>([]);

  useEffect(() => {
    if (fundModalOpen && activeTab === 'LIVE') {
      getUserDepositsApi()
        .then((res) => {
          if (res.deposits) setRecentDeposits(res.deposits);
        })
        .catch(() => {});
    }
  }, [fundModalOpen, activeTab]);

  if (!fundModalOpen) return null;

  const depositAddress = user.walletAddress || import.meta.env.VITE_TREASURY_WALLET_ADDRESS || '0x89205A3A3b2A66663F1200021b0C8E3dB1A07b81';

  const handleQuickDeposit = async (amount: number) => {
    setIsSubmitting(true);
    setStatusMessage(null);
    try {
      const res = await depositFunds(amount);
      setStatusMessage({ type: 'success', text: res.message });
      setTimeout(() => {
        setStatusMessage(null);
      }, 4000);
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Deposit failed.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCustomDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseFloat(customAmount);
    if (!amount || amount <= 0) {
      setStatusMessage({ type: 'error', text: 'Please enter a valid deposit amount.' });
      return;
    }
    await handleQuickDeposit(amount);
  };

  return (
    <div
      onClick={(e) => { if (e.target === e.currentTarget) setFundModalOpen(false); }}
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
          boxShadow: '0 24px 64px rgba(0,0,0,0.8), 0 0 40px rgba(230,170,87,0.1)',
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
              width: 34,
              height: 34,
              borderRadius: '8px',
              background: 'rgba(230, 170, 87, 0.12)',
              border: '1px solid rgba(230, 170, 87, 0.3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--accent)',
            }}>
              <Wallet size={18} />
            </div>
            <div>
              <h2 style={{ fontSize: 17, fontWeight: 700, margin: 0 }}>Fund Trading Wallet</h2>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--muted-foreground)' }}>
                Deposit funds to allocate capital to your autonomous trading agents
              </p>
            </div>
          </div>
          <button
            onClick={() => setFundModalOpen(false)}
            className="button button-ghost button-icon button-sm"
            style={{ borderRadius: '50%', color: 'var(--muted-foreground)' }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Mode Selector Tabs */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          padding: '8px 20px 0 20px',
          gap: 8,
          background: 'rgba(0,0,0,0.2)',
          borderBottom: '1px solid var(--border)',
        }}>
          <button
            onClick={() => { setActiveTab('TEST'); setMode('TEST'); }}
            style={{
              padding: '10px 14px',
              border: 'none',
              borderBottom: activeTab === 'TEST' ? '2px solid var(--accent)' : '2px solid transparent',
              background: activeTab === 'TEST' ? 'rgba(230,170,87,0.08)' : 'transparent',
              color: activeTab === 'TEST' ? 'var(--accent)' : 'var(--muted-foreground)',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              borderRadius: '6px 6px 0 0',
              transition: 'all 0.15s ease',
            }}
          >
            <Sparkles size={14} />
            <span>Testnet Faucet ($10k)</span>
          </button>

          <button
            onClick={() => { setActiveTab('LIVE'); setMode('LIVE'); }}
            style={{
              padding: '10px 14px',
              border: 'none',
              borderBottom: activeTab === 'LIVE' ? '2px solid #22c55e' : '2px solid transparent',
              background: activeTab === 'LIVE' ? 'rgba(34,197,94,0.08)' : 'transparent',
              color: activeTab === 'LIVE' ? '#4ade80' : 'var(--muted-foreground)',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              borderRadius: '6px 6px 0 0',
              transition: 'all 0.15s ease',
            }}
          >
            <ShieldCheck size={14} />
            <span>Live Polygon USDC (Platform Custody)</span>
          </button>
        </div>

        {/* Modal Body */}
        <div style={{ padding: '20px 24px' }}>
          {statusMessage && (
            <div style={{
              padding: '12px 16px',
              borderRadius: 'var(--radius)',
              marginBottom: 16,
              fontSize: 13,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              background: statusMessage.type === 'success' ? 'rgba(34,197,94,0.12)' : 'rgba(239,68,68,0.12)',
              border: `1px solid ${statusMessage.type === 'success' ? 'rgba(34,197,94,0.3)' : 'rgba(239,68,68,0.3)'}`,
              color: statusMessage.type === 'success' ? '#4ade80' : '#f87171',
            }}>
              {statusMessage.type === 'success' ? <ShieldCheck size={16} /> : <AlertCircle size={16} />}
              <span>{statusMessage.text}</span>
            </div>
          )}

          {activeTab === 'TEST' ? (
            /* ======================================================= */
            /* TESTNET FAUCET CONTENT                                  */
            /* ======================================================= */
            <div>
              <div style={{
                background: 'rgba(230,170,87,0.06)',
                border: '1px solid rgba(230,170,87,0.2)',
                borderRadius: 'var(--radius)',
                padding: '14px 18px',
                marginBottom: 20,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}>
                <div>
                  <span style={{ fontSize: 11, color: 'var(--muted-foreground)', textTransform: 'uppercase' }} className="mono">
                    Current Simulated Capital
                  </span>
                  <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--accent)', marginTop: 2 }}>
                    ${user.testBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })} <span style={{ fontSize: 14 }}>USDC</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { resetTestBalance(10000.0); setStatusMessage({ type: 'success', text: 'Reset test capital back to $10,000.00 USDC.' }); }}
                  className="button button-outline button-sm"
                  style={{ fontSize: 11 }}
                  title="Reset balance to standard $10,000.00"
                >
                  <RefreshCw size={12} style={{ marginRight: 4 }} /> Reset $10k
                </button>
              </div>

              <div style={{ marginBottom: 16 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted-foreground)', display: 'block', marginBottom: 8 }}>
                  QUICK FAUCET AMOUNTS (INSTANT CREDITING)
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                  {[1000, 5000, 10000].map(amt => (
                    <button
                      key={amt}
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => handleQuickDeposit(amt)}
                      className="button button-outline"
                      style={{
                        padding: '10px 0',
                        fontSize: 13,
                        fontWeight: 700,
                        justifyContent: 'center',
                        borderColor: 'rgba(230,170,87,0.3)',
                      }}
                    >
                      <Zap size={13} style={{ marginRight: 4, color: 'var(--accent)' }} />
                      +${amt.toLocaleString()}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleCustomDeposit}>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted-foreground)', display: 'block', marginBottom: 6 }}>
                  OR CUSTOM FAUCET AMOUNT ($)
                </label>
                <div style={{ display: 'flex', gap: 10 }}>
                  <input
                    type="number"
                    value={customAmount}
                    onChange={(e) => setCustomAmount(e.target.value)}
                    placeholder="Enter amount..."
                    min="10"
                    step="50"
                    style={{
                      flex: 1,
                      background: 'rgba(255,255,255,0.04)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius)',
                      color: 'var(--foreground)',
                      padding: '10px 14px',
                      fontSize: 14,
                      outline: 'none',
                    }}
                  />
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="button button-solid"
                    style={{ minWidth: 140, justifyContent: 'center' }}
                  >
                    {isSubmitting ? 'Crediting...' : 'Claim Faucet'}
                  </button>
                </div>
              </form>

              <div style={{ marginTop: 18, fontSize: 11, color: 'var(--muted-foreground)', lineHeight: 1.5 }}>
                💡 Testnet funds simulate USDC on prediction protocols. Allocated capital is deployed to autonomous trading agents with deterministic P&L settlements.
              </div>
            </div>
          ) : (
            /* ======================================================= */
            /* LIVE POLYGON CUSTODIAL DEPOSIT CONTENT                  */
            /* ======================================================= */
            <div>
              {/* Unrecoverable Legacy Address Warning */}
              {(user.isWalletUnrecoverable || user.walletStatus === 'DEPOSIT_ADDRESS_UNRECOVERABLE') && (
                <div style={{
                  padding: '12px 16px',
                  borderRadius: 'var(--radius)',
                  marginBottom: 16,
                  fontSize: 12,
                  background: 'rgba(239,68,68,0.12)',
                  border: '1px solid rgba(239,68,68,0.4)',
                  color: '#f87171',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}>
                  <div>
                    <strong>⚠️ DEPOSIT_ADDRESS_UNRECOVERABLE:</strong> Your current address is a legacy random key and cannot receive on-chain Polygon deposits. Please rotate to a new derived address.
                  </div>
                  <button
                    type="button"
                    disabled={rotating}
                    onClick={async () => {
                      setRotating(true);
                      const res = await rotateWallet();
                      setRotating(false);
                      if (res.success) {
                        setStatusMessage({ type: 'success', text: `Rotated to new Polygon deposit address: ${res.walletAddress}` });
                      } else {
                        setStatusMessage({ type: 'error', text: res.error || 'Failed to rotate address.' });
                      }
                    }}
                    className="button button-sm"
                    style={{ background: '#ef4444', color: '#fff', flexShrink: 0, fontSize: 11 }}
                  >
                    {rotating ? 'Rotating...' : 'Rotate Address'}
                  </button>
                </div>
              )}

              <div style={{
                background: 'rgba(34,197,94,0.06)',
                border: '1px solid rgba(34,197,94,0.2)',
                borderRadius: 'var(--radius)',
                padding: '14px 18px',
                marginBottom: 16,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}>
                <div>
                  <span style={{ fontSize: 11, color: 'var(--muted-foreground)', textTransform: 'uppercase' }} className="mono">
                    Live Custodial Balance
                  </span>
                  <div style={{ fontSize: 24, fontWeight: 800, color: '#4ade80', marginTop: 2 }}>
                    ${user.liveBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })} <span style={{ fontSize: 14 }}>USDC</span>
                  </div>
                </div>
                <span className="badge badge-green" style={{ fontSize: 10 }}>POLYGON MAINNET</span>
              </div>

              {/* Custody Model Disclosure Banner */}
              <div style={{
                background: 'rgba(230,170,87,0.06)',
                border: '1px solid rgba(230,170,87,0.3)',
                borderRadius: 'var(--radius)',
                padding: '10px 14px',
                marginBottom: 16,
                fontSize: 11,
                color: 'var(--foreground)',
                lineHeight: 1.5,
              }}>
                <strong style={{ color: 'var(--accent)' }}>🏛️ Custody Model Notice:</strong> KoreMarkets holds deposit wallet private keys in an AES-256-GCM encrypted institutional vault to execute autonomous agent orders on your behalf. Only deposit capital you intend to allocate to autonomous agents.
              </div>

              {/* Deposit Address Box (Blurred — Paper Trading First / Upgrade Notice) */}
              <div style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted-foreground)' }}>
                    YOUR DEDICATED POLYGON DEPOSIT ADDRESS (USDC)
                  </label>
                  <span className="badge badge-amber" style={{ fontSize: 9 }}>UPGRADE REQUIRED</span>
                </div>
                <div style={{
                  position: 'relative',
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid rgba(230,170,87,0.35)',
                  borderRadius: 'var(--radius)',
                  padding: '14px 14px',
                  overflow: 'hidden',
                }}>
                  <div
                    className="mono"
                    aria-hidden="true"
                    style={{
                      fontSize: 12,
                      wordBreak: 'break-all',
                      color: 'var(--foreground)',
                      filter: 'blur(5px)',
                      userSelect: 'none',
                      pointerEvents: 'none',
                      opacity: 0.55,
                    }}
                  >
                    {depositAddress}
                  </div>
                  <div style={{
                    marginTop: 10,
                    paddingTop: 10,
                    borderTop: '1px solid rgba(255,255,255,0.08)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}>
                    <div style={{ fontSize: 12, color: 'var(--foreground)', lineHeight: 1.5 }}>
                      <strong style={{ color: 'var(--accent)' }}>Test Paper Trading First:</strong> Live Polygon USDC deposits are locked while you evaluate strategies. Please test your AI agents in <strong>Paper Trading (Fake Trading)</strong> mode using your $10,000 virtual sandbox first, or upgrade to unlock live settlement.
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => { setActiveTab('TEST'); setMode('TEST'); }}
                        className="button button-solid button-sm"
                        style={{ fontSize: 11 }}
                      >
                        ⚡ Switch to Paper Trading (Test Mode)
                      </button>
                    </div>
                  </div>
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 6 }}>
                  Token Contract: <span className="mono">0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359</span> (Native USDC on Polygon)
                </div>
              </div>

              {/* Confirmation Countdown Notice */}
              <div style={{
                background: 'rgba(255,255,255,0.02)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius)',
                padding: '10px 14px',
                marginBottom: 16,
                fontSize: 11,
                color: 'var(--muted-foreground)',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}>
                <Zap size={14} style={{ color: '#4ade80', flexShrink: 0 }} />
                <span>
                  <strong>Automatic Detection:</strong> Deposits are polled via Polygon RPC every 30s and credited after <strong>5 confirmations</strong> (~15-30s countdown).
                </span>
              </div>

              {/* Recent On-Chain Inbound Deposits */}
              {recentDeposits.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted-foreground)', display: 'block', marginBottom: 6 }}>
                    RECENT INBOUND POLYGON DEPOSITS
                  </label>
                  <div style={{
                    maxHeight: 120,
                    overflowY: 'auto',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)',
                    background: 'rgba(0,0,0,0.2)',
                  }}>
                    {recentDeposits.map((dep: any) => (
                      <div
                        key={dep.id}
                        style={{
                          padding: '6px 10px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          borderBottom: '1px solid rgba(255,255,255,0.05)',
                          fontSize: 11,
                        }}
                      >
                        <div>
                          <span style={{ fontWeight: 700, color: '#4ade80' }}>
                            +${(dep.amountMinor / 100).toFixed(2)} USDC
                          </span>
                          {dep.txHash && (
                            <a
                              href={`https://polygonscan.com/tx/${dep.txHash}`}
                              target="_blank"
                              rel="noreferrer"
                              style={{ marginLeft: 8, color: 'var(--accent)', textDecoration: 'none' }}
                            >
                              {dep.txHash.slice(0, 8)}…{dep.txHash.slice(-6)} ↗
                            </a>
                          )}
                        </div>
                        <span className="badge badge-green" style={{ fontSize: 9 }}>5/5 CONFIRMED</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Quick deposit test button for local sandbox testing */}
              <div style={{
                borderTop: '1px solid var(--border)',
                paddingTop: 12,
              }}>
                <span style={{ fontSize: 10, color: 'var(--muted-foreground)', display: 'block', marginBottom: 6 }}>
                  TESTNET RPC SIMULATION FAUCET:
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  {[100, 500, 1000].map(amt => (
                    <button
                      key={amt}
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => handleQuickDeposit(amt)}
                      className="button button-outline button-sm"
                      style={{ flex: 1, justifyContent: 'center', fontSize: 11, borderColor: 'rgba(34,197,94,0.3)' }}
                    >
                      +${amt} USDC
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

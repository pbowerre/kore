import React, { useState } from 'react';
import { 
  X, Wallet, Sparkles, Copy, 
  Check, ShieldCheck, RefreshCw, AlertCircle, Zap 
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function FundWalletModal() {
  const { user, fundModalOpen, setFundModalOpen, depositFunds, resetTestBalance, setMode } = useAuth();
  const [activeTab, setActiveTab] = useState<'TEST' | 'LIVE'>(user.mode);
  const [customAmount, setCustomAmount] = useState<string>('1000');
  const [copied, setCopied] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedChain, setSelectedChain] = useState<'Base' | 'Polygon' | 'Arbitrum'>('Base');

  if (!fundModalOpen) return null;

  const depositAddress = user.walletAddress || import.meta.env.VITE_TREASURY_WALLET_ADDRESS || '0x89205A3A3b2A66663F1200021b0C8E3dB1A07b81';

  const handleCopy = () => {
    navigator.clipboard.writeText(depositAddress);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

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
            <span>Live Non-Custodial USDC</span>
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
            /* LIVE NON-CUSTODIAL DEPOSIT CONTENT                      */
            /* ======================================================= */
            <div>
              <div style={{
                background: 'rgba(34,197,94,0.06)',
                border: '1px solid rgba(34,197,94,0.2)',
                borderRadius: 'var(--radius)',
                padding: '14px 18px',
                marginBottom: 18,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}>
                <div>
                  <span style={{ fontSize: 11, color: 'var(--muted-foreground)', textTransform: 'uppercase' }} className="mono">
                    Live Non-Custodial Balance
                  </span>
                  <div style={{ fontSize: 24, fontWeight: 800, color: '#4ade80', marginTop: 2 }}>
                    ${user.liveBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })} <span style={{ fontSize: 14 }}>USDC</span>
                  </div>
                </div>
                <span className="badge badge-green" style={{ fontSize: 10 }}>SMART CONTRACT BOUND</span>
              </div>

              {/* Network Selector */}
              <div style={{ marginBottom: 14 }}>
                <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted-foreground)', display: 'block', marginBottom: 6 }}>
                  SELECT DEPOSIT NETWORK
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                  {(['Base', 'Polygon', 'Arbitrum'] as const).map(chain => (
                    <button
                      key={chain}
                      type="button"
                      onClick={() => setSelectedChain(chain)}
                      className={`button button-sm ${selectedChain === chain ? 'button-solid' : 'button-outline'}`}
                      style={{ justifyContent: 'center', fontSize: 12 }}
                    >
                      {chain} (USDC)
                    </button>
                  ))}
                </div>
              </div>

              {/* Deposit Address Box */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted-foreground)', display: 'block', marginBottom: 6 }}>
                  YOUR NON-CUSTODIAL WALLET ADDRESS
                </label>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  background: 'rgba(255,255,255,0.03)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  padding: '8px 12px',
                  gap: 8,
                }}>
                  <span className="mono" style={{ fontSize: 12, wordBreak: 'break-all', flex: 1, color: 'var(--foreground)' }}>
                    {depositAddress}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="button button-ghost button-sm"
                    style={{ flexShrink: 0, padding: '4px 10px', fontSize: 11 }}
                  >
                    {copied ? <Check size={13} style={{ color: '#4ade80', marginRight: 4 }} /> : <Copy size={13} style={{ marginRight: 4 }} />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              {/* Simulated Test Deposit for Live verification */}
              <div style={{
                borderTop: '1px solid var(--border)',
                paddingTop: 14,
                marginBottom: 10,
              }}>
                <span style={{ fontSize: 11, color: 'var(--muted-foreground)', display: 'block', marginBottom: 8 }}>
                  ⚡ TEST A LIVE DEPOSIT CONFIRMATION:
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  {[100, 500, 1000].map(amt => (
                    <button
                      key={amt}
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => handleQuickDeposit(amt)}
                      className="button button-outline button-sm"
                      style={{ flex: 1, justifyContent: 'center', fontSize: 12, borderColor: 'rgba(34,197,94,0.3)' }}
                    >
                      +${amt} USDC
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ fontSize: 11, color: 'var(--muted-foreground)', lineHeight: 1.5 }}>
                🔒 <strong>Non-Custodial Security:</strong> KoreAI does not hold your private keys. Capital is locked into permissionless smart vaults governed by your authorized risk configuration.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

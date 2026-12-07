import { useState } from 'react';
import { Link } from 'react-router-dom';
import { 
  ShieldCheck, Zap, Crown, Sparkles, 
  Wallet, Copy, Check, ArrowRight, RefreshCw,
  Lock, LogOut 
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatMoney } from '../utils/money';

export function Profile() {
  const { user, planConfig, setMode, resetTestBalance, logout, setFundModalOpen, connectWallet } = useAuth();
  const [copiedId, setCopiedId] = useState(false);
  const [copiedWallet, setCopiedWallet] = useState(false);
  const [resettingBalance, setResettingBalance] = useState(false);
  const [walletInput, setWalletInput] = useState('');
  const [connectingWallet, setConnectingWallet] = useState(false);
  const [walletError, setWalletError] = useState('');
  const [showConnectForm, setShowConnectForm] = useState(false);

  const walletDisplay = (user as any).walletAddress || (user.id ? `0x${user.id.slice(0, 4)}...${user.id.slice(-4)}` : 'Not linked');

  const handleConnectWalletSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWalletError('');
    if (!walletInput.trim()) return;
    setConnectingWallet(true);
    try {
      const res = await connectWallet(walletInput.trim());
      if (res.success) {
        setShowConnectForm(false);
        setWalletInput('');
      } else {
        setWalletError(res.error || 'Failed to connect wallet');
      }
    } catch (err: any) {
      setWalletError(err.message || 'Failed to connect wallet');
    } finally {
      setConnectingWallet(false);
    }
  };

  const handleCopyId = () => {
    if (user.id) {
      navigator.clipboard.writeText(user.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    }
  };

  const handleCopyWallet = () => {
    if (user.walletAddress) {
      navigator.clipboard.writeText(user.walletAddress);
      setCopiedWallet(true);
      setTimeout(() => setCopiedWallet(false), 2000);
    }
  };

  const handleResetTestCapital = () => {
    setResettingBalance(true);
    setTimeout(() => {
      resetTestBalance(10000.0);
      setResettingBalance(false);
    }, 600);
  };

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', paddingBottom: 60 }}>
      
      {/* Page Header */}
      <div style={{ marginBottom: 28 }}>
        <div className="eyebrow mono" style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
          <span className="live-dot" /> OPERATOR PROFILE & ACCOUNT
        </div>
        <h1 style={{ fontSize: 24, fontWeight: 800, margin: '0 0 6px', letterSpacing: '-0.02em' }}>
          Account Intelligence & Settings
        </h1>
        <p style={{ color: 'var(--muted-foreground)', fontSize: 13, margin: 0 }}>
          Manage your membership privileges, execution environments, balances, and connected non-custodial wallets.
        </p>
      </div>

      {/* Main Profile Summary Banner Card */}
      <div className="panel" style={{ padding: '24px 28px', background: 'var(--sidebar)', marginBottom: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
          
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', minWidth: 0, flex: '1 1 260px' }}>
            <div style={{ 
              width: 56, height: 56, borderRadius: '50%', flexShrink: 0,
              background: 'linear-gradient(135deg, var(--primary), var(--accent))', 
              color: '#000', fontWeight: 800, fontSize: 22, 
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: '0 8px 24px rgba(0,0,0,0.3)'
            }}>
              {(user.name || 'O').charAt(0).toUpperCase()}
            </div>
            <div style={{ minWidth: 0, flex: '1 1 200px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ fontSize: 18, fontWeight: 800, margin: 0 }}>{user.name || 'Trading Operator'}</h2>
                <span className={`badge ${user.plan === 'FREE' ? 'badge-quiet' : user.plan === 'PREMIUM' ? 'badge-amber' : 'badge-green'}`}>
                  {planConfig.name.toUpperCase()}
                </span>
                <span className={`badge ${user.mode === 'LIVE' ? 'badge-green' : 'badge-amber'}`}>
                  {user.mode === 'LIVE' ? '🟢 LIVE MODE' : '⚡ TEST MODE'}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px 10px', flexWrap: 'wrap', marginTop: 6, fontSize: 12, color: 'var(--muted-foreground)', overflowWrap: 'anywhere' }}>
                <span>{user.email}</span>
                {user.id && (
                  <>
                    <span>•</span>
                    <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      ID: {user.id.slice(0, 8)}...{user.id.slice(-6)}
                      <button onClick={handleCopyId} className="button button-ghost button-sm" style={{ padding: '1px 4px', height: 18 }}>
                        {copiedId ? <Check size={10} style={{ color: '#4ade80' }} /> : <Copy size={10} />}
                      </button>
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Link to="/checkout?plan=PREMIUM" className="button button-outline button-sm">
              <Sparkles size={13} style={{ color: 'var(--accent)' }} /> Manage / Upgrade Plan
            </Link>
            <button onClick={logout} className="button button-ghost button-sm" style={{ color: 'var(--muted-foreground)' }}>
              <LogOut size={13} style={{ marginRight: 4 }} /> Sign Out
            </button>
          </div>

        </div>
      </div>

      {/* 2-Column Info Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', gap: 20 }}>
        
        {/* Card 1: Operating Mode & Balances */}
        <div className="panel" style={{ padding: 24 }}>
          <div className="eyebrow mono" style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
            <Zap size={14} style={{ color: 'var(--accent)' }} /> OPERATING MODE & CAPITAL
          </div>
          <h3 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 16px' }}>Execution Environment</h3>

          {/* Mode Switcher Block */}
          <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 14, marginBottom: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>Active Sandbox Mode:</span>
              <span className={`badge ${user.mode === 'LIVE' ? 'badge-green' : 'badge-amber'}`}>
                {user.mode === 'LIVE' ? '🟢 LIVE TRADING' : '⚡ TEST SIMULATION'}
              </span>
            </div>
            
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: 8 }}>
              <button 
                onClick={() => setMode('TEST')}
                className={`button button-sm ${user.mode === 'TEST' ? 'button-solid' : 'button-ghost'}`}
                style={{ fontSize: 11, justifyContent: 'center' }}
              >
                ⚡ Test Mode ($10k)
              </button>
              <button 
                onClick={() => setMode('LIVE')}
                className={`button button-sm ${user.mode === 'LIVE' ? 'button-solid' : 'button-ghost'}`}
                style={{ fontSize: 11, justifyContent: 'center' }}
              >
                🟢 Live Mode ($0.00)
              </button>
            </div>
          </div>

          {/* Balance breakdown */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: 12, marginBottom: 16 }}>
            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 12 }}>
              <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>VIRTUAL TEST BALANCE</div>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800, color: 'var(--accent)', marginTop: 4 }}>
                ${user.testBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </div>
              <button 
                onClick={handleResetTestCapital}
                disabled={resettingBalance}
                className="button button-ghost button-sm" 
                style={{ fontSize: 10, padding: '2px 0', marginTop: 4, color: 'var(--muted-foreground)' }}
              >
                <RefreshCw size={10} className={resettingBalance ? 'animate-spin' : ''} style={{ marginRight: 4 }} />
                Reset to $10,000
              </button>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 12 }}>
              <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>LIVE NON-CUSTODIAL</div>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800, color: user.liveBalance > 0 ? '#4ade80' : 'var(--foreground)', marginTop: 4 }}>
                ${user.liveBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </div>
              <button 
                onClick={() => setFundModalOpen(true)}
                className="button button-outline button-sm" 
                style={{ fontSize: 10, padding: '2px 8px', marginTop: 4 }}
                title="Open Fund Wallet Modal"
              >
                + Fund Wallet
              </button>
            </div>
          </div>

          <div style={{ fontSize: 11, color: 'var(--muted-foreground)', lineHeight: 1.5 }}>
            Switching to Live Mode automatically clears dummy simulation figures and routes orders to on-chain non-custodial smart contracts.
          </div>
        </div>

        {/* Card 2: Membership Tier Privileges */}
        <div className="panel" style={{ padding: 24 }}>
          <div className="eyebrow mono" style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
            <Crown size={14} style={{ color: 'var(--primary)' }} /> MEMBERSHIP SPECIFICATIONS
          </div>
          <h3 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 16px' }}>Current Plan: {planConfig.name}</h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'rgba(255,255,255,0.02)', borderRadius: 6, fontSize: 13 }}>
              <span style={{ color: 'var(--muted-foreground)' }}>Custom Agents Quota:</span>
              <strong>{planConfig.canCreateAgents ? `Up to ${planConfig.maxCustomAgents} agents` : '0 (1 platform agent)'}</strong>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'rgba(255,255,255,0.02)', borderRadius: 6, fontSize: 13 }}>
              <span style={{ color: 'var(--muted-foreground)' }}>Daily Trades Allowance:</span>
              <strong>{planConfig.dailyTradesLimit === 'UNLIMITED' ? 'Unlimited trades' : `${planConfig.dailyTradesLimit} trades/day`}</strong>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'rgba(255,255,255,0.02)', borderRadius: 6, fontSize: 13 }}>
              <span style={{ color: 'var(--muted-foreground)' }}>Monetization Share:</span>
              <strong>{planConfig.creatorFeeSharePercent > 0 ? `${planConfig.creatorFeeSharePercent}% on monetized agents` : 'Locked (Premium only)'}</strong>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: 'rgba(255,255,255,0.02)', borderRadius: 6, fontSize: 13 }}>
              <span style={{ color: 'var(--muted-foreground)' }}>Ad-Free Experience:</span>
              <strong>{planConfig.hasAds ? 'Ad-supported' : 'Yes (Zero ads)'}</strong>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            {user.plan === 'FREE' ? (
              <Link to="/checkout?plan=PREMIUM" className="button button-solid" style={{ width: '100%', justifyContent: 'center' }}>
                <Sparkles size={14} /> Upgrade to Premium ({formatMoney(4000)}/mo) <ArrowRight size={14} />
              </Link>
            ) : (
              <Link to="/checkout?plan=PREMIUM_PLUS" className="button button-outline" style={{ width: '100%', justifyContent: 'center' }}>
                <Crown size={14} /> Change to Premium Plus ({formatMoney(10000)}/mo)
              </Link>
            )}
          </div>
        </div>

        {/* Card 3: Non-Custodial Wallet & Fee Architecture */}
        <div className="panel" style={{ padding: 24 }}>
          <div className="eyebrow mono" style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
            <Wallet size={14} style={{ color: '#4ade80' }} /> NON-CUSTODIAL WALLET
          </div>
          <h3 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 16px' }}>Connected Web3 Settlement</h3>

          <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 14, marginBottom: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <span className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>ACTIVE SETTLEMENT ADDRESS</span>
              <button onClick={handleCopyWallet} className="button button-ghost button-sm" style={{ padding: '2px 6px', height: 20 }}>
                {copiedWallet ? <Check size={11} style={{ color: '#4ade80' }} /> : <Copy size={11} />}
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
              <div id="user-wallet-address" className="mono" style={{ fontSize: 12, color: (user as any).walletAddress ? '#4ade80' : 'var(--muted-foreground)', wordBreak: 'break-all', minWidth: 0, flex: '1 1 200px' }}>
                {walletDisplay}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', flexShrink: 0 }}>
                <button
                  id="btn-toggle-connect-wallet"
                  onClick={() => setShowConnectForm(!showConnectForm)}
                  className="button button-outline button-sm"
                  style={{ fontSize: 10, padding: '2px 8px', height: 22 }}
                >
                  {showConnectForm ? 'Cancel' : (user as any).walletAddress ? 'Change Wallet' : 'Connect Wallet'}
                </button>
                {!(user as any).walletAddress && (
                  <button 
                    onClick={() => setFundModalOpen(true)}
                    className="button button-outline button-sm" 
                    style={{ fontSize: 10, padding: '2px 8px', height: 22 }}
                  >
                    + Link / Deposit
                  </button>
                )}
              </div>
            </div>

            {showConnectForm && (
              <form onSubmit={handleConnectWalletSubmit} style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    id="input-wallet-address"
                    type="text"
                    className="field-input mono"
                    placeholder="0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed"
                    value={walletInput}
                    onChange={e => setWalletInput(e.target.value)}
                    style={{ fontSize: 11, padding: '4px 8px', height: 28 }}
                    required
                  />
                  <button
                    id="btn-submit-wallet"
                    type="submit"
                    className="button button-solid button-sm"
                    disabled={connectingWallet}
                    style={{ padding: '4px 10px', height: 28, fontSize: 11 }}
                  >
                    {connectingWallet ? 'Connecting…' : 'Save'}
                  </button>
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                  Note: Destination wallet address must be an EIP-55 checksummed Polygon (MATIC) network address.
                </div>
                {walletError && (
                  <div id="wallet-error" style={{ color: '#f87171', fontSize: 11 }}>
                    {walletError}
                  </div>
                )}
              </form>
            )}
          </div>

          <div style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 12 }}>
            <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)', marginBottom: 6 }}>FEE SPECIFICATIONS</div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
              <span>Transaction execution fee:</span>
              <strong className="mono">0.5% flat</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
              <span>Tiered withdrawal fee:</span>
              <span className="mono">5% ≤$100 · 3% ≤$1k · 2% &gt;$1k</span>
            </div>
          </div>
        </div>

        {/* Card 4: Security & Deterministic Controls */}
        <div className="panel" style={{ padding: 24 }}>
          <div className="eyebrow mono" style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
            <ShieldCheck size={14} style={{ color: 'var(--primary)' }} /> PROTOCOL SECURITY
          </div>
          <h3 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 16px' }}>Deterministic Risk Engine</h3>

          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.8, color: 'var(--muted-foreground)', marginBottom: 18 }}>
            <li><strong>Non-Custodial Architecture:</strong> KoreAI never holds your private keys. Funds execute via client-signed smart contract orders.</li>
            <li><strong>Bounded Execution:</strong> LLM reasoning signals are intercepted and bounded by deterministic risk rules before execution.</li>
            <li><strong>Audit Logging:</strong> All probability edge scans and trade proposals are permanently written to your activity audit feed.</li>
          </ul>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)' }}>
            <Lock size={12} style={{ color: 'var(--primary)' }} /> DETERMINISTIC SAFETY LAYER: ACTIVE
          </div>
        </div>

      </div>

    </div>
  );
}

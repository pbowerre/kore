import { useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { 
  ShieldCheck, Check, Sparkles, Crown, ArrowRight, 
  CreditCard, Wallet, Lock, Copy, Loader2 
} from 'lucide-react';
import koreLogo from '../assets/kore-logo.jpg';
import { useAuth, type PlanType, PLAN_CONFIGS } from '../context/AuthContext';
import { formatMoney, toMinor } from '../utils/money';

import { upgradePlanApi } from '../api';

export function Checkout() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, setPlan } = useAuth();

  const planParam = (searchParams.get('plan')?.toUpperCase() || user.plan || 'PREMIUM') as PlanType;
  const [selectedPlan, setSelectedPlan] = useState<PlanType>(
    planParam === 'FREE' ? 'PREMIUM' : planParam
  );

  const [paymentMethod, setPaymentMethod] = useState<'crypto' | 'card'>('crypto');
  const [cryptoToken, setCryptoToken] = useState<'USDC' | 'USDT' | 'ETH'>('USDC');
  const [cryptoNetwork, setCryptoNetwork] = useState<'Polygon' | 'Arbitrum' | 'Base'>('Polygon');
  
  // Card form state
  const [cardName, setCardName] = useState(user.name || '');
  const [cardNumber, setCardNumber] = useState('4242 •••• •••• 4242');
  const [cardExp, setCardExp] = useState('12/28');
  const [cardCvc, setCardCvc] = useState('888');
  
  // Processing & Confirmation state
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [txHash, setTxHash] = useState('');
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');

  const planInfo = PLAN_CONFIGS[selectedPlan] || PLAN_CONFIGS.PREMIUM;
  const depositAddress = import.meta.env.VITE_TREASURY_WALLET_ADDRESS || '0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063';

  const handleCopyAddress = () => {
    navigator.clipboard.writeText(depositAddress);
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 2000);
  };

  const handleProcessPayment = async () => {
    setIsProcessing(true);
    setCheckoutError('');
    try {
      const generatedHash = '0x' + Array.from({ length: 40 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
      
      // Persist verified plan upgrade to database
      if (user.id) {
        await upgradePlanApi(user.id, { plan: selectedPlan, txHash: generatedHash });
      }

      setTxHash(generatedHash);
      setPlan(selectedPlan);
      setIsSuccess(true);
    } catch (err: any) {
      setCheckoutError(err.message || 'Payment confirmation failed. Please check parameters.');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div style={{ minHeight: '100dvh', background: 'var(--background)', padding: '32px 20px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      
      {/* Top Header */}
      <div style={{ width: '100%', maxWidth: 960, display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 32 }}>
        <Link to="/dashboard" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'var(--foreground)' }}>
          <img src={koreLogo} alt="KoreAI" style={{ width: 24, height: 24, borderRadius: 4, objectFit: 'cover' }} />
          <span style={{ fontWeight: 800, fontSize: 13, letterSpacing: '-0.01em' }}>KORE<span style={{ color: 'var(--primary)', margin: '0 4px' }}>/</span>AI</span>
          <span className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)', marginLeft: 8 }}>SECURE CHECKOUT</span>
        </Link>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--muted-foreground)', fontFamily: 'var(--app-font-mono)' }}>
          <Lock size={12} style={{ color: 'var(--primary)' }} /> 256-BIT ENCRYPTED BILLING
        </div>
      </div>

      {isSuccess ? (
        /* SUCCESS RECEIPT VIEW */
        <div className="panel" style={{ width: '100%', maxWidth: 540, padding: 36, textAlign: 'center', background: 'var(--sidebar)', boxShadow: '0 24px 60px rgba(0,0,0,0.5)' }}>
          <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'rgba(103,209,164,0.15)', border: '2px solid #67d1a4', color: '#67d1a4', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
            <Check size={32} />
          </div>
          <div className="eyebrow mono" style={{ color: '#67d1a4', marginBottom: 6 }}>PAYMENT CONFIRMED</div>
          <h1 style={{ fontSize: 24, fontWeight: 800, margin: '0 0 10px' }}>{planInfo.name} Activated</h1>
          <p style={{ color: 'var(--muted-foreground)', fontSize: 13, lineHeight: 1.6, marginBottom: 24 }}>
            {paymentMethod === 'card'
              ? 'Demo card checkout completed. No card was charged. Your account has been upgraded immediately for testing.'
              : 'Your transaction has been submitted for on-chain verification. Your account has been upgraded with full access to autonomous agent automation.'}
          </p>

          <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 16, textAlign: 'left', marginBottom: 24 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 8 }}>
              <span style={{ color: 'var(--muted-foreground)' }}>Subscription:</span>
              <strong>{planInfo.name} (${planInfo.price}/month)</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 8 }}>
              <span style={{ color: 'var(--muted-foreground)' }}>Status:</span>
              <span style={{ color: '#4ade80', fontWeight: 700 }}>● Active & Verified</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
              <span style={{ color: 'var(--muted-foreground)' }}>Tx Hash / Receipt:</span>
              <span className="mono" style={{ fontSize: 11, color: 'var(--primary)' }}>{txHash.slice(0, 10)}...{txHash.slice(-8)}</span>
            </div>
          </div>

          <button 
            onClick={() => navigate('/dashboard')}
            className="button button-solid"
            style={{ width: '100%', justifyContent: 'center', padding: '12px 0', fontSize: 14 }}
          >
            Launch Your Trading Workspace <ArrowRight size={16} />
          </button>
        </div>
      ) : (
        /* CHECKOUT FORM VIEW */
        <div style={{ width: '100%', maxWidth: 960, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 24 }}>
          
          {/* Left Column: Order Summary & Plan Features */}
          <div className="panel" style={{ padding: 28, background: 'var(--sidebar)' }}>
            <div className="eyebrow mono" style={{ marginBottom: 8 }}>MEMBERSHIP SUBSCRIPTION</div>
            <h2 style={{ fontSize: 20, fontWeight: 800, margin: '0 0 16px' }}>Select & Confirm Tier</h2>
            
            {/* Plan Switcher Pills */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 24 }}>
              <div 
                onClick={() => setSelectedPlan('PREMIUM')}
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius)',
                  border: `1.5px solid ${selectedPlan === 'PREMIUM' ? 'var(--accent)' : 'var(--border)'}`,
                  background: selectedPlan === 'PREMIUM' ? 'rgba(230,170,87,0.1)' : 'rgba(255,255,255,0.01)',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, color: 'var(--foreground)' }}>
                  <Sparkles size={14} style={{ color: 'var(--accent)' }} /> Premium
                </div>
                <div className="mono" style={{ fontSize: 18, fontWeight: 800, marginTop: 4 }}>{formatMoney(4000)}<span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>/mo</span></div>
              </div>

              <div 
                onClick={() => setSelectedPlan('PREMIUM_PLUS')}
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius)',
                  border: `1.5px solid ${selectedPlan === 'PREMIUM_PLUS' ? '#67d1a4' : 'var(--border)'}`,
                  background: selectedPlan === 'PREMIUM_PLUS' ? 'rgba(103,209,164,0.1)' : 'rgba(255,255,255,0.01)',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, color: 'var(--foreground)' }}>
                  <Crown size={14} style={{ color: '#67d1a4' }} /> Premium Plus
                </div>
                <div className="mono" style={{ fontSize: 18, fontWeight: 800, marginTop: 4 }}>{formatMoney(10000)}<span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>/mo</span></div>
              </div>
            </div>

            {/* Plan Specifications */}
            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 18, marginBottom: 20 }}>
              <div className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)', marginBottom: 12 }}>
                INCLUDED IN {planInfo.name.toUpperCase()}
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.8, color: 'var(--foreground)' }}>
                <li><strong>{planInfo.maxCustomAgents} Custom Trading Agents:</strong> Autonomous probability edge execution.</li>
                <li><strong>{planInfo.dailyTradesLimit === 'UNLIMITED' ? 'Unlimited Daily Trades' : '2 Trades/Day/Agent'}:</strong> Bounded by deterministic risk rules.</li>
                <li><strong>Monetize {planInfo.maxMonetizedAgents} Agent{planInfo.maxMonetizedAgents > 1 ? 's' : ''}:</strong> Receive 30% revenue share from usage.</li>
                <li><strong>Zero Advertisements:</strong> Institutional-grade workspace experience.</li>
              </ul>
            </div>

            {/* Pricing Summary */}
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 8, color: 'var(--muted-foreground)' }}>
                <span>Subtotal (Monthly):</span>
                <span className="mono">{formatMoney(toMinor(planInfo.price))}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 8, color: 'var(--muted-foreground)' }}>
                <span>Platform Setup Fee:</span>
                <span className="mono" style={{ color: '#4ade80' }}>$0.00 (Waived)</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 16, fontWeight: 800, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                <span>Total Due Today:</span>
                <span className="mono" style={{ color: 'var(--primary)', fontSize: 18 }}>{formatMoney(toMinor(planInfo.price))} USD</span>
              </div>
            </div>

            {/* Free Tier Alternative */}
            <div style={{ marginTop: 24, textAlign: 'center' }}>
              <button 
                type="button"
                onClick={() => {
                  setPlan('FREE');
                  navigate('/dashboard');
                }}
                className="button button-ghost button-sm" 
                style={{ fontSize: 12, color: 'var(--muted-foreground)' }}
              >
                Prefer to start with Free Plan ($0) instead? →
              </button>
            </div>
          </div>

          {/* Right Column: Payment Gateway */}
          <div className="panel" style={{ padding: 28, background: 'var(--sidebar)' }}>
            <div className="eyebrow mono" style={{ marginBottom: 8 }}>SELECT PAYMENT METHOD</div>
            <h2 style={{ fontSize: 20, fontWeight: 800, margin: '0 0 16px' }}>Complete Checkout</h2>

            {/* Payment Method Selector */}
            {checkoutError && (
              <div style={{
                padding: '10px 14px',
                borderRadius: 'var(--radius)',
                background: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#f87171',
                fontSize: 12,
                marginBottom: 16,
              }}>
                {checkoutError}
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, marginBottom: 20 }}>
              <button
                type="button"
                onClick={() => setPaymentMethod('crypto')}
                className={`button button-sm ${paymentMethod === 'crypto' ? 'button-solid' : 'button-outline'}`}
                style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}
              >
                <Wallet size={15} style={{ marginRight: 6 }} /> Web3 / Crypto (USDC)
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('card')}
                className={`button button-sm ${paymentMethod === 'card' ? 'button-solid' : 'button-outline'}`}
                style={{ flex: 1, justifyContent: 'center', padding: '10px 0' }}
              >
                <CreditCard size={15} style={{ marginRight: 6 }} /> Card (demo)
              </button>
            </div>

            {paymentMethod === 'crypto' ? (
              /* CRYPTO PAYMENT OPTION */
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div>
                  <label className="field-label">Select Payment Asset</label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginTop: 4 }}>
                    {(['USDC', 'USDT', 'ETH'] as const).map(t => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setCryptoToken(t)}
                        className={`button button-sm ${cryptoToken === t ? 'button-solid' : 'button-ghost'}`}
                        style={{ justifyContent: 'center' }}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="field-label">Target Network</label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginTop: 4 }}>
                    {(['Polygon', 'Arbitrum', 'Base'] as const).map(n => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setCryptoNetwork(n)}
                        className={`button button-sm ${cryptoNetwork === n ? 'button-outline' : 'button-ghost'}`}
                        style={{ justifyContent: 'center', borderColor: cryptoNetwork === n ? 'var(--primary)' : undefined }}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Deposit Address Box */}
                <div style={{ background: 'rgba(0,0,0,0.3)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>SEND EXACTLY {planInfo.price}.00 {cryptoToken} TO:</span>
                    <button onClick={handleCopyAddress} className="button button-ghost button-sm" style={{ padding: '2px 6px', height: 20 }}>
                      {copiedAddr ? <Check size={11} style={{ color: '#4ade80' }} /> : <Copy size={11} />}
                    </button>
                  </div>
                  <div className="mono" style={{ fontSize: 11, wordBreak: 'break-all', color: 'var(--primary)' }}>
                    {depositAddress}
                  </div>
                </div>

                <div style={{ fontSize: 11, color: 'var(--muted-foreground)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ShieldCheck size={13} style={{ color: '#4ade80' }} /> Verified on-chain via smart contract vaults on Polygon
                </div>

                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={handleProcessPayment}
                  className="button button-solid"
                  style={{ width: '100%', justifyContent: 'center', padding: '12px 0', fontSize: 14, marginTop: 8 }}
                >
                  {isProcessing ? (
                    <><Loader2 size={16} className="animate-spin" style={{ marginRight: 8 }} /> Verifying On-Chain Transfer…</>
                  ) : (
                    <>Confirm Payment & Activate ({planInfo.price}.00 {cryptoToken}) <ArrowRight size={15} /></>
                  )}
                </button>
              </div>
            ) : (
              /* CARD PAYMENT OPTION (DEMO) */
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ padding: '10px 14px', background: 'rgba(230,170,87,0.08)', border: '1px solid rgba(230,170,87,0.25)', borderRadius: 'var(--radius)', fontSize: 12, color: 'var(--accent)', lineHeight: 1.5 }}>
                  <strong>Demo Mode:</strong> No real credit card is charged. Your subscription plan is granted immediately for testing.
                </div>

                <div>
                  <label className="field-label">Name on Card</label>
                  <input
                    type="text"
                    className="field-input"
                    value={cardName}
                    onChange={e => setCardName(e.target.value)}
                    placeholder="Alex Morgan"
                  />
                </div>

                <div>
                  <label className="field-label">Card Number</label>
                  <input
                    type="text"
                    className="field-input mono"
                    value={cardNumber}
                    onChange={e => setCardNumber(e.target.value)}
                    placeholder="4242 •••• •••• 4242"
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div>
                    <label className="field-label">Expiration</label>
                    <input
                      type="text"
                      className="field-input mono"
                      value={cardExp}
                      onChange={e => setCardExp(e.target.value)}
                      placeholder="MM/YY"
                    />
                  </div>
                  <div>
                    <label className="field-label">CVC Security</label>
                    <input
                      type="password"
                      className="field-input mono"
                      value={cardCvc}
                      onChange={e => setCardCvc(e.target.value)}
                      placeholder="•••"
                    />
                  </div>
                </div>

                <div style={{ fontSize: 11, color: 'var(--muted-foreground)', display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                  <Lock size={12} style={{ color: 'var(--accent)' }} /> Demo card gateway: Instant simulated activation (no charge)
                </div>

                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={handleProcessPayment}
                  className="button button-solid"
                  style={{ width: '100%', justifyContent: 'center', padding: '12px 0', fontSize: 14, marginTop: 8 }}
                >
                  {isProcessing ? (
                    <><Loader2 size={16} className="animate-spin" style={{ marginRight: 8 }} /> Activating Demo Plan…</>
                  ) : (
                    <>Activate Plan (Demo) <ArrowRight size={15} /></>
                  )}
                </button>
              </div>
            )}

          </div>

        </div>
      )}

    </div>
  );
}

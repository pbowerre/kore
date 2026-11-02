import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ShieldCheck, Sparkles, Zap, Crown, Loader2, Lock, User, Mail, CheckCircle2 } from 'lucide-react';
import koreLogo from '../assets/kore-logo.jpg';
import { useAuth, type PlanType, PLAN_CONFIGS } from '../context/AuthContext';
import { formatMoney } from '../utils/money';

export function Auth({ type }: { type: 'signin' | 'signup' }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { signupApi, loginApi } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [selectedPlan, setSelectedPlan] = useState<PlanType>('FREE');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Allow query param ?plan=FREE or ?plan=PREMIUM to preselect plan
  useEffect(() => {
    const planParam = searchParams.get('plan')?.toUpperCase();
    if (planParam === 'FREE' || planParam === 'PREMIUM' || planParam === 'PREMIUM_PLUS') {
      setSelectedPlan(planParam as PlanType);
    }
  }, [searchParams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();

    if (!cleanEmail) {
      setError('Please provide an email address.');
      return;
    }
    if (!password.trim()) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    try {
      if (type === 'signup') {
        if (!cleanName) {
          setError('Please enter your full name.');
          setLoading(false);
          return;
        }

        // Real registration into Prisma MongoDB User Schema
        const result = await signupApi({
          name: cleanName,
          email: cleanEmail,
          password: password.trim(),
          plan: selectedPlan,
        });

        if (!result.success) {
          setError(result.error || 'Failed to create account.');
          setLoading(false);
          return;
        }

        // If user chose Free Plan, go straight to dashboard.
        // If user chose paid plan (Premium or Plus), redirect to checkout for payment!
        if (selectedPlan === 'FREE') {
          navigate('/dashboard');
        } else {
          navigate(`/checkout?plan=${selectedPlan}`);
        }
      } else {
        // Sign In via backend
        const result = await loginApi({
          email: cleanEmail,
          password: password.trim(),
        });

        if (!result.success) {
          setError(result.error || 'Failed to authenticate.');
          setLoading(false);
          return;
        }

        navigate('/dashboard');
      }
    } catch (err: any) {
      setError(err.message || 'Could not complete authentication. Please verify credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="landing noise" style={{ minHeight: '100dvh', background: 'var(--background)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 20px' }}>
      
      <div style={{ position: 'absolute', top: 28, left: 28 }}>
        <Link to="/" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'var(--foreground)' }}>
          <img src={koreLogo} alt="KoreAI" style={{ width: 24, height: 24, borderRadius: 4, objectFit: 'cover' }} />
          <span style={{ fontWeight: 800, fontSize: 13, letterSpacing: '-0.01em' }}>KORE<span style={{ color: 'var(--primary)', margin: '0 4px' }}>/</span>AI</span>
        </Link>
      </div>

      <div className="panel" style={{ width: '100%', maxWidth: type === 'signup' ? 560 : 440, padding: '36px 32px', background: 'var(--sidebar)', marginTop: 20, boxShadow: '0 20px 40px rgba(0,0,0,0.4)', border: '1px solid var(--border)' }}>
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <div className="eyebrow mono" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, marginBottom: 8 }}>
            <span className="live-dot" /> {type === 'signin' ? 'WORKSPACE AUTHENTICATION' : 'OPERATOR REGISTRATION'}
          </div>
          <h1 style={{ fontSize: 24, fontWeight: 800, margin: '0 0 8px', letterSpacing: '-0.02em' }}>
            {type === 'signin' ? 'Sign in to your trading desk' : 'Create your trading account'}
          </h1>
          <p style={{ color: 'var(--muted-foreground)', fontSize: 13, margin: 0 }}>
            {type === 'signin'
              ? 'Enter your credentials to access your autonomous agents and test sandbox.'
              : 'Sign up to receive $10,000 simulated test capital and test autonomous strategies.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {type === 'signup' && (
            <div>
              <label className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <User size={13} style={{ color: 'var(--primary)' }} /> Full Name
              </label>
              <input
                type="text"
                required
                className="field-input"
                placeholder="Alex Morgan"
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </div>
          )}

          <div>
            <label className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Mail size={13} style={{ color: 'var(--primary)' }} /> Email Address
            </label>
            <input
              type="email"
              required
              className="field-input"
              placeholder="operator@kore.markets"
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
          </div>

          <div>
            <label className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Lock size={13} style={{ color: 'var(--primary)' }} /> Password
            </label>
            <input
              type="password"
              required
              className="field-input"
              placeholder="••••••••••••"
              value={password}
              onChange={e => setPassword(e.target.value)}
            />
          </div>

          {/* Plan selection on Signup (Does NOT navigate - only configures the registration) */}
          {type === 'signup' && (
            <div>
              <label className="field-label" style={{ marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Choose Membership Tier</span>
                <span className="mono" style={{ fontSize: 10, color: 'var(--primary)' }}>INITIALIZES IN TEST MODE</span>
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {([
                  {
                    key: 'FREE' as PlanType,
                    icon: Zap,
                    title: 'Free Plan',
                    price: '$0/mo',
                    features: '1 platform agent · 2 trades/day max · Ad-supported · $10k test sandbox',
                  },
                  {
                    key: 'PREMIUM' as PlanType,
                    icon: Sparkles,
                    title: 'Premium Plan',
                    price: `${formatMoney(4000)}/mo`,
                    features: 'Up to 3 custom agents · 1 monetized agent (30% fee share) · Custom strategies',
                    highlight: true,
                  },
                  {
                    key: 'PREMIUM_PLUS' as PlanType,
                    icon: Crown,
                    title: 'Premium Plus Plan',
                    price: `${formatMoney(10000)}/mo`,
                    features: 'Up to 5 custom agents · 2 trades/day/agent · 3 monetized agents for Free users',
                  },
                ]).map(p => {
                  const isSelected = selectedPlan === p.key;
                  const Icon = p.icon;
                  return (
                    <div
                      key={p.key}
                      onClick={() => setSelectedPlan(p.key)}
                      style={{
                        padding: '12px 14px',
                        border: `1.5px solid ${isSelected ? 'var(--primary)' : 'rgba(255,255,255,0.08)'}`,
                        borderRadius: 'var(--radius)',
                        background: isSelected ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.015)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <div style={{ color: isSelected ? 'var(--primary)' : 'var(--muted-foreground)' }}>
                          <Icon size={18} />
                        </div>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}>
                            {p.title}
                            {p.highlight && <span className="badge badge-amber" style={{ fontSize: 9 }}>POPULAR</span>}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 2 }}>{p.features}</div>
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div className="mono" style={{ fontWeight: 800, fontSize: 14 }}>{p.price}</div>
                        {isSelected ? (
                          <div style={{ fontSize: 11, color: 'var(--primary)', marginTop: 2, display: 'flex', alignItems: 'center', gap: 3, justifyContent: 'flex-end' }}>
                            <CheckCircle2 size={11} /> Selected
                          </div>
                        ) : (
                          <div style={{ fontSize: 10, color: 'var(--muted-foreground)', marginTop: 2 }}>Click to select</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {error && (
            <div style={{ padding: '10px 14px', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: 'var(--radius)', fontSize: 13, color: '#f87171' }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="button button-solid"
            style={{ width: '100%', justifyContent: 'center', marginTop: 8, padding: '12px 16px', fontSize: 14 }}
          >
            {loading ? (
              <><Loader2 size={16} className="animate-spin" style={{ marginRight: 8 }} /> Verifying…</>
            ) : (
              <>{type === 'signin' ? 'Sign In to Workspace' : `Complete Signup (${PLAN_CONFIGS[selectedPlan].name})`} <ArrowRight size={16} /></>
            )}
          </button>
        </form>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 24, fontSize: 11, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)' }}>
          <ShieldCheck size={14} /> DUAL-MODE SIMULATION & LIVE ARBITRAGE
        </div>

        <div style={{ marginTop: 20, paddingTop: 20, borderTop: '1px solid var(--border)', textAlign: 'center', fontSize: 13, color: 'var(--muted-foreground)' }}>
          {type === 'signin' ? (
            <>Don't have an account yet? <Link to="/sign-up" style={{ color: 'var(--primary)', textDecoration: 'none', fontWeight: 600 }}>Create account</Link></>
          ) : (
            <>Already have an account? <Link to="/sign-in" style={{ color: 'var(--primary)', textDecoration: 'none', fontWeight: 600 }}>Sign in</Link></>
          )}
        </div>
      </div>
    </div>
  );
}

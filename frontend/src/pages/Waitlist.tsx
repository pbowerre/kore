import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Command, CheckCircle, ShieldCheck, Users, Activity } from 'lucide-react';
import koreLogo from '../assets/kore-logo.jpg';
import { API_URL } from '../api';

function getInitialWaitlistTarget(): number {
  try {
    const saved = localStorage.getItem('kore_waitlist_count');
    if (saved) {
      const parsed = parseInt(saved, 10);
      if (!isNaN(parsed) && parsed > 0) return parsed;
    }
  } catch {}
  return 500;
}

function useFastCountUp(target: number, duration: number = 850, startFrom: number = 1) {
  const [displayVal, setDisplayVal] = useState<number>(startFrom);
  const currentValRef = useRef<number>(startFrom);
  const targetRef = useRef<number>(target);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    targetRef.current = target;
    const fromVal = currentValRef.current;
    const toVal = target;

    if (fromVal === toVal) return;

    if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      currentValRef.current = toVal;
      setDisplayVal(toVal);
      return;
    }

    const distance = Math.abs(toVal - fromVal);
    const adjustedDuration = fromVal === startFrom
      ? duration
      : Math.min(duration, Math.max(200, (distance / Math.max(toVal, 1)) * duration * 2));

    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / adjustedDuration, 1);

      // Quartic ease-out: rapid initial surge, silky landing on final number
      const ease = 1 - Math.pow(1 - progress, 4);
      const next = Math.round(fromVal + (toVal - fromVal) * ease);

      currentValRef.current = next;
      setDisplayVal(next);

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        currentValRef.current = toVal;
        setDisplayVal(toVal);
      }
    };

    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [target, duration, startFrom]);

  return displayVal;
}

export function Waitlist() {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ position: number; totalCount: number; referralCode: string; email: string } | null>(null);
  const [targetCount, setTargetCount] = useState<number>(getInitialWaitlistTarget);

  // Fast animated counter rolling up from 1 to the live number
  const liveCount = useFastCountUp(targetCount, 850, 1);

  // Fetch live count on mount and sync
  useEffect(() => {
    let isMounted = true;
    fetch(`${API_URL}/waitlist/count`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        if (isMounted && typeof d.count === 'number') {
          setTargetCount(d.count);
          try {
            localStorage.setItem('kore_waitlist_count', String(d.count));
          } catch {}
        }
      })
      .catch(() => {}); // silent fallback
    return () => { isMounted = false; };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !name.trim()) return;
    setLoading(true);
    setError('');

    try {
      const res = await fetch(`${API_URL}/waitlist`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name: name.trim(), email: email.trim().toLowerCase() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Something went wrong.');
      setResult(data);
      if (typeof data.totalCount === 'number') {
        setTargetCount(data.totalCount);
        try {
          localStorage.setItem('kore_waitlist_count', String(data.totalCount));
        } catch {}
      }
      setSubmitted(true);
    } catch (err: any) {
      setError(err.message || 'Could not join the waitlist. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ minHeight: '100dvh', background: 'var(--background)', display: 'flex', flexDirection: 'column' }}>

      {/* Nav */}
      <nav className="topbar" style={{ background: 'transparent', borderBottom: '1px solid rgba(255,255,255,0.05)', padding: '0 28px', position: 'sticky', top: 0, backdropFilter: 'blur(12px)', zIndex: 50 }}>
        <Link to="/" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'var(--foreground)' }}>
          <img src={koreLogo} alt="KoreAI" style={{ width: 24, height: 24, borderRadius: 4, objectFit: 'cover' }} />
          <span style={{ fontWeight: 800, fontSize: 13, letterSpacing: '-0.01em' }}>KORE<span style={{ color: 'var(--primary)', margin: '0 4px' }}>/</span>AI</span>
        </Link>
        <div className="topbar-right">
          <Link to="/about" className="button button-ghost button-sm">About</Link>
        </div>
      </nav>

      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 24px' }}>
        <div style={{ width: '100%', maxWidth: 520 }}>

          {!submitted ? (
            <>
              {/* Header */}
              <div style={{ textAlign: 'center', marginBottom: 40 }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '6px 14px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 20, fontSize: 11, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)', marginBottom: 24 }}>
                  <span className="live-dot" /> EARLY ACCESS ONLY
                </div>
                <h1 style={{ fontSize: 'clamp(28px, 5vw, 42px)', fontWeight: 800, lineHeight: 1.1, letterSpacing: '-0.03em', margin: '0 0 16px' }}>
                  Join the KoreAI<br />
                  <em style={{ color: 'var(--primary)', fontStyle: 'normal' }}>waitlist.</em>
                </h1>
                <p style={{ fontSize: 14, color: 'var(--muted-foreground)', lineHeight: 1.7, margin: 0 }}>
                  KoreAI is currently in a closed private beta. Drop your email and we'll notify you the moment your spot opens up.
                </p>
              </div>

              {/* Form */}
              <div className="panel" style={{ padding: 28, marginBottom: 24 }}>
                <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <div>
                    <label className="field-label">Full Name</label>
                    <input type="text" required className="field-input" placeholder="Your name" value={name} onChange={e => setName(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">Email Address</label>
                    <input type="email" required className="field-input" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} />
                  </div>
                  {error && (
                    <div style={{ padding: '10px 14px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: 'var(--radius)', fontSize: 13, color: '#f87171' }}>
                      {error}
                    </div>
                  )}
                  <button type="submit" disabled={loading || !email.trim() || !name.trim()} className="button button-solid" style={{ width: '100%', justifyContent: 'center', padding: '11px 20px', fontSize: 14, marginTop: 4 }}>
                    {loading ? (
                      <><span style={{ width: 14, height: 14, border: '2px solid rgba(0,0,0,0.3)', borderTopColor: '#000', borderRadius: '50%', animation: 'spin 0.7s linear infinite', display: 'inline-block', marginRight: 8 }} />Reserving your spot…</>
                    ) : (
                      <>Reserve my spot <ArrowRight size={15} /></>
                    )}
                  </button>
                </form>
              </div>

              {/* Trust indicators — live count */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                {[
                  { icon: <Users size={14} />, label: liveCount.toLocaleString() + '+', sub: 'on waitlist' },
                  { icon: <ShieldCheck size={14} />, label: 'Private', sub: 'beta access' },
                  { icon: <Activity size={14} />, label: 'Zero', sub: 'spam, ever' },
                ].map((t, i) => (
                  <div key={i} style={{ textAlign: 'center', padding: '14px 10px', border: '1px solid var(--border)', borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.02)' }}>
                    <div style={{ color: 'var(--primary)', display: 'flex', justifyContent: 'center', marginBottom: 8 }}>{t.icon}</div>
                    <div style={{ fontWeight: 800, fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>{t.label}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted-foreground)', fontFamily: 'var(--app-font-mono)' }}>{t.sub}</div>
                  </div>
                ))}
              </div>
            </>
          ) : result ? (
            /* Success state */
            <div className="panel" style={{ padding: 40, textAlign: 'center' }}>
              <div style={{ width: 56, height: 56, borderRadius: 14, background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px', color: 'var(--primary)' }}>
                <CheckCircle size={26} />
              </div>
              <div className="eyebrow mono" style={{ display: 'flex', justifyContent: 'center', marginBottom: 16 }}>YOU'RE IN THE QUEUE</div>
              <h2 style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.03em', marginBottom: 12 }}>Spot reserved.</h2>
              <p style={{ fontSize: 14, color: 'var(--muted-foreground)', lineHeight: 1.7, marginBottom: 28 }}>
                We've added <strong style={{ color: 'var(--foreground)' }}>{result.email}</strong> to the waitlist. You'll receive a confirmation email shortly.
              </p>

              <div style={{ padding: '16px 20px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 'var(--radius)', marginBottom: 20 }}>
                <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)', marginBottom: 6 }}>YOUR WAITLIST POSITION</div>
                <div style={{ fontSize: 36, fontWeight: 800, letterSpacing: '-0.04em' }}>#{result.position}</div>
                <div style={{ fontSize: 12, color: 'var(--muted-foreground)', marginTop: 4 }}>of {result.totalCount.toLocaleString()}+ people waiting</div>
              </div>


              <Link to="/" className="button button-ghost" style={{ width: '100%', justifyContent: 'center' }}>← Back to home</Link>
            </div>
          ) : null}
        </div>
      </div>

      <footer style={{ borderTop: '1px solid rgba(255,255,255,0.05)', padding: '20px 28px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, fontSize: 11, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Command size={13} /> KOREAI / WAITLIST</div>
        <span>DECISIONS VISIBLE. EXPOSURE CONTROLLED.</span>
      </footer>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

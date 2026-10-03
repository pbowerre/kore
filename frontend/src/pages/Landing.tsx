// Landing page
import { Link } from 'react-router-dom';
import { Command, ArrowRight, ShieldCheck, BookOpen, Shield, FlaskConical, Cpu, Activity, Database, Crosshair } from 'lucide-react';
import koreLogo from '../assets/kore-logo.jpg';

export function Landing() {
  return (
    <div className="landing noise" style={{ minHeight: '100dvh', background: 'var(--background)' }}>
      {/* Navigation */}
      <nav className="topbar" style={{ background: 'transparent', borderBottom: '1px solid rgba(255,255,255,0.05)', padding: '0 28px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src={koreLogo} alt="KoreAI" style={{ width: 24, height: 24, borderRadius: 4, objectFit: 'cover' }} />
          <span style={{ fontWeight: 800, fontSize: 13, letterSpacing: '-0.01em' }}>KORE<span style={{ color: 'var(--primary)', margin: '0 4px' }}>/</span>AI</span>
        </div>
        <div className="topbar-right">
          <span className="badge badge-amber">PAPER ENVIRONMENT</span>
          <Link to="/about" className="button button-ghost button-sm" style={{ padding: '0 8px' }}>About</Link>
        </div>
      </nav>

      {/* Early Access Banner */}
      <div style={{ background: 'rgba(255,255,255,0.04)', borderBottom: '1px solid rgba(255,255,255,0.07)', padding: '10px 28px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, flexWrap: 'wrap', textAlign: 'center' }}>
        <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>🔒 KoreAI is in <strong style={{ color: 'var(--foreground)' }}>private beta</strong>. Access is by invite only.</span>
        <Link to="/waitlist" style={{ fontSize: 12, fontWeight: 700, color: 'var(--primary)', textDecoration: 'none', fontFamily: 'var(--app-font-mono)', display: 'flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}>
          Reserve your spot <ArrowRight size={12} />
        </Link>
      </div>

      {/* Hero Section */}
      <main style={{ padding: '80px 28px 60px', display: 'flex', flexDirection: 'column', gap: 80, maxWidth: 1000, margin: '0 auto' }}>
        
        <div style={{ textAlign: 'center', maxWidth: 640, margin: '0 auto' }}>
          <div className="eyebrow mono" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 16 }}>
            <span className="live-dot" /> INTELLIGENT TRADING SYSTEMS
          </div>
          <h1 style={{ fontSize: 'clamp(48px, 8vw, 72px)', fontWeight: 800, lineHeight: 1, letterSpacing: '-0.04em', margin: '0 0 24px' }}>
            Know exactly what<br />your agent <em style={{ color: 'var(--primary)', fontStyle: 'normal' }}>thinks.</em>
          </h1>
          <p style={{ fontSize: 16, color: 'var(--muted-foreground)', marginBottom: 32, lineHeight: 1.6 }}>
            KoreAI is an institutional-grade platform for building, simulating, and supervising autonomous AI trading strategies on prediction markets. Every signal is transparent. Every execution is bounded by deterministic risk controls.
          </p>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, marginBottom: 24, flexWrap: 'wrap' }}>
            <Link to="/waitlist" className="button button-solid" style={{ fontSize: 15, padding: '12px 28px' }}>
              Join the waitlist <ArrowRight size={16} />
            </Link>
            <Link to="/sign-in" className="button button-outline" style={{ fontSize: 15, padding: '12px 24px' }}>
              Sign In
            </Link>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, fontSize: 10, color: 'var(--muted-foreground)', fontFamily: 'var(--app-font-mono)', textTransform: 'uppercase', letterSpacing: '0.08em', flexWrap: 'wrap' }}>
            <ShieldCheck size={16} />
            <span>SIMULATED CAPITAL ONLY</span>
            <i style={{ width: 4, height: 4, borderRadius: '50%', background: 'var(--border)' }} />
            <span>NO LIVE EXECUTION YET</span>
          </div>
        </div>

        {/* Terminal Preview Panel */}
        <div className="panel" style={{ background: 'var(--sidebar)', borderColor: 'rgba(255,255,255,0.08)', position: 'relative', overflow: 'visible', margin: '0 auto', width: '100%', maxWidth: 700 }}>
          <div style={{ position: 'absolute', top: -1, left: -1, width: 6, height: 6, borderTop: '2px solid var(--primary)', borderLeft: '2px solid var(--primary)' }} />
          <div style={{ position: 'absolute', top: -1, right: -1, width: 6, height: 6, borderTop: '2px solid var(--primary)', borderRight: '2px solid var(--primary)' }} />
          
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 20px', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
            <span style={{ fontSize: 11, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="live-dot" /> KOREAI PIPELINE
            </span>
            <span className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>DEV-SAMPLE / 01</span>
          </div>

          <div style={{ padding: '16px 20px', borderBottom: '1px solid rgba(255,255,255,0.05)', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <span className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>LLM STRATEGY / DRAFT</span>
              <h3 style={{ fontSize: 18, fontWeight: 700, margin: 0 }}>Probability Edge Detection</h3>
            </div>
            <span className="badge badge-amber">SIMULATION PIPELINE</span>
          </div>

          <div style={{ padding: '16px 20px', display: 'grid', gap: 16 }}>
            {[
              { label: 'Market Sentiment Scan', value: 'NATURAL LANGUAGE INGEST', status: 'COMPLETE', tone: 'green' },
              { label: 'Probability Modeling', value: 'BAYESIAN INFERENCE', status: 'ACTIVE', tone: 'blue' },
              { label: 'Risk Constraint Check', value: 'DETERMINISTIC ENGINE', status: 'BOUNDED', tone: 'green' },
              { label: 'Execution Authority', value: 'USER REVIEW', status: 'AWAITING', tone: 'quiet' },
            ].map((r, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12, flexWrap: 'wrap', gap: 8 }}>
                <span style={{ color: 'var(--muted-foreground)', minWidth: 140 }}>{r.label}</span>
                <span className="mono" style={{ color: 'var(--foreground)', flex: 1 }}>{r.value}</span>
                <span className={`badge badge-${r.tone}`}>{r.status}</span>
              </div>
            ))}
          </div>

          <div style={{ padding: '12px 20px', borderTop: '1px solid rgba(255,255,255,0.05)', background: 'rgba(0,0,0,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 10, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ color: 'var(--primary)' }}>AUDIT TRAIL LOGGING ENABLED</span>
            <span>SYSTEM IN PAPER MODE</span>
          </div>
        </div>

        {/* Feature Highlights */}
        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 24 }}>
          <div style={{ gridColumn: '1 / -1', marginBottom: 16, textAlign: 'center' }}>
            <div className="eyebrow mono">PLATFORM ARCHITECTURE</div>
            <h2 style={{ fontSize: 24, fontWeight: 800 }}>The Anatomy of an Agent</h2>
            <p style={{ color: 'var(--muted-foreground)', fontSize: 14, maxWidth: 500, margin: '0 auto' }}>
              KoreAI separates strategy from execution. Your agent thinks creatively, but executes deterministically.
            </p>
          </div>

          {[
            { 
              icon: <Cpu size={24} />, 
              title: 'LLM Reasoning Engine', 
              text: 'Configure agents using plain English directives. The AI constantly parses news, sentiment, and order books to estimate true market probabilities against the current price.' 
            },
            { 
              icon: <Shield size={24} />, 
              title: 'Deterministic Risk layer', 
              text: 'AI models can hallucinate; our risk engine does not. Every proposed trade is intercepted and validated against strict, immutable limits on position size and drawdown before execution.' 
            },
            { 
              icon: <Activity size={24} />, 
              title: 'Transparent Event Stream', 
              text: 'KoreAI operates in a glass box. Every scanned market, every rejected trade, and every reasoning step is logged in a real-time, queryable audit trail.' 
            },
            { 
              icon: <Crosshair size={24} />, 
              title: 'Probability Edge Discovery', 
              text: 'Agents only execute when their computed probability exceeds the market consensus by your defined edge margin, ensuring disciplined value investing over noise trading.' 
            }
          ].map((f, i) => (
            <div key={i} className="panel" style={{ padding: 24, borderTop: '2px solid rgba(255,255,255,0.1)' }}>
              <div style={{ color: 'var(--primary)', marginBottom: 20 }}>{f.icon}</div>
              <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>{f.title}</h3>
              <p style={{ fontSize: 13, color: 'var(--muted-foreground)', margin: 0, lineHeight: 1.6 }}>{f.text}</p>
            </div>
          ))}
        </section>

        {/* Core Principles */}
        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 24 }}>
          <div style={{ gridColumn: '1 / -1', marginBottom: 16 }}>
            <div className="eyebrow mono">OPERATING PRINCIPLES</div>
            <h2 style={{ fontSize: 24, fontWeight: 800 }}>Control is a feature.</h2>
            <p style={{ color: 'var(--muted-foreground)', fontSize: 14 }}>Simulations are not forecasts. Autonomous does not mean unsupervised.</p>
          </div>

          {[
            { n: '01', title: 'Review the reasoning', text: 'Agents do not act in silence. Inspect their assumptions, market filters, and confidence levels before granting them capital.', icon: <BookOpen size={20} /> },
            { n: '02', title: 'Set the boundary first', text: 'Position limits, maximum daily loss, and drawdown rules are explicit controls encoded directly into the matching engine.', icon: <Database size={20} /> },
            { n: '03', title: 'Paper stays paper', text: 'Master your strategy in the paper-trading environment before risking real capital. Zero slippage, pure logic testing.', icon: <FlaskConical size={20} /> }
          ].map(p => (
            <div key={p.n} className="panel" style={{ padding: 24, position: 'relative', overflow: 'hidden' }}>
              <span className="mono" style={{ position: 'absolute', top: 20, right: 20, fontSize: 40, fontWeight: 700, color: 'rgba(255,255,255,0.03)', lineHeight: 1 }}>{p.n}</span>
              <div style={{ color: 'var(--primary)', marginBottom: 16 }}>{p.icon}</div>
              <h3 style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>{p.title}</h3>
              <p style={{ fontSize: 13, color: 'var(--muted-foreground)', margin: 0, lineHeight: 1.5 }}>{p.text}</p>
            </div>
          ))}
        </section>
      </main>

      <footer style={{ borderTop: '1px solid rgba(255,255,255,0.05)', padding: '24px 28px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16, fontSize: 11, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Command size={14} /> KOREAI / 01
        </div>
        <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
          <Link to="/waitlist" style={{ color: 'var(--primary)', textDecoration: 'none', fontWeight: 700 }}>Waitlist</Link>
          <Link to="/about" style={{ color: 'var(--muted-foreground)', textDecoration: 'none' }}>About</Link>
        </div>
        <span>DECISIONS VISIBLE. EXPOSURE CONTROLLED.</span>
      </footer>
    </div>
  );
}

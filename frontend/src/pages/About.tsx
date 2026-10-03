// About page
import { Link } from 'react-router-dom';
import {
  ArrowRight, ShieldCheck, Cpu, Activity,
  Command, Eye, Zap, Lock, TrendingUp, Users, GitBranch, Globe
} from 'lucide-react';
import koreLogo from '../assets/kore-logo.jpg';

export function About() {
  return (
    <div style={{ minHeight: '100dvh', background: 'var(--background)' }}>

      {/* Nav */}
      <nav className="topbar" style={{ background: 'transparent', borderBottom: '1px solid rgba(255,255,255,0.05)', padding: '0 28px', position: 'sticky', top: 0, zIndex: 50, backdropFilter: 'blur(12px)' }}>
        <Link to="/" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'var(--foreground)' }}>
          <img src={koreLogo} alt="KoreAI" style={{ width: 24, height: 24, borderRadius: 4, objectFit: 'cover' }} />
          <span style={{ fontWeight: 800, fontSize: 13, letterSpacing: '-0.01em' }}>KORE<span style={{ color: 'var(--primary)', margin: '0 4px' }}>/</span>AI</span>
        </Link>
        <div className="topbar-right">
          <Link to="/" className="button button-ghost button-sm">← Back</Link>
          <Link to="/sign-up" className="button button-solid button-sm">Get Started <ArrowRight size={13} /></Link>
        </div>
      </nav>

      <main style={{ maxWidth: 960, margin: '0 auto', padding: '0 24px 80px' }}>

        {/* Hero */}
        <section style={{ textAlign: 'center', padding: '80px 0 60px' }}>
          <div className="eyebrow mono" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 20 }}>
            <span className="live-dot" /> ABOUT THE PLATFORM
          </div>
          <h1 style={{ fontSize: 'clamp(36px, 6vw, 62px)', fontWeight: 800, lineHeight: 1.05, letterSpacing: '-0.04em', margin: '0 0 20px' }}>
            Autonomous intelligence.<br />
            <em style={{ color: 'var(--primary)', fontStyle: 'normal' }}>Human authority.</em>
          </h1>
          <p style={{ fontSize: 16, color: 'var(--muted-foreground)', lineHeight: 1.7, maxWidth: 580, margin: '0 auto 40px' }}>
            KoreAI is a next-generation platform that sits at the intersection of artificial intelligence and financial markets. We give sophisticated traders the tools to deploy autonomous agents — with full transparency, hard-coded risk controls, and zero ambiguity about who is in charge.
          </p>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, padding: '10px 18px', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 'var(--radius)', fontSize: 11, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)', flexWrap: 'wrap', justifyContent: 'center' }}>
            <ShieldCheck size={13} /> PAPER TRADING ENVIRONMENT
            <span style={{ width: 4, height: 4, borderRadius: '50%', background: 'var(--border)' }} />
            NO LIVE EXECUTION
            <span style={{ width: 4, height: 4, borderRadius: '50%', background: 'var(--border)' }} />
            DETERMINISTIC RISK ENGINE
          </div>
        </section>

        {/* Divider */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 60 }}>
          <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
          <span className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>ORIGIN</span>
          <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
        </div>

        {/* Mission */}
        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 32, marginBottom: 80 }}>
          <div>
            <div className="eyebrow mono" style={{ marginBottom: 12 }}>WHY WE BUILT THIS</div>
            <h2 style={{ fontSize: 26, fontWeight: 800, lineHeight: 1.2, marginBottom: 16 }}>The problem with most trading AI</h2>
            <p style={{ fontSize: 14, color: 'var(--muted-foreground)', lineHeight: 1.8, marginBottom: 16 }}>
              Existing AI trading tools operate as black boxes. They make decisions in silence, execute orders without explanation, and provide no auditable trail of their reasoning. When they fail — and they do fail — there is no way to understand why.
            </p>
            <p style={{ fontSize: 14, color: 'var(--muted-foreground)', lineHeight: 1.8 }}>
              KoreAI was built on a fundamentally different premise: <strong style={{ color: 'var(--foreground)' }}>transparency first.</strong> Every signal an agent considers, every market it scans, and every trade it proposes is recorded and inspectable in real time. You are never left wondering.
            </p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {[
              { icon: <Eye size={16} />, title: 'Full transparency', text: 'Every agent decision is logged with its full reasoning chain and market context.' },
              { icon: <Lock size={16} />, title: 'Immutable risk limits', text: 'Risk boundaries are enforced by a deterministic engine — not the AI model.' },
              { icon: <GitBranch size={16} />, title: 'Strategy versioning', text: 'Iterate on strategies without losing historical configurations or results.' },
              { icon: <Users size={16} />, title: 'User-first authority', text: 'The platform never executes without your explicit intent and direction.' },
            ].map((item, i) => (
              <div key={i} className="panel" style={{ padding: '16px 20px', display: 'flex', alignItems: 'flex-start', gap: 14 }}>
                <div style={{ color: 'var(--primary)', marginTop: 2, flexShrink: 0 }}>{item.icon}</div>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 4 }}>{item.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--muted-foreground)', lineHeight: 1.5 }}>{item.text}</div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Divider */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 60 }}>
          <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
          <span className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>ARCHITECTURE</span>
          <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
        </div>

        {/* How it works */}
        <section style={{ marginBottom: 80 }}>
          <div style={{ textAlign: 'center', marginBottom: 40 }}>
            <div className="eyebrow mono" style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>HOW THE SYSTEM WORKS</div>
            <h2 style={{ fontSize: 26, fontWeight: 800 }}>The four-layer pipeline</h2>
            <p style={{ fontSize: 14, color: 'var(--muted-foreground)', maxWidth: 480, margin: '8px auto 0', lineHeight: 1.7 }}>
              KoreAI processes market information through a structured pipeline designed to maximise signal quality while minimising unchecked execution risk.
            </p>
          </div>

          <div style={{ display: 'grid', gap: 0 }}>
            {[
              {
                n: '01', icon: <Globe size={20} />, title: 'Market Intelligence Layer',
                color: '#4a8fdd',
                text: 'KoreAI continuously monitors prediction markets — scanning for price movements, liquidity shifts, and volume anomalies. It ingests real-time order books and computes market-implied probabilities against which your agent\'s models are compared. The platform supports any market with a binary outcome structure.',
                specs: ['Real-time order book ingestion', 'Implied probability normalisation', 'Volume and liquidity scoring', 'Category-based market filtering']
              },
              {
                n: '02', icon: <Cpu size={20} />, title: 'LLM Reasoning Engine',
                color: '#ffffff',
                text: 'A large language model reads your strategy directive written in plain English and converts it into a machine-executable configuration. During live operation, it ingests news articles, social signals, and market commentary to generate a probability estimate for each outcome — entirely separate from the market price.',
                specs: ['Plain-English strategy parsing', 'Bayesian probability estimation', 'News and sentiment integration', 'Configurable edge thresholds']
              },
              {
                n: '03', icon: <ShieldCheck size={20} />, title: 'Deterministic Risk Engine',
                color: '#e6aa57',
                text: 'Before any proposal reaches execution, it passes through a hard-coded, non-AI risk layer. This engine enforces user-defined limits on position size, maximum daily loss, portfolio drawdown, and open exposure. No language model instruction can override these rules — they are compiled into the system, not prompted into it.',
                specs: ['Hard max position size enforcement', 'Daily loss circuit breaker', 'Drawdown kill switch', 'Max concurrent position limiter']
              },
              {
                n: '04', icon: <Activity size={20} />, title: 'Audit & Event Stream',
                color: '#6bcba4',
                text: 'Every step of the pipeline — from the market scan that triggered consideration, to the risk check that approved or rejected it — is persisted in a searchable, time-stamped event log. This creates an immutable audit trail giving operators full post-hoc visibility into agent behaviour at any time.',
                specs: ['Immutable event log', 'Structured reasoning traces', 'Real-time push stream', 'Full agent lifecycle tracking']
              },
            ].map((layer, i) => (
              <div key={i} className="panel" style={{ borderRadius: i === 0 ? 'var(--radius) var(--radius) 0 0' : i === 3 ? '0 0 var(--radius) var(--radius)' : 0, borderBottom: i < 3 ? 'none' : undefined, padding: '28px 28px', display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: 24, alignItems: 'start' }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                  <div style={{ width: 40, height: 40, borderRadius: 10, background: `${layer.color}18`, border: `1px solid ${layer.color}28`, display: 'flex', alignItems: 'center', justifyContent: 'center', color: layer.color }}>
                    {layer.icon}
                  </div>
                  {i < 3 && <div style={{ width: 1, height: 24, background: 'var(--border)' }} />}
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                    <span className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>LAYER {layer.n}</span>
                    <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>{layer.title}</h3>
                  </div>
                  <p style={{ fontSize: 13, color: 'var(--muted-foreground)', lineHeight: 1.7, margin: '0 0 14px' }}>{layer.text}</p>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 200 }}>
                  {layer.specs.map((s, si) => (
                    <div key={si} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, color: 'var(--muted-foreground)', fontFamily: 'var(--app-font-mono)' }}>
                      <span style={{ width: 4, height: 4, borderRadius: '50%', background: layer.color, flexShrink: 0 }} />
                      {s}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Core Values */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 60 }}>
          <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
          <span className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>VALUES</span>
          <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
        </div>

        <section style={{ marginBottom: 80 }}>
          <div style={{ textAlign: 'center', marginBottom: 40 }}>
            <div className="eyebrow mono" style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>PLATFORM COMMITMENTS</div>
            <h2 style={{ fontSize: 26, fontWeight: 800 }}>What we will never compromise on</h2>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 20 }}>
            {[
              {
                icon: <Eye size={22} />, title: 'Radical Transparency',
                text: 'KoreAI will never execute a trade the user cannot trace back to a specific signal, probability estimate, and risk check result. Opacity is not a feature — it is a failure mode.'
              },
              {
                icon: <Lock size={22} />, title: 'Immutable Safety',
                text: 'Risk limits exist in the codebase, not in prompt instructions. No jailbreak, no model output, and no edge case can bypass position size, drawdown, or loss limits once set.'
              },
              {
                icon: <Zap size={22} />, title: 'Speed Without Shortcuts',
                text: 'KoreAI is designed to be fast — but never at the expense of the safety pipeline. Every proposal goes through the full risk evaluation regardless of market conditions.'
              },
              {
                icon: <TrendingUp size={22} />, title: 'Evidence-Based Execution',
                text: 'Agents act only on quantified edge — a computed probability that must exceed the market price by a user-defined margin. No vibes, no momentum chasing, no unprompted speculation.'
              },
            ].map((v, i) => (
              <div key={i} className="panel" style={{ padding: 24, borderTop: `2px solid rgba(255,255,255,0.1)` }}>
                <div style={{ color: 'var(--primary)', marginBottom: 16 }}>{v.icon}</div>
                <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 10 }}>{v.title}</h3>
                <p style={{ fontSize: 13, color: 'var(--muted-foreground)', lineHeight: 1.65, margin: 0 }}>{v.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Roadmap */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 60 }}>
          <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
          <span className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>ROADMAP</span>
          <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
        </div>

        <section style={{ marginBottom: 80 }}>
          <div style={{ marginBottom: 32 }}>
            <div className="eyebrow mono" style={{ marginBottom: 10 }}>WHERE WE ARE GOING</div>
            <h2 style={{ fontSize: 26, fontWeight: 800, marginBottom: 10 }}>The KoreAI roadmap</h2>
            <p style={{ fontSize: 14, color: 'var(--muted-foreground)', maxWidth: 520, lineHeight: 1.7 }}>
              We are building in phases. Each phase expands capability while maintaining the safety-first architecture. Nothing ships until the audit trail is complete.
            </p>
          </div>
          <div style={{ display: 'grid', gap: 12 }}>
            {[
              { phase: 'PHASE 01', title: 'Paper Trading Foundation', status: 'IN PROGRESS', tone: 'green', items: ['Agent configuration wizard', 'LLM strategy parsing', 'Deterministic risk engine', 'Real-time audit event stream', 'Paper account ledger'] },
              { phase: 'PHASE 02', title: 'Advanced Analytics', status: 'PLANNED', tone: 'quiet', items: ['Agent performance dashboards', 'Historical backtesting engine', 'Signal quality scoring', 'Risk-adjusted return analysis', 'Strategy comparison tools'] },
              { phase: 'PHASE 03', title: 'Live Market Integration', status: 'PLANNED', tone: 'quiet', items: ['Polymarket API integration', 'Kalshi API integration', 'Real capital management', 'Live order execution with full audit', 'Emergency kill switches'] },
              { phase: 'PHASE 04', title: 'Ecosystem & Tokenisation', status: 'FUTURE', tone: 'quiet', items: ['Public agent marketplace', 'Strategy copy-trading', 'Agent performance NFTs', 'Community governance', 'API access for developers'] },
            ].map((phase, i) => (
              <div key={i} className="panel" style={{ padding: '20px 24px', display: 'flex', alignItems: 'flex-start', gap: 24, flexWrap: 'wrap' }}>
                <div style={{ minWidth: 200 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                    <span className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>{phase.phase}</span>
                    <span className={`badge badge-${phase.tone}`}>{phase.status}</span>
                  </div>
                  <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0 }}>{phase.title}</h3>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, flex: 1 }}>
                  {phase.items.map((item, ii) => (
                    <span key={ii} style={{ fontSize: 11, padding: '4px 10px', background: 'rgba(255,255,255,0.04)', border: '1px solid var(--border)', borderRadius: 20, color: 'var(--muted-foreground)', fontFamily: 'var(--app-font-mono)', whiteSpace: 'nowrap' }}>
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* CTA */}
        <section style={{ textAlign: 'center', padding: '60px 24px', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 'calc(var(--radius) * 2)', background: 'rgba(255,255,255,0.02)', position: 'relative', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', inset: 0, backgroundImage: 'radial-gradient(ellipse at 50% 0%, rgba(255,255,255,0.04) 0%, transparent 70%)', pointerEvents: 'none' }} />
          <div className="eyebrow mono" style={{ display: 'flex', justifyContent: 'center', marginBottom: 16 }}>
            <Command size={12} style={{ marginRight: 6 }} /> START BUILDING
          </div>
          <h2 style={{ fontSize: 28, fontWeight: 800, marginBottom: 12, letterSpacing: '-0.03em' }}>
            Ready to inspect your first agent?
          </h2>
          <p style={{ fontSize: 14, color: 'var(--muted-foreground)', marginBottom: 28, maxWidth: 400, margin: '0 auto 28px', lineHeight: 1.7 }}>
            Create a workspace, configure a strategy in plain English, and watch your agent reason through its first market cycle — all in a zero-risk paper environment.
          </p>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16, flexWrap: 'wrap' }}>
            <Link to="/sign-up" className="button button-solid" style={{ fontSize: 14, padding: '12px 24px' }}>
              Create free workspace <ArrowRight size={15} />
            </Link>
            <Link to="/" className="button button-outline" style={{ fontSize: 14, padding: '12px 24px' }}>
              Back to home
            </Link>
          </div>
        </section>

      </main>

      {/* Footer */}
      <footer style={{ borderTop: '1px solid rgba(255,255,255,0.05)', padding: '24px 28px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, fontSize: 11, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Command size={13} /> KOREAI / ABOUT
        </div>
        <span>DECISIONS VISIBLE. EXPOSURE CONTROLLED.</span>
        <Link to="/" style={{ color: 'var(--muted-foreground)', textDecoration: 'none' }}>← Back to home</Link>
      </footer>
    </div>
  );
}

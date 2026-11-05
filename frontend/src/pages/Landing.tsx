// Landing page — KoreMarkets Autonomous Prediction Market Platform
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { 
  ArrowRight, ShieldCheck, Cpu, Zap, TrendingUp, 
  Sparkles, Wallet, CheckCircle2, Lock, BarChart3,
  Scale, Check, FlaskConical, Menu, X, Activity,
  SlidersHorizontal
} from 'lucide-react';
import koreLogo from '../assets/kore-logo.jpg';
import { API_URL } from '../api';
import { formatMoney } from '../utils/money';

export function Landing() {
  const [waitlistCount, setWaitlistCount] = useState<number>(534);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  useEffect(() => {
    fetch(`${API_URL}/waitlist/count`, { credentials: 'include' })
      .then(res => res.json())
      .then(data => {
        if (data?.count) setWaitlistCount(data.count);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="landing-page noise" style={{ background: 'var(--background)', color: 'var(--foreground)' }}>
      {/* Top Protocol Announcement Bar */}
      <div style={{ 
        background: 'rgba(230, 170, 87, 0.08)', 
        borderBottom: '1px solid rgba(230, 170, 87, 0.22)', 
        padding: '7px clamp(12px, 3vw, 24px)', 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'center', 
        gap: '6px 12px', 
        flexWrap: 'wrap', 
        textAlign: 'center',
        fontSize: 'clamp(11px, 2.5vw, 12px)',
        lineHeight: 1.4
      }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--foreground)' }}>
          <span className="live-dot" style={{ background: '#22c55e', flexShrink: 0 }} />
          <span><strong>LIVE PROTOCOL:</strong> Polymarket & Kalshi CLOB</span>
        </span>
        <span style={{ color: 'var(--muted-foreground)' }}>·</span>
        <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
          {waitlistCount}+ Queued
        </span>
        <span style={{ color: 'var(--muted-foreground)' }}>·</span>
        <Link 
          to="/waitlist" 
          style={{ 
            fontSize: 'clamp(11px, 2.5vw, 12px)', 
            fontWeight: 700, 
            color: 'var(--accent)', 
            textDecoration: 'none', 
            fontFamily: 'var(--app-font-mono)', 
            display: 'inline-flex', 
            alignItems: 'center', 
            gap: 4 
          }}
        >
          Claim Spot <ArrowRight size={11} />
        </Link>
      </div>

      {/* Main Navigation */}
      <nav className="landing-nav">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img 
            src={koreLogo} 
            alt="KoreMarkets" 
            style={{ width: 28, height: 28, borderRadius: 6, objectFit: 'cover', border: '1px solid var(--border)', flexShrink: 0 }} 
          />
          <Link to="/" style={{ textDecoration: 'none', color: 'inherit', display: 'flex', alignItems: 'center' }}>
            <span style={{ fontWeight: 800, fontSize: 15, letterSpacing: '-0.02em', whiteSpace: 'nowrap' }}>
              KORE<span style={{ color: 'var(--accent)', margin: '0 2px' }}>/</span>MARKETS
            </span>
          </Link>
          <span className="badge badge-green mono landing-version-badge" style={{ fontSize: 9, padding: '1px 6px', marginLeft: 2 }}>
            v2.4
          </span>
        </div>

        {/* Desktop Links (Hidden on <= 820px) */}
        <div className="landing-nav-links">
          <Link to="/markets" style={{ color: 'var(--muted-foreground)', textDecoration: 'none', fontSize: 13, fontWeight: 500 }} className="hover:text-white">
            Markets
          </Link>
          <Link to="/agents" style={{ color: 'var(--muted-foreground)', textDecoration: 'none', fontSize: 13, fontWeight: 500 }} className="hover:text-white">
            Agents
          </Link>
          <Link to="/activity" style={{ color: 'var(--muted-foreground)', textDecoration: 'none', fontSize: 13, fontWeight: 500 }} className="hover:text-white">
            Live Feed
          </Link>
          <Link to="/about" style={{ color: 'var(--muted-foreground)', textDecoration: 'none', fontSize: 13, fontWeight: 500 }} className="hover:text-white">
            Architecture
          </Link>
        </div>

        {/* Right CTA Actions */}
        <div className="landing-nav-actions">
          <Link to="/sign-in" className="landing-topbar-signin-btn button button-ghost button-sm">
            Sign In
          </Link>
          <Link 
            to="/sign-up" 
            className="landing-nav-cta button button-solid button-sm" 
            style={{ background: 'var(--accent)', color: '#000', fontWeight: 700, whiteSpace: 'nowrap' }}
          >
            Launch App
          </Link>
          {/* Mobile Menu Toggle Button */}
          <button 
            type="button" 
            className="landing-mobile-toggle"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileMenuOpen(prev => !prev)}
          >
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </nav>

      {/* Mobile Drawer Dropdown Menu */}
      <div className={`landing-mobile-menu ${mobileMenuOpen ? 'open' : ''}`}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <Link 
            to="/markets" 
            className="landing-mobile-nav-item"
            onClick={() => setMobileMenuOpen(false)}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <BarChart3 size={16} style={{ color: 'var(--accent)' }} />
              <span>Live Orderbook Markets</span>
            </span>
            <span className="badge badge-quiet mono" style={{ fontSize: 9 }}>GAMMA API</span>
          </Link>

          <Link 
            to="/agents" 
            className="landing-mobile-nav-item"
            onClick={() => setMobileMenuOpen(false)}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Cpu size={16} style={{ color: '#4ade80' }} />
              <span>5 Native Quant Agents</span>
            </span>
            <span className="badge badge-green mono" style={{ fontSize: 9 }}>ACTIVE</span>
          </Link>

          <Link 
            to="/activity" 
            className="landing-mobile-nav-item"
            onClick={() => setMobileMenuOpen(false)}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Activity size={16} style={{ color: '#60a5fa' }} />
              <span>Real-Time Audit Feed</span>
            </span>
            <span className="badge badge-quiet mono" style={{ fontSize: 9 }}>LIVE LOGS</span>
          </Link>

          <Link 
            to="/about" 
            className="landing-mobile-nav-item"
            onClick={() => setMobileMenuOpen(false)}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <SlidersHorizontal size={16} style={{ color: '#a78bfa' }} />
              <span>System Architecture & APIs</span>
            </span>
            <span className="badge badge-quiet mono" style={{ fontSize: 9 }}>SPECS</span>
          </Link>

          <Link 
            to="/waitlist" 
            className="landing-mobile-nav-item"
            onClick={() => setMobileMenuOpen(false)}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Sparkles size={16} style={{ color: 'var(--accent)' }} />
              <span>Private Beta Waitlist</span>
            </span>
            <span className="badge badge-amber mono" style={{ fontSize: 9 }}>{waitlistCount}+ QUEUED</span>
          </Link>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
          <Link 
            to="/sign-up" 
            className="button button-solid" 
            style={{ width: '100%', justifyContent: 'center', background: 'var(--accent)', color: '#000', fontWeight: 800 }}
            onClick={() => setMobileMenuOpen(false)}
          >
            Deploy First Agent <ArrowRight size={15} style={{ marginLeft: 4 }} />
          </Link>
          <Link 
            to="/sign-in" 
            className="button button-outline" 
            style={{ width: '100%', justifyContent: 'center' }}
            onClick={() => setMobileMenuOpen(false)}
          >
            Sign In to Workspace
          </Link>
        </div>
      </div>

      {/* Hero & Main Content */}
      <main style={{ 
        padding: 'clamp(36px, 6vw, 70px) clamp(16px, 4vw, 24px) clamp(40px, 6vw, 60px)', 
        maxWidth: 1160, 
        margin: '0 auto', 
        display: 'flex', 
        flexDirection: 'column', 
        gap: 'clamp(48px, 7vw, 80px)',
        width: '100%',
        boxSizing: 'border-box'
      }}>
        
        {/* Hero Header */}
        <div style={{ textAlign: 'center', maxWidth: 840, margin: '0 auto', width: '100%' }}>
          <div className="eyebrow mono" style={{ 
            display: 'inline-flex', 
            alignItems: 'center', 
            gap: 8, 
            padding: '5px 12px', 
            borderRadius: 999, 
            background: 'rgba(255,255,255,0.03)', 
            border: '1px solid var(--border)', 
            marginBottom: 20,
            maxWidth: '100%',
            whiteSpace: 'normal',
            textAlign: 'center',
            fontSize: 'clamp(9px, 2.2vw, 11px)'
          }}>
            <span className="live-dot" style={{ background: '#4ade80', flexShrink: 0 }} />
            <span>AUTONOMOUS PREDICTION MARKET INTELLIGENCE</span>
          </div>

          <h1 style={{ 
            fontSize: 'clamp(28px, 6.2vw, 64px)', 
            fontWeight: 800, 
            lineHeight: 1.1, 
            letterSpacing: '-0.04em', 
            margin: '0 0 20px',
            wordBreak: 'break-word'
          }}>
            Trade Polymarket & Kalshi Spreads with <br className="hidden sm:inline" />
            <span style={{ 
              background: 'linear-gradient(135deg, #ffffff 0%, var(--accent) 70%, #f59e0b 100%)', 
              WebkitBackgroundClip: 'text', 
              WebkitTextFillColor: 'transparent' 
            }}>
              Autonomous AI Quant Agents.
            </span>
          </h1>

          <p style={{ 
            fontSize: 'clamp(14px, 3.2vw, 17px)', 
            color: 'var(--muted-foreground)', 
            marginBottom: 32, 
            lineHeight: 1.6, 
            maxWidth: 680, 
            margin: '0 auto 32px' 
          }}>
            KoreMarkets deploys high-frequency statistical models powered by Groq and Google Gemini reasoning. Scan live orderbooks, compute probability edges, and execute risk-bounded binary outcome arbitrage 24/7.
          </p>

          {/* Action CTAs */}
          <div className="landing-hero-actions">
            <Link to="/sign-up" className="button button-solid" style={{ fontSize: 15, padding: '12px 28px', background: 'var(--accent)', color: '#000', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <span>Deploy Your First Agent</span>
              <ArrowRight size={16} />
            </Link>
            <Link to="/markets" className="button button-outline" style={{ fontSize: 15, padding: '12px 24px', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <BarChart3 size={16} />
              <span>Explore Live Markets</span>
            </Link>
            <Link to="/waitlist" className="button button-ghost" style={{ fontSize: 14, padding: '12px 20px', color: 'var(--muted-foreground)' }}>
              Join Waitlist ({waitlistCount}+)
            </Link>
          </div>

          {/* Trust Matrix */}
          <div className="landing-trust-matrix">
            <span className="landing-trust-item">
              <ShieldCheck size={14} style={{ color: '#4ade80' }} />
              Deterministic Risk Firewall
            </span>
            <span className="landing-trust-item">
              <Zap size={14} style={{ color: 'var(--accent)' }} />
              Groq & Gemini AI Inference
            </span>
            <span className="landing-trust-item">
              <Wallet size={14} style={{ color: '#60a5fa' }} />
              Non-Custodial Polygon / Base
            </span>
          </div>
        </div>

        {/* Live Protocol Pipeline Showcase (Glass Box Terminal) */}
        <div className="panel" style={{ 
          background: 'rgba(10, 10, 10, 0.95)', 
          border: '1px solid rgba(255,255,255,0.1)', 
          borderRadius: 14,
          position: 'relative', 
          overflow: 'hidden', 
          boxShadow: '0 24px 60px rgba(0,0,0,0.8), 0 0 50px rgba(230,170,87,0.06)' 
        }}>
          {/* Header */}
          <div style={{ 
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'space-between', 
            padding: '12px clamp(14px, 3vw, 24px)', 
            borderBottom: '1px solid var(--border)',
            background: 'rgba(255,255,255,0.02)',
            flexWrap: 'wrap',
            gap: 10
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ display: 'flex', gap: 6 }}>
                <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#ef4444', opacity: 0.8 }} />
                <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#f59e0b', opacity: 0.8 }} />
                <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#22c55e', opacity: 0.8 }} />
              </div>
              <span className="mono" style={{ fontSize: 'clamp(10px, 2.5vw, 11px)', color: 'var(--muted-foreground)', marginLeft: 4 }}>
                kore-arbitrage-sentinel // autonomous_cycle_30s.log
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="badge badge-green mono" style={{ fontSize: 9 }}>
                ● ENGINE LIVE
              </span>
              <span className="badge badge-quiet mono" style={{ fontSize: 9 }}>
                POLYMARKET + KALSHI
              </span>
            </div>
          </div>

          {/* Active Contract Header */}
          <div style={{ 
            padding: 'clamp(14px, 3vw, 20px) clamp(14px, 3vw, 24px)', 
            borderBottom: '1px solid var(--border)', 
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'space-between', 
            flexWrap: 'wrap', 
            gap: 16,
            background: 'rgba(0,0,0,0.3)' 
          }}>
            <div>
              <div className="eyebrow mono" style={{ color: 'var(--accent)', fontSize: 10, marginBottom: 4 }}>
                ACTIVE PROTOCOL CONTRACT EVALUATION
              </div>
              <h3 style={{ fontSize: 'clamp(16px, 3.5vw, 18px)', fontWeight: 700, margin: 0 }}>
                Democratic Presidential Nominee 2028
              </h3>
              <div style={{ fontSize: 'clamp(11px, 2.5vw, 12px)', color: 'var(--muted-foreground)', marginTop: 4 }}>
                Polymarket CLOB Orderbook · Liquidity: $75.2M · 24h Volume: $669.4K
              </div>
            </div>

            <div className="landing-terminal-odds-grid">
              <div className="landing-terminal-odds-item" style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>CURRENT YES ODDS</div>
                <div className="mono" style={{ fontSize: 'clamp(16px, 3.5vw, 18px)', fontWeight: 800, color: '#4ade80' }}>14.85¢ ($0.148)</div>
              </div>
              <div className="landing-terminal-odds-divider" style={{ width: 1, height: 32, background: 'var(--border)' }} />
              <div className="landing-terminal-odds-item" style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>AI IMPLIED ODDS</div>
                <div className="mono" style={{ fontSize: 'clamp(16px, 3.5vw, 18px)', fontWeight: 800, color: 'var(--accent)' }}>21.20¢ ($0.212)</div>
              </div>
            </div>
          </div>

          {/* Execution Pipeline Steps */}
          <div style={{ 
            padding: 'clamp(16px, 3vw, 24px)', 
            display: 'grid', 
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', 
            gap: 14 
          }}>
            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 8, padding: 'clamp(12px, 3vw, 16px)' }}>
              <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)', marginBottom: 6 }}>STEP 01: ORDERBOOK SCAN</div>
              <div style={{ fontWeight: 700, fontSize: 13, color: '#60a5fa', marginBottom: 4 }}>Gamma REST Ingestion</div>
              <p style={{ fontSize: 12, color: 'var(--muted-foreground)', margin: 0, lineHeight: 1.5 }}>
                Spread detected across Polymarket ($0.148) vs Kalshi political contract ($0.190).
              </p>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 8, padding: 'clamp(12px, 3vw, 16px)' }}>
              <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)', marginBottom: 6 }}>STEP 02: AI REASONING</div>
              <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--accent)', marginBottom: 4 }}>Groq Qwen/LLaMA Engine</div>
              <p style={{ fontSize: 12, color: 'var(--muted-foreground)', margin: 0, lineHeight: 1.5 }}>
                Calculated statistical edge: <strong>+12.4%</strong>. Confidence index evaluated at <strong>78.5%</strong>.
              </p>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 8, padding: 'clamp(12px, 3vw, 16px)' }}>
              <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)', marginBottom: 6 }}>STEP 03: RISK FIREWALL</div>
              <div style={{ fontWeight: 700, fontSize: 13, color: '#4ade80', marginBottom: 4 }}>Sentinel Risk Guardian</div>
              <p style={{ fontSize: 12, color: 'var(--muted-foreground)', margin: 0, lineHeight: 1.5 }}>
                Position bounded to $100.00 ceiling. Value at Risk (VaR) within 3.4% platform threshold.
              </p>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 8, padding: 'clamp(12px, 3vw, 16px)' }}>
              <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)', marginBottom: 6 }}>STEP 04: SETTLEMENT</div>
              <div style={{ fontWeight: 700, fontSize: 13, color: '#a78bfa', marginBottom: 4 }}>Dual-Mode Routing</div>
              <p style={{ fontSize: 12, color: 'var(--muted-foreground)', margin: 0, lineHeight: 1.5 }}>
                Paper test ledger updated with +$24.80 simulated gain or routed to Polygon mainnet smart contracts.
              </p>
            </div>
          </div>

          {/* Footer Terminal Output */}
          <div style={{ 
            padding: '12px clamp(14px, 3vw, 24px)', 
            background: 'rgba(0,0,0,0.5)', 
            borderTop: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            fontSize: 'clamp(10px, 2.5vw, 11px)',
            fontFamily: 'var(--app-font-mono)'
          }}>
            <span style={{ color: '#4ade80', display: 'flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={13} style={{ flexShrink: 0 }} />
              <span>IMMUTABLE AUDIT TRAIL IN MONGODB</span>
            </span>
            <span style={{ color: 'var(--muted-foreground)' }}>
              LATENCY: 28MS · ACTIVE AGENTS: 5
            </span>
          </div>
        </div>

        {/* The 5 Native Core Agents */}
        <section>
          <div style={{ textAlign: 'center', marginBottom: 'clamp(28px, 5vw, 44px)' }}>
            <div className="eyebrow mono" style={{ color: 'var(--accent)' }}>MULTI-AGENT NETWORK</div>
            <h2 style={{ fontSize: 'clamp(24px, 5vw, 32px)', fontWeight: 800, margin: '0 0 12px' }}>
              Built-In Specialist Trading & Risk Agents
            </h2>
            <p style={{ color: 'var(--muted-foreground)', fontSize: 'clamp(13px, 3vw, 15px)', maxWidth: 600, margin: '0 auto' }}>
              Every KoreMarkets account gets immediate access to our 5 pre-configured algorithmic and system supervision agents.
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 20 }}>
            {[
              {
                name: 'Kore Arbitrage Sentinel',
                tag: 'ARBITRAGE SPECIALIST',
                role: 'TRADING',
                desc: 'Scans cross-market spread inefficiencies between Polymarket and Kalshi orderbooks to execute risk-bounded binary outcome arbitrage.',
                stat: 'Edge ≥ 12%',
                risk: 'Max $100 / trade',
                icon: <Scale size={20} />,
                color: '#4ade80'
              },
              {
                name: 'Alpha Momentum Trader',
                tag: 'TREND & VOLATILITY',
                role: 'TRADING',
                desc: 'Detects orderbook acceleration, whale trade surges, and news sentiment velocity to enter fast probability expansions.',
                stat: 'Edge ≥ 10%',
                risk: 'Max $100 / trade',
                icon: <Zap size={20} />,
                color: '#e6aa57'
              },
              {
                name: 'Mean-Reversion Tactician',
                tag: 'CONTRARIAN VALUE',
                role: 'TRADING',
                desc: 'Identifies outcome pricing panics and sudden public sentiment overreactions to purchase undervalued YES/NO contracts.',
                stat: 'Edge ≥ 14%',
                risk: 'Max $100 / trade',
                icon: <TrendingUp size={20} />,
                color: '#60a5fa'
              },
              {
                name: 'Nexus Market Intelligence',
                tag: 'MACRO DIGEST',
                role: 'SYSTEM_ANALYST',
                desc: 'Audits orderbook health 24/7 across political, crypto, and macro categories. Calculates implied consensus odds and broadcasts intelligence digests.',
                stat: 'Cross-Market Ingest',
                risk: 'Supervisory Only',
                icon: <Cpu size={20} />,
                color: '#a78bfa'
              },
              {
                name: 'Sentinel Risk Guardian',
                tag: 'PORTFOLIO SAFETY',
                role: 'RISK_GUARDIAN',
                desc: 'Platform-wide safety supervisor. Enforces deterministic position limits, calculates Value at Risk (VaR), and intercepts trade anomalies.',
                stat: 'VaR Ceiling ≤ 5.0%',
                risk: 'Deterministic Firewall',
                icon: <ShieldCheck size={20} />,
                color: '#34d399'
              },
              {
                name: 'Your Custom Quant Agent',
                tag: 'COMMUNITY & MONETIZATION',
                role: 'USER CREATED',
                desc: 'Build your own agent in 60 seconds with plain English directives. Deploy privately or publish to our marketplace with a 30% creator fee share.',
                stat: 'User Defined Strategy',
                risk: 'Custom Risk Engine',
                icon: <Sparkles size={20} />,
                color: '#f43f5e'
              }
            ].map((agent, i) => (
              <div 
                key={i} 
                className="panel" 
                style={{ 
                  padding: 'clamp(18px, 4vw, 24px)', 
                  display: 'flex', 
                  flexDirection: 'column', 
                  justifyContent: 'space-between',
                  borderTop: `2px solid ${agent.color}`,
                  background: 'rgba(255,255,255,0.015)'
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                    <div style={{ color: agent.color, display: 'flex', alignItems: 'center', gap: 8 }}>
                      {agent.icon}
                      <span className="mono" style={{ fontSize: 10, letterSpacing: '0.08em', fontWeight: 700 }}>
                        {agent.tag}
                      </span>
                    </div>
                    <span className="badge badge-quiet mono" style={{ fontSize: 9 }}>
                      {agent.role}
                    </span>
                  </div>

                  <h3 style={{ fontSize: 17, fontWeight: 700, margin: '0 0 8px' }}>
                    {agent.name}
                  </h3>

                  <p style={{ fontSize: 13, color: 'var(--muted-foreground)', lineHeight: 1.5, marginBottom: 20 }}>
                    {agent.desc}
                  </p>
                </div>

                <div style={{ 
                  borderTop: '1px solid var(--border)', 
                  paddingTop: 12, 
                  display: 'flex', 
                  justifyContent: 'space-between', 
                  fontSize: 11, 
                  fontFamily: 'var(--app-font-mono)',
                  color: 'var(--muted-foreground)',
                  flexWrap: 'wrap',
                  gap: 6
                }}>
                  <span>{agent.stat}</span>
                  <span style={{ color: 'var(--foreground)' }}>{agent.risk}</span>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Dual Mode Architecture: Simulation vs Live */}
        <section style={{ 
          background: 'rgba(255,255,255,0.02)', 
          border: '1px solid var(--border)', 
          borderRadius: 14, 
          padding: 'clamp(24px, 5vw, 40px) clamp(16px, 4vw, 32px)' 
        }}>
          <div style={{ textAlign: 'center', maxWidth: 640, margin: '0 auto clamp(24px, 5vw, 36px)' }}>
            <div className="eyebrow mono" style={{ color: 'var(--accent)' }}>OPERATIONAL FLEXIBILITY</div>
            <h2 style={{ fontSize: 'clamp(22px, 4.5vw, 28px)', fontWeight: 800, margin: '0 0 10px' }}>
              Dual-Mode Execution Architecture
            </h2>
            <p style={{ color: 'var(--muted-foreground)', fontSize: 'clamp(13px, 3vw, 14px)' }}>
              Switch seamlessly between zero-risk algorithmic paper simulation and non-custodial live settlement with one click.
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 20 }}>
            <div className="panel" style={{ padding: 'clamp(18px, 4vw, 28px)', background: 'rgba(0,0,0,0.4)', borderColor: 'rgba(230,170,87,0.3)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <FlaskConical size={18} style={{ color: 'var(--accent)' }} />
                <span className="badge badge-amber mono" style={{ fontSize: 10 }}>MODE 01: TESTNET SANDBOX</span>
              </div>
              <h3 style={{ fontSize: 'clamp(17px, 3.5vw, 19px)', fontWeight: 700, margin: '0 0 8px' }}>
                $10,000 Paper Trading Balance
              </h3>
              <p style={{ fontSize: 13, color: 'var(--muted-foreground)', lineHeight: 1.6, marginBottom: 16 }}>
                Every new trader starts with $10,000.00 USD in sandbox capital. Test agent execution logic, tune probability edge thresholds, and backtest without risking capital.
              </p>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 'clamp(11.5px, 2.5vw, 12.5px)', color: 'var(--muted-foreground)', lineHeight: 1.8 }}>
                <li>Instant capital resets anytime</li>
                <li>Zero gas fees and zero slippage</li>
                <li>Identical orderbook feeds as live markets</li>
              </ul>
            </div>

            <div className="panel" style={{ padding: 'clamp(18px, 4vw, 28px)', background: 'rgba(0,0,0,0.4)', borderColor: 'rgba(34,197,94,0.3)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <Wallet size={18} style={{ color: '#4ade80' }} />
                <span className="badge badge-green mono" style={{ fontSize: 10 }}>MODE 02: MAINNET SETTLEMENT</span>
              </div>
              <h3 style={{ fontSize: 'clamp(17px, 3.5vw, 19px)', fontWeight: 700, margin: '0 0 8px' }}>
                Non-Custodial On-Chain Execution
              </h3>
              <p style={{ fontSize: 13, color: 'var(--muted-foreground)', lineHeight: 1.6, marginBottom: 16 }}>
                Deposit USDC via Polygon, Base, or Arbitrum. Your funds stay secured in decentralized smart contract vaults with 0.5% flat transaction fees and tiered withdrawals.
              </p>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 'clamp(11.5px, 2.5vw, 12.5px)', color: 'var(--muted-foreground)', lineHeight: 1.8 }}>
                <li>Direct on-chain Polymarket CLOB fills</li>
                <li>Non-custodial smart wallet settlement</li>
                <li>Deterministic stop-losses enforced by code</li>
              </ul>
            </div>
          </div>
        </section>

        {/* Transparent Pricing Matrix */}
        <section>
          <div style={{ textAlign: 'center', marginBottom: 'clamp(28px, 5vw, 40px)' }}>
            <div className="eyebrow mono" style={{ color: 'var(--accent)' }}>MEMBERSHIP TIERS</div>
            <h2 style={{ fontSize: 'clamp(22px, 4.5vw, 30px)', fontWeight: 800, margin: '0 0 10px' }}>
              Transparent Pricing with Creator Revenue
            </h2>
            <p style={{ color: 'var(--muted-foreground)', fontSize: 'clamp(13px, 3vw, 14px)' }}>
              Start for free or upgrade to build and monetize autonomous prediction agents.
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 270px), 1fr))', gap: 20 }}>
            {/* Free */}
            <div className="panel" style={{ padding: 'clamp(20px, 4vw, 28px)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <span className="badge badge-quiet mono" style={{ fontSize: 10, marginBottom: 12 }}>EXPLORER TIER</span>
                <div style={{ fontSize: 32, fontWeight: 800, margin: '8px 0 4px' }}>
                  $0 <span style={{ fontSize: 13, color: 'var(--muted-foreground)', fontWeight: 400 }}>/ month</span>
                </div>
                <p style={{ fontSize: 13, color: 'var(--muted-foreground)', marginBottom: 20 }}>
                  Explore automated trading with 1 platform agent and up to 2 trades per day.
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12, marginBottom: 24 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Check size={14} style={{ color: '#4ade80', flexShrink: 0 }} />
                    <span>1 Platform Agent active</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Check size={14} style={{ color: '#4ade80', flexShrink: 0 }} />
                    <span>2 automated trades / day</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Check size={14} style={{ color: '#4ade80', flexShrink: 0 }} />
                    <span>$10,000 Sandbox Paper Capital</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--muted-foreground)' }}>
                    <Lock size={12} style={{ flexShrink: 0 }} />
                    <span>Custom agent creation locked</span>
                  </div>
                </div>
              </div>

              <Link to="/sign-up" className="button button-outline" style={{ width: '100%', justifyContent: 'center' }}>
                Start Free
              </Link>
            </div>

            {/* Premium */}
            <div className="panel" style={{ padding: 'clamp(20px, 4vw, 28px)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', borderColor: 'var(--accent)', background: 'rgba(230,170,87,0.03)', position: 'relative' }}>
              <div style={{ position: 'absolute', top: -10, right: 20 }}>
                <span className="badge badge-amber" style={{ fontSize: 9, fontWeight: 800 }}>MOST POPULAR</span>
              </div>

              <div>
                <span className="badge badge-amber mono" style={{ fontSize: 10, marginBottom: 12 }}>PREMIUM OPERATOR</span>
                <div style={{ fontSize: 32, fontWeight: 800, margin: '8px 0 4px', color: 'var(--accent)' }}>
                  {formatMoney(4000)} <span style={{ fontSize: 13, color: 'var(--muted-foreground)', fontWeight: 400 }}>/ month</span>
                </div>
                <p style={{ fontSize: 13, color: 'var(--muted-foreground)', marginBottom: 20 }}>
                  Create custom agents, execute unlimited trades, and monetize 1 strategy.
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12, marginBottom: 24 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Check size={14} style={{ color: '#4ade80', flexShrink: 0 }} />
                    <strong>Create up to 3 Custom Agents</strong>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Check size={14} style={{ color: '#4ade80', flexShrink: 0 }} />
                    <strong>Unlimited automated trades</strong>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Check size={14} style={{ color: '#4ade80', flexShrink: 0 }} />
                    <span>Monetize 1 agent (30% fee share)</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Check size={14} style={{ color: '#4ade80', flexShrink: 0 }} />
                    <span>Ad-free operator experience</span>
                  </div>
                </div>
              </div>

              <Link to="/sign-up" className="button button-solid" style={{ width: '100%', justifyContent: 'center', background: 'var(--accent)', color: '#000', fontWeight: 700 }}>
                Upgrade to Premium
              </Link>
            </div>

            {/* Premium Plus */}
            <div className="panel" style={{ padding: 'clamp(20px, 4vw, 28px)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', borderColor: 'rgba(34,197,94,0.4)' }}>
              <div>
                <span className="badge badge-green mono" style={{ fontSize: 10, marginBottom: 12 }}>INSTITUTIONAL PLUS</span>
                <div style={{ fontSize: 32, fontWeight: 800, margin: '8px 0 4px', color: '#4ade80' }}>
                  {formatMoney(10000)} <span style={{ fontSize: 13, color: 'var(--muted-foreground)', fontWeight: 400 }}>/ month</span>
                </div>
                <p style={{ fontSize: 13, color: 'var(--muted-foreground)', marginBottom: 20 }}>
                  Maximum agent concurrency with 3 monetized strategies distributed to Free users.
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12, marginBottom: 24 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Check size={14} style={{ color: '#4ade80', flexShrink: 0 }} />
                    <strong>Up to 5 Custom Agents</strong>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Check size={14} style={{ color: '#4ade80', flexShrink: 0 }} />
                    <span>Monetize up to 3 platform agents</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Check size={14} style={{ color: '#4ade80', flexShrink: 0 }} />
                    <strong>30% Creator fee revenue share</strong>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Check size={14} style={{ color: '#4ade80', flexShrink: 0 }} />
                    <span>Priority Polymarket CLOB routing</span>
                  </div>
                </div>
              </div>

              <Link to="/sign-up" className="button button-outline" style={{ width: '100%', justifyContent: 'center' }}>
                Deploy Plus
              </Link>
            </div>
          </div>
        </section>

        {/* Final CTA Strip */}
        <div className="panel" style={{ 
          padding: 'clamp(32px, 6vw, 48px) clamp(16px, 4vw, 32px)', 
          textAlign: 'center', 
          background: 'linear-gradient(180deg, rgba(230,170,87,0.06) 0%, rgba(0,0,0,0.6) 100%)',
          border: '1px solid rgba(230,170,87,0.3)',
          borderRadius: 14
        }}>
          <h2 style={{ fontSize: 'clamp(22px, 5vw, 32px)', fontWeight: 800, margin: '0 0 12px' }}>
            Ready to Automate Your Prediction Alpha?
          </h2>
          <p style={{ color: 'var(--muted-foreground)', fontSize: 'clamp(13px, 3vw, 15px)', maxWidth: 540, margin: '0 auto 28px' }}>
            Join {waitlistCount}+ quantitative traders and prediction enthusiasts in our private beta.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap' }}>
            <Link to="/waitlist" className="button button-solid" style={{ fontSize: 15, padding: '12px 28px', background: 'var(--accent)', color: '#000', fontWeight: 800 }}>
              Reserve Private Beta Spot <ArrowRight size={15} style={{ marginLeft: 4 }} />
            </Link>
            <Link to="/sign-in" className="button button-outline" style={{ fontSize: 15, padding: '12px 24px' }}>
              Sign In to Workspace
            </Link>
          </div>
        </div>

      </main>

      {/* Footer */}
      <footer style={{ 
        borderTop: '1px solid rgba(255,255,255,0.06)', 
        padding: '28px clamp(16px, 4vw, 32px)', 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'space-between', 
        flexWrap: 'wrap', 
        gap: 16, 
        fontSize: 12, 
        fontFamily: 'var(--app-font-mono)', 
        color: 'var(--muted-foreground)' 
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src={koreLogo} alt="KoreMarkets" style={{ width: 18, height: 18, borderRadius: 3, flexShrink: 0 }} />
          <span>KORE/MARKETS · AUTONOMOUS AGENT PROTOCOL</span>
        </div>

        <div style={{ display: 'flex', gap: '12px 20px', flexWrap: 'wrap' }}>
          <Link to="/markets" style={{ color: 'var(--muted-foreground)', textDecoration: 'none' }}>Markets</Link>
          <Link to="/agents" style={{ color: 'var(--muted-foreground)', textDecoration: 'none' }}>Agents</Link>
          <Link to="/activity" style={{ color: 'var(--muted-foreground)', textDecoration: 'none' }}>Audit Feed</Link>
          <Link to="/waitlist" style={{ color: 'var(--accent)', textDecoration: 'none', fontWeight: 700 }}>Waitlist ({waitlistCount}+)</Link>
          <Link to="/about" style={{ color: 'var(--muted-foreground)', textDecoration: 'none' }}>Architecture</Link>
        </div>

        <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
          DECISIONS VISIBLE. RISK BOUNDED.
        </div>
      </footer>
    </div>
  );
}

import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Terminal, ArrowRight, ShieldCheck } from 'lucide-react';
import koreLogo from '../assets/kore-logo.jpg';

export function Auth({ type }: { type: 'signin' | 'signup' }) {
  const navigate = useNavigate();
  
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // Simulate auth and redirect
    navigate('/dashboard');
  };

  return (
    <div className="landing noise" style={{ minHeight: '100dvh', background: 'var(--background)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      
      <div style={{ position: 'absolute', top: 32, left: 32 }}>
        <Link to="/" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'var(--foreground)' }}>
          <img src={koreLogo} alt="KoreAI" style={{ width: 24, height: 24, borderRadius: 4, objectFit: 'cover' }} />
          <span style={{ fontWeight: 800, fontSize: 13, letterSpacing: '-0.01em' }}>MONITOR<span style={{ color: 'var(--primary)', margin: '0 4px' }}>/</span>01</span>
        </Link>
      </div>

      <div className="panel" style={{ width: '100%', maxWidth: 420, padding: 32, background: 'var(--sidebar)' }}>
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <h1 style={{ fontSize: 24, fontWeight: 800, margin: '0 0 8px' }}>
            {type === 'signin' ? 'Return to your desk' : 'Open your workspace'}
          </h1>
          <p style={{ color: 'var(--muted-foreground)', fontSize: 14, margin: 0 }}>
            {type === 'signin' ? 'Sign in to inspect your paper environment' : 'Build strategies with explicit risk controls'}
          </p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <label className="field-label">Email address</label>
            <input type="email" required className="field-input" placeholder="operator@example.com" />
          </div>
          
          <div>
            <label className="field-label">Password</label>
            <input type="password" required className="field-input" placeholder="••••••••" />
          </div>

          <button type="submit" className="button button-solid" style={{ width: '100%', justifyContent: 'center', marginTop: 8, padding: '10px 16px', fontSize: 14 }}>
            {type === 'signin' ? 'Sign In' : 'Create Account'} <ArrowRight size={16} />
          </button>
        </form>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 24, fontSize: 11, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)' }}>
          <ShieldCheck size={14} /> SIMULATED CAPITAL ONLY
        </div>

        <div style={{ marginTop: 24, paddingTop: 24, borderTop: '1px solid var(--border)', textAlign: 'center', fontSize: 13, color: 'var(--muted-foreground)' }}>
          {type === 'signin' ? (
            <>No workspace yet? <Link to="/sign-up" style={{ color: 'var(--primary)', textDecoration: 'none' }}>Create one</Link></>
          ) : (
            <>Already have a workspace? <Link to="/sign-in" style={{ color: 'var(--primary)', textDecoration: 'none' }}>Sign in</Link></>
          )}
        </div>
      </div>
    </div>
  );
}

import React, { useContext } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Terminal, ArrowRight, ShieldCheck } from 'lucide-react';
import koreLogo from '../assets/kore-logo.jpg';
import { AuthContext } from '../App';

export function Auth({ type }: { type: 'signin' | 'signup' }) {
  const navigate = useNavigate();
  const { login } = useContext(AuthContext);
  
  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    login();
    navigate('/dashboard');
  };

  return (
    <div className="landing noise" style={{ minHeight: '100dvh', background: 'var(--background)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      
      <div style={{ position: 'absolute', top: 32, left: 32 }}>
        <Link to="/" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'var(--foreground)' }}>
          <img src={koreLogo} alt="KoreAI" style={{ width: 24, height: 24, borderRadius: 4, objectFit: 'cover' }} />
          <span style={{ fontWeight: 800, fontSize: 13, letterSpacing: '-0.01em' }}>KORE<span style={{ color: 'var(--primary)', margin: '0 4px' }}>/</span>AI</span>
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
          <button type="button" onClick={() => handleSubmit()} className="button button-outline" style={{ width: '100%', justifyContent: 'center', padding: '10px 16px', fontSize: 14, background: 'var(--card)' }}>
            <svg style={{ width: 16, height: 16, marginRight: 8 }} viewBox="0 0 24 24">
              <path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="currentColor" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="currentColor" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
              <path fill="currentColor" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
            Continue with Google
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 16, margin: '8px 0', color: 'var(--border)' }}>
            <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
            <span style={{ fontSize: 11, color: 'var(--muted-foreground)', fontFamily: 'var(--app-font-mono)' }}>OR</span>
            <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
          </div>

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

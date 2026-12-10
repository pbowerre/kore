import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Link, Navigate, useLocation } from 'react-router-dom';
import { 
  Activity, LayoutDashboard, Cpu, Compass, BarChart3, 
  Plus, Menu, X, LogOut, User as UserIcon, Wallet, ShieldCheck
} from 'lucide-react';
import { AgentsList } from './pages/agents/AgentsList';
import { CreateAgent } from './pages/agents/CreateAgent';
import { ActivityFeed } from './pages/ActivityFeed';
import { Dashboard } from './pages/Dashboard';
import { Markets } from './pages/Markets';
import { Portfolio } from './pages/Portfolio';
import { Landing } from './pages/Landing';
import { Auth } from './pages/Auth';
import { About } from './pages/About';
import { Waitlist } from './pages/Waitlist';
import { AdminDashboard } from './pages/AdminDashboard';
import { Profile } from './pages/Profile';
import { Checkout } from './pages/Checkout';
import { FundWalletModal } from './components/FundWalletModal';
import { DeployAgentModal } from './components/DeployAgentModal';
import koreLogo from './assets/kore-logo.jpg';
import { AuthProvider, useAuth } from './context/AuthContext';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isHydrating } = useAuth();
  if (isHydrating) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--background)' }}>
        <div className="mono" style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>Authenticating…</div>
      </div>
    );
  }
  if (!isAuthenticated) return <Navigate to="/sign-in" replace />;
  return <>{children}</>;
}

const navItems = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Overview' },
  { to: '/agents',    icon: Cpu,             label: 'Agents'   },
  { to: '/markets',   icon: Compass,         label: 'Markets'  },
  { to: '/portfolio', icon: BarChart3,       label: 'Portfolio'},
  { to: '/activity',  icon: Activity,        label: 'Activity' },
  { to: '/profile',   icon: UserIcon,        label: 'Profile'  },
];

function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const location = useLocation();
  const { user, planConfig, setMode, logout } = useAuth();

  return (
    <>
      {open && <div className="mobile-scrim" onClick={onClose} />}
      <aside className={`sidebar${open ? ' open' : ''}`}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 14px 14px 18px', borderBottom: '1px solid var(--sidebar-border)' }}>
          <Link to="/dashboard" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'inherit' }} onClick={onClose}>
            <img src={koreLogo} alt="KoreAI" style={{ width: 24, height: 24, borderRadius: 4, objectFit: 'cover' }} />
            <div className="logo-text">
              <strong>KoreAI</strong>
              <span>Trading Platform</span>
            </div>
          </Link>
          <button 
            onClick={onClose} 
            className="button button-ghost button-icon mobile-menu-close" 
            style={{ width: 30, height: 30, borderRadius: '6px', color: 'var(--muted-foreground)', cursor: 'pointer', padding: 0 }}
            title="Close sidebar"
            aria-label="Close sidebar"
          >
            <X size={16} />
          </button>
        </div>

        {/* Current Plan Badge in Sidebar */}
        <div style={{ margin: '12px 16px 6px', padding: '10px 12px', background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
            <span className="eyebrow mono" style={{ margin: 0, fontSize: 8 }}>MEMBERSHIP</span>
            <span className={`badge ${user.plan === 'FREE' ? 'badge-quiet' : user.plan === 'PREMIUM' ? 'badge-amber' : 'badge-green'}`} style={{ fontSize: 9 }}>
              {planConfig.name.toUpperCase()}
            </span>
          </div>
          <div style={{ fontSize: 11, color: 'var(--muted-foreground)', display: 'flex', justifyContent: 'space-between' }}>
            <span>Trades today:</span>
            <strong style={{ color: 'var(--foreground)' }}>
              {user.tradesToday} / {planConfig.dailyTradesLimit === 'UNLIMITED' ? '∞' : planConfig.dailyTradesLimit}
            </strong>
          </div>
        </div>

        <nav className="sidebar-nav">
          {navItems.map(({ to, icon: Icon, label }) => {
            const active = location.pathname === to || 
              (to === '/agents' && location.pathname.startsWith('/agents'));
            return (
              <Link
                key={to}
                to={to}
                className={`nav-item${active ? ' active' : ''}`}
                onClick={onClose}
              >
                <Icon size={16} />
                {label}
              </Link>
            );
          })}
          {user.role === 'ADMIN' && (
            <Link
              to="/admin"
              className={`nav-item${location.pathname === '/admin' ? ' active' : ''}`}
              onClick={onClose}
            >
              <ShieldCheck size={16} />
              Admin
            </Link>
          )}
        </nav>

        <div className="sidebar-footer">
          {user.mode === 'TEST' ? (
            <div 
              onClick={() => setMode('LIVE')}
              className="paper-chip"
              style={{
                cursor: 'pointer',
                background: 'rgba(230, 170, 87, 0.08)',
                border: '1px solid rgba(230, 170, 87, 0.35)',
                color: 'var(--accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 10px',
                borderRadius: 'var(--radius)',
                fontSize: 10,
                fontFamily: 'var(--app-font-mono)',
                marginBottom: 10,
                transition: 'all 0.15s ease'
              }}
              title="Currently in Test Mode with $10,000 virtual capital. Click to toggle Live Mode."
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <span className="live-dot" style={{ background: 'var(--accent)', boxShadow: '0 0 8px var(--accent)' }} />
                <span>PAPER MODE — NO REAL FUNDS</span>
              </div>
              <span style={{ fontSize: 9, opacity: 0.8, textTransform: 'uppercase' }}>TEST</span>
            </div>
          ) : (
            <div 
              onClick={() => setMode('TEST')}
              className="paper-chip"
              style={{
                cursor: 'pointer',
                background: 'rgba(34, 197, 94, 0.08)',
                border: '1px solid rgba(34, 197, 94, 0.35)',
                color: '#4ade80',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 10px',
                borderRadius: 'var(--radius)',
                fontSize: 10,
                fontFamily: 'var(--app-font-mono)',
                marginBottom: 10,
                transition: 'all 0.15s ease'
              }}
              title="Currently in Live Mode with non-custodial capital ($0.00 USD). Click to switch to Test Mode."
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <span className="live-dot" style={{ background: '#22c55e', boxShadow: '0 0 8px #22c55e' }} />
                <span>LIVE MODE — REAL CAPITAL</span>
              </div>
              <span style={{ fontSize: 9, opacity: 0.8, textTransform: 'uppercase' }}>LIVE</span>
            </div>
          )}

          <Link to="/agents/create" className="button button-solid" style={{ width: '100%', justifyContent: 'center' }} onClick={onClose}>
            <Plus size={14} /> New Agent
          </Link>
          <button className="button button-ghost" style={{ width: '100%', justifyContent: 'center', marginTop: 8, color: 'var(--muted-foreground)' }} onClick={() => { logout(); onClose(); }}>
            <LogOut size={14} style={{ marginRight: 6 }} /> Sign Out
          </button>
        </div>
      </aside>
    </>
  );
}

function Topbar({ onMenuClick, sidebarOpen, crumb }: { onMenuClick: () => void; sidebarOpen: boolean; crumb: string }) {
  const { user, setMode, setFundModalOpen } = useAuth();

  return (
    <div className="topbar">
      <button 
        className="mobile-menu-btn button button-ghost button-icon" 
        onClick={onMenuClick}
        aria-label={sidebarOpen ? "Close menu" : "Open menu"}
        title={sidebarOpen ? "Close menu" : "Open menu"}
      >
        {sidebarOpen ? <X size={18} /> : <Menu size={18} />}
      </button>
      <div className="crumb mono">
        <span className="crumb-prefix">KOREAI</span>
        <span className="crumb-slash crumb-prefix">/</span>
        <span className="crumb-current">{crumb}</span>
      </div>
      <div className="topbar-right">
        {/* Fund Wallet Button */}
        <button
          onClick={() => setFundModalOpen(true)}
          className="button button-solid button-sm topbar-fund-btn"
          style={{
            padding: '5px 12px',
            fontSize: 11,
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            height: 28,
            fontWeight: 700,
          }}
          title="Deposit funds into your trading wallet"
        >
          <Wallet size={12} />
          <span>+ Fund</span>
        </button>

        {/* Sleek Mode Switcher */}
        {user.mode === 'TEST' ? (
          <button 
            onClick={() => setMode('LIVE')}
            className="badge badge-amber topbar-mode-btn"
            title="Trading in Test Simulation Mode ($10,000 virtual balance). Click to switch to Live."
            style={{ cursor: 'pointer', border: '1px solid rgba(230,170,87,0.4)', padding: '5px 10px', display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, fontFamily: 'var(--app-font-mono)' }}
          >
            <span className="live-dot" style={{ background: 'var(--accent)', flexShrink: 0 }} /> 
            <span className="topbar-mode-full">TESTNET ($10K) · GO LIVE</span>
            <span className="topbar-mode-short">TESTNET</span>
          </button>
        ) : (
          <button 
            onClick={() => setMode('TEST')}
            className="badge badge-green topbar-mode-btn"
            title="Trading in Live Non-Custodial Mode ($0.00 real funds). Click to switch to Test."
            style={{ cursor: 'pointer', border: '1px solid rgba(103,209,164,0.4)', padding: '5px 10px', display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, fontFamily: 'var(--app-font-mono)' }}
          >
            <span className="live-dot" style={{ flexShrink: 0 }} /> 
            <span className="topbar-mode-full">LIVE ($0.00) · TESTNET</span>
            <span className="topbar-mode-short">LIVE</span>
          </button>
        )}

        {/* User Account / Profile Badge */}
        <Link 
          to="/profile" 
          title="View Account Profile & Privileges"
          className="topbar-profile-link"
          style={{ 
            display: 'flex', 
            alignItems: 'center', 
            gap: 8, 
            textDecoration: 'none', 
            color: 'inherit', 
            padding: '4px 10px', 
            borderRadius: 'var(--radius)', 
            background: 'rgba(255,255,255,0.03)', 
            border: '1px solid var(--border)',
            transition: 'all 0.15s ease',
            flexShrink: 0,
          }}
          onMouseEnter={e => (e.currentTarget.style.borderColor = 'var(--primary)')}
          onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--border)')}
        >
          <div style={{ width: 22, height: 22, borderRadius: '50%', background: 'linear-gradient(135deg, var(--primary), var(--accent))', color: '#000', fontWeight: 800, fontSize: 11, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {(user.name || 'O').charAt(0).toUpperCase()}
          </div>
          <span className="topbar-profile-name" style={{ fontSize: 12, fontWeight: 600 }}>{(user?.name || 'Operator').split(' ')[0]}</span>
          <span className={`badge topbar-profile-plan ${user.plan === 'FREE' ? 'badge-quiet' : user.plan === 'PREMIUM' ? 'badge-amber' : 'badge-green'}`} style={{ fontSize: 9 }}>
            {user.plan === 'FREE' ? 'FREE' : user.plan === 'PREMIUM' ? 'PREMIUM' : 'PLUS'}
          </span>
        </Link>
      </div>
    </div>
  );
}

function crumbFor(path: string): string {
  if (path.startsWith('/agents/create')) return 'AGENTS / CREATE';
  if (path.startsWith('/agents/')) return 'AGENTS / DETAIL';
  if (path.startsWith('/agents')) return 'AGENTS';
  if (path.startsWith('/markets')) return 'MARKETS';
  if (path.startsWith('/portfolio')) return 'PORTFOLIO';
  if (path.startsWith('/activity')) return 'ACTIVITY';
  if (path.startsWith('/profile')) return 'ACCOUNT / PROFILE';
  return 'OVERVIEW';
}

function AppShell({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();

  // Close sidebar automatically on any route change
  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  // Close sidebar on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && sidebarOpen) {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sidebarOpen]);

  return (
    <div className="app-shell">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="main-column">
        <Topbar onMenuClick={() => setSidebarOpen(v => !v)} sidebarOpen={sidebarOpen} crumb={crumbFor(location.pathname)} />
        <div className="page-content" onClick={() => { if (sidebarOpen) setSidebarOpen(false); }}>
          {children}
        </div>
        <FundWalletModal />
        <DeployAgentModal />
        <footer className="app-footer">
          <span className="mono">KOREAI v0.1.0</span>
          <span className="mono">NON-CUSTODIAL PREDICTION TRADING</span>
          <span className="mono footer-detail" style={{ marginLeft: 'auto' }}>Supports Polymarket, Limitless, and Kalshi with 0.5% platform fee.</span>
        </footer>
      </div>
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/about" element={<About />} />
          <Route path="/waitlist" element={<Waitlist />} />
          <Route path="/admin" element={<AdminDashboard />} />

          {/* Authentication & Checkout routes */}
          <Route path="/sign-in" element={<Auth type="signin" />} />
          <Route path="/sign-up" element={<Auth type="signup" />} />
          <Route path="/checkout" element={<ProtectedRoute><Checkout /></ProtectedRoute>} />
          
          {/* Protected workspace routes */}
          <Route path="/dashboard" element={<ProtectedRoute><AppShell><Dashboard /></AppShell></ProtectedRoute>} />
          <Route path="/profile" element={<ProtectedRoute><AppShell><Profile /></AppShell></ProtectedRoute>} />
          <Route path="/agents" element={<ProtectedRoute><AppShell><AgentsList /></AppShell></ProtectedRoute>} />
          <Route path="/agents/create" element={<ProtectedRoute><AppShell><CreateAgent /></AppShell></ProtectedRoute>} />
          <Route path="/markets" element={<ProtectedRoute><AppShell><Markets /></AppShell></ProtectedRoute>} />
          <Route path="/portfolio" element={<ProtectedRoute><AppShell><Portfolio /></AppShell></ProtectedRoute>} />
          <Route path="/activity" element={<ProtectedRoute><AppShell><ActivityFeed /></AppShell></ProtectedRoute>} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;

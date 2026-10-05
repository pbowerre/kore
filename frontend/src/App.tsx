import React, { useState, createContext, useContext } from 'react';
import { BrowserRouter, Routes, Route, Link, Navigate, useLocation } from 'react-router-dom';
import { 
  Activity, LayoutDashboard, Cpu, Compass, BarChart3, 
  Plus, Menu, LogOut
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
import koreLogo from './assets/kore-logo.jpg';

// Mock Auth Context
export const AuthContext = createContext<{ isAuthenticated: boolean; login: () => void; logout: () => void; }>({
  isAuthenticated: false,
  login: () => {},
  logout: () => {},
});

// Platform is in WAITLIST mode — all workspace routes are locked.
// Change WAITLIST_MODE to false when you are ready to open access.
const WAITLIST_MODE = true;

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useContext(AuthContext);
  // In waitlist mode, nobody gets in regardless of auth state.
  if (WAITLIST_MODE) return <Navigate to="/waitlist" replace />;
  if (!isAuthenticated) return <Navigate to="/sign-in" replace />;
  return <>{children}</>;
}

const navItems = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Overview' },
  { to: '/agents',    icon: Cpu,             label: 'Agents'   },
  { to: '/markets',   icon: Compass,         label: 'Markets'  },
  { to: '/portfolio', icon: BarChart3,       label: 'Portfolio'},
  { to: '/activity',  icon: Activity,        label: 'Activity' },
];

function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const location = useLocation();
  return (
    <>
      {open && <div className="mobile-scrim" onClick={onClose} />}
      <aside className={`sidebar${open ? ' open' : ''}`}>
        <Link to="/dashboard" className="sidebar-logo" onClick={onClose}>
          <img src={koreLogo} alt="KoreAI" style={{ width: 24, height: 24, borderRadius: 4, objectFit: 'cover' }} />
          <div className="logo-text">
            <strong>KoreAI</strong>
            <span>Trading Platform</span>
          </div>
        </Link>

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
        </nav>

        <div className="sidebar-footer">
          <div className="paper-chip">
            <span className="live-dot" />
            PAPER MODE — NO REAL FUNDS
          </div>
          <Link to="/agents/create" className="button button-solid" style={{ width: '100%', justifyContent: 'center' }} onClick={onClose}>
            <Plus size={14} /> New Agent
          </Link>
          <AuthContext.Consumer>
            {({ logout }) => (
              <button className="button button-ghost" style={{ width: '100%', justifyContent: 'center', marginTop: 8, color: 'var(--muted-foreground)' }} onClick={() => { logout(); onClose(); }}>
                <LogOut size={14} style={{ marginRight: 6 }} /> Sign Out
              </button>
            )}
          </AuthContext.Consumer>
        </div>
      </aside>
    </>
  );
}

function Topbar({ onMenuClick, crumb }: { onMenuClick: () => void; crumb: string }) {
  return (
    <div className="topbar">
      <button className="mobile-menu-btn button button-ghost button-icon" onClick={onMenuClick}>
        <Menu size={18} />
      </button>
      <div className="crumb mono">
        <span>KOREAI</span>
        <span className="crumb-slash">/</span>
        <span>{crumb}</span>
      </div>
      <div className="topbar-right">
        <span className="badge badge-amber">PAPER</span>
        <span className="badge badge-quiet mono" style={{ fontSize: 9 }}>
          {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </span>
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
  return 'OVERVIEW';
}

function AppShell({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();

  return (
    <div className="app-shell">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="main-column">
        <Topbar onMenuClick={() => setSidebarOpen(v => !v)} crumb={crumbFor(location.pathname)} />
        <div className="page-content">
          {children}
        </div>
        <footer className="app-footer">
          <span className="mono">KOREAI v0.1.0</span>
          <span className="mono">PAPER TRADING ENVIRONMENT</span>
          <span className="mono" style={{ marginLeft: 'auto' }}>AI proposals are validated by a deterministic risk engine before execution.</span>
        </footer>
      </div>
    </div>
  );
}

function App() {
  // Simple fake auth state for V1
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const login = () => setIsAuthenticated(true);
  const logout = () => setIsAuthenticated(false);

  return (
    <AuthContext.Provider value={{ isAuthenticated, login, logout }}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/about" element={<About />} />
          <Route path="/waitlist" element={<Waitlist />} />
          <Route path="/admin" element={<AdminDashboard />} />

          {/* Auth routes redirect to waitlist while in waitlist mode */}
          <Route path="/sign-in" element={WAITLIST_MODE ? <Navigate to="/waitlist" replace /> : <Auth type="signin" />} />
          <Route path="/sign-up" element={WAITLIST_MODE ? <Navigate to="/waitlist" replace /> : <Auth type="signup" />} />
          
          {/* All workspace routes are protected — redirect to /waitlist in waitlist mode */}
          <Route path="/dashboard" element={<ProtectedRoute><AppShell><Dashboard /></AppShell></ProtectedRoute>} />
          <Route path="/agents" element={<ProtectedRoute><AppShell><AgentsList /></AppShell></ProtectedRoute>} />
          <Route path="/agents/create" element={<ProtectedRoute><AppShell><CreateAgent /></AppShell></ProtectedRoute>} />
          <Route path="/markets" element={<ProtectedRoute><AppShell><Markets /></AppShell></ProtectedRoute>} />
          <Route path="/portfolio" element={<ProtectedRoute><AppShell><Portfolio /></AppShell></ProtectedRoute>} />
          <Route path="/activity" element={<ProtectedRoute><AppShell><ActivityFeed /></AppShell></ProtectedRoute>} />
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </BrowserRouter>
    </AuthContext.Provider>
  );
}

export default App;

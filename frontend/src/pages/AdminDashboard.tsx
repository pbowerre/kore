// Admin User & Waitlist Management Dashboard
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { 
  RefreshCw, Users, Download, Search, Lock, ArrowRight, 
  LogOut, Sparkles, Crown, Zap, ShieldCheck, X, 
  Wallet, Activity, Check, Copy, ExternalLink
} from 'lucide-react';
import koreLogo from '../assets/kore-logo.jpg';
import { API_URL, authFetch } from '../api';
import { useAuth } from '../context/AuthContext';
import { formatMoney } from '../utils/money';

interface RealUser {
  id: string;
  name: string;
  email: string;
  plan: 'FREE' | 'PREMIUM' | 'PREMIUM_PLUS';
  mode: 'TEST' | 'LIVE';
  testBalance: number;
  liveBalance: number;
  tradesToday: number;
  creatorEarnings: number;
  createdAt: string;
  updatedAt: string;
  agents?: any[];
  wallets?: any[];
}

interface WaitlistEntry {
  id: string;
  name: string;
  email: string;
  referralCode: string;
  referredBy?: string;
  createdAt: string;
}

function PlanBadge({ plan }: { plan?: string }) {
  if (!plan) return <span style={{ opacity: 0.3 }}>—</span>;
  const p = plan.toUpperCase();
  if (p.includes('PREMIUM_PLUS') || p === 'PREMIUM_PLUS') {
    return (
      <span className="badge badge-green" style={{ fontSize: 10, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        <Crown size={11} /> PLUS · {formatMoney(10000)}/MO
      </span>
    );
  }
  if (p.includes('PREMIUM') || p === 'PREMIUM') {
    return (
      <span className="badge badge-amber" style={{ fontSize: 10, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        <Sparkles size={11} /> PREMIUM · {formatMoney(4000)}/MO
      </span>
    );
  }
  return (
    <span className="badge badge-quiet" style={{ fontSize: 10, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <Zap size={11} /> FREE TIER
    </span>
  );
}

function ModeBadge({ mode }: { mode: 'TEST' | 'LIVE' }) {
  if (mode === 'LIVE') {
    return (
      <span className="badge badge-green" style={{ fontSize: 10, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
        <span className="live-dot" /> LIVE MODE
      </span>
    );
  }
  return (
    <span className="badge badge-amber" style={{ fontSize: 10, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <Zap size={10} /> TEST ($10K)
    </span>
  );
}

export function AdminDashboard() {
  const { user, isAuthenticated, isHydrating, loginApi, logout } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authed, setAuthed] = useState(false);
  const [activeTab, setActiveTab] = useState<'users' | 'waitlist'>('users');
  
  // Real users from Prisma DB
  const [realUsers, setRealUsers] = useState<RealUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<RealUser | null>(null);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [updatingUser, setUpdatingUser] = useState(false);

  // Waitlist entries
  const [entries, setEntries] = useState<WaitlistEntry[]>([]);
  const [totalWaitlist, setTotalWaitlist] = useState(0);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [lastFetched, setLastFetched] = useState<Date | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const fetchRealUsers = async () => {
    const res = await authFetch(`${API_URL}/admin/users`);
    if (res.status === 401 || res.status === 403) {
      throw new Error('Admin role required. Please sign in with an ADMIN account.');
    }
    if (!res.ok) throw new Error('Server error. Check backend.');
    const data = await res.json();
    setRealUsers(data.users || []);
  };

  const fetchWaitlistData = async () => {
    const res = await authFetch(`${API_URL}/waitlist/admin`);
    if (res.status === 401 || res.status === 403) {
      throw new Error('Admin role required. Please sign in with an ADMIN account.');
    }
    if (!res.ok) throw new Error('Server error. Check backend.');
    const data = await res.json();
    setEntries(data.entries || []);
    setTotalWaitlist(data.total || 0);
  };

  const fetchData = async () => {
    setLoading(true);
    setError('');
    try {
      await Promise.all([fetchRealUsers(), fetchWaitlistData()]);
      setAuthed(true);
      setLastFetched(new Date());
    } catch (err: any) {
      setError(err.message);
      setAuthed(false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isHydrating) return;
    if (isAuthenticated && user.role === 'ADMIN') {
      fetchData();
    } else {
      setAuthed(false);
    }
  }, [isHydrating, isAuthenticated, user.role]);

  useEffect(() => {
    if (!authed || !autoRefresh) return;
    const timer = setInterval(() => {
      fetchData();
    }, 10000);
    return () => clearInterval(timer);
  }, [authed, autoRefresh]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await loginApi({ email, password });
      if (!res.success) {
        setError(res.error || 'Login failed');
        setLoading(false);
        return;
      }
      // Verify admin access immediately against backend
      await fetchData();
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setAuthed(false);
    setRealUsers([]);
    setEntries([]);
  };

  const openUserDossier = async (targetUser: RealUser) => {
    setSelectedUser(targetUser);
    setUserModalOpen(true);
    // Fetch full expanded details
    try {
      const res = await authFetch(`${API_URL}/admin/users/${targetUser.id}`);
      if (res.ok) {
        const fullDetails = await res.json();
        setSelectedUser(fullDetails);
      }
    } catch {}
  };

  const handleAdminUpdateUser = async (updates: Partial<{ plan: string; mode: 'TEST' | 'LIVE'; testBalance: number; liveBalance: number }>) => {
    if (!selectedUser) return;
    setUpdatingUser(true);
    try {
      const res = await authFetch(`${API_URL}/admin/users/${selectedUser.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(updates),
      });
      if (res.ok) {
        const updated = await res.json();
        setSelectedUser(prev => ({ ...prev, ...updated }));
        setRealUsers(prev => prev.map(u => u.id === updated.id ? { ...u, ...updated } : u));
      }
    } finally {
      setUpdatingUser(false);
    }
  };

  const copyUserId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const downloadCSV = () => {
    if (activeTab === 'users') {
      const header = 'ID,Name,Email,Plan,Mode,TestBalance,LiveBalance,TradesToday,RegisteredAt\n';
      const rows = realUsers.map(u =>
        `"${u.id}","${u.name}","${u.email}","${u.plan}","${u.mode}",${u.testBalance},${u.liveBalance},${u.tradesToday},"${new Date(u.createdAt).toISOString()}"`
      ).join('\n');
      const blob = new Blob([header + rows], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `koreai-prisma-users-${Date.now()}.csv`; a.click();
      URL.revokeObjectURL(url);
    } else {
      const header = 'Name,Email,Plan_Source,Referral Code,Joined At\n';
      const rows = entries.map(e =>
        `"${e.name}","${e.email}","${e.referredBy || 'Organic'}","${e.referralCode}","${new Date(e.createdAt).toLocaleString()}"`
      ).join('\n');
      const blob = new Blob([header + rows], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `koreai-waitlist-${Date.now()}.csv`; a.click();
      URL.revokeObjectURL(url);
    }
  };

  const filteredUsers = realUsers.filter(u =>
    u.name.toLowerCase().includes(search.toLowerCase()) ||
    u.email.toLowerCase().includes(search.toLowerCase()) ||
    u.plan.toLowerCase().includes(search.toLowerCase()) ||
    u.id.toLowerCase().includes(search.toLowerCase())
  );

  const filteredWaitlist = entries.filter(e =>
    e.name.toLowerCase().includes(search.toLowerCase()) ||
    e.email.toLowerCase().includes(search.toLowerCase()) ||
    (e.referredBy && e.referredBy.toLowerCase().includes(search.toLowerCase()))
  );

  if (isHydrating) {
    return (
      <div style={{ minHeight: '100dvh', background: 'var(--background)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="mono" style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>Verifying operator session…</div>
      </div>
    );
  }

  if (!authed) {
    const isNonAdminLoggedIn = isAuthenticated && user.role !== 'ADMIN';
    return (
      <div style={{ minHeight: '100dvh', background: 'var(--background)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <div style={{ width: '100%', maxWidth: 400 }}>
          <div style={{ textAlign: 'center', marginBottom: 32 }}>
            <Link to="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'var(--foreground)', marginBottom: 24 }}>
              <img src={koreLogo} alt="KoreAI" style={{ width: 24, height: 24, borderRadius: 4, objectFit: 'cover' }} />
              <span style={{ fontWeight: 800, fontSize: 13 }}>KORE<span style={{ color: 'var(--primary)', margin: '0 4px' }}>/</span>AI</span>
            </Link>
            <div style={{ width: 48, height: 48, borderRadius: 12, background: 'rgba(255,255,255,0.07)', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', color: 'var(--primary)' }}>
              <Lock size={20} />
            </div>
            <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 8 }}>Admin Operator Portal</h1>
            <p style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>Sign in with an account that has the ADMIN role to manage users and dossiers.</p>
          </div>
          <div className="panel" style={{ padding: 24 }}>
            {isNonAdminLoggedIn && (
              <div style={{ padding: '10px 14px', background: 'rgba(230,170,87,0.08)', border: '1px solid rgba(230,170,87,0.25)', borderRadius: 'var(--radius)', fontSize: 12, color: 'var(--accent)', marginBottom: 14 }}>
                Signed in as <strong>{user.email}</strong> (role: <code>{user.role || 'USER'}</code>). Sign in below with an <strong>ADMIN</strong> account.
              </div>
            )}
            <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label className="field-label">Admin Email</label>
                <input
                  type="email"
                  required
                  className="field-input"
                  placeholder="admin@kore.markets"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                />
              </div>
              <div>
                <label className="field-label">Password</label>
                <input
                  type="password"
                  required
                  className="field-input"
                  placeholder="••••••••••••"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                />
              </div>
              {error && (
                <div style={{ padding: '10px 14px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: 'var(--radius)', fontSize: 13, color: '#f87171' }}>{error}</div>
              )}
              <button type="submit" disabled={loading} className="button button-solid" style={{ width: '100%', justifyContent: 'center', padding: '10px', fontSize: 14 }}>
                {loading ? 'Authenticating…' : <>Sign In to Admin <ArrowRight size={14} /></>}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100dvh', background: 'var(--background)' }}>
      {/* Top Navbar */}
      <nav className="topbar" style={{ background: 'var(--sidebar)', borderBottom: '1px solid var(--border)', padding: '12px 24px', position: 'sticky', top: 0, zIndex: 50, display: 'flex', flexWrap: 'wrap', gap: '12px', justifyContent: 'space-between', height: 'auto', minHeight: 56 }}>
        <Link to="/" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'var(--foreground)' }}>
          <img src={koreLogo} alt="KoreAI" style={{ width: 22, height: 22, borderRadius: 4, objectFit: 'cover' }} />
          <span style={{ fontWeight: 800, fontSize: 12 }}>KORE<span style={{ color: 'var(--primary)', margin: '0 3px' }}>/</span>AI</span>
          <span className="badge badge-amber" style={{ marginLeft: 8 }}>ADMIN INTELLIGENCE</span>
        </Link>
        <div className="topbar-right" style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--muted-foreground)', cursor: 'pointer' }}>
            <input 
              type="checkbox" 
              checked={autoRefresh} 
              onChange={e => setAutoRefresh(e.target.checked)} 
              style={{ accentColor: 'var(--primary)' }}
            />
            Live polling
          </label>
          <span style={{ fontSize: 11, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)' }}>
            {lastFetched ? `Updated ${lastFetched.toLocaleTimeString()}` : ''}
          </span>
          <button className="button button-ghost button-sm" onClick={() => fetchData()} disabled={loading}>
            <RefreshCw size={13} style={{ animation: loading ? 'spin 1s linear infinite' : undefined }} /> Refresh
          </button>
          <button className="button button-outline button-sm" onClick={downloadCSV}>
            <Download size={13} /> Export CSV
          </button>
          <button className="button button-ghost button-sm" onClick={handleLogout} style={{ color: 'var(--muted-foreground)' }}>
            <LogOut size={13} /> Logout
          </button>
        </div>
      </nav>

      <div style={{ padding: '28px 24px', maxWidth: 1160, margin: '0 auto' }}>
        
        {/* Real User Statistics Row */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 24 }}>
          {[
            { 
              label: 'DATABASE USERS (PRISMA)', 
              value: realUsers.length.toLocaleString(), 
              sub: 'Stored in MongoDB User collection', 
              icon: <Users size={18} /> 
            },
            { 
              label: 'PREMIUM SUBSCRIBERS', 
              value: realUsers.filter(u => u.plan === 'PREMIUM' || u.plan === 'PREMIUM_PLUS').length.toString(), 
              sub: 'Paid trading workspace accounts', 
              icon: <Sparkles size={18} /> 
            },
            { 
              label: 'TEST MODE SESSIONS', 
              value: realUsers.filter(u => u.mode === 'TEST').length.toString(), 
              sub: '$10k virtual paper testers', 
              icon: <Zap size={18} /> 
            },
            { 
              label: 'LIVE MODE OPERATORS', 
              value: realUsers.filter(u => u.mode === 'LIVE').length.toString(), 
              sub: 'Live non-custodial capital mode', 
              icon: <ShieldCheck size={18} /> 
            },
            { 
              label: 'WAITLIST QUEUE TOTAL', 
              value: totalWaitlist.toLocaleString(), 
              sub: 'Waitlist entries pool', 
              icon: <Activity size={18} /> 
            },
          ].map((s, i) => (
            <div key={i} className="panel" style={{ padding: '18px 20px' }}>
              <div style={{ fontSize: 10, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)', marginBottom: 8 }}>{s.label}</div>
              <div style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.03em', marginBottom: 4 }}>{s.value}</div>
              <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{s.sub}</div>
            </div>
          ))}
        </div>

        {/* Tab Switcher & Search Bar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 8, background: 'rgba(255,255,255,0.03)', padding: 4, borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
            <button
              onClick={() => setActiveTab('users')}
              className={`button button-sm ${activeTab === 'users' ? 'button-solid' : 'button-ghost'}`}
              style={{ fontSize: 12, padding: '6px 14px' }}
            >
              <Users size={14} /> Registered Users ({realUsers.length})
            </button>
            <button
              onClick={() => setActiveTab('waitlist')}
              className={`button button-sm ${activeTab === 'waitlist' ? 'button-solid' : 'button-ghost'}`}
              style={{ fontSize: 12, padding: '6px 14px' }}
            >
              <Activity size={14} /> Waitlist Queue ({entries.length})
            </button>
          </div>

          <div style={{ position: 'relative' }}>
            <Search size={13} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted-foreground)' }} />
            <input
              type="text"
              className="field-input"
              placeholder={activeTab === 'users' ? "Search users by name, email, plan, or ID…" : "Search waitlist entries…"}
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{ paddingLeft: 32, height: 36, fontSize: 12, width: 280 }}
            />
          </div>
        </div>

        {/* TAB 1: Registered Prisma Database Users */}
        {activeTab === 'users' && (
          <div className="panel" style={{ overflow: 'hidden' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div className="eyebrow mono" style={{ margin: 0 }}>PRISMA MONGODB COLLECTION: USER</div>
                <h2 style={{ fontSize: 16, fontWeight: 800, margin: '2px 0 0' }}>Real Registered Accounts ({filteredUsers.length})</h2>
              </div>
              <span className="mono" style={{ fontSize: 11, color: 'var(--primary)' }}>
                ● CLICK ANY ROW TO OPEN FULL USER DOSSIER
              </span>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)', background: 'rgba(255,255,255,0.02)' }}>
                    {['User', 'Email', 'Plan', 'Mode', 'Simulated Test Bal', 'Live Bal', 'Trades', 'Registered', 'Actions'].map(h => (
                      <th key={h} style={{ padding: '12px 16px', textAlign: 'left', fontSize: 10, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)', whiteSpace: 'nowrap', fontWeight: 600 }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ padding: '48px 16px', textAlign: 'center', color: 'var(--muted-foreground)', fontSize: 13 }}>
                        {search ? 'No registered users match your search criteria.' : 'No users signed up in the MongoDB User collection yet.'}
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map(u => (
                      <tr 
                        key={u.id} 
                        onClick={() => openUserDossier(u)}
                        style={{ borderBottom: '1px solid rgba(255,255,255,0.04)', cursor: 'pointer', transition: 'background 0.15s ease' }}
                        onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.04)')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                      >
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'linear-gradient(135deg, var(--primary), var(--accent))', color: '#000', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12 }}>
                              {u.name.charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <div style={{ fontWeight: 700, color: 'var(--foreground)' }}>{u.name}</div>
                              <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>ID: {u.id.slice(-6)}</div>
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: '12px 16px', color: 'var(--foreground)' }}>
                          {u.email}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <PlanBadge plan={u.plan} />
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <ModeBadge mode={u.mode} />
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <span className="mono" style={{ color: 'var(--accent)', fontWeight: 700 }}>
                            ${u.testBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <span className="mono" style={{ color: u.liveBalance > 0 ? '#4ade80' : 'var(--muted-foreground)', fontWeight: 600 }}>
                            ${u.liveBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <span className="mono" style={{ fontSize: 11 }}>{u.tradesToday}</span>
                        </td>
                        <td style={{ padding: '12px 16px', color: 'var(--muted-foreground)', fontSize: 11, whiteSpace: 'nowrap' }}>
                          {new Date(u.createdAt).toLocaleDateString()}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <button 
                            onClick={e => { e.stopPropagation(); openUserDossier(u); }}
                            className="button button-ghost button-sm" 
                            style={{ fontSize: 11, padding: '4px 8px' }}
                          >
                            Dossier <ExternalLink size={11} style={{ marginLeft: 4 }} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border)', fontSize: 11, color: 'var(--muted-foreground)', fontFamily: 'var(--app-font-mono)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>MONGODB COLLECTION: koremarkets.User · TOTAL {filteredUsers.length}</span>
              <span>INDEXED BY EMAIL · SECURE SESSION CONTROL</span>
            </div>
          </div>
        )}

        {/* TAB 2: Waitlist Entries */}
        {activeTab === 'waitlist' && (
          <div className="panel" style={{ overflow: 'hidden' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div className="eyebrow mono" style={{ margin: 0 }}>WAITLIST INTAKE POOL</div>
                <h2 style={{ fontSize: 16, fontWeight: 800, margin: '2px 0 0' }}>Pre-Launch Registrations & Referrals</h2>
              </div>
              <span className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>TOTAL IN QUEUE: {totalWaitlist}</span>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)', background: 'rgba(255,255,255,0.02)' }}>
                    {['#', 'Name', 'Email', 'Plan/Source', 'Referral Code', 'Joined'].map(h => (
                      <th key={h} style={{ padding: '10px 16px', textAlign: 'left', fontSize: 10, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)', whiteSpace: 'nowrap', fontWeight: 600 }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredWaitlist.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: '40px 16px', textAlign: 'center', color: 'var(--muted-foreground)', fontSize: 13 }}>
                        No waitlist records match search.
                      </td>
                    </tr>
                  ) : (
                    filteredWaitlist.map((entry, idx) => (
                      <tr key={entry.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                        <td style={{ padding: '12px 16px', color: 'var(--muted-foreground)', fontFamily: 'var(--app-font-mono)', fontSize: 11 }}>
                          {500 + entries.length - idx}
                        </td>
                        <td style={{ padding: '12px 16px', fontWeight: 700 }}>{entry.name}</td>
                        <td style={{ padding: '12px 16px' }}>{entry.email}</td>
                        <td style={{ padding: '12px 16px' }}><PlanBadge plan={entry.referredBy} /></td>
                        <td style={{ padding: '12px 16px' }}>
                          <span className="mono" style={{ fontSize: 11, padding: '2px 8px', background: 'rgba(255,255,255,0.06)', borderRadius: 4 }}>
                            {entry.referralCode}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px', color: 'var(--muted-foreground)', fontSize: 11 }}>
                          {new Date(entry.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

      </div>

      {/* FULL USER DOSSIER INTERACTIVE MODAL */}
      {userModalOpen && selectedUser && (
        <div 
          onClick={(e) => { if (e.target === e.currentTarget) setUserModalOpen(false); }}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.85)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '24px 16px',
            overflowY: 'auto',
          }}
        >
          <div className="panel" style={{
            width: '100%',
            maxWidth: 680,
            maxHeight: 'min(88vh, 720px)',
            display: 'flex',
            flexDirection: 'column',
            background: '#0d0d0d',
            border: '1px solid var(--border)',
            borderRadius: '12px',
            boxShadow: '0 24px 60px rgba(0,0,0,0.9), 0 0 0 1px rgba(255,255,255,0.06)',
            padding: 0,
            overflow: 'hidden',
            margin: 'auto',
          }}>
            {/* Modal Header */}
            <div style={{
              flexShrink: 0,
              padding: '16px 20px',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'rgba(255,255,255,0.03)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 38, height: 38, borderRadius: '50%', background: 'linear-gradient(135deg, var(--primary), var(--accent))', color: '#000', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16 }}>
                  {selectedUser.name.charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="eyebrow mono" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <ShieldCheck size={12} style={{ color: 'var(--primary)' }} /> REAL USER DOSSIER
                  </div>
                  <h2 style={{ fontSize: 18, fontWeight: 800, margin: '2px 0 0' }}>{selectedUser.name}</h2>
                </div>
              </div>
              <button 
                onClick={() => setUserModalOpen(false)}
                className="button button-ghost"
                style={{ width: 34, height: 34, borderRadius: '8px', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.18)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0 }}
                title="Close (Esc)"
              >
                <X size={18} strokeWidth={2.5} />
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', padding: 'clamp(14px, 3vw, 24px)' }}>
              
              {/* Identity & Technical Info Banner */}
              <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '14px 16px', marginBottom: 16 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: 12 }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>MONGODB OBJECTID</div>
                    <div className="mono" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                      <span style={{ wordBreak: 'break-all' }}>{selectedUser.id}</span>
                      <button 
                        onClick={() => copyUserId(selectedUser.id)}
                        className="button button-ghost button-sm" 
                        style={{ padding: '2px 6px', height: 22 }}
                        title="Copy MongoDB ID"
                      >
                        {copiedId ? <Check size={11} style={{ color: '#4ade80' }} /> : <Copy size={11} />}
                      </button>
                    </div>
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>EMAIL ADDRESS</div>
                    <div style={{ fontSize: 13, fontWeight: 600, marginTop: 4, overflowWrap: 'anywhere' }}>{selectedUser.email}</div>
                  </div>
                  <div>
                    <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>REGISTRATION TIME</div>
                    <div style={{ fontSize: 12, marginTop: 4 }}>{new Date(selectedUser.createdAt).toLocaleString()}</div>
                  </div>
                  <div>
                    <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>LAST ACTIVITY UPDATE</div>
                    <div style={{ fontSize: 12, marginTop: 4 }}>{new Date(selectedUser.updatedAt).toLocaleTimeString()}</div>
                  </div>
                </div>
              </div>

              {/* Financial & Balances Overview */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))', gap: 12, marginBottom: 20 }}>
                <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 14 }}>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Zap size={11} style={{ color: 'var(--accent)' }} /> TEST BALANCE
                  </div>
                  <div className="mono" style={{ fontSize: 20, fontWeight: 800, color: 'var(--accent)', marginTop: 4 }}>
                    ${selectedUser.testBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--muted-foreground)', marginTop: 2 }}>Virtual Sandbox Capital</div>
                </div>

                <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 14 }}>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Wallet size={11} style={{ color: '#4ade80' }} /> LIVE BALANCE
                  </div>
                  <div className="mono" style={{ fontSize: 20, fontWeight: 800, color: selectedUser.liveBalance > 0 ? '#4ade80' : 'var(--foreground)', marginTop: 4 }}>
                    ${selectedUser.liveBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--muted-foreground)', marginTop: 2 }}>Non-Custodial Real Funds</div>
                </div>

                <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 14 }}>
                  <div className="mono" style={{ fontSize: 10, color: 'var(--muted-foreground)', display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Activity size={11} style={{ color: 'var(--primary)' }} /> TRADES TODAY
                  </div>
                  <div className="mono" style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>
                    {selectedUser.tradesToday}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--muted-foreground)', marginTop: 2 }}>Daily limits enforced</div>
                </div>
              </div>

              {/* Admin Superpowers: Plan & Mode Modification */}
              <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 16, marginBottom: 20 }}>
                <div className="mono" style={{ fontSize: 11, fontWeight: 700, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Crown size={14} style={{ color: 'var(--accent)' }} /> ADMIN CONTROLS: MEMBERSHIP & MODE OVERRIDE
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: 16 }}>
                  <div>
                    <label className="field-label" style={{ fontSize: 11 }}>Active Membership Plan</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                      {(['FREE', 'PREMIUM', 'PREMIUM_PLUS'] as const).map(p => (
                        <button
                          key={p}
                          type="button"
                          disabled={updatingUser}
                          onClick={() => handleAdminUpdateUser({ plan: p })}
                          className={`button button-sm ${selectedUser.plan === p ? 'button-solid' : 'button-ghost'}`}
                          style={{ fontSize: 10, flex: '1 1 70px', padding: '6px 8px', justifyContent: 'center' }}
                        >
                          {p === 'FREE' ? 'Free' : p === 'PREMIUM' ? 'Premium' : 'Plus'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="field-label" style={{ fontSize: 11 }}>Operating Mode Toggle</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                      <button
                        type="button"
                        disabled={updatingUser}
                        onClick={() => handleAdminUpdateUser({ mode: 'TEST' })}
                        className={`button button-sm ${selectedUser.mode === 'TEST' ? 'button-outline' : 'button-ghost'}`}
                        style={{ fontSize: 10, flex: '1 1 100px', justifyContent: 'center', borderColor: selectedUser.mode === 'TEST' ? 'var(--accent)' : undefined, color: selectedUser.mode === 'TEST' ? 'var(--accent)' : undefined }}
                      >
                        ⚡ Test Mode
                      </button>
                      <button
                        type="button"
                        disabled={updatingUser}
                        onClick={() => handleAdminUpdateUser({ mode: 'LIVE' })}
                        className={`button button-sm ${selectedUser.mode === 'LIVE' ? 'button-solid' : 'button-ghost'}`}
                        style={{ fontSize: 10, flex: '1 1 100px', justifyContent: 'center' }}
                      >
                        🟢 Live Mode
                      </button>
                    </div>
                  </div>
                </div>

                {/* Quick Balance Injection */}
                <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                    Reset or inject test figures for this user:
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    <button
                      type="button"
                      disabled={updatingUser}
                      onClick={() => handleAdminUpdateUser({ testBalance: 10000.0 })}
                      className="button button-outline button-sm"
                      style={{ fontSize: 10, padding: '4px 8px' }}
                    >
                      Reset Test ($10,000)
                    </button>
                    <button
                      type="button"
                      disabled={updatingUser}
                      onClick={() => handleAdminUpdateUser({ liveBalance: selectedUser.liveBalance + 100.0 })}
                      className="button button-solid button-sm"
                      style={{ fontSize: 10, padding: '4px 8px' }}
                    >
                      + Grant $100 Live Bonus
                    </button>
                  </div>
                </div>
              </div>

              {/* Connected Agents & Strategies */}
              <div style={{ marginBottom: 16 }}>
                <div className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Activity size={12} /> AUTOMATED AGENTS CREATED ({selectedUser.agents?.length || 0})
                </div>
                {(!selectedUser.agents || selectedUser.agents.length === 0) ? (
                  <div style={{ padding: '16px', background: 'rgba(255,255,255,0.01)', border: '1px dashed var(--border)', borderRadius: 'var(--radius)', textAlign: 'center', color: 'var(--muted-foreground)', fontSize: 12 }}>
                    This user hasn't created any custom agents yet. They are utilizing the platform-provided prediction agent.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {selectedUser.agents.map((ag: any) => (
                      <div key={ag.id} style={{ padding: '10px 14px', background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                        <div>
                          <strong style={{ fontSize: 13 }}>{ag.name}</strong>
                          <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Market: {ag.market} · Strategy: {ag.strategy?.type || 'BAYESIAN_EDGE'}</div>
                        </div>
                        <span className={`badge ${ag.status === 'ACTIVE' ? 'badge-green' : 'badge-amber'}`}>
                          {ag.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

            </div>

            {/* Modal Footer */}
            <div style={{
              flexShrink: 0,
              padding: '14px 18px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              flexWrap: 'wrap',
              gap: 10,
              alignItems: 'center',
              justifyContent: 'space-between',
              background: 'rgba(255,255,255,0.01)'
            }}>
              <span className="mono" style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                DATABASE SYNCED · PRISMA ENGINE ACTIVE
              </span>
              <button 
                onClick={() => setUserModalOpen(false)}
                className="button button-solid button-sm"
              >
                Close Dossier
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

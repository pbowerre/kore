// Admin Waitlist Dashboard
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, Users, Download, Search, Lock, ArrowRight, LogOut } from 'lucide-react';
import koreLogo from '../assets/kore-logo.jpg';
import { API_URL } from '../api';
const STORED_KEY = 'koreai_admin_token';

interface WaitlistEntry {
  id: string;
  name: string;
  email: string;
  referralCode: string;
  referredBy?: string;
  createdAt: string;
}

export function AdminDashboard() {
  const [secret, setSecret] = useState(sessionStorage.getItem(STORED_KEY) || '');
  const [authed, setAuthed] = useState(false);
  const [entries, setEntries] = useState<WaitlistEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [lastFetched, setLastFetched] = useState<Date | null>(null);

  const fetchData = async (token: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_URL}/waitlist/admin?secret=${encodeURIComponent(token)}`);
      if (res.status === 401) throw new Error('Invalid admin token.');
      if (!res.ok) throw new Error('Server error. Check backend.');
      const data = await res.json();
      setEntries(data.entries);
      setTotal(data.total);
      setAuthed(true);
      setLastFetched(new Date());
      sessionStorage.setItem(STORED_KEY, token);
    } catch (err: any) {
      setError(err.message);
      setAuthed(false);
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    fetchData(secret);
  };

  const downloadCSV = () => {
    const header = 'Name,Email,Referral Code,Referred By,Joined At\n';
    const rows = entries.map(e =>
      `"${e.name}","${e.email}","${e.referralCode}","${e.referredBy || ''}","${new Date(e.createdAt).toLocaleString()}"`
    ).join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `koreai-waitlist-${Date.now()}.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  const handleLogout = () => {
    sessionStorage.removeItem(STORED_KEY);
    setAuthed(false);
    setSecret('');
    setEntries([]);
    setTotal(0);
  };

  const filtered = entries.filter(e =>
    e.name.toLowerCase().includes(search.toLowerCase()) ||
    e.email.toLowerCase().includes(search.toLowerCase())
  );

  if (!authed) {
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
            <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 8 }}>Admin Access</h1>
            <p style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>Enter the admin token to view waitlist data.</p>
          </div>
          <div className="panel" style={{ padding: 24 }}>
            <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label className="field-label">Admin Token</label>
                <input type="password" required className="field-input" placeholder="••••••••••••••••" value={secret} onChange={e => setSecret(e.target.value)} />
              </div>
              {error && (
                <div style={{ padding: '10px 14px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: 'var(--radius)', fontSize: 13, color: '#f87171' }}>{error}</div>
              )}
              <button type="submit" disabled={loading} className="button button-solid" style={{ width: '100%', justifyContent: 'center', padding: '10px', fontSize: 14 }}>
                {loading ? 'Verifying…' : <>Unlock dashboard <ArrowRight size={14} /></>}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100dvh', background: 'var(--background)' }}>
      {/* Nav */}
      <nav className="topbar" style={{ background: 'var(--sidebar)', borderBottom: '1px solid var(--border)', padding: '12px 24px', position: 'sticky', top: 0, zIndex: 50, display: 'flex', flexWrap: 'wrap', gap: '12px', justifyContent: 'space-between', height: 'auto', minHeight: 56 }}>
        <Link to="/" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none', color: 'var(--foreground)' }}>
          <img src={koreLogo} alt="KoreAI" style={{ width: 22, height: 22, borderRadius: 4, objectFit: 'cover' }} />
          <span style={{ fontWeight: 800, fontSize: 12 }}>KORE<span style={{ color: 'var(--primary)', margin: '0 3px' }}>/</span>AI</span>
          <span className="badge badge-amber" style={{ marginLeft: 8 }}>ADMIN</span>
        </Link>
        <div className="topbar-right" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
          <span style={{ fontSize: 11, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)' }}>
            {lastFetched ? `Updated ${lastFetched.toLocaleTimeString()}` : ''}
          </span>
          <button className="button button-ghost button-sm" onClick={() => fetchData(secret)} disabled={loading}>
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

      <div style={{ padding: '28px 24px', maxWidth: 1000, margin: '0 auto' }}>
        {/* Stats row */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 16, marginBottom: 28 }}>
          {[
            { label: 'TOTAL SIGNUPS', value: total.toLocaleString(), sub: 'inc. 500 base', icon: <Users size={18} /> },
            { label: 'REAL SIGNUPS', value: entries.length.toLocaleString(), sub: 'stored in DB', icon: <Users size={18} /> },
            { label: 'REFERRALS USED', value: entries.filter(e => e.referredBy).length.toLocaleString(), sub: 'via referral link', icon: <Users size={18} /> },
            { label: 'LATEST JOIN', value: entries.length > 0 ? new Date(entries[0].createdAt).toLocaleDateString() : '—', sub: 'most recent', icon: <Users size={18} /> },
          ].map((s, i) => (
            <div key={i} className="panel" style={{ padding: '18px 20px' }}>
              <div style={{ fontSize: 10, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)', marginBottom: 8 }}>{s.label}</div>
              <div style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.03em', marginBottom: 4 }}>{s.value}</div>
              <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{s.sub}</div>
            </div>
          ))}
        </div>

        {/* Search + Table */}
        <div className="panel" style={{ overflow: 'hidden' }}>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <h2 style={{ fontSize: 14, fontWeight: 700, margin: 0, flex: 1 }}>Waitlist Entries</h2>
            <div style={{ position: 'relative' }}>
              <Search size={13} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted-foreground)' }} />
              <input
                type="text"
                className="field-input"
                placeholder="Search name or email…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                style={{ paddingLeft: 32, height: 34, fontSize: 12, width: 220 }}
              />
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)' }}>
                  {['#', 'Name', 'Email', 'Referral Code', 'Referred By', 'Joined'].map(h => (
                    <th key={h} style={{ padding: '10px 16px', textAlign: 'left', fontSize: 10, fontFamily: 'var(--app-font-mono)', color: 'var(--muted-foreground)', whiteSpace: 'nowrap', fontWeight: 600 }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr><td colSpan={6} style={{ padding: '40px 16px', textAlign: 'center', color: 'var(--muted-foreground)', fontSize: 13 }}>
                    {search ? 'No results match your search.' : 'No waitlist entries yet.'}
                  </td></tr>
                ) : (
                  filtered.map((entry, idx) => (
                    <tr key={entry.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)', transition: 'background 0.1s' }}
                      onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.03)')}
                      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                      <td style={{ padding: '12px 16px', color: 'var(--muted-foreground)', fontFamily: 'var(--app-font-mono)', fontSize: 11 }}>
                        {500 + entries.length - idx}
                      </td>
                      <td style={{ padding: '12px 16px', fontWeight: 600 }}>{entry.name}</td>
                      <td style={{ padding: '12px 16px', color: 'var(--muted-foreground)' }}>{entry.email}</td>
                      <td style={{ padding: '12px 16px' }}>
                        <span className="mono" style={{ fontSize: 11, padding: '2px 8px', background: 'rgba(255,255,255,0.06)', borderRadius: 4 }}>{entry.referralCode}</span>
                      </td>
                      <td style={{ padding: '12px 16px', color: 'var(--muted-foreground)', fontSize: 12 }}>
                        {entry.referredBy ? <span className="mono" style={{ fontSize: 11 }}>{entry.referredBy}</span> : <span style={{ opacity: 0.3 }}>—</span>}
                      </td>
                      <td style={{ padding: '12px 16px', color: 'var(--muted-foreground)', fontSize: 12, whiteSpace: 'nowrap' }}>
                        {new Date(entry.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border)', fontSize: 11, color: 'var(--muted-foreground)', fontFamily: 'var(--app-font-mono)', display: 'flex', justifyContent: 'space-between' }}>
            <span>SHOWING {filtered.length} OF {entries.length} ENTRIES</span>
            <span>BASE COUNT: +500</span>
          </div>
        </div>
      </div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

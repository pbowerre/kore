import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { 
  Activity, LayoutDashboard, BrainCircuit, 
  BarChart3, Briefcase, Settings as SettingsIcon
} from 'lucide-react';
import { AgentsList } from './pages/agents/AgentsList';
import { CreateAgent } from './pages/agents/CreateAgent';
import { ActivityFeed } from './pages/ActivityFeed';
import { Dashboard } from './pages/Dashboard';
import { Markets } from './pages/Markets';

const Portfolio = () => (
  <div className="p-8 max-w-4xl mx-auto">
    <h1 className="text-3xl font-bold mb-2">Portfolio</h1>
    <p className="text-zinc-400 mb-8">Your capital, positions, and performance across all agents.</p>
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
      {[
        { label: 'Total Balance', value: '$0.00' },
        { label: 'Available Capital', value: '$0.00' },
        { label: 'Invested Capital', value: '$0.00' },
        { label: 'Total Return', value: '0.00%' },
      ].map(m => (
        <div key={m.label} className="bg-card border border-border rounded-xl p-5">
          <div className="text-sm text-zinc-500 mb-1">{m.label}</div>
          <div className="text-2xl font-bold text-zinc-100">{m.value}</div>
        </div>
      ))}
    </div>
    <div className="bg-card border border-border rounded-xl p-8 text-center">
      <Briefcase className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
      <p className="text-zinc-400 text-sm">No positions yet. Create an agent and run a simulation cycle to see trades here.</p>
      <Link to="/agents/create" className="text-primary text-sm hover:underline mt-2 inline-block">Create an agent →</Link>
    </div>
  </div>
);

const navItems = [
  { to: '/',         icon: LayoutDashboard,  label: 'Dashboard'   },
  { to: '/agents',   icon: BrainCircuit,     label: 'Agents'      },
  { to: '/markets',  icon: BarChart3,        label: 'Markets'     },
  { to: '/activity', icon: Activity,         label: 'Live Activity'},
  { to: '/portfolio',icon: Briefcase,        label: 'Portfolio'   },
];

function Sidebar() {
  const location = useLocation();
  return (
    <aside className="w-60 border-r border-border bg-card flex flex-col shrink-0">
      <div className="p-5 border-b border-border flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
          <BrainCircuit className="w-5 h-5 text-primary" />
        </div>
        <div>
          <div className="font-bold text-sm tracking-tight leading-none">KoreAI</div>
          <div className="text-xs text-zinc-500 mt-0.5">Trading Platform</div>
        </div>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {navItems.map(({ to, icon: Icon, label }) => {
          const active = to === '/' 
            ? location.pathname === '/' 
            : location.pathname.startsWith(to);
          return (
            <Link
              key={to}
              to={to}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors
                ${active 
                  ? 'bg-primary/10 text-primary' 
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60'
                }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="p-3 border-t border-border space-y-2">
        <div className="px-3 py-2 rounded-lg bg-amber-500/5 border border-amber-500/15 text-xs text-amber-400">
          Paper trading mode — no real funds
        </div>
        <button className="w-full bg-primary hover:bg-blue-600 text-primary-foreground font-medium py-2 px-3 rounded-lg text-sm transition-colors">
          Connect Wallet
        </button>
      </div>
    </aside>
  );
}

function App() {
  return (
    <BrowserRouter>
      <div className="flex h-screen bg-background text-foreground overflow-hidden">
        <Sidebar />
        <main className="flex-1 overflow-y-auto">
          <Routes>
            <Route path="/"               element={<Dashboard />} />
            <Route path="/agents"         element={<AgentsList />} />
            <Route path="/agents/create"  element={<CreateAgent />} />
            <Route path="/markets"        element={<Markets />} />
            <Route path="/activity"       element={<ActivityFeed />} />
            <Route path="/portfolio"      element={<Portfolio />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}

export default App;

import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { Cpu, ShieldCheck, Zap, Activity, Flame, Radio, BarChart2 } from 'lucide-react';

interface AgentCardData {
  id: string;
  name: string;
  role: string;
  specialty: string;
  winRate: string;
  profit: string;
  minEdge: string;
  maxSize: string;
  color: string;
  borderClass: string;
  icon: React.ComponentType<{ className?: string }>;
  tag: string;
  desc: string;
}

const AGENTS: AgentCardData[] = [
  {
    id: 'arbitrage',
    name: 'Kore Arbitrage Sentinel',
    role: 'TRADING',
    specialty: 'ARBITRAGE',
    winRate: '76.4%',
    profit: '+$1,420.50',
    minEdge: '12.0%',
    maxSize: '$100',
    color: '#E6AA57',
    borderClass: 'border-amber-400/80 glow-gold-box',
    icon: Zap,
    tag: 'PRIMARY ACTIVE TRADER',
    desc: 'Scans cross-market spread inefficiencies between Polymarket and Kalshi to execute risk-bounded edge trades.',
  },
  {
    id: 'momentum',
    name: 'Alpha Momentum Trader',
    role: 'TRADING',
    specialty: 'MOMENTUM',
    winRate: '69.2%',
    profit: '+$890.00',
    minEdge: '10.0%',
    maxSize: '$100',
    color: '#FBBF24',
    borderClass: 'border-amber-300/80 glow-champagne-box',
    icon: Flame,
    tag: 'TREND FOLLOWER',
    desc: 'Fast-cycle trend follower detecting orderbook volume surges and rapid probability acceleration.',
  },
  {
    id: 'sentiment',
    name: 'Mean-Reversion Tactician',
    role: 'TRADING',
    specialty: 'SENTIMENT',
    winRate: '64.8%',
    profit: '+$640.20',
    minEdge: '14.0%',
    maxSize: '$100',
    color: '#D97706',
    borderClass: 'border-amber-500/80 glow-gold-box',
    icon: Activity,
    tag: 'CONTRARIAN ALPHA',
    desc: 'Identifies market panic, irrational outcome pricing, and sudden sentiment spikes to buy undervalued contracts.',
  },
  {
    id: 'analyst',
    name: 'Nexus Market Intelligence',
    role: 'SYSTEM_ANALYST',
    specialty: 'INTELLIGENCE',
    winRate: '88.5%',
    profit: '24/7 Scanning',
    minEdge: '5.0%',
    maxSize: '0 (Non-Trading)',
    color: '#FEF08A',
    borderClass: 'border-yellow-200/80 glow-champagne-box',
    icon: BarChart2,
    tag: 'GLOBAL MACRO SENSOR',
    desc: 'Audits all prediction protocols 24/7, computes aggregate implied odds, and broadcasts real-time intelligence digests.',
  },
  {
    id: 'risk',
    name: 'Sentinel Risk Guardian',
    role: 'RISK_GUARDIAN',
    specialty: 'RISK_OVERSIGHT',
    winRate: '99.8%',
    profit: '0% Violations',
    minEdge: 'N/A',
    maxSize: 'VaR < 5.0%',
    color: '#F59E0B',
    borderClass: 'border-amber-400 glow-gold-box',
    icon: ShieldCheck,
    tag: 'PLATFORM SUPERVISOR',
    desc: 'Enforces deterministic portfolio bounds, calculates portfolio Value-at-Risk, and caps cross-agent correlation.',
  },
];

export const Scene3_MultiAgentSuite: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Entrance animations
  const titleOpacity = interpolate(frame, [0, 20], [0, 1], { extrapolateRight: 'clamp' });
  const titleY = interpolate(frame, [0, 20], [30, 0], { extrapolateRight: 'clamp' });

  // Rotating focus across the 5 agents (90 frames ~3s per agent)
  const activeIndex = Math.min(4, Math.floor(frame / 90));

  // Exit transition (480 frames total)
  const exitOpacity = interpolate(frame, [455, 480], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const exitScale = interpolate(frame, [455, 480], [1, 1.05], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center p-10 select-none"
      style={{ opacity: exitOpacity, transform: `scale(${exitScale})` }}
    >
      {/* Top Tag */}
      <div
        className="flex items-center gap-2 px-5 py-2 rounded-full bg-amber-500/10 border border-amber-400/40 backdrop-blur-md mb-3"
        style={{ opacity: titleOpacity }}
      >
        <Cpu className="w-4 h-4 text-amber-400" />
        <span className="text-xs font-mono font-black tracking-widest text-amber-300 uppercase">
          MULTI-AGENT NETWORK // SPECIALIZED AI BOT FLEET
        </span>
      </div>

      {/* Title */}
      <div
        className="text-center max-w-4xl"
        style={{ opacity: titleOpacity, transform: `translateY(${titleY}px)` }}
      >
        <h2 className="text-5xl font-black font-display text-white">
          Not Just One Bot.{' '}
          <span className="bg-gradient-to-r from-amber-200 via-amber-400 to-yellow-500 bg-clip-text text-transparent">
            A Collaborative Multi-Agent Network.
          </span>
        </h2>
        <p className="text-sm text-slate-300 mt-2 font-mono">
          5 specialized AI agents continuously collaborate: scanning orderbooks, computing edge, and managing portfolio risk.
        </p>
      </div>

      {/* Grid of 5 Autonomous Agents */}
      <div className="mt-8 grid grid-cols-5 gap-4 w-full max-w-6xl">
        {AGENTS.map((agent, idx) => {
          const Icon = agent.icon;
          const isSelected = idx === activeIndex;
          const cardSpring = spring({
            frame: frame - idx * 10,
            fps,
            config: { damping: 12, stiffness: 100 },
          });

          return (
            <div
              key={agent.id}
              className={`p-5 rounded-2xl bg-[#0A0D15]/95 border transition-all text-left relative flex flex-col justify-between ${
                isSelected
                  ? `${agent.borderClass} scale-105 z-20 shadow-2xl`
                  : 'border-amber-500/15 opacity-70 z-10'
              }`}
              style={{
                transform: `scale(${isSelected ? 1.05 * Math.max(0, cardSpring) : Math.max(0, cardSpring)})`,
                borderColor: isSelected ? agent.color : undefined,
              }}
            >
              {/* Header Icon + Tag */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center border"
                    style={{
                      background: `${agent.color}20`,
                      borderColor: `${agent.color}60`,
                      color: agent.color,
                    }}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <span
                    className="text-[9px] font-mono font-black px-2 py-0.5 rounded uppercase"
                    style={{
                      background: `${agent.color}15`,
                      color: agent.color,
                      border: `1px solid ${agent.color}40`,
                    }}
                  >
                    {agent.role}
                  </span>
                </div>

                <div className="text-[10px] font-mono font-bold text-amber-300/80 mb-1">
                  {agent.tag}
                </div>
                <h3 className="text-sm font-black text-white leading-snug mb-2 font-display">
                  {agent.name}
                </h3>
                <p className="text-[11px] text-slate-400 font-sans leading-relaxed mb-4">
                  {agent.desc}
                </p>
              </div>

              {/* Quantitative Metrics Box */}
              <div className="pt-3 border-t border-amber-500/20 grid grid-cols-2 gap-2 text-[10px] font-mono">
                <div>
                  <span className="text-slate-500 block">WIN RATE</span>
                  <strong className="text-white text-xs">{agent.winRate}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">EDGE REQ</span>
                  <strong style={{ color: agent.color }} className="text-xs">{agent.minEdge}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">PERFORMANCE</span>
                  <strong className="text-amber-300 text-xs">{agent.profit}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">MAX SIZE</span>
                  <strong className="text-slate-300 text-xs">{agent.maxSize}</strong>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom Live Collaboration Strip in Luxury Gold */}
      <div className="mt-8 flex items-center justify-center gap-8 text-xs font-mono text-slate-300 bg-black/80 px-8 py-3 rounded-xl border border-amber-500/30 shadow-2xl">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
          <span>Polymarket & Kalshi Orderbook Ingestion</span>
        </div>
        <div className="w-px h-4 bg-amber-500/20" />
        <div className="flex items-center gap-2">
          <Radio className="w-3.5 h-3.5 text-yellow-400" />
          <span>60-Second Autonomous Trading Scan</span>
        </div>
        <div className="w-px h-4 bg-amber-500/20" />
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
          <span>Portfolio Value-at-Risk Strictly &le; 5.0%</span>
        </div>
      </div>
    </div>
  );
};

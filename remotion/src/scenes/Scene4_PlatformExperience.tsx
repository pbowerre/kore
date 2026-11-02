import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { Terminal, Sparkles, Wallet, CheckCircle2 } from 'lucide-react';

const LIVE_LOGS = [
  {
    type: 'MARKET_SCANNED',
    time: '00:01.24',
    color: '#FBBF24',
    msg: 'Nexus Intelligence: Audited 15 prediction orderbooks. Aggregate vol: $42.8M. Liquidity: OPTIMAL.',
  },
  {
    type: 'TRADE_PROPOSED',
    time: '00:03.48',
    color: '#F59E0B',
    msg: 'PROPOSAL: BUY_YES on "Fed Rate Cut Dec". Model Prob: 84.2% vs Book: 72.0% (+12.2% Edge).',
  },
  {
    type: 'RISK_CHECK',
    time: '00:04.12',
    color: '#FEF08A',
    msg: 'Sentinel Risk Check: PASSED — Allocation $100.00 bounded by VaR rule (<5.0%).',
  },
  {
    type: 'TRADE_EXECUTED',
    time: '00:05.80',
    color: '#E6AA57',
    msg: 'TRADE EXECUTED: Filled BUY_YES at $0.72. Position recorded into portfolio (+18.4% PnL gain).',
  },
];

export const Scene4_PlatformExperience: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Entrance animations
  const titleOpacity = interpolate(frame, [0, 20], [0, 1], { extrapolateRight: 'clamp' });
  const titleY = interpolate(frame, [0, 20], [30, 0], { extrapolateRight: 'clamp' });

  const leftPanel = spring({ frame: frame - 15, fps, config: { damping: 12 } });
  const rightTopPanel = spring({ frame: frame - 30, fps, config: { damping: 12 } });
  const rightBottomPanel = spring({ frame: frame - 45, fps, config: { damping: 12 } });

  // Natural Language Prompt Typing Effect
  const promptText = 'Build an arbitrage bot scanning crypto prediction markets with 15% edge & $50 max position.';
  const charsShown = Math.min(promptText.length, Math.floor((frame - 60) * 1.5));
  const displayedPrompt = frame >= 60 ? promptText.slice(0, charsShown) : '';
  const isParsed = frame >= 135;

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
      className="absolute inset-0 flex flex-col items-center justify-center p-12 select-none"
      style={{ opacity: exitOpacity, transform: `scale(${exitScale})` }}
    >
      {/* Top Badge */}
      <div
        className="flex items-center gap-2 px-5 py-2 rounded-full bg-amber-500/10 border border-amber-400/40 backdrop-blur-md mb-3"
        style={{ opacity: titleOpacity }}
      >
        <Terminal className="w-4 h-4 text-amber-400" />
        <span className="text-xs font-mono font-black tracking-widest text-amber-300 uppercase">
          LIVE WORKSPACE // INSTITUTIONAL TRADING TERMINAL
        </span>
      </div>

      {/* Main Title */}
      <div
        className="text-center max-w-4xl"
        style={{ opacity: titleOpacity, transform: `translateY(${titleY}px)` }}
      >
        <h2 className="text-5xl font-black font-display text-white">
          Real Execution.{' '}
          <span className="bg-gradient-to-r from-amber-200 via-amber-400 to-yellow-500 bg-clip-text text-transparent">
            Total Audit Transparency.
          </span>
        </h2>
        <p className="text-sm text-slate-300 mt-2 font-mono">
          Live reasoning streams, plain-English agent synthesis, and non-custodial portfolio management.
        </p>
      </div>

      {/* Platform Workspace Showcase (Left: Terminal Feed / Right: Creation & Portfolio) */}
      <div className="mt-8 grid grid-cols-12 gap-6 w-full max-w-6xl items-stretch">
        {/* Left Column: Live Terminal Stream in Gold & Obsidian */}
        <div
          className="col-span-6 p-6 rounded-3xl bg-[#090D15] border border-amber-500/30 text-left flex flex-col justify-between shadow-2xl relative overflow-hidden"
          style={{ transform: `scale(${Math.max(0, leftPanel)})` }}
        >
          <div>
            {/* Terminal Window Header */}
            <div className="flex items-center justify-between pb-4 mb-4 border-b border-amber-500/20">
              <div className="flex items-center gap-2">
                <span className="w-3 h-3 rounded-full bg-rose-500" />
                <span className="w-3 h-3 rounded-full bg-amber-500" />
                <span className="w-3 h-3 rounded-full bg-yellow-400" />
                <span className="text-xs font-mono font-bold text-slate-400 ml-2">
                  kore-engine // global_audit_stream.log
                </span>
              </div>
              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-mono font-bold border border-amber-500/30">
                LIVE 60S LOOP
              </span>
            </div>

            {/* Event rows */}
            <div className="space-y-3 font-mono text-xs">
              {LIVE_LOGS.map((log, idx) => {
                const logVisible = frame >= 40 + idx * 35;
                if (!logVisible) return null;

                return (
                  <div
                    key={idx}
                    className="p-3 rounded-xl bg-black/60 border border-amber-500/20 transition-all"
                  >
                    <div className="flex items-center justify-between mb-1 text-[10px]">
                      <span className="font-bold" style={{ color: log.color }}>
                        [{log.type}]
                      </span>
                      <span className="text-slate-500">{log.time}</span>
                    </div>
                    <p className="text-slate-200 text-xs leading-relaxed">{log.msg}</p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-amber-500/20 flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span className="flex items-center gap-2 text-amber-300 font-bold">
              <CheckCircle2 className="w-3.5 h-3.5 text-amber-400" />
              100% Deterministic Risk Invariant Checks Passing
            </span>
            <span className="text-slate-400 font-semibold">POLYGON CLOB</span>
          </div>
        </div>

        {/* Right Column: Natural Language Bot Creator & Portfolio Ledger */}
        <div className="col-span-6 flex flex-col gap-6">
          {/* Top: Natural Language Agent Creation Wizard */}
          <div
            className="p-6 rounded-3xl bg-[#090D15] border-2 border-amber-400/80 text-left shadow-2xl glow-gold-box"
            style={{ transform: `scale(${Math.max(0, rightTopPanel)})` }}
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-amber-400">
                <Sparkles className="w-4 h-4" />
                <span className="text-xs font-mono font-black uppercase tracking-wider">
                  NATURAL LANGUAGE QUANT CREATOR
                </span>
              </div>
              <span className="text-[10px] font-mono text-amber-300/80 font-bold">AI STRATEGY PARSER</span>
            </div>

            <div className="p-3.5 rounded-xl bg-black/70 border border-amber-500/30 text-xs font-mono text-slate-200 min-h-[48px]">
              <span className="text-amber-400 font-bold">&gt; </span>
              {displayedPrompt}
              {frame % 20 < 10 && <span className="text-amber-400 font-bold">_</span>}
            </div>

            {/* Synthesized Parameters */}
            {isParsed && (
              <div className="mt-3 grid grid-cols-3 gap-2 text-[10px] font-mono animate-fadeIn">
                <div className="p-2 rounded bg-amber-500/15 border border-amber-400/40 text-center">
                  <span className="text-slate-400 block">EDGE REQ</span>
                  <strong className="text-amber-300 text-xs">+15.0%</strong>
                </div>
                <div className="p-2 rounded bg-amber-500/15 border border-amber-400/40 text-center">
                  <span className="text-slate-400 block">MAX SIZE</span>
                  <strong className="text-amber-300 text-xs">$50.00</strong>
                </div>
                <div className="p-2 rounded bg-amber-500/15 border border-amber-400/40 text-center">
                  <span className="text-slate-400 block">MAX DRAWDOWN</span>
                  <strong className="text-amber-300 text-xs">15.0%</strong>
                </div>
              </div>
            )}
          </div>

          {/* Bottom: Institutional Portfolio Ledger */}
          <div
            className="p-6 rounded-3xl bg-[#090D15] border border-amber-400/60 text-left shadow-2xl glow-gold-box flex-1 flex flex-col justify-between"
            style={{ transform: `scale(${Math.max(0, rightBottomPanel)})` }}
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2 text-amber-400">
                  <Wallet className="w-4 h-4" />
                  <span className="text-xs font-mono font-black uppercase tracking-wider">
                    NON-CUSTODIAL PORTFOLIO LEDGER
                  </span>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                  MULTI-CHAIN EVM
                </span>
              </div>

              <div className="grid grid-cols-3 gap-3 mb-4 font-mono">
                <div>
                  <span className="text-slate-400 text-[10px] block">TOTAL CAPITAL</span>
                  <strong className="text-white text-lg font-bold">$10,242.50</strong>
                </div>
                <div>
                  <span className="text-slate-400 text-[10px] block">REALIZED GAINS</span>
                  <strong className="text-amber-300 text-lg font-bold">+$242.50</strong>
                </div>
                <div>
                  <span className="text-slate-400 text-[10px] block">WIN RATE</span>
                  <strong className="text-yellow-400 text-lg font-bold">78.5%</strong>
                </div>
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-black/60 border border-amber-500/30 flex items-center justify-between text-[11px] font-mono text-slate-300">
              <span className="truncate">Active Wallet: 0x8920...7b81 (Base & Polygon)</span>
              <span className="text-amber-300 font-bold">SETTLED ON-CHAIN</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

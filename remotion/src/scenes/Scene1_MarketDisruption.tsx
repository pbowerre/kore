import React from 'react';
import { interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { TrendingUp, AlertTriangle, ShieldCheck } from 'lucide-react';

export const Scene1_MarketDisruption: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Entrance spring animations
  const titleOpacity = interpolate(frame, [10, 28], [0, 1], { extrapolateRight: 'clamp' });
  const titleY = interpolate(frame, [10, 28], [40, 0], { extrapolateRight: 'clamp' });

  const problemCardsOpacity = interpolate(frame, [35, 55], [0, 1], { extrapolateRight: 'clamp' });
  const problemCardsY = interpolate(frame, [35, 55], [40, 0], { extrapolateRight: 'clamp' });

  const solutionOpacity = interpolate(frame, [80, 105], [0, 1], { extrapolateRight: 'clamp' });
  const solutionScale = spring({
    frame: frame - 80,
    fps,
    config: { damping: 11, stiffness: 120 },
  });

  // Scene transition out (360 frames total)
  const exitOpacity = interpolate(frame, [340, 360], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const exitScale = interpolate(frame, [340, 360], [1, 1.05], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center p-16 text-center select-none"
      style={{ opacity: exitOpacity, transform: `scale(${exitScale})` }}
    >
      {/* Top Pre-Header Eyebrow */}
      <div
        className="flex items-center gap-2.5 px-6 py-2 rounded-full bg-amber-500/10 border border-amber-400/40 backdrop-blur-xl mb-6 shadow-[0_0_20px_rgba(245,158,11,0.25)]"
        style={{ opacity: titleOpacity }}
      >
        <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
        <TrendingUp className="w-4 h-4 text-amber-400" />
        <span className="text-xs font-mono font-black tracking-widest text-amber-300 uppercase">
          THE $10B+ PREDICTION MARKET REVOLUTION
        </span>
      </div>

      {/* Main Kinetic Title in Luxury Gold & White */}
      <div
        className="max-w-5xl"
        style={{ opacity: titleOpacity, transform: `translateY(${titleY}px)` }}
      >
        <h1 className="text-7xl font-black font-display tracking-tight text-white leading-tight">
          Prediction Markets Are Exploding.{' '}
          <span className="bg-gradient-to-r from-amber-200 via-amber-400 to-yellow-500 bg-clip-text text-transparent drop-shadow-[0_0_30px_rgba(245,158,11,0.3)]">
            Manual Trading Is Dead.
          </span>
        </h1>
      </div>

      {/* The 2-Sided Dilemma: The Problem vs KoreAI's Breakthrough */}
      <div
        className="mt-10 grid grid-cols-12 gap-8 max-w-6xl w-full items-stretch"
        style={{ opacity: problemCardsOpacity, transform: `translateY(${problemCardsY}px)` }}
      >
        {/* Left: The Retail & AI Bottleneck */}
        <div className="col-span-6 p-8 rounded-3xl bg-rose-950/20 border border-rose-500/30 text-left backdrop-blur-md relative overflow-hidden shadow-2xl">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs font-mono font-bold text-rose-400 uppercase tracking-wider">
                THE CRITICAL BOTTLENECK
              </span>
              <h3 className="text-xl font-bold text-white">Why 99% of Traders Lose</h3>
            </div>
          </div>
          <ul className="space-y-3.5 text-sm text-slate-300 font-medium">
            <li className="flex items-start gap-2.5">
              <span className="text-rose-400 font-bold">✕</span>
              <span><strong>Human Latency:</strong> 24/7 continuous probability swings across Polymarket & Kalshi.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="text-rose-400 font-bold">✕</span>
              <span><strong>Spread Fragmentation:</strong> Huge price arbitrage between protocols that humans miss.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="text-rose-400 font-bold">✕</span>
              <span><strong>AI Hallucinations:</strong> Generic LLMs blow up accounts with unconstrained sizing.</span>
            </li>
          </ul>
        </div>

        {/* Right: The Solution - KoreAI */}
        <div className="col-span-6 p-8 rounded-3xl bg-amber-950/20 border-2 border-amber-400/60 text-left backdrop-blur-md relative overflow-hidden glow-gold-box shadow-2xl">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-400/60 flex items-center justify-center text-amber-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="text-xs font-mono font-bold text-amber-400 uppercase tracking-wider">
                THE INSTITUTIONAL SOLUTION
              </span>
              <h3 className="text-xl font-bold text-white">Enter KoreAI Platform</h3>
            </div>
          </div>
          <ul className="space-y-3.5 text-sm text-slate-200 font-medium">
            <li className="flex items-start gap-2.5">
              <span className="text-amber-400 font-bold">✓</span>
              <span><strong>Autonomous Multi-Agent Suite:</strong> 24/7 algorithmic orderbook scanning.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="text-amber-400 font-bold">✓</span>
              <span><strong>Cross-Market Arbitrage:</strong> Instant capture of mispriced probability spreads.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="text-amber-400 font-bold">✓</span>
              <span><strong>Deterministic Risk Guardian:</strong> Mathematical bounds that prevent hallucinations.</span>
            </li>
          </ul>
        </div>
      </div>

      {/* High-Impact Brand Banner in Gold & Obsidian */}
      <div
        className="mt-10 flex items-center gap-6 px-10 py-4 rounded-2xl bg-[#0B0D13]/95 border border-amber-500/50 backdrop-blur-xl shadow-2xl"
        style={{
          opacity: solutionOpacity,
          transform: `scale(${Math.max(0, solutionScale)})`,
        }}
      >
        <div className="flex items-center gap-4">
          <img
            src={staticFile('kore-logo.jpg')}
            alt="KoreAI"
            className="w-10 h-10 rounded-lg object-cover border border-amber-400 shadow-[0_0_15px_#F59E0B]"
          />
          <div className="text-left">
            <div className="flex items-center gap-2">
              <span className="text-2xl font-black text-white font-display">KOREAI</span>
              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-xs font-mono font-bold">
                NON-CUSTODIAL
              </span>
            </div>
            <p className="text-xs text-slate-400 font-mono">
              The First Autonomous Trading Infrastructure for Prediction Markets
            </p>
          </div>
        </div>
        <div className="h-8 w-px bg-white/20 ml-4" />
        <div className="flex items-center gap-6 text-xs font-mono font-bold text-slate-300 pl-2">
          <div>
            <span className="text-amber-400 block text-base font-black">100%</span>
            <span>Deterministic Risk</span>
          </div>
          <div>
            <span className="text-amber-300 block text-base font-black">60s</span>
            <span>Autonomous Cycles</span>
          </div>
          <div>
            <span className="text-yellow-400 block text-base font-black">0x</span>
            <span>Non-Custodial</span>
          </div>
        </div>
      </div>
    </div>
  );
};

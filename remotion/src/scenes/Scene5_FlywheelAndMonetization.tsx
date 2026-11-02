import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { Crown, Sparkles, DollarSign, ArrowUpRight, RefreshCw, Check } from 'lucide-react';

export const Scene5_FlywheelAndMonetization: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Entrance animations
  const titleOpacity = interpolate(frame, [0, 20], [0, 1], { extrapolateRight: 'clamp' });
  const titleY = interpolate(frame, [0, 20], [30, 0], { extrapolateRight: 'clamp' });

  const card1 = spring({ frame: frame - 15, fps, config: { damping: 12 } });
  const card2 = spring({ frame: frame - 35, fps, config: { damping: 12 } });
  const card3 = spring({ frame: frame - 55, fps, config: { damping: 12 } });

  const flywheelSpring = spring({ frame: frame - 80, fps, config: { damping: 12 } });

  // Exit transition (360 frames total)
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
      className="absolute inset-0 flex flex-col items-center justify-center p-12 select-none"
      style={{ opacity: exitOpacity, transform: `scale(${exitScale})` }}
    >
      {/* Top Badge */}
      <div
        className="flex items-center gap-2 px-5 py-2 rounded-full bg-amber-500/10 border border-amber-400/40 backdrop-blur-md mb-3"
        style={{ opacity: titleOpacity }}
      >
        <DollarSign className="w-4 h-4 text-amber-400" />
        <span className="text-xs font-mono font-black tracking-widest text-amber-300 uppercase">
          BUSINESS MODEL // POWERFUL THREE-WAY FLYWHEEL
        </span>
      </div>

      {/* Main Title */}
      <div
        className="text-center max-w-4xl"
        style={{ opacity: titleOpacity, transform: `translateY(${titleY}px)` }}
      >
        <h2 className="text-5xl font-black font-display text-white">
          SaaS Subscriptions +{' '}
          <span className="bg-gradient-to-r from-amber-200 via-amber-400 to-yellow-500 bg-clip-text text-transparent">
            Quant Creator Marketplace.
          </span>
        </h2>
        <p className="text-sm text-slate-300 mt-2 font-mono">
          High-margin recurring revenue combined with viral 30% creator fee sharing and 0.5% protocol volume fees.
        </p>
      </div>

      {/* 3 Tier Pricing Cards with Updated $40 and $100 Tiers */}
      <div className="mt-8 grid grid-cols-3 gap-6 w-full max-w-5xl">
        {/* Tier 1: Free ($0/mo) */}
        <div
          className="p-6 rounded-3xl bg-[#0A0D15] border border-amber-500/20 text-left flex flex-col justify-between shadow-xl"
          style={{ transform: `scale(${Math.max(0, card1)})` }}
        >
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-mono font-bold text-slate-400 uppercase">ONBOARDING TIER</span>
              <span className="px-2 py-0.5 rounded bg-white/5 text-[10px] font-mono text-slate-300 border border-white/10">FREE</span>
            </div>
            <div className="text-4xl font-black font-display text-white mb-2">$0<span className="text-xs text-slate-400 font-mono">/mo</span></div>
            <p className="text-xs text-slate-400 font-sans mb-4">
              Explore automated trading with 1 platform agent and up to 2 trades/day.
            </p>
            <ul className="space-y-2.5 text-xs text-slate-300 font-mono">
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-amber-400" /> 1 Active Platform Agent
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-amber-400" /> 2 Simulated Trades / Day
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-amber-400" /> Access Community Bots
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-amber-400" /> Non-Custodial Paper Wallet
              </li>
            </ul>
          </div>
          <div className="mt-6 pt-3 border-t border-amber-500/15 text-[10px] font-mono text-slate-500">
            Ad-supported platform growth engine
          </div>
        </div>

        {/* Tier 2: Premium ($40/mo) - UPDATED FROM $10 TO $40 */}
        <div
          className="p-6 rounded-3xl bg-[#0D111A] border-2 border-amber-400 text-left flex flex-col justify-between shadow-2xl relative glow-gold-box"
          style={{ transform: `scale(${Math.max(0, card2)})` }}
        >
          <div className="absolute -top-3.5 right-6 px-3.5 py-1 rounded-full bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 text-black text-[10px] font-black tracking-wider uppercase font-mono shadow-[0_0_15px_#F59E0B]">
            MOST POPULAR
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-mono font-bold text-amber-400 uppercase flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" /> PREMIUM
              </span>
            </div>
            <div className="text-4xl font-black font-display text-white mb-2">
              $40<span className="text-xs text-amber-300/80 font-mono">/mo</span>
            </div>
            <p className="text-xs text-slate-300 font-sans mb-4">
              Deploy up to 3 custom agents with unlimited trades and 1 monetized agent.
            </p>
            <ul className="space-y-2.5 text-xs text-slate-200 font-mono">
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-amber-400" /> 3 Custom Trading Agents
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-amber-400" /> Unlimited Daily Execution
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-amber-400" /> Monetize 1 Bot (30% Rev Share)
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-amber-400" /> Zero Advertisements
              </li>
            </ul>
          </div>
          <div className="mt-6 pt-3 border-t border-amber-500/20 text-[10px] font-mono text-amber-300 font-bold">
            High-converting core retail subscription
          </div>
        </div>

        {/* Tier 3: Premium Plus ($100/mo) - UPDATED FROM $20 TO $100 */}
        <div
          className="p-6 rounded-3xl bg-[#0A0D15] border-2 border-yellow-300/80 text-left flex flex-col justify-between shadow-2xl relative glow-champagne-box"
          style={{ transform: `scale(${Math.max(0, card3)})` }}
        >
          <div className="absolute -top-3.5 right-6 px-3.5 py-1 rounded-full bg-gradient-to-r from-yellow-300 to-amber-400 text-black text-[10px] font-black tracking-wider uppercase font-mono shadow-[0_0_15px_#FEF08A]">
            INSTITUTIONAL QUANT
          </div>
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-mono font-bold text-yellow-300 uppercase flex items-center gap-1.5">
                <Crown className="w-3.5 h-3.5" /> PREMIUM PLUS
              </span>
            </div>
            <div className="text-4xl font-black font-display text-white mb-2">
              $100<span className="text-xs text-yellow-300/80 font-mono">/mo</span>
            </div>
            <p className="text-xs text-slate-300 font-sans mb-4">
              Institutional grade power. Create 5 agents & monetize up to 3 strategies.
            </p>
            <ul className="space-y-2.5 text-xs text-slate-200 font-mono">
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-yellow-300" /> 5 Custom Trading Agents
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-yellow-300" /> 3 Monetized Marketplace Bots
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-yellow-300" /> 30% Creator Revenue Share
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-yellow-300" /> Priority Low-Latency Groq Engine
              </li>
            </ul>
          </div>
          <div className="mt-6 pt-3 border-t border-amber-500/20 text-[10px] font-mono text-yellow-300 font-bold">
            Quant fund & elite creator tier
          </div>
        </div>
      </div>

      {/* Flywheel Banner in Radiant Gold & Black */}
      <div
        className="mt-8 max-w-5xl w-full p-4 rounded-2xl bg-[#0B0D13]/95 border border-amber-500/40 flex items-center justify-between text-xs font-mono shadow-2xl"
        style={{ transform: `scale(${Math.max(0, flywheelSpring)})` }}
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-amber-400">
            <RefreshCw className="w-4 h-4 animate-spin" />
          </div>
          <div>
            <span className="text-white font-bold block">The Creator Flywheel:</span>
            <span className="text-slate-300">
              Quants build &rarr; Free users subscribe &rarr; Creators earn 30% &rarr; Platform scales transaction volume.
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-amber-400/20 to-yellow-400/20 border border-amber-400/40 text-amber-300 font-bold shrink-0">
          <ArrowUpRight className="w-4 h-4 text-amber-400" />
          <span>COMPOUNDING NETWORK EFFECT</span>
        </div>
      </div>
    </div>
  );
};

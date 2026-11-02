import React from 'react';
import { interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { ShieldCheck, ArrowRight, Globe, Lock, Award } from 'lucide-react';

export const Scene6_PitchVisionAndCTA: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Entrance spring
  const scale = spring({
    frame,
    fps,
    config: { damping: 11, stiffness: 100 },
  });

  const glowPulse = interpolate(frame % 40, [0, 20, 40], [1, 1.08, 1]);
  const warpOffset = (frame * 25) % 800;

  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center p-12 text-white text-center select-none overflow-hidden">
      {/* Dynamic Laser Warp Speed Lines in Radiant Gold */}
      <div className="absolute inset-0 pointer-events-none opacity-25">
        {[...Array(16)].map((_, i) => (
          <div
            key={i}
            className="absolute top-1/2 left-1/2 h-[2px] bg-gradient-to-r from-transparent via-amber-400 to-white origin-left"
            style={{
              width: `${250 + warpOffset}px`,
              transform: `rotate(${i * 22.5}deg) translate(${warpOffset * 0.5}px, 0)`,
            }}
          />
        ))}
      </div>

      <div
        className="flex flex-col items-center max-w-4xl relative z-30"
        style={{ transform: `scale(${scale})` }}
      >
        {/* Logo with Multi-Ring Gold Radiant Aura */}
        <div className="relative mb-5">
          <div className="absolute w-48 h-48 rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-600 blur-3xl opacity-80 animate-pulse" />
          <img
            src={staticFile('kore-logo.jpg')}
            alt="KoreAI"
            className="w-24 h-24 rounded-2xl object-cover relative z-10 border-2 border-amber-400 shadow-[0_20px_50px_rgba(0,0,0,0.9),0_0_35px_#F59E0B]"
          />
        </div>

        {/* Brand Headline */}
        <div className="flex items-center gap-2 mb-2">
          <span className="text-xs font-mono font-black px-4 py-1.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-400/50 uppercase tracking-widest shadow-[0_0_15px_rgba(245,158,11,0.2)]">
            THE FUTURE OF QUANTITATIVE PREDICTION MARKETS
          </span>
        </div>

        <h2 className="text-6xl font-black font-display text-white leading-tight">
          Trade the Future with{' '}
          <span className="bg-gradient-to-r from-amber-200 via-amber-400 to-yellow-500 bg-clip-text text-transparent drop-shadow-[0_0_30px_rgba(245,158,11,0.35)]">
            KoreAI
          </span>
        </h2>

        <p className="text-xl text-slate-300 font-medium max-w-2xl mt-3 leading-relaxed">
          The non-custodial multi-agent platform combining deterministic mathematical risk bounds with institutional alpha.
        </p>

        {/* Big Glow CTA Button in Radiant Gold with Laser Outline */}
        <div
          className="mt-8 px-12 py-5 rounded-2xl bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 text-slate-950 font-black text-2xl shadow-[0_20px_50px_rgba(245,158,11,0.6),0_6px_0_0_#92400E] flex items-center gap-4 transition-transform border-2 border-white/80 cursor-pointer"
          style={{ transform: `scale(${glowPulse})` }}
        >
          <span className="tracking-wider font-display font-black">EXPLORE LIVE AT KORE.MARKETS</span>
          <ArrowRight className="w-8 h-8 text-slate-950 stroke-[3]" />
        </div>

        {/* Institutional Features Highlights Row in Gold & Black */}
        <div className="mt-10 flex items-center gap-6 text-slate-200 font-mono text-xs">
          <div className="flex items-center gap-2 bg-black/80 px-4 py-2.5 rounded-xl border border-amber-500/30 backdrop-blur-md shadow-lg">
            <ShieldCheck className="w-4 h-4 text-amber-400" />
            <span className="text-amber-100 font-semibold">Zero Hallucinations</span>
          </div>
          <div className="flex items-center gap-2 bg-black/80 px-4 py-2.5 rounded-xl border border-amber-500/30 backdrop-blur-md shadow-lg">
            <Lock className="w-4 h-4 text-amber-400" />
            <span className="text-amber-100 font-semibold">Non-Custodial Multi-Chain</span>
          </div>
          <div className="flex items-center gap-2 bg-black/80 px-4 py-2.5 rounded-xl border border-amber-500/30 backdrop-blur-md shadow-lg">
            <Globe className="w-4 h-4 text-amber-400" />
            <span className="text-amber-100 font-semibold">Polymarket & Kalshi</span>
          </div>
          <div className="flex items-center gap-2 bg-black/80 px-4 py-2.5 rounded-xl border border-amber-500/30 backdrop-blur-md shadow-lg">
            <Award className="w-4 h-4 text-amber-400" />
            <span className="text-amber-100 font-semibold">30% Creator Rev Share</span>
          </div>
        </div>

        <div className="mt-6 text-[11px] font-mono text-amber-400/80 tracking-widest font-semibold">
          INVESTOR & PARTNERSHIP INQUIRIES &bull; KORE MARKETS PLATFORM 2026
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { ShieldCheck, CheckCircle2, Cpu, Database, Zap, Lock, Terminal } from 'lucide-react';

export const Scene2_DeterministicEngine: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Entrance animations
  const titleOpacity = interpolate(frame, [0, 20], [0, 1], { extrapolateRight: 'clamp' });
  const titleY = interpolate(frame, [0, 20], [30, 0], { extrapolateRight: 'clamp' });

  // Pipeline step reveals
  const step1 = spring({ frame: frame - 20, fps, config: { damping: 12 } });
  const step2 = spring({ frame: frame - 60, fps, config: { damping: 12 } });
  const step3 = spring({ frame: frame - 100, fps, config: { damping: 12 } });
  const step4 = spring({ frame: frame - 140, fps, config: { damping: 12 } });
  const step5 = spring({ frame: frame - 180, fps, config: { damping: 12 } });

  const evaluationPassed = frame > 200;

  // Exit transition (420 frames total)
  const exitOpacity = interpolate(frame, [395, 420], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const exitScale = interpolate(frame, [395, 420], [1, 1.05], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center p-12 select-none"
      style={{ opacity: exitOpacity, transform: `scale(${exitScale})` }}
    >
      {/* Top Section Badge */}
      <div
        className="flex items-center gap-2 px-5 py-2 rounded-full bg-amber-500/10 border border-amber-400/40 backdrop-blur-md mb-4"
        style={{ opacity: titleOpacity }}
      >
        <Lock className="w-4 h-4 text-amber-400" />
        <span className="text-xs font-mono font-black tracking-widest text-amber-300 uppercase">
          CORE ARCHITECTURAL PILLAR // ZERO-HALLUCINATION GUARANTEE
        </span>
      </div>

      {/* Main Heading & Non-Negotiable Rule */}
      <div
        className="text-center max-w-4xl"
        style={{ opacity: titleOpacity, transform: `translateY(${titleY}px)` }}
      >
        <h2 className="text-5xl font-black font-display text-white">
          The AI <span className="text-rose-400 underline decoration-rose-500/40">Never</span> Directly Trades.
        </h2>
        <p className="text-lg text-slate-300 mt-2 font-medium">
          Every AI proposal is mathematically verified by a <strong className="text-amber-400">Deterministic Risk Guardian</strong> before execution.
        </p>
      </div>

      {/* Interactive 5-Stage Execution Pipeline Graphic */}
      <div className="mt-8 grid grid-cols-5 gap-4 w-full max-w-6xl items-center">
        {/* Step 1: Orderbook Ingestion */}
        <div
          className="p-5 rounded-2xl bg-[#0B0D14] border border-amber-500/20 text-left relative shadow-xl"
          style={{ transform: `scale(${Math.max(0, step1)})` }}
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] font-mono font-black text-amber-400 uppercase">01 // INGESTION</span>
            <Database className="w-4 h-4 text-amber-400" />
          </div>
          <h4 className="font-bold text-white text-sm mb-1">Live Orderbooks</h4>
          <p className="text-xs text-slate-400 font-mono leading-relaxed">
            Real-time binary pricing & depth synced via Polymarket Gamma API.
          </p>
          <div className="mt-3 py-1 px-2 rounded bg-black/60 border border-amber-500/30 text-[10px] font-mono text-amber-300">
            YES: $0.62 · NO: $0.38
          </div>
        </div>

        {/* Step 2: AI Reasoning */}
        <div
          className="p-5 rounded-2xl bg-[#0B0D14] border border-amber-500/20 text-left relative shadow-xl"
          style={{ transform: `scale(${Math.max(0, step2)})` }}
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] font-mono font-black text-amber-400 uppercase">02 // AI ENGINE</span>
            <Cpu className="w-4 h-4 text-amber-400" />
          </div>
          <h4 className="font-bold text-white text-sm mb-1">Dual LLM Inference</h4>
          <p className="text-xs text-slate-400 font-mono leading-relaxed">
            Groq (Qwen 2.5) & Google Gemini compute implied statistical odds.
          </p>
          <div className="mt-3 py-1 px-2 rounded bg-black/60 border border-amber-500/30 text-[10px] font-mono text-amber-300">
            Model Prob: 76.2% (+14% Edge)
          </div>
        </div>

        {/* Step 3: Structured Proposal */}
        <div
          className="p-5 rounded-2xl bg-[#0B0D14] border border-amber-500/20 text-left relative shadow-xl"
          style={{ transform: `scale(${Math.max(0, step3)})` }}
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] font-mono font-black text-yellow-400 uppercase">03 // PROPOSAL</span>
            <Zap className="w-4 h-4 text-yellow-400" />
          </div>
          <h4 className="font-bold text-white text-sm mb-1">Structured Trade</h4>
          <p className="text-xs text-slate-400 font-mono leading-relaxed">
            Generates strict JSON schema with edge, confidence & size.
          </p>
          <div className="mt-3 py-1 px-2 rounded bg-black/60 border border-amber-500/30 text-[10px] font-mono text-yellow-300">
            BUY_YES · Size: $100.00
          </div>
        </div>

        {/* Step 4: The Deterministic Risk Guardian (Hero Element in Radiant Gold) */}
        <div
          className={`p-5 rounded-2xl border-2 text-left relative shadow-2xl transition-all ${
            evaluationPassed
              ? 'bg-amber-950/40 border-amber-400 glow-gold-box'
              : 'bg-[#0F1420] border-amber-400/80 glow-gold-box'
          }`}
          style={{ transform: `scale(${Math.max(0, step4)})` }}
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] font-mono font-black text-amber-300 uppercase">04 // RISK GUARDIAN</span>
            <ShieldCheck className="w-5 h-5 text-amber-400 animate-pulse" />
          </div>
          <h4 className="font-extrabold text-white text-sm mb-1">Mathematical Rules</h4>
          <p className="text-xs text-slate-300 font-mono leading-relaxed">
            Deterministic check: Pos Size &le; $100, Max Open &le; 5, VaR &le; 5%.
          </p>
          <div className="mt-3 py-1 px-2 rounded bg-black/60 border border-amber-500/40 text-[11px] font-mono font-black text-amber-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{evaluationPassed ? 'STATUS: PASSED (APPROVED)' : 'STATUS: AUDITING...'}</span>
          </div>
        </div>

        {/* Step 5: Ledger Execution & Audit */}
        <div
          className="p-5 rounded-2xl bg-[#0B0D14] border border-amber-500/20 text-left relative shadow-xl"
          style={{ transform: `scale(${Math.max(0, step5)})` }}
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-[10px] font-mono font-black text-amber-400 uppercase">05 // EXECUTION</span>
            <Terminal className="w-4 h-4 text-amber-400" />
          </div>
          <h4 className="font-bold text-white text-sm mb-1">Audit & Settlement</h4>
          <p className="text-xs text-slate-400 font-mono leading-relaxed">
            Position recorded to ledger with immutable reasoning audit event.
          </p>
          <div className="mt-3 py-1 px-2 rounded bg-black/60 border border-amber-500/30 text-[10px] font-mono text-amber-300">
            Filled + PnL: +$24.50 Gain
          </div>
        </div>
      </div>

      {/* Terminal Telemetry Banner */}
      <div
        className="mt-8 max-w-4xl w-full p-4 rounded-xl bg-black/90 border border-amber-500/30 font-mono text-xs flex items-center justify-between shadow-2xl"
        style={{ opacity: step5 }}
      >
        <div className="flex items-center gap-3">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
          <span className="text-slate-400">Sentinel Risk Engine Audit Result:</span>
          <span className="text-amber-300 font-bold">
            All 4 Invariant Checks PASSED [AGENT_STATUS: ACTIVE · SIZE: $100 &le; $100 · POSITIONS: 1 &le; 5]
          </span>
        </div>
        <div className="text-[11px] px-2.5 py-1 rounded bg-amber-500/20 text-amber-300 font-black border border-amber-500/40">
          ZERO HALLUCINATIONS
        </div>
      </div>
    </div>
  );
};

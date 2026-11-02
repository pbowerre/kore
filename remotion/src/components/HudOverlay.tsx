import React from 'react';
import { useCurrentFrame, staticFile } from 'remotion';
import { ShieldCheck, Activity, Radio } from 'lucide-react';

interface HudOverlayProps {
  currentPhase: string;
}

const PREDICTION_TICKERS = [
  { contract: 'FED RATE CUT 25BPS DEC', prob: '84%', change: '+3.2%', up: true },
  { contract: 'BTC > $100K BY Q4', prob: '71%', change: '+8.6%', up: true },
  { contract: 'ETH SOLANA FLIPPENING', prob: '18%', change: '-2.4%', up: false },
  { contract: 'US CPI < 2.5% ANNUAL', prob: '65%', change: '+1.8%', up: true },
  { contract: 'OPENAI GPT-5 RELEASE 2026', prob: '89%', change: '+4.1%', up: true },
  { contract: 'POLYMARKET VOL > $20B', prob: '92%', change: '+12.5%', up: true },
  { contract: 'SPACE-X STARSHIP ORBIT', prob: '78%', change: '+5.0%', up: true },
];

export const HudOverlay: React.FC<HudOverlayProps> = ({ currentPhase }) => {
  const frame = useCurrentFrame();

  const totalSeconds = (frame / 30).toFixed(2);
  const blink = frame % 30 < 15;
  const tickerOffset = (frame * 1.8) % 1800;

  return (
    <div className="absolute inset-0 pointer-events-none select-none z-50">
      {/* Corner Tech Brackets in Luxury Gold */}
      <div className="absolute top-6 left-6 w-8 h-8 border-t-2 border-l-2 border-amber-400/60" />
      <div className="absolute top-6 right-6 w-8 h-8 border-t-2 border-r-2 border-amber-400/60" />
      <div className="absolute bottom-14 left-6 w-8 h-8 border-b-2 border-l-2 border-amber-400/60" />
      <div className="absolute bottom-14 right-6 w-8 h-8 border-b-2 border-r-2 border-amber-400/60" />

      {/* Top Futuristic Telemetry Strip */}
      <header className="absolute top-6 inset-x-14 flex items-center justify-between text-xs font-mono text-slate-400">
        {/* Left: Brand Identity with Gold Accent */}
        <div className="flex items-center gap-3 bg-black/80 px-4 py-2 rounded-xl border border-amber-500/30 backdrop-blur-md shadow-[0_4px_20px_rgba(0,0,0,0.5)]">
          <img
            src={staticFile('kore-logo.jpg')}
            alt="KoreAI Logo"
            className="w-5 h-5 rounded object-cover border border-amber-400/70 shadow-[0_0_10px_#F59E0B]"
          />
          <div className="flex items-center gap-1.5 font-sans font-black text-sm text-white tracking-wider">
            <span>KORE</span>
            <span className="text-amber-400">/</span>
            <span>AI</span>
          </div>
          <span className="text-[10px] text-amber-300/80 font-mono pl-2 border-l border-amber-500/30">
            INVESTOR PITCH DECK
          </span>
        </div>

        {/* Center: Current Phase Badge in Luxury Gold */}
        <div className="flex items-center gap-2 bg-black/80 px-5 py-2 rounded-xl border border-amber-500/40 backdrop-blur-md shadow-[0_0_20px_rgba(245,158,11,0.15)]">
          <span className={`w-2 h-2 rounded-full ${blink ? 'bg-amber-400 shadow-[0_0_10px_#FBBF24]' : 'bg-amber-800'}`} />
          <span className="text-[11px] font-black tracking-widest text-amber-300 uppercase">
            {currentPhase}
          </span>
        </div>

        {/* Right: Quant System Metrics */}
        <div className="flex items-center gap-4 bg-black/80 px-4 py-2 rounded-xl border border-amber-500/30 backdrop-blur-md">
          <div className="flex items-center gap-1.5 text-slate-300">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
            <span className="text-[10px] text-amber-300 font-bold">RISK GUARDIAN::ACTIVE</span>
          </div>
          <div className="flex items-center gap-1.5 border-l border-white/10 pl-3">
            <Radio className="w-3.5 h-3.5 text-yellow-400 animate-pulse" />
            <span className="text-[10px] text-yellow-300">POLYMARKET GAMMA::LIVE</span>
          </div>
          <div className="border-l border-white/10 pl-3 text-[10px] text-slate-400">
            T+{totalSeconds}s
          </div>
        </div>
      </header>

      {/* Bottom Live Prediction Markets Ticker Tape */}
      <footer className="absolute bottom-0 inset-x-0 h-11 bg-black/95 border-t border-amber-500/30 flex items-center overflow-hidden z-50">
        <div className="px-4 h-full flex items-center bg-[#0B0D13] border-r border-amber-500/30 text-amber-400 text-xs font-mono font-black gap-2 z-10 shrink-0">
          <Activity className="w-4 h-4 text-amber-400 animate-pulse" />
          <span className="tracking-wide">ORDERBOOK RADAR:</span>
        </div>

        {/* Scrolling Tickers */}
        <div
          className="flex items-center gap-10 whitespace-nowrap text-xs font-mono will-change-transform"
          style={{ transform: `translateX(${-tickerOffset}px)` }}
        >
          {[...PREDICTION_TICKERS, ...PREDICTION_TICKERS, ...PREDICTION_TICKERS].map((t, idx) => (
            <div key={idx} className="flex items-center gap-2 text-slate-300">
              <span className="font-semibold text-white/95">{t.contract}</span>
              <span className="px-1.5 py-0.5 rounded bg-black/60 border border-amber-500/40 text-amber-300 font-bold">
                YES {t.prob}
              </span>
              <span className={t.up ? 'text-amber-400 font-bold' : 'text-rose-400 font-bold'}>
                {t.change}
              </span>
            </div>
          ))}
        </div>
      </footer>
    </div>
  );
};

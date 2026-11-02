import React from 'react';
import { interpolate, useCurrentFrame } from 'remotion';

export const CyberGridBackground: React.FC = () => {
  const frame = useCurrentFrame();

  // Floating ambient lighting coordinates
  const orb1X = Math.sin(frame / 60) * 130;
  const orb1Y = Math.cos(frame / 50) * 90;
  const orb2X = Math.cos(frame / 70) * 160;
  const orb2Y = Math.sin(frame / 55) * 110;

  // Grid forward flow animation
  const gridOffset = (frame * 1.5) % 80;

  return (
    <div className="absolute inset-0 bg-[#05070A] overflow-hidden pointer-events-none select-none">
      {/* Dynamic Radial Ambient Gold Glows */}
      <div
        className="absolute w-[850px] h-[850px] rounded-full blur-[170px] opacity-25"
        style={{
          background: 'radial-gradient(circle, #E6AA57 0%, #B45309 40%, transparent 70%)',
          top: `calc(12% + ${orb1Y}px)`,
          left: `calc(18% + ${orb1X}px)`,
        }}
      />
      <div
        className="absolute w-[750px] h-[750px] rounded-full blur-[160px] opacity-20"
        style={{
          background: 'radial-gradient(circle, #F59E0B 0%, #78350F 50%, transparent 70%)',
          bottom: `calc(8% + ${orb2Y}px)`,
          right: `calc(12% + ${orb2X}px)`,
        }}
      />
      <div
        className="absolute w-[650px] h-[650px] rounded-full blur-[150px] opacity-15"
        style={{
          background: 'radial-gradient(circle, #FEF08A 0%, #D97706 45%, transparent 70%)',
          top: '38%',
          right: '32%',
        }}
      />

      {/* Futuristic Cyber Gold Perspective Grid (Floor) */}
      <div
        className="absolute inset-x-0 bottom-0 h-[62%] opacity-25"
        style={{
          perspective: '600px',
          perspectiveOrigin: '50% 0%',
        }}
      >
        <div
          className="w-full h-[200%] origin-top"
          style={{
            transform: 'rotateX(75deg)',
            backgroundImage: `
              linear-gradient(to right, rgba(245, 158, 11, 0.22) 1px, transparent 1px),
              linear-gradient(to bottom, rgba(245, 158, 11, 0.22) 1px, transparent 1px)
            `,
            backgroundSize: '80px 80px',
            backgroundPosition: `0px ${gridOffset}px`,
          }}
        />
        {/* Floor Gradient Vignette */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#05070A] via-transparent to-[#05070A]" />
      </div>

      {/* Top Subtle Sky Grid with warm amber tint */}
      <div
        className="absolute inset-x-0 top-0 h-[40%] opacity-10"
        style={{
          perspective: '500px',
          perspectiveOrigin: '50% 100%',
        }}
      >
        <div
          className="w-full h-[200%] origin-bottom"
          style={{
            transform: 'rotateX(-75deg)',
            backgroundImage: `
              linear-gradient(to right, rgba(254, 240, 138, 0.18) 1px, transparent 1px),
              linear-gradient(to top, rgba(254, 240, 138, 0.18) 1px, transparent 1px)
            `,
            backgroundSize: '60px 60px',
          }}
        />
      </div>

      {/* Subtle Quant Gold Data Nodes / Floating Particles */}
      {[...Array(12)].map((_, i) => {
        const posX = (i * 163 + 50) % 1920;
        const initialY = (i * 237 + 100) % 1080;
        const posY = (initialY - frame * (0.4 + (i % 3) * 0.2)) % 1080;
        const opacity = interpolate(Math.sin((frame + i * 20) / 30), [-1, 1], [0.2, 0.6]);

        return (
          <div
            key={i}
            className="absolute flex items-center gap-2 font-mono text-[10px] text-amber-400/50 pointer-events-none"
            style={{
              left: `${posX}px`,
              top: `${posY < 0 ? posY + 1080 : posY}px`,
              opacity,
            }}
          >
            <div className="w-1.5 h-1.5 rounded-full bg-amber-400/80 shadow-[0_0_8px_#F59E0B]" />
            <span className="tracking-widest opacity-85 font-semibold text-amber-300/80">
              {i % 4 === 0 && 'ALPHA_EDGE::+15.4%'}
              {i % 4 === 1 && 'GAMMA_API::SYNCED'}
              {i % 4 === 2 && 'RISK_VAR::PASSED'}
              {i % 4 === 3 && 'POLY::YES_0.76'}
            </span>
          </div>
        );
      })}

      {/* Dark Vignette border framing */}
      <div className="absolute inset-0 bg-radial-vignette pointer-events-none shadow-[inset_0_0_140px_rgba(0,0,0,0.9)]" />
    </div>
  );
};

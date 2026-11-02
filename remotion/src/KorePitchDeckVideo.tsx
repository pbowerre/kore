import React from 'react';
import { Sequence, Audio, staticFile, useCurrentFrame } from 'remotion';
import { CyberGridBackground } from './components/CyberGridBackground';
import { HudOverlay } from './components/HudOverlay';
import { Scene1_MarketDisruption } from './scenes/Scene1_MarketDisruption';
import { Scene2_DeterministicEngine } from './scenes/Scene2_DeterministicEngine';
import { Scene3_MultiAgentSuite } from './scenes/Scene3_MultiAgentSuite';
import { Scene4_PlatformExperience } from './scenes/Scene4_PlatformExperience';
import { Scene5_FlywheelAndMonetization } from './scenes/Scene5_FlywheelAndMonetization';
import { Scene6_PitchVisionAndCTA } from './scenes/Scene6_PitchVisionAndCTA';

export const KorePitchDeckVideo: React.FC = () => {
  const frame = useCurrentFrame();

  // Dynamic phase title based on current time (80s / 2400 frames total)
  let currentPhase = '01 // THE MARKET EXPLOSION';
  if (frame >= 2100) {
    currentPhase = '06 // VISION & CALL TO ACTION';
  } else if (frame >= 1740) {
    currentPhase = '05 // FLYWHEEL & SAAS TIERS';
  } else if (frame >= 1260) {
    currentPhase = '04 // WORKSPACE & AUDIT TRANSPARENCY';
  } else if (frame >= 780) {
    currentPhase = '03 // MULTI-AGENT QUANT NETWORK';
  } else if (frame >= 360) {
    currentPhase = '02 // DETERMINISTIC RISK GUARDIAN';
  }

  return (
    <div className="w-full h-full relative overflow-hidden bg-[#05070A] font-sans select-none text-white">
      {/* Persistent Dynamic Cyber Perspective Grid */}
      <CyberGridBackground />
      {/* Persistent Institutional HUD Overlay & Predictive Ticker */}
      <HudOverlay currentPhase={currentPhase} />

      {/* ElevenLabs Voiceover Audio Track (Synchronized to 1m 17s) */}
      <Audio src={staticFile('voiceover.mp3')} volume={1.2} />

      {/* Optional Background Music Track (Uncomment once bgm.mp3 is placed in remotion/public/) */}
      <Audio src={staticFile('music.mp3')} volume={0.07} loop />

      {/* Scene 1: The Market Disruption & Dilemma (0s - 12s = 360 frames) */}
      <Sequence from={0} durationInFrames={360} name="MarketDisruption">
        <Scene1_MarketDisruption />
      </Sequence>

      {/* Scene 2: Deterministic Risk Guardian & 5-Stage Pipeline (12s - 26s = 420 frames) */}
      <Sequence from={360} durationInFrames={420} name="DeterministicEngine">
        <Scene2_DeterministicEngine />
      </Sequence>

      {/* Scene 3: The 5 Autonomous Specialist Agents (26s - 42s = 480 frames) */}
      <Sequence from={780} durationInFrames={480} name="MultiAgentSuite">
        <Scene3_MultiAgentSuite />
      </Sequence>

      {/* Scene 4: Live Terminal Audit & Natural Language Creator (42s - 58s = 480 frames) */}
      <Sequence from={1260} durationInFrames={480} name="PlatformExperience">
        <Scene4_PlatformExperience />
      </Sequence>

      {/* Scene 5: SaaS Subscription Tiers ($40 & $100) & Flywheel (58s - 70s = 360 frames) */}
      <Sequence from={1740} durationInFrames={360} name="FlywheelAndMonetization">
        <Scene5_FlywheelAndMonetization />
      </Sequence>

      {/* Scene 6: Vision & Investor Call to Action (70s - 80s = 300 frames) */}
      <Sequence from={2100} durationInFrames={300} name="PitchVisionAndCTA">
        <Scene6_PitchVisionAndCTA />
      </Sequence>
    </div>
  );
};

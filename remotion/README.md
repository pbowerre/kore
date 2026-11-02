# KoreAI — Official Remotion Pitch Deck Video

An institutional-grade, cinematic 50-second pitch deck video designed for investors, partners, and prediction market quants.

---

## 🎬 Video Overview

- **Composition ID**: `KorePitchDeck`
- **Resolution**: 1920 × 1080 (Full HD 1080p, 16:9)
- **Frame Rate**: 30 FPS
- **Duration**: 1500 Frames (50.00 Seconds)
- **Theme**: Institutional Cybernetic Quant Terminal (Neon Emerald, Cyber Gold, Quant Cyan, Dark Carbon)

---

## 🚀 Quick Start Commands

Run all commands from within the `remotion` directory:

### 1. Launch Interactive Studio Preview
```bash
cd remotion
npm run preview
# or: npm start
```
*Opens the Remotion Studio in your browser at `http://localhost:3000` with frame scrubbing, layer inspection, and live playback.*

### 2. Render Full MP4 Video
```bash
cd remotion
npm run render
# or: npx remotion render src/index.ts KorePitchDeck out/kore-pitchdeck.mp4
```

### 3. Render a Single Still Frame
```bash
npx remotion still src/index.ts KorePitchDeck out/frame-hero.png --frame=360
```

---

## 📊 Scene Breakdown & Pitch Deck Storyline

| Scene | Frames | Time | Key Pitch Focus & Visuals |
| :--- | :--- | :--- | :--- |
| **Scene 1: The Market Explosion & Bottleneck** | `0 – 210` | `0s – 7s` | **Problem & TAM:** The $10B+ prediction market explosion (Polymarket, Kalshi). Why 99% of manual traders lose (human latency, spread fragmentation). Why generic AI bots fail (unbounded hallucinations). **The Solution:** Enter KoreAI. |
| **Scene 2: The Deterministic Risk Guardian** | `210 – 480` | `7s – 16s` | **Core Architecture:** *"The AI Never Directly Trades."* Live 5-stage pipeline breakdown: Ingestion &rarr; LLM Reasoning &rarr; Structured Proposal &rarr; **Deterministic Risk Guardian** (Mathematical invariant checks: VaR &le; 5%, Position ceiling &le; $100, Drawdown &le; 15%) &rarr; Execution & Audit. |
| **Scene 3: The Specialized Multi-Agent Network** | `480 – 780` | `16s – 26s` | **The 5 Autonomous Specialist Bots:** Interactive showcase of **Kore Arbitrage Sentinel** (76.4% win rate), **Alpha Momentum Trader**, **Mean-Reversion Tactician**, **Nexus Market Intelligence**, and **Sentinel Risk Guardian**. |
| **Scene 4: Platform Experience & Live Audit** | `780 – 1080` | `26s – 36s` | **Institutional Product:** Real-time terminal log stream (`MARKET_SCANNED`, `TRADE_PROPOSED`, `RISK_CHECK PASS`, `TRADE_EXECUTED`), Natural Language Quant Bot Creator (plain-English synthesis), and Non-Custodial Multi-Chain Portfolio Ledger. |
| **Scene 5: Flywheel & Monetization Tiers** | `1080 – 1320` | `36s – 44s` | **Business Model:** 3 Tiers (Free $0/mo, Premium $10/mo, Premium Plus $20/mo) + The Quant Creator Marketplace (Creators monetize bots with **30% revenue share** from community followers) + 0.5% protocol surcharge. |
| **Scene 6: The Vision & Investor Call to Action** | `1320 – 1500` | `44s – 50s` | **Closing Call to Action:** High-energy warp speed rays, glowing Kore logo, live platform link `kore.markets`, and partnership inquiry badge. |

---

## 🎵 Adding Audio / Voiceover

If you have a background soundtrack or voiceover file:
1. Place your audio files in `remotion/public/`:
   - `remotion/public/voiceover.mp3`
   - `remotion/public/music.mp3`
2. In `src/KorePitchDeckVideo.tsx`, you can add:
```tsx
import { Audio, staticFile } from 'remotion';

// Inside KorePitchDeckVideo:
<Audio src={staticFile('voiceover.mp3')} volume={1.0} />
<Audio src={staticFile('music.mp3')} volume={0.15} />
```

---

## 🛠️ Tech Stack
- **Remotion v4** (Kinetic typography, spring physics, frame interpolation)
- **Tailwind CSS v3** (`@remotion/tailwind` with custom quant color palette)
- **TypeScript & React 19**
- **Lucide React** (Institutional quant & crypto telemetry icons)

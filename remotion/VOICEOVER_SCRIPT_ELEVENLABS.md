# KoreAI — Official 1m 17s ElevenLabs Voiceover & Audio Guide

This script and timing guide is synchronized to match the exact visual timestamps and frame transitions of the **KoreAI Pitch Deck Remotion Video** (`KorePitchDeck`, 2,400 frames @ 30 FPS = 80.00 seconds, matching your 1 minute 17 second voiceover + 3s outro padding).

---

## 🎙️ Recommended ElevenLabs Settings

* **Voice Model:** Eleven Multilingual v2 or Eleven Turbo v2.5
* **Top Recommended Voices:**
  * **"Adam"** (Authoritative, deep, institutional, confident venture pitch tone)
  * **"George"** (British, sophisticated, high-finance / Bloomberg terminal tone)
  * **"Brian"** (Modern tech founder, dynamic and crisp)
* **Voice Settings:**
  * **Stability:** `50% – 55%` (Maintains confident, measured cadence)
  * **Clarity + Similarity:** `80% – 85%` (Ensures crystal clear pronunciation of quant terminology like "VaR", "Arbitrage", "CLOB")
  * **Style Exaggeration:** `15%` (Adds executive conviction without distortion)
  * **Speaker Boost:** `ON`

---

## 📜 Full Timed Broadcast Script (Synchronized to 1m 17s / 2,400 Frames)

> *The voiceover audio file is loaded from [remotion/public/voiceover.mp3](file:///c:/Users/HP/Desktop/koremarkets/remotion/public/voiceover.mp3) and automatically synchronized with the 6 visual scenes.*

---

### [00:00 – 00:12] Scene 1: The Market Explosion & The Dilemma
*(Frames 0 – 360 | Visual: Prediction Markets Are Exploding. Manual Trading Is Dead. $10B+ Volume)*

> "Prediction markets have exploded past ten billion dollars in trading volume. But manual trading is dead. Humans can’t compete with twenty-four-seven market volatility, and generic AI bots hallucinate trades that wipe out capital. Enter Kore AI."

---

### [00:12 – 00:26] Scene 2: The Core Architecture — Deterministic Risk Guardian
*(Frames 360 – 780 | Visual: The AI Never Directly Trades. 5-Stage Pipeline: Ingestion ➔ LLM ➔ Proposal ➔ Risk Guardian ➔ Execution)*

> "Our core architectural breakthrough? The AI never directly trades. Every single proposal from our dual-L-L-M engine must pass through our deterministic Risk Guardian—mathematically enforcing position limits and portfolio value-at-risk bounds before execution."

---

### [00:26 – 00:42] Scene 3: The Specialized Multi-Agent Network
*(Frames 780 – 1260 | Visual: 5 Autonomous Agents: Arbitrage Sentinel, Momentum Trader, Mean-Reversion, Nexus Intelligence, Risk Guardian)*

> "Not just one bot. A collaborative fleet of five specialized agents. From cross-protocol spread arbitrage between Polymarket and Kalshi, to real-time momentum, sentiment reversions, and macro orderbook intelligence auditing the market non-stop."

---

### [00:42 – 00:58] Scene 4: Live Terminal & Natural Language Bot Creator
*(Frames 1260 – 1740 | Visual: Live Audit Stream, Plain-English Quant Strategy Synthesis, Multi-Chain EVM Portfolio Ledger)*

> "Experience institutional transparency. Watch live reasoning logs stream in real time. Or build your own quant strategy in ten seconds—just by typing plain English into our natural language wizard. All settled non-custodially on-chain."

---

### [00:58 – 01:10] Scene 5: SaaS Subscriptions & The Creator Flywheel
*(Frames 1740 – 2100 | Visual: Free $0/mo, Premium $40/mo, Premium Plus $100/mo, Creator Flywheel 30% Rev Share)*

> "A compounding business model. SaaS tiers from forty dollars to one hundred dollars per month, paired with a quant creator marketplace where top strategy builders earn thirty percent of follower trading profits."

---

### [01:10 – 01:20] Scene 6: The Vision & Call To Action
*(Frames 2100 – 2400 | Visual: Radiant Gold KoreAI Logo, Warp Rays, EXPLORE LIVE AT KORE.MARKETS)*

> "Zero hallucinations. Institutional alpha. Non-custodial freedom. Trade the future of prediction markets today at Kore dot markets."

---

## 🎵 Background Music Selection Guide

For an institutional, high-stakes FinTech / Quant pitch deck, the background music makes all the difference.

### 1. The Ideal Sonic Signature
* **Genre:** **Cinematic Ambient Cyberpunk / Dark Melodic Minimal Techno / High-Tech Pulse**
* **Vibe:** Confident, calculated, stealthy, futuristic, institutional. Think *Hans Zimmer ("Interstellar / Time" pulse)* meets *The Social Network soundtrack (Trent Reznor & Atticus Ross)* meets *Bloomberg Quant Terminal*.
* **What to Avoid:**
  * ❌ No cheesy corporate acoustic ukulele or clapping ("infomercial" music).
  * ❌ No loud aggressive dubstep or heavy vocal EDM that distracts from the pitch.
  * ❌ No sleepy low-energy elevator music.

### 2. Musical Structure & Specifications
* **Tempo:** **118 – 124 BPM** (or a steady 60 BPM half-time arpeggio).
* **Instrumentation:** Deep analog sub-bass, filtered rolling synthesizer arpeggios (16th notes), subtle clockwork hi-hats (mimicking high-frequency matching engine order books), and dark atmospheric pads.
* **Volume Level:** **15% to 18% (-14dB to -16dB)** relative to the voiceover (100% / 0dB). The voiceover must sit cleanly and effortlessly on top.

### 3. Recommended Royalty-Free Search Queries
You can find ideal royalty-free tracks on **Pixabay Music** (free commercial use), **YouTube Audio Library**, or **Epidemic Sound / Artlist**:

| Platform | Best Search Keywords |
| :--- | :--- |
| **Pixabay Music** *(Free)* | `"dark minimal tech"`, `"cyberpunk ambient"`, `"crypto fintech"`, `"cinematic electronic pulse"`, `"technology future"` |
| **YouTube Audio Library** *(Free)* | Genre: `Dance & Electronic`, Mood: `Dark` or `Dramatic`, Instrument: `Synthesizer` |
| **Artlist / Epidemic Sound** | Filter by: `High-Tech`, `Technology`, `Venture Capital`, `Finance`, `Dark Electro Ambient` |

---

## 🎧 How to Enable Background Music in Remotion

1. Download your preferred audio track as an MP3.
2. Place it in: `remotion/public/bgm.mp3`
3. In `src/KorePitchDeckVideo.tsx`, uncomment the background music line:
   ```tsx
   {/* Voiceover Track (100% Volume) */}
   <Audio src={staticFile('voiceover.mp3')} volume={1.0} />

   {/* Background Ambient Track (16% Volume ducked under speech) */}
   <Audio src={staticFile('bgm.mp3')} volume={0.16} loop />
   ```
4. Run `npm run preview` to listen and verify the blend in real time!


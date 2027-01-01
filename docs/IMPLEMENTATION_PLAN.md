# 5-Phase Implementation Plan (Antigravity Execution Guide)

Execute phases sequentially on dedicated feature branches (`feat/phase-1-...` through `feat/phase-5-...`). Do not advance to the next phase until all Acceptance Criteria pass.

## Phase 1: Local Lossless Core & Minimum Playable Loop
**Branch**: `feat/phase-1-local-core`
**Goal**: Scan local FLAC/WAV/M4A folders into `node:sqlite`, stream with exact HTTP `206`, and play through a clean React shelf + basic platter.

### Tasks
1. Initialize `pnpm` monorepo (`packages/shared`, `apps/server`, `apps/web`) with strict TypeScript configs.
2. Implement `packages/shared/src/types.ts` (`RecordAlbum`, `Track`, `AudioQuality`, `TurntableHardwareState`).
3. Build `apps/server`:
   - `db/client.ts` & `db/schema.ts` using built-in `node:sqlite` (`DatabaseSync`, WAL mode, portable `relative_path`).
   - `scanner/localScanner.ts` using `music-metadata` + folder-based grouping for tagless WAVs + `cover.jpg`/`folder.png` fallback + SHA-1 raw cover disk cache + `chokidar` watcher.
   - `scanner/sideSplitter.ts` to auto-split albums >22 min into Side A / Side B.
   - `routes/stream.ts` with strict HTTP `Range` → `206 Partial Content`, CORS headers, and `ffmpeg` ALAC lossless transcode fallback.
4. Build Phase 1 `apps/web` shell:
   - `AudioEngine.ts` singleton (`<audio crossOrigin="anonymous">` + `AudioContext` resume on gesture).
   - `RecordShelf.tsx` (`@dnd-kit/core`) + droppable platter + real-time `QualityPanel.tsx` (format, bit depth, sample rate, bitrate).

### Acceptance Criteria
- `curl -i -H "Range: bytes=0-1023" http://localhost:3001/api/stream/local/<id>` returns `206 Partial Content`, `Content-Range`, `Accept-Ranges: bytes`, and `Access-Control-Allow-Origin: *`.
- Tagless WAV folder with `cover.jpg` scans cleanly into one `RecordAlbum`.
- Dragging an album onto the platter plays audio and seeking works smoothly without glitches.

---

## Phase 2: Hyper-Realistic 3D Turntable & Tactile Physics
**Branch**: `feat/phase-2-3d-turntable`
**Goal**: Replace the Phase 1 placeholder platter with a museum-grade 3D turntable in React Three Fiber + Drei.

### Tasks
1. Install `three`, `@types/three`, `@react-three/fiber`, `@react-three/drei`, `@use-gesture/react`, `react-knob-headless`, `framer-motion`.
2. Build 3D turntable scene (`apps/web/src/components/turntable3d/`):
   - **Plinth**: Switchable Brushed Silver Aluminum / Satin Walnut PBR finishes + studio `Environment` lighting + `ContactShadows`.
   - **Machined Platter**: Continuous angular velocity physics in `useFrame` (33⅓ & 45 RPM, startup torque ramp, inertial coast-down) + rim strobe dots + warm red strobe lamp.
   - **Vinyl Disc**: Anisotropic `MeshPhysicalMaterial` with procedural micro-groove normal map, track-proportional radial lead-gap bands, matte paper center label, and 3D Side A ↔ Side B flip animation.
   - **Tonearm Assembly**: Gimbal, counterweight, S-tube, headshell, stylus target light; synchronized to cumulative side playback progress via ref/mesh rotation; interactive pointer-drag needle drop & scrubbing with live track/time HUD.
   - **Hinged Acrylic Dust Cover**: Smooth open/close spring animation.
   - Support optional custom Blender `.glb` mesh overrides in `apps/web/public/models/`.
3. Build Tactile Control Deck:
   - `react-knob-headless` rotary Volume pot & Pitch fader (±8% coupled to platter speed & `audio.playbackRate`).
   - Physical Power toggle, Start/Stop button, 33/45 RPM selector, Cueing Lever, Auto-Return toggle.
4. Add Gatefold Jacket & Paper Inner-Sleeve unboxing animation (`framer-motion`) when picking an album from the shelf.

### Acceptance Criteria
- Smooth 60fps+ rendering with zero React re-renders during platter spin or tonearm tracking.
- Pausing/starting platter ramps velocity smoothly without ever snapping to 0°.
- Dragging the tonearm directly onto Track 3 seeks cleanly and lands the needle in the corresponding radial band.

---

## Phase 3: Mechanical Foley, Run-Out Groove & Analog VU Meters
**Branch**: `feat/phase-3-foley-and-vu`
**Goal**: Complete the acoustic and visual feedback loop so every switch, drop, and level meter feels physically alive.

### Tasks
1. Integrate `howler.js` Foley SFX bus (`apps/web/src/audio/FoleyEngine.ts`):
   - Wire power clunk, 33/45 switch click, dust cover thud, inner-sleeve paper slide, platter drop thump, cueing lever, and stylus touchdown.
2. Implement **Run-Out Groove Loop**:
   - When the final track on Side A/B ends and `autoReturn` is off, keep the platter spinning and loop a subtle 1.8s rhythmic run-out groove clip (`shhh-pop`) until the user lifts the tonearm.
3. Implement **Stereo Analog VU Meters** (`apps/web/src/components/VUMeter.tsx`):
   - Wire L/R `ChannelSplitterNode` → dual `AnalyserNode` RMS calculation.
   - Implement IEC 60268-17 2nd-order critically-damped needle ballistics ($T_{99} \approx 350\text{ms}$, direct DOM/Canvas updates in `rAF`, zero `setState`), warm backlit dial, and click-to-reset peak LEDs.
4. Add opt-in **Analog FX Controls** (strictly bypassed by default):
   - Toggleable vinyl surface crackle loop (`crackleGain`, -42 to -32 dB, active only when needle is on spinning wax) and subtle preamp warmth curve.

### Acceptance Criteria
- Pure Direct mode passes audio bit-transparently with zero audible artifacts.
- VU needles move smoothly with authentic analog damping and zero frame jank.
- Every hardware switch and needle drop plays a crisp, balanced mechanical sound.

---

## Phase 4: NetEase Adapter, MusicBrainz Pressing Enrichment & Ambient Color
**Branch**: `feat/phase-4-netease-and-enrichment`
**Goal**: Add NetEase Cloud Music as a unified vinyl source and enrich local records with authentic pressing metadata and ambient lighting.

### Tasks
1. Implement `apps/server/src/adapters/netease/` using `@mf-creations/neteasecloudmusicapi`:
   - QR code login (`/login/qr/key`, `/login/qr/create`, `/login/qr/check`) with local encrypted Cookie persistence.
   - Map subscribed albums (`/album/sublist`) and playlists (`/user/playlist`) into `RecordAlbum` (with vinyl pressing disc-split cap for long playlists).
   - On-demand `/song/url/v1` resolution (`lossless`/`hires`), `freeTrialInfo` flagging, and `/api/stream/netease/:id` proxy with full `Range`/`206` forwarding + automatic 403 URL refresh.
2. Integrate `Borewit/musicbrainz-api` (rate-limited background enricher) to optionally fetch catalog numbers, record labels, and physical Side A/B splits for local albums.
3. Integrate `fast-average-color-node` to store each album's dominant color for subtle plinth/desk ambient lighting and optional custom colored vinyl pressings.

### Acceptance Criteria
- NetEase albums appear on the same shelf, drag onto the same 3D platter, support needle-drop seeking (`206`), and drive the stereo VU meters without CORS errors.
- 30-second VIP trial tracks clearly display a non-intrusive badge in the quality panel.

---

## Phase 5: Desktop Polish (PWA → Optional Electron & Bit-Perfect `mpv`)
**Branch**: `feat/phase-5-desktop-polish`
**Goal**: Turn the local web app into a daily-driver desktop instrument on both Windows and macOS.

### Tasks
1. Add `vite-plugin-pwa` manifest & icons so Chrome/Edge installs the turntable as a chromeless standalone desktop window, paired with a lightweight local autostart script for the Fastify server.
2. *(Optional)* Wrap in Electron once UX is finalized (using Electron's built-in Node 22+ `node:sqlite`, requiring zero native rebuilds).
3. *(Optional Pro Tier)* Implement `MpvPlaybackDriver` via `mpv` JSON IPC for true WASAPI Exclusive (Windows) / CoreAudio Hog Mode (macOS) Bit-Perfect Hi-Res playback.

### Acceptance Criteria
- Opens like a native desktop app with zero browser chrome, remembers last played record/hardware finish, and runs identically on Windows and macOS.

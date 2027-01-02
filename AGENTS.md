---
description: Hyper-realistic audiophile personal vinyl turntable workspace rules, architecture invariants, and Antigravity execution workflow.
---

# Project: Personal Audiophile Vinyl Turntable (`vinyl-player`)

## 1. North Star & Design Philosophy
Build a personal digital record player that feels indistinguishable from owning a high-end physical hi-fi turntable (referencing the industrial precision of Technics SL-1200G, Rega Planar, Braun Atelier, and McIntosh). Every visual material, physical motion, acoustic detail, and tactile interaction must honor real turntable mechanics—without ever compromising lossless audio fidelity.

## 2. Non-Negotiable Technical Invariants
1. **Zero Native C++ Addon Friction**:
   - Require **Node.js 22.13+** and use built-in `node:sqlite` (`DatabaseSync` with `PRAGMA journal_mode = WAL`).
   - Do **NOT** install `better-sqlite3`, `sqlite3`, or `sharp` (they break cross-platform Windows/macOS and Electron ABI packaging).
   - Cache extracted album covers as original binary files (`.jpg` / `.png` / `.webp`) deduplicated by SHA-1 hash.
2. **Portable Cross-Platform Paths**:
   - Never store raw OS-specific absolute paths in the `tracks` table. Store `root_id` + POSIX-normalized `relative_path` so databases migrate cleanly between Windows and macOS.
3. **Universal HTTP `206 Partial Content` & CORS**:
   - **Both** local streams (`/api/stream/local/:id`) and proxied NetEase streams (`/api/stream/netease/:id`) MUST honor `Range` headers, return `206 Partial Content`, `Accept-Ranges: bytes`, `Content-Range`, and `Access-Control-Allow-Origin: *`.
   - Frontend `<audio>` elements MUST set `crossOrigin="anonymous"` so Web Audio `AnalyserNode` never outputs silent zeros.
4. **ALAC & Format Compatibility**:
   - Chromium/Electron does NOT natively decode ALAC (`.m4a`) or AIFF. Detect them during scanning (`needsTranscode = true`), transcode via `ffmpeg` into a disk-cached lossless FLAC (LRU-bounded), and serve via the standard HTTP `206 Partial Content` byte-range handler so needle-drop seeking always works.
   - Support tagless DAW-exported WAV files via folder-based album grouping and `cover.jpg` / `folder.png` fallback.
5. **60/120fps Physics Without React Re-Render Jank**:
   - Never store high-frequency platter angle, tonearm angle, or VU needle deflection in React `useState`.
   - Drive continuous rotation and needle ballistics directly via Three.js `useFrame`, Web Animations API (`playbackRate` ramping), or direct DOM `ref.current.style.transform` inside `requestAnimationFrame`.
6. **Pure Signal Path by Default**:
   - The main Web Audio playback bus MUST remain bit-transparent (zero forced EQ/distortion). Analog warmth, vinyl surface crackle, and physical groove coloration are strictly **opt-in** parallel/toggleable controls.
7. **Strict Source Isolation**:
   - Frontend code MUST ONLY consume unified `RecordAlbum` and `Track` types from `packages/shared`.
   - All NetEase Cloud Music logic lives exclusively inside `apps/server/src/adapters/netease/` using `@mf-creations/neteasecloudmusicapi` (never the archived `NeteaseCloudMusicApiEnhanced/api-enhanced`).

## 3. Repository Layout
```text
vinyl-player/
├── AGENTS.md                         # Always-active workspace rules (this file)
├── .agents/rules/
│   ├── turntable-3d-and-physics.md   # Scoped rules for 3D rendering, shaders, physics & UI
│   └── audio-engine-and-backend.md   # Scoped rules for Fastify, node:sqlite, streaming & Web Audio
├── docs/
│   ├── ARCHITECTURE.md               # Monorepo layout, shared TS types, SQLite DDL, REST API
│   ├── REALISM_AND_PHYSICS.md        # Industrial design, Foley sound map, physics math & ballistics
│   ├── GITHUB_PLUGINS.md             # Verified GitHub libraries, shaders, audio & metadata plugins
│   └── IMPLEMENTATION_PLAN.md        # 5-phase execution roadmap with acceptance gates
├── packages/shared/                  # Shared TypeScript contracts & Zod schemas
└── apps/
    ├── server/                       # Node.js 22.13+ + Fastify + node:sqlite
    ├── web/                          # React 19 + Vite + TS + Three.js + R3F + Drei + Web Audio + CSS
    └── desktop/                      # Electron native macOS / Windows desktop wrapper
```

## 4. Antigravity Execution Workflow
- **Read Before Coding**: Before starting any phase, read the relevant section of `docs/IMPLEMENTATION_PLAN.md`, `docs/ARCHITECTURE.md`, and `docs/REALISM_AND_PHYSICS.md`.
- **Branch Discipline**: Implement each phase or major feature on its own feature branch (e.g., `feat/phase-1-local-core`, `feat/phase-2-3d-turntable`) for clean review before merging to `main`.
- **Verification Gate**: Before reporting any phase complete, run `pnpm typecheck`, `pnpm lint`, and phase-specific verification checks (e.g., `curl -I -H "Range: bytes=0-1023"` returning `206 Partial Content` for audio streaming).
- **Scoped Rules**: Follow `.agents/rules/turntable-3d-and-physics.md` for all frontend visual/physics work and `.agents/rules/audio-engine-and-backend.md` for all server/audio engine work.

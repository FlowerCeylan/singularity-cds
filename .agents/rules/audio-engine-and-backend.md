---
trigger: glob
globs:
  - "apps/server/**"
  - "packages/shared/**"
  - "apps/web/src/audio/**"
description: Backend streaming (206 Range), node:sqlite storage, local lossless scanning, NetEase adapter isolation, and Web Audio signal chain rules.
---

# Backend & Audio Engine Rules

## 1. Database (`node:sqlite`)
- Use `import { DatabaseSync } from 'node:sqlite'` (Node.js 22.13+).
- Enable `PRAGMA journal_mode = WAL;` and `PRAGMA foreign_keys = ON;` on startup.
- Store paths as `(root_id, relative_path)` with forward slashes (`/`) only; resolve to native OS paths at runtime via `path.resolve(rootAbsPath, ...relativePath.split('/'))`.
- Track `mtime_ms` and `file_size` per file so rescans skip unchanged tracks instantly.

## 2. Local Lossless Scanner & Metadata Enrichment
- Use `music-metadata` (`parseFile(path, { duration: true })`) to read true `sampleRate`, `bitsPerSample`, `bitrate`, `codec`, and embedded cover art.
- **Tagless WAV Fallback**: When `common.album` is empty (common for DAW exports), group tracks by parent folder name and detect `cover.{jpg,jpeg,png,webp}` or `folder.{jpg,jpeg,png}` in that directory.
- **Side A / Side B Splitting**: Automatically partition album tracks into Side A and Side B when total duration exceeds ~22 minutes (splitting near the midpoint without breaking tracks).
- **Optional Pressing Enrichment**: Optionally query `musicbrainz-api` (with proper rate-limited `User-Agent`) to enrich catalog numbers, record labels, pressing year, and real vinyl Side A/B layouts, caching results in SQLite.
- **Color Palette Extraction**: Extract dominant cover colors via `fast-average-color-node` (or browser `fast-average-color`) and store hex values on the album record for dynamic turntable ambient lighting.

## 3. HTTP `206 Partial Content` Streaming & ALAC Fallback
- `/api/stream/local/:id` MUST parse `Range: bytes=start-end`, validate bounds (`416` on invalid range), and stream with `206 Partial Content`, `Content-Range`, `Accept-Ranges: bytes`, `Content-Length`, and `Access-Control-Allow-Origin: *`.
- When `track.needsTranscode === true` (e.g., local ALAC `.m4a` which Chromium cannot decode), spawn `ffmpeg -i <file> -f flac -` (or WAV) and stream lossless PCM/FLAC to the browser.

## 4. NetEase Adapter Isolation (`apps/server/src/adapters/netease/`)
- Use `@mf-creations/neteasecloudmusicapi` exclusively inside `NeteaseAdapter`.
- Persist QR-login `MUSIC_U` cookie securely in local user config (`chmod 600` on macOS/Linux).
- Never cache expiring CDN playback URLs long-term; fetch `/song/url/v1` on demand with default level `lossless` / `hires` (avoiding unsupported multi-channel streams).
- Inspect `freeTrialInfo` and flag `isTrial: true` so the UI informs the user instead of silently cutting off at 30s.
- `/api/stream/netease/:id` MUST forward the browser's `Range` header to NetEase CDN, forward `206` + `Content-Range` + `Accept-Ranges` back, set `Access-Control-Allow-Origin: *`, and auto-refresh the signed URL once on upstream `403`.
- Cap vinyl-pressed playlists per disc (e.g., 12 tracks or ~44 minutes per disc, auto-splitting into Disc 1 / Disc 2) to preserve needle-drop groove precision.

## 5. Web Audio Signal Chain & Foley Engine
- Keep `AudioEngine` as a module-level singleton outside React component lifecycles so `createMediaElementSource` is called strictly once per `<audio>` element.
- Resume `AudioContext` on the first user gesture (`pointerdown` / `click`).
- Signal graph:
  - Main path: `<audio crossOrigin="anonymous">` → `MediaElementAudioSourceNode` → `musicGain` → `ChannelSplitterNode` (L/R `AnalyserNode` taps for stereo VU meters) → `AudioContext.destination`.
  - Optional Analog FX branch (bypassed by default): subtle RIAA/tube warmth `BiquadFilterNode`/`WaveShaperNode` + loopable real vinyl crackle `AudioBufferSourceNode` (`crackleGain`, default `0`, fades in only while needle is on spinning wax).
  - Run-out groove behavior: when the last track on the active side finishes, transition seamlessly into a rhythmic locked run-out groove loop (`shhh-pop... shhh-pop...`) until the user lifts the tonearm or enables auto-return.
  - Mechanical Foley (`howler.js`): preload crisp, short WAV/WebM mechanical sound effects (power toggle clunk, 33/45 switch, cueing lever drop, stylus touchdown thump, paper sleeve slide) on a separate low-latency SFX bus.

# Architecture & API Contract

## 1. System Overview
A decoupled local-first client-server architecture designed to run seamlessly on **Windows and macOS** (localhost web app + PWA standalone window first, optional Electron desktop wrapper later).

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ apps/web (React 19 + Vite + TS + R3F/Drei + Framer Motion + Tailwind)   │
│  ├── 3D Turntable Canvas (Plinth, Strobe Platter, Vinyl Shader, Arm)    │
│  ├── Record Shelf & Gatefold Sleeve Inspector (@dnd-kit + Framer)       │
│  ├── Tactile Console (react-knob-headless + Analog IEC VU Meters)       │
│  └── AudioEngine Singleton (<audio> + Web Audio API + Howler Foley)     │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ HTTP / REST + 206 Audio Streams (CORS)
┌───────────────────────────────▼─────────────────────────────────────────┐
│ apps/server (Node.js 22.13+ + Fastify)                                  │
│  ├── LocalAdapter (music-metadata + chokidar + ffmpeg ALAC fallback)    │
│  ├── NeteaseAdapter (@mf-creations/neteasecloudmusicapi + Range proxy)  │
│  ├── MetadataEnricher (musicbrainz-api + fast-average-color-node)       │
│  └── Storage (node:sqlite WAL + SHA-1 Raw Cover Cache)                  │
└─────────────────────────────────────────────────────────────────────────┘
```

## 2. Shared TypeScript Contracts (`packages/shared/src/types.ts`)

```ts
export type AudioSource = 'local' | 'netease';
export type TurntableRPM = 33.333 | 45;
export type TonearmState = 'rest' | 'lifting' | 'cueing' | 'playing' | 'runout' | 'returning';

export interface AudioQuality {
  format: 'FLAC' | 'WAV' | 'ALAC' | 'AAC' | 'MP3' | 'OPUS' | 'UNKNOWN';
  lossless: boolean;
  sampleRate?: number;      // e.g., 44100, 96000 Hz
  bitDepth?: number;        // e.g., 16, 24 bit
  bitrate?: number;         // e.g., 1411, 320 kbps
  tierLabel: string;        // e.g., "Hi-Res 24bit / 96kHz FLAC"
}

export interface Track {
  id: string;               // "local:<sha1>" | "ncm:<songId>"
  albumId: string;
  source: AudioSource;
  title: string;
  artist: string;
  trackNo: number;
  side: 'A' | 'B';
  duration: number;         // seconds
  quality: AudioQuality;
  needsTranscode?: boolean; // true for ALAC on Chromium/Electron
  isTrial?: boolean;        // true when NetEase returns 30s VIP preview
}

export interface VinylPressingMeta {
  catalogNumber?: string;
  label?: string;
  country?: string;
  dominantColor?: string;   // hex from fast-average-color for ambient lighting
  vinylColor?: string;      // default "#111113" classic black, or custom translucent tint
}

export interface RecordAlbum {
  id: string;
  source: AudioSource;
  title: string;
  artist: string;
  year?: number;
  coverUrl: string;         // "/api/covers/<hash>"
  totalDuration: number;
  hasSideB: boolean;
  pressing?: VinylPressingMeta;
  tracks: Track[];
}

export interface TurntableHardwareState {
  powerOn: boolean;
  dustCoverOpen: boolean;
  rpm: TurntableRPM;
  pitchPercent: number;     // -8 to +8 (%)
  cueLeverUp: boolean;
  autoReturn: boolean;
  activeSide: 'A' | 'B';
  tonearmState: TonearmState;
  analogFxEnabled: boolean; // default false (pure bypass)
  crackleLevel: number;     // 0 to 1
  warmthLevel: number;      // 0 to 1
}
```

## 3. SQLite Schema (`node:sqlite`, `apps/server/src/db/schema.ts`)

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS library_roots (
  id TEXT PRIMARY KEY,
  abs_path TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS albums (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'local',
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  year INTEGER,
  cover_hash TEXT,
  dominant_color TEXT,
  vinyl_color TEXT DEFAULT '#111113',
  catalog_number TEXT,
  record_label TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tracks (
  id TEXT PRIMARY KEY,
  album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  root_id TEXT NOT NULL REFERENCES library_roots(id) ON DELETE CASCADE,
  relative_path TEXT NOT NULL,
  mtime_ms INTEGER NOT NULL,
  file_size INTEGER NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  track_no INTEGER NOT NULL DEFAULT 0,
  side TEXT NOT NULL DEFAULT 'A',
  duration REAL NOT NULL,
  format TEXT NOT NULL,
  lossless INTEGER NOT NULL,
  sample_rate INTEGER,
  bit_depth INTEGER,
  bitrate INTEGER,
  needs_transcode INTEGER NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tracks_root_rel
  ON tracks(root_id, relative_path);
```

## 4. REST API Contract

| Method & Path | Purpose | Request / Headers | Response |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | Server & `ffmpeg` availability check | None | `{ ok: true, nodeVersion, ffmpegAvailable }` |
| `GET /api/roots` | List configured local music folders | None | `LibraryRoot[]` |
| `POST /api/roots` | Add a local music directory | `{ absPath, label }` | `LibraryRoot` |
| `POST /api/library/scan` | Trigger incremental local scan | `{ force?: boolean }` | `{ added, updated, removed, durationMs }` |
| `GET /api/library/albums` | Fetch record shelf | `?source=all\|local\|netease&q=` | `RecordAlbum[]` |
| `GET /api/library/albums/:id` | Fetch single album with tracks | Path `:id` | `RecordAlbum` |
| `PATCH /api/library/albums/:id/pressing` | Customize vinyl color / label / Side split | `{ vinylColor?, customCover? }` | `RecordAlbum` |
| `GET /api/covers/:hash` | Serve cached cover image | None | Binary image + immutable `Cache-Control` |
| `GET /api/stream/local/:id` | Stream local lossless audio | `Range: bytes=start-end` | `206 Partial Content` + `Content-Range` + CORS |
| `GET /api/stream/netease/:id` | Proxy NetEase audio stream | `Range: bytes=start-end` | `206 Partial Content` + `Content-Range` + CORS |
| `POST /api/netease/qr/init` | Generate NetEase QR login | None | `{ key, qrImgBase64 }` |
| `GET /api/netease/qr/status` | Poll QR scan status | `?key=...` | `{ status, profile? }` |

## 5. Future Pro Extension: Bit-Perfect Native Playback
Browser audio engines resample Hi-Res audio (e.g., 96kHz/24bit) to the OS mixer rate (typically 48kHz). Because playback control is cleanly separated behind an abstract `PlaybackDriver` interface, a future Phase 5 upgrade can swap the backend output to headless **`mpv` over JSON IPC** (WASAPI Exclusive on Windows / CoreAudio Hog Mode on macOS) without altering a single component of the 3D turntable UI.

export type AudioSource = 'local' | 'netease';
export type TurntableRPM = 33.333 | 45;
export type TonearmState = 'rest' | 'lifting' | 'cueing' | 'playing' | 'runout' | 'returning';
export type PlinthFinish = 'silver' | 'walnut';

export type AudioFormat = 'FLAC' | 'WAV' | 'ALAC' | 'AAC' | 'MP3' | 'OPUS' | 'AIFF' | 'OGG' | 'UNKNOWN';

export interface AudioQuality {
  format: AudioFormat;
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
  dominantColor?: string;   // hex for ambient lighting
  vinylColor?: string;      // default "#111113" classic black, or custom translucent tint
}

export interface RecordAlbum {
  id: string;
  source: AudioSource;
  title: string;
  artist: string;
  year?: number;
  coverUrl: string | null;  // "/api/covers/<hash>" or null if none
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
  plinthFinish: PlinthFinish;
}

export interface LibraryRoot {
  id: string;
  absPath: string;
  label: string;
  createdAt: number;
}

export interface ScanResult {
  added: number;
  updated: number;
  removed: number;
  skipped: number;
  durationMs: number;
}

export interface HealthResponse {
  ok: boolean;
  nodeVersion: string;
  ffmpegAvailable: boolean;
  platform: string;
  dataDir: string;
}

export interface UpdatePressingInput {
  vinylColor?: string;
  catalogNumber?: string;
  label?: string;
  dominantColor?: string;
}

export type NeteaseQualityLevel = 'hires' | 'lossless' | 'exhigh' | 'standard';

export interface NeteaseProfile {
  userId: number;
  nickname: string;
  avatarUrl: string | null;
  vipType: number;
  isVip: boolean;
  vipLabel: string;
}

export interface NeteaseStatusResponse {
  loggedIn: boolean;
  profile: NeteaseProfile | null;
  preferredLevel: NeteaseQualityLevel;
  syncedAlbumCount: number;
  lastSyncedAt: number | null;
}

export interface NeteaseQrInitResponse {
  key: string;
  qrImgBase64: string;
  qrUrl: string;
}

export type NeteaseQrPollState =
  | 'waiting'
  | 'scanned'
  | 'authorized'
  | 'expired'
  | 'risk_blocked'
  | 'error';

export interface NeteaseQrStatusResponse {
  status: NeteaseQrPollState;
  code: number;
  message: string;
  nickname?: string;
  avatarUrl?: string;
  profile?: NeteaseProfile;
}

export interface NeteaseSyncLimits {
  maxPlaylists: number;
  maxTracksPerPlaylist: number;
  maxSubscribedAlbums: number;
}

export interface NeteaseSyncResult {
  albums: number;
  tracks: number;
  playlists: number;
  subscribedAlbums: number;
  durationMs: number;
  totalPlaylistsAvailable?: number;
  syncedPlaylistsCount?: number;
  truncatedPlaylistsCount?: number;
  totalSubscribedAlbumsAvailable?: number;
  limits?: NeteaseSyncLimits;
}

export interface NeteaseTrackStreamMeta {
  trackId: string;
  isTrial: boolean;
  quality: AudioQuality;
}

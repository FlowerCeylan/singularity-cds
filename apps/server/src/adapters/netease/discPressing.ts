import { assignVinylSides } from '../../scanner/sideSplitter.ts';
import type { NeteaseSyncLimits } from '@vinyl/shared';

export const DEFAULT_NETEASE_SYNC_LIMITS: NeteaseSyncLimits = {
  maxPlaylists: 12,
  maxTracksPerPlaylist: 48,
  maxSubscribedAlbums: 12,
};

function parseClampedEnvInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

/**
 * Resolves rate-limit-friendly NetEase sync caps from environment variables.
 * Keeps conservative upper bounds to avoid triggering upstream risk control.
 */
export function resolveNeteaseSyncLimits(
  env: Record<string, string | undefined> = process.env,
): NeteaseSyncLimits {
  return {
    maxPlaylists: parseClampedEnvInt(
      env.VINYL_NETEASE_MAX_PLAYLISTS,
      DEFAULT_NETEASE_SYNC_LIMITS.maxPlaylists,
      1,
      30,
    ),
    maxTracksPerPlaylist: parseClampedEnvInt(
      env.VINYL_NETEASE_MAX_TRACKS_PER_PLAYLIST,
      DEFAULT_NETEASE_SYNC_LIMITS.maxTracksPerPlaylist,
      1,
      200,
    ),
    maxSubscribedAlbums: parseClampedEnvInt(
      env.VINYL_NETEASE_MAX_ALBUMS,
      DEFAULT_NETEASE_SYNC_LIMITS.maxSubscribedAlbums,
      0,
      30,
    ),
  };
}

export interface RawNeteaseTrack {
  songId: string;
  title: string;
  artist: string;
  durationSec: number;
  fee?: number;
  sq?: boolean;
  hr?: boolean;
}

export interface PressedNeteaseDisc {
  discNumber: number;
  totalDiscs: number;
  tracks: Array<RawNeteaseTrack & { trackNo: number; side: 'A' | 'B' }>;
}

const MAX_TRACKS_PER_DISC = 12;
const MAX_DURATION_PER_DISC_SEC = 44 * 60; // ~44 min LP capacity

/**
 * Splits long NetEase playlists into vinyl-sized discs (<= 12 tracks or ~44 minutes per disc)
 * to preserve needle-drop groove precision, and assigns Side A / Side B per disc.
 */
export function pressPlaylistIntoVinylDiscs(
  tracks: RawNeteaseTrack[],
): PressedNeteaseDisc[] {
  if (tracks.length === 0) return [];

  const buckets: RawNeteaseTrack[][] = [];
  let current: RawNeteaseTrack[] = [];
  let currentDuration = 0;

  for (const track of tracks) {
    const dur = Math.max(0, track.durationSec);
    const wouldExceedTracks = current.length >= MAX_TRACKS_PER_DISC;
    const wouldExceedDuration =
      current.length > 0 && currentDuration + dur > MAX_DURATION_PER_DISC_SEC;

    if (wouldExceedTracks || wouldExceedDuration) {
      buckets.push(current);
      current = [];
      currentDuration = 0;
    }

    current.push(track);
    currentDuration += dur;
  }

  if (current.length > 0) {
    buckets.push(current);
  }

  const totalDiscs = buckets.length;
  return buckets.map((bucket, discIdx) => {
    const numbered = bucket.map((t, idx) => ({
      ...t,
      trackNo: idx + 1,
    }));

    const sideMap = assignVinylSides(
      numbered.map((t) => ({
        id: t.songId,
        trackNo: t.trackNo,
        duration: t.durationSec,
      })),
    );

    return {
      discNumber: discIdx + 1,
      totalDiscs,
      tracks: numbered.map((t) => ({
        ...t,
        side: sideMap.get(t.songId) ?? 'A',
      })),
    };
  });
}

/**
 * Extracts the raw numeric NetEase song ID from either a scoped track ID
 * (e.g. "ncm:pl:123:t1:456789" or "ncm:alb:99:t2:456789"), legacy "ncm:456789", or "456789".
 */
export function extractNeteaseSongId(rawTrackId: string): string | null {
  const trimmed = rawTrackId.trim();
  if (/^\d+$/.test(trimmed)) return trimmed;
  const match = /:(\d+)$/.exec(trimmed);
  return match?.[1] ?? null;
}

const SET_COOKIE_ATTRS = new Set([
  'max-age',
  'expires',
  'path',
  'domain',
  'httponly',
  'secure',
  'samesite',
  'priority',
  'partitioned',
]);

/**
 * Cleans raw NetEase QR Set-Cookie strings (which contain `Max-Age=...; Expires=...; Path=/; HTTPOnly;;`)
 * or bare MUSIC_U tokens into a clean `key=value; ...; os=pc` Cookie header required by song_url_v1.
 */
export function sanitizeNeteaseCookie(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  if (!trimmed.includes('=')) {
    return `MUSIC_U=${trimmed}; os=pc`;
  }

  const pairs = new Map<string, string>();
  // Split on semicolons (including double semicolons `;;` returned by NeteaseCloudMusicApi QR login)
  for (const segment of trimmed.split(';')) {
    const part = segment.trim();
    if (!part) continue;
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (!key || !val) continue;
    if (SET_COOKIE_ATTRS.has(key.toLowerCase())) continue;
    pairs.set(key, val);
  }

  if (pairs.size === 0) return '';
  if (!pairs.has('os')) {
    pairs.set('os', 'pc');
  }

  return Array.from(pairs.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

/**
 * Returns a Chromium/Electron-supported audio/* MIME type, never forwarding
 * `application/octet-stream` which causes HTMLAudioElement "no supported sources".
 */
export function resolveAudioMimeType(
  format: string,
  streamUrl: string,
  upstreamContentType?: string | null,
): string {
  const cleanUpstream = (upstreamContentType || '').split(';')[0]?.trim().toLowerCase() || '';
  if (
    cleanUpstream.startsWith('audio/') &&
    cleanUpstream !== 'audio/octet-stream' &&
    cleanUpstream !== 'audio/x-m4a'
  ) {
    return cleanUpstream;
  }

  const lowerUrl = streamUrl.split('?')[0]?.toLowerCase() || '';
  if (format === 'FLAC' || lowerUrl.endsWith('.flac')) return 'audio/flac';
  if (format === 'WAV' || lowerUrl.endsWith('.wav')) return 'audio/wav';
  if (format === 'OGG' || lowerUrl.endsWith('.ogg')) return 'audio/ogg';
  if (format === 'OPUS' || lowerUrl.endsWith('.opus')) return 'audio/opus';
  if (format === 'AAC' || lowerUrl.endsWith('.m4a') || lowerUrl.endsWith('.aac')) return 'audio/mp4';
  return 'audio/mpeg';
}


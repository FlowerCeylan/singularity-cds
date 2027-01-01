import { assignVinylSides } from '../../scanner/sideSplitter.ts';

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


export interface SplittableTrack {
  id: string;
  trackNo: number;
  duration: number;
}

const SIDE_SPLIT_THRESHOLD_SECONDS = 22 * 60; // ~22 minutes per LP side

/**
 * Automatically partitions an album's tracks into Side A and Side B when total
 * duration exceeds ~22 minutes, picking the boundary closest to the midpoint
 * without breaking a track.
 */
export function assignVinylSides<T extends SplittableTrack>(
  tracks: T[],
): Map<string, 'A' | 'B'> {
  const result = new Map<string, 'A' | 'B'>();
  if (tracks.length === 0) return result;

  const sorted = [...tracks].sort((a, b) => a.trackNo - b.trackNo);
  const totalDuration = sorted.reduce((sum, t) => sum + Math.max(0, t.duration), 0);

  if (sorted.length < 2 || totalDuration <= SIDE_SPLIT_THRESHOLD_SECONDS) {
    for (const track of sorted) {
      result.set(track.id, 'A');
    }
    return result;
  }

  const targetMid = totalDuration / 2;
  let running = 0;
  let bestSplitIndex = 1;
  let bestDiff = Number.POSITIVE_INFINITY;

  // Split index k means tracks [0..k-1] are Side A and [k..n-1] are Side B
  for (let i = 0; i < sorted.length - 1; i++) {
    const item = sorted[i];
    if (!item) continue;
    running += Math.max(0, item.duration);
    const diff = Math.abs(running - targetMid);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestSplitIndex = i + 1;
    }
  }

  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    if (!item) continue;
    result.set(item.id, i < bestSplitIndex ? 'A' : 'B');
  }

  return result;
}

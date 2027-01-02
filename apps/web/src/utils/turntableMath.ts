import type { Track } from '@vinyl/shared';

export const TONEARM_REST_DEG = 0;
export const TONEARM_OUTER_DEG = 21.5;
export const TONEARM_INNER_DEG = 43.5;
export const TRACK_LEAD_GAP_DEG = 0.35;

export interface GrooveBand {
  track: Track;
  index: number;
  startAngleDeg: number;
  endAngleDeg: number;
  /** Normalized radial fraction from outer groove (0) to inner runout (1) */
  startFrac: number;
  endFrac: number;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Computes exact angular and radial groove bands for each track on the active side,
 * reserving small visual lead-gaps between consecutive tracks.
 */
export function computeGrooveBands(tracks: Track[]): GrooveBand[] {
  if (tracks.length === 0) return [];
  const totalDuration = tracks.reduce((sum, t) => sum + Math.max(1, t.duration), 0);
  const totalSweep = TONEARM_INNER_DEG - TONEARM_OUTER_DEG;
  const totalGaps = Math.max(0, tracks.length - 1) * TRACK_LEAD_GAP_DEG;
  const audioBudget = Math.max(4, totalSweep - totalGaps);

  const bands: GrooveBand[] = [];
  let cursorAngle = TONEARM_OUTER_DEG;

  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i]!;
    const share = Math.max(1, track.duration) / totalDuration;
    const span = share * audioBudget;
    const startAngleDeg = cursorAngle;
    const endAngleDeg = cursorAngle + span;

    bands.push({
      track,
      index: i,
      startAngleDeg,
      endAngleDeg,
      startFrac: (startAngleDeg - TONEARM_OUTER_DEG) / totalSweep,
      endFrac: (endAngleDeg - TONEARM_OUTER_DEG) / totalSweep,
    });

    cursorAngle = endAngleDeg + TRACK_LEAD_GAP_DEG;
  }

  return bands;
}

/**
 * Maps current playback position (trackIndex + trackSeconds) to exact tonearm yaw in degrees.
 */
export function playbackToTonearmAngle(
  bands: GrooveBand[],
  trackIndex: number,
  trackSeconds: number,
): number {
  const band = bands[trackIndex];
  if (!band) return TONEARM_REST_DEG;
  const dur = Math.max(1, band.track.duration);
  const frac = Math.max(0, Math.min(1, trackSeconds / dur));
  return band.startAngleDeg + frac * (band.endAngleDeg - band.startAngleDeg);
}

/**
 * Resolves a dragged tonearm angle back into `(trackIndex, seekSeconds)` for needle-drop scrubbing.
 */
export function tonearmAngleToPlayback(
  bands: GrooveBand[],
  angleDeg: number,
): { trackIndex: number; track: Track; seekSeconds: number } | null {
  if (bands.length === 0) return null;

  const clamped = Math.max(TONEARM_OUTER_DEG, Math.min(TONEARM_INNER_DEG, angleDeg));

  for (let i = 0; i < bands.length; i++) {
    const band = bands[i]!;
    const nextBand = bands[i + 1];
    const upperBound = nextBand ? (band.endAngleDeg + nextBand.startAngleDeg) / 2 : TONEARM_INNER_DEG + 1;

    if (clamped <= upperBound || i === bands.length - 1) {
      const span = Math.max(0.01, band.endAngleDeg - band.startAngleDeg);
      const frac = Math.max(0, Math.min(1, (clamped - band.startAngleDeg) / span));
      const seekSeconds = frac * Math.max(0, band.track.duration - 0.2);
      return { trackIndex: i, track: band.track, seekSeconds };
    }
  }

  const last = bands[bands.length - 1]!;
  return { trackIndex: last.index, track: last.track, seekSeconds: 0 };
}

/**
 * Resolves a normalized radial groove fraction [0 = outer lead-in, 1 = inner run-out]
 * directly into `(trackIndex, track, seekSeconds)` for 3D vinyl click/drag needle dropping.
 */
export function radialFractionToPlayback(
  bands: GrooveBand[],
  radialFrac: number,
): { trackIndex: number; track: Track; seekSeconds: number } | null {
  if (bands.length === 0) return null;
  const clampedFrac = Math.max(0, Math.min(1, radialFrac));
  const angleDeg = TONEARM_OUTER_DEG + clampedFrac * (TONEARM_INNER_DEG - TONEARM_OUTER_DEG);
  return tonearmAngleToPlayback(bands, angleDeg);
}

/**
 * IEC 60268-17 2nd-order critically-damped VU needle step response.
 * T99 ≈ 0.35s, omega0 = 6.638 / T99 (zero overshoot, natural analog inertia).
 */
export function stepCriticallyDampedVU(
  x0: number,
  v0: number,
  target: number,
  dt: number,
  t99 = 0.35,
): { x: number; v: number } {
  const safeDt = Math.min(0.05, Math.max(0.001, dt));
  const w = 6.638 / t99;
  const expTerm = Math.exp(-w * safeDt);
  const dx = x0 - target;
  const nextX = target + (dx + (v0 + w * dx) * safeDt) * expTerm;
  const nextV = (v0 - w * (v0 + w * dx) * safeDt) * expTerm;
  return { x: nextX, v: nextV };
}

/**
 * Maps dBFS RMS reading to normalized VU needle scale [0, 1],
 * where -14 dBFS calibrates to 0 VU (~0.74 of full deflection) and +3 VU peaks at 1.0.
 */
export function dbfsToNormalizedVU(db: number): number {
  const vu = db + 14; // -14 dBFS = 0 VU
  // Scale spans -20 VU (0.0) to +3 VU (1.0)
  const norm = (vu + 20) / 23;
  return Math.max(0, Math.min(1, norm));
}

/**
 * Simulates the physical Quartz Lock mechanical center detent on a Technics SL-1200 pitch fader.
 * Values within ±0.28% snap cleanly into 0.0%.
 */
export function snapPitchWithCenterDetent(
  rawPitch: number,
  detentWindow = 0.28,
): { value: number; snappedToZero: boolean } {
  const clamped = Math.max(-8, Math.min(8, rawPitch));
  if (Math.abs(clamped) <= detentWindow) {
    return { value: 0, snappedToZero: true };
  }
  return { value: Math.round(clamped * 10) / 10, snappedToZero: false };
}

/**
 * Computes subtle authentic 180g vinyl micro-warp vertical breathing (in 3D scene units, ~0.35mm).
 * Used both to gently undulate the disc and to keep the diamond stylus tracking the exact wax height.
 */
export function computeVinylWarpHeight(
  platterRotRad: number,
  contactAzimuthRad = 0.75,
  amplitude = 0.0055,
): number {
  const phase = platterRotRad + contactAzimuthRad;
  return (Math.sin(phase) * 0.72 + Math.cos(phase * 2 + 0.6) * 0.28) * amplitude;
}

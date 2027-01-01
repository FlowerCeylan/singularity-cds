import { useEffect, useMemo, useRef, useState } from 'react';
import { useDroppable } from '@dnd-kit/core';
import type { PlinthFinish, RecordAlbum, Track, TurntableRPM } from '@vinyl/shared';
import {
  ChevronDown,
  ChevronUp,
  Disc3,
  Play,
  Power,
  RotateCw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { audioEngine } from '../audio/AudioEngine';
import {
  TONEARM_INNER_DEG,
  TONEARM_OUTER_DEG,
  TONEARM_REST_DEG,
  computeGrooveBands,
  formatDuration,
  playbackToTonearmAngle,
  tonearmAngleToPlayback,
} from '../utils/turntableMath';
import { VUMeterPair } from './VUMeterPair';

interface TurntableDeckProps {
  album: RecordAlbum | null;
  activeSide: 'A' | 'B';
  sideTracks: Track[];
  currentTrackIndex: number;
  powerOn: boolean;
  spinning: boolean;
  rpm: TurntableRPM;
  pitchPercent: number;
  cueLeverUp: boolean;
  autoReturn: boolean;
  volume: number;
  muted: boolean;
  plinthFinish: PlinthFinish;
  onTogglePower: () => void;
  onToggleStartStop: () => void;
  onSetRpm: (rpm: TurntableRPM) => void;
  onSetPitchPercent: (pitch: number) => void;
  onToggleCueLever: () => void;
  onToggleAutoReturn: () => void;
  onFlipSide: () => void;
  onSetVolume: (vol: number) => void;
  onToggleMute: () => void;
  onTogglePlinthFinish: () => void;
  onNeedleDrop: (trackIndex: number, seekSeconds: number) => void;
}

interface ScrubPreview {
  trackTitle: string;
  trackNo: number;
  seekSeconds: number;
}

export function TurntableDeck({
  album,
  activeSide,
  sideTracks,
  currentTrackIndex,
  powerOn,
  spinning,
  rpm,
  pitchPercent,
  cueLeverUp,
  autoReturn,
  volume,
  muted,
  plinthFinish,
  onTogglePower,
  onToggleStartStop,
  onSetRpm,
  onSetPitchPercent,
  onToggleCueLever,
  onToggleAutoReturn,
  onFlipSide,
  onSetVolume,
  onToggleMute,
  onTogglePlinthFinish,
  onNeedleDrop,
}: TurntableDeckProps) {
  const { setNodeRef: setPlatterDropRef, isOver } = useDroppable({
    id: 'turntable-platter',
  });

  const vinylLayerRef = useRef<HTMLDivElement | null>(null);
  const strobeDotsRef = useRef<HTMLDivElement | null>(null);
  const tonearmRef = useRef<HTMLDivElement | null>(null);
  const tonearmPivotRef = useRef<HTMLDivElement | null>(null);

  const grooveBands = useMemo(() => computeGrooveBands(sideTracks), [sideTracks]);
  const [scrubPreview, setScrubPreview] = useState<ScrubPreview | null>(null);
  const [isDraggingArm, setIsDraggingArm] = useState(false);

  // Mutable physics state kept strictly in ref so 60/120fps motion never triggers React re-renders
  const physicsRef = useRef({
    omegaRadPerSec: 0,
    platterAngleDeg: 0,
    strobeDriftDeg: 0,
    armAngleDeg: TONEARM_REST_DEG,
    manualArmAngleDeg: TONEARM_OUTER_DEG,
    draggingArm: false,
  });

  // Keep latest reactive props accessible inside rAF loop without tearing down the loop
  const propsRef = useRef({
    powerOn,
    spinning,
    rpm,
    pitchPercent,
    cueLeverUp,
    hasAlbum: Boolean(album),
    grooveBands,
    currentTrackIndex,
  });

  useEffect(() => {
    propsRef.current = {
      powerOn,
      spinning,
      rpm,
      pitchPercent,
      cueLeverUp,
      hasAlbum: Boolean(album),
      grooveBands,
      currentTrackIndex,
    };
  });

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const p = propsRef.current;
      const phys = physicsRef.current;

      // 1. Platter inertial angular velocity model (tau_start ≈ 0.14s, tau_stop ≈ 0.22s)
      const shouldDrive = p.powerOn && p.spinning;
      const targetOmega = shouldDrive
        ? ((2 * Math.PI * p.rpm) / 60) * (1 + p.pitchPercent / 100)
        : 0;

      if (shouldDrive) {
        const alpha = 1 - Math.exp(-dt / 0.14);
        phys.omegaRadPerSec += (targetOmega - phys.omegaRadPerSec) * alpha;
      } else {
        phys.omegaRadPerSec *= Math.exp(-dt / 0.22);
        if (phys.omegaRadPerSec < 0.003) phys.omegaRadPerSec = 0;
      }

      const deltaDeg = (phys.omegaRadPerSec * dt * 180) / Math.PI;
      phys.platterAngleDeg = (phys.platterAngleDeg + deltaDeg) % 360;

      if (vinylLayerRef.current) {
        vinylLayerRef.current.style.transform = `rotate(${phys.platterAngleDeg.toFixed(3)}deg)`;
      }

      // Quartz strobe dots optically lock at nominal 0% pitch and drift proportionally when pitch != 0%
      if (strobeDotsRef.current) {
        const nominalOmega = (2 * Math.PI * p.rpm) / 60;
        const slipOmega = phys.omegaRadPerSec > 0.05 ? phys.omegaRadPerSec - nominalOmega : 0;
        phys.strobeDriftDeg = (phys.strobeDriftDeg + (slipOmega * dt * 180) / Math.PI) % 360;
        strobeDotsRef.current.style.transform = `rotate(${phys.strobeDriftDeg.toFixed(2)}deg)`;
      }

      // 2. Tonearm angular tracking (direct DOM transform, zero setState)
      let targetArmDeg = TONEARM_REST_DEG;
      if (phys.draggingArm) {
        targetArmDeg = phys.manualArmAngleDeg;
      } else if (p.hasAlbum && p.grooveBands.length > 0 && (p.spinning || !p.cueLeverUp)) {
        targetArmDeg = playbackToTonearmAngle(
          p.grooveBands,
          p.currentTrackIndex,
          audioEngine.getCurrentTime(),
        );
      }

      const armTau = phys.draggingArm ? 0.025 : 0.12;
      const armAlpha = 1 - Math.exp(-dt / armTau);
      phys.armAngleDeg += (targetArmDeg - phys.armAngleDeg) * armAlpha;

      if (tonearmRef.current) {
        tonearmRef.current.style.transform = `rotate(${phys.armAngleDeg.toFixed(2)}deg)`;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const computePointerArmAngle = (clientX: number, clientY: number): number => {
    const pivotEl = tonearmPivotRef.current;
    if (!pivotEl) return TONEARM_OUTER_DEG;
    const rect = pivotEl.getBoundingClientRect();
    const pivotX = rect.left + rect.width / 2;
    const pivotY = rect.top + rect.height / 2;
    // Arm hangs straight down at 0deg; sweeping inward toward platter (left) is positive clockwise rotation
    const dx = clientX - pivotX;
    const dy = clientY - pivotY;
    const rawDeg = (Math.atan2(-dx, dy) * 180) / Math.PI;
    return Math.max(TONEARM_OUTER_DEG, Math.min(TONEARM_INNER_DEG, rawDeg));
  };

  const handleHeadshellPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!album || grooveBands.length === 0 || !powerOn) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);

    const angle = computePointerArmAngle(e.clientX, e.clientY);
    physicsRef.current.draggingArm = true;
    physicsRef.current.manualArmAngleDeg = angle;
    setIsDraggingArm(true);

    // Smoothly mute while lifting stylus off wax (80ms)
    audioEngine.fadeForCue(true, 80);

    const resolved = tonearmAngleToPlayback(grooveBands, angle);
    if (resolved) {
      setScrubPreview({
        trackTitle: resolved.track.title,
        trackNo: resolved.track.trackNo || resolved.trackIndex + 1,
        seekSeconds: resolved.seekSeconds,
      });
    }
  };

  const handleHeadshellPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!physicsRef.current.draggingArm) return;
    const angle = computePointerArmAngle(e.clientX, e.clientY);
    physicsRef.current.manualArmAngleDeg = angle;

    const resolved = tonearmAngleToPlayback(grooveBands, angle);
    if (resolved) {
      setScrubPreview({
        trackTitle: resolved.track.title,
        trackNo: resolved.track.trackNo || resolved.trackIndex + 1,
        seekSeconds: resolved.seekSeconds,
      });
    }
  };

  const handleHeadshellPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!physicsRef.current.draggingArm) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    const finalAngle = physicsRef.current.manualArmAngleDeg;
    physicsRef.current.draggingArm = false;
    setIsDraggingArm(false);
    setScrubPreview(null);

    const resolved = tonearmAngleToPlayback(grooveBands, finalAngle);
    if (resolved) {
      onNeedleDrop(resolved.trackIndex, resolved.seekSeconds);
    }
    audioEngine.fadeForCue(false, 120);
  };

  const vinylWaxColor = album?.pressing?.vinylColor || '#111113';
  const armIsLifted = isDraggingArm || cueLeverUp || !album || !powerOn;
  const quartzLocked = Math.abs(pitchPercent) < 0.05;

  return (
    <section
      className={`turntable-plinth finish-${plinthFinish}`}
      data-powered={powerOn ? 'true' : 'false'}
      aria-label="Audiophile Vinyl Turntable Deck"
    >
      {/* Top Plinth Hardware Bar */}
      <div className="plinth-top-bar">
        <div className="brand-badge">
          <span className="brand-model">SL-1200 SINGULARITY</span>
          <span className="brand-sub">QUARTZ DIRECT-DRIVE HI-FI SYSTEM</span>
        </div>

        <div className="plinth-top-actions">
          <button
            type="button"
            className="finish-pill"
            onClick={onTogglePlinthFinish}
            title="Switch chassis finish between Brushed Aluminum and Satin Walnut"
          >
            {plinthFinish === 'silver' ? 'FINISH: BRUSHED ALUMINUM' : 'FINISH: SATIN WALNUT'}
          </button>

          <button
            type="button"
            className={`power-toggle ${powerOn ? 'is-on' : ''}`}
            onClick={onTogglePower}
            aria-pressed={powerOn}
          >
            <Power size={14} />
            <span>{powerOn ? 'POWER ON' : 'STANDBY'}</span>
          </button>
        </div>
      </div>

      {/* Main Mechanical Deck Surface */}
      <div className="deck-stage">
        {/* Left: Machined Platter & Vinyl Disc */}
        <div className="platter-bay">
          {/* Red/Amber Strobe Illuminator Housing */}
          <div className={`strobe-lamp ${powerOn ? 'is-lit' : ''}`} aria-hidden="true">
            <span className="strobe-glow" />
          </div>

          <div
            ref={setPlatterDropRef}
            className={`platter-well ${isOver ? 'is-drop-target' : ''}`}
            data-testid="platter-drop-zone"
          >
            {/* Outer machined aluminum strobe ring */}
            <div ref={strobeDotsRef} className="strobe-ring" aria-hidden="true" />

            {/* Rubber/felt platter mat */}
            <div className="platter-mat">
              {album ? (
                <div
                  ref={vinylLayerRef}
                  className="vinyl-disc"
                  style={{ '--wax-color': vinylWaxColor } as React.CSSProperties}
                >
                  {/* Concentric micro-grooves + exact track lead-gap bands */}
                  <svg viewBox="0 0 400 400" className="vinyl-grooves-svg" aria-hidden="true">
                    {/* Subtle micro-groove texture */}
                    <circle cx="200" cy="200" r="190" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                    <circle cx="200" cy="200" r="184" fill="none" stroke="rgba(255,255,255,0.03)" strokeWidth="1" />
                    <circle cx="200" cy="200" r="82" fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="1" />

                    {/* Track-proportional radial divider bands (lead-gaps) */}
                    {grooveBands.map((band) => {
                      // Radius spans from r=182 (outer lead-in) to r=86 (inner run-out)
                      const rStart = 182 - band.startFrac * 96;
                      const rEnd = 182 - band.endFrac * 96;
                      const isCurrentBand = band.index === currentTrackIndex;
                      return (
                        <g key={band.track.id}>
                          {isCurrentBand && (
                            <circle
                              cx="200"
                              cy="200"
                              r={(rStart + rEnd) / 2}
                              fill="none"
                              stroke="rgba(245, 158, 11, 0.14)"
                              strokeWidth={Math.max(2, rStart - rEnd)}
                            />
                          )}
                          <circle
                            cx="200"
                            cy="200"
                            r={rEnd}
                            fill="none"
                            stroke="rgba(255,255,255,0.16)"
                            strokeWidth="1.2"
                          />
                        </g>
                      );
                    })}
                  </svg>

                  {/* Center Paper Label locked to vinyl rotation */}
                  <div className="vinyl-label">
                    {album.coverUrl ? (
                      <img src={album.coverUrl} alt={`${album.title} center label`} draggable={false} />
                    ) : (
                      <div className="vinyl-label-fallback">
                        <span>{album.title}</span>
                      </div>
                    )}
                    <div className="vinyl-label-overlay">
                      <span className="label-side-stamp">SIDE {activeSide}</span>
                      <span className="label-rpm-stamp">{rpm === 45 ? '45 RPM' : '33⅓'}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="empty-platter-prompt">
                  <Disc3 size={34} className="empty-disc-icon" />
                  <strong>将黑胶唱片拖放至转盘</strong>
                  <span>或在下方唱片架中点击加载专辑</span>
                </div>
              )}

              {/* Stationary anisotropic bow-tie overhead specular reflection */}
              {album && <div className="vinyl-bowtie-reflection" aria-hidden="true" />}

              {/* Machined steel center spindle */}
              <div className="platter-spindle" aria-hidden="true" />
            </div>
          </div>

          {/* Left Plinth Start/Stop & Speed Cluster */}
          <div className="platter-transport-cluster">
            <button
              type="button"
              className={`start-stop-btn ${spinning && powerOn ? 'is-spinning' : ''}`}
              onClick={onToggleStartStop}
              disabled={!powerOn || !album}
              title="Start / Stop Platter (Space)"
            >
              {spinning && powerOn ? <Square size={15} /> : <Play size={15} />}
              <span>START · STOP</span>
            </button>

            <div className="rpm-cluster" role="group" aria-label="Platter RPM selector">
              <button
                type="button"
                className={`rpm-btn ${rpm === 33.333 ? 'is-active' : ''}`}
                disabled={!powerOn}
                onClick={() => onSetRpm(33.333)}
              >
                33⅓
              </button>
              <button
                type="button"
                className={`rpm-btn ${rpm === 45 ? 'is-active' : ''}`}
                disabled={!powerOn}
                onClick={() => onSetRpm(45)}
              >
                45
              </button>
            </div>

            {album?.hasSideB && (
              <button
                type="button"
                className="flip-btn"
                onClick={onFlipSide}
                title="Flip record between Side A and Side B"
              >
                <RotateCw size={13} />
                <span>FLIP {activeSide === 'A' ? '→ B' : '→ A'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Right: Tonearm Gimbal, Pitch Fader & Metering */}
        <div className="tonearm-and-controls">
          {/* Tonearm Assembly */}
          <div className="tonearm-bay">
            <div ref={tonearmPivotRef} className="tonearm-base">
              <div className="gimbal-ring" />
              <div
                ref={tonearmRef}
                className="tonearm-arm-wrapper"
                data-lifted={armIsLifted ? 'true' : 'false'}
              >
                <div className="tonearm-counterweight" />
                <div className="tonearm-tube" />
                <div
                  className={`tonearm-headshell ${album && powerOn ? 'is-draggable' : ''}`}
                  role="slider"
                  tabIndex={album && powerOn ? 0 : -1}
                  aria-label="Manual tonearm needle drop scrubber"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={
                    sideTracks.length > 0
                      ? Math.round(((currentTrackIndex + 0.5) / sideTracks.length) * 100)
                      : 0
                  }
                  title={
                    album
                      ? '按住唱头拖动以精准落针定位曲目与时间'
                      : '加载唱片后可手动拖动唱臂落针'
                  }
                  onPointerDown={handleHeadshellPointerDown}
                  onPointerMove={handleHeadshellPointerMove}
                  onPointerUp={handleHeadshellPointerUp}
                >
                  <span className="headshell-finger-lift" />
                  <span className={`stylus-target-led ${powerOn && album ? 'is-lit' : ''}`} />
                </div>
              </div>
            </div>

            {scrubPreview && (
              <div className="scrub-hud" role="status" aria-live="polite">
                <span className="scrub-track-no">
                  TRACK {String(scrubPreview.trackNo).padStart(2, '0')}
                </span>
                <span className="scrub-track-title">{scrubPreview.trackTitle}</span>
                <span className="scrub-time">{formatDuration(scrubPreview.seekSeconds)}</span>
              </div>
            )}

            {/* Cueing & Auto-Return Switches */}
            <div className="arm-utility-switches">
              <button
                type="button"
                className={`lever-btn ${cueLeverUp ? 'is-up' : 'is-down'}`}
                disabled={!powerOn || !album}
                onClick={onToggleCueLever}
                title="Hydraulic Cueing Lever (L)"
              >
                {cueLeverUp ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                <span>CUE: {cueLeverUp ? 'UP' : 'DOWN'}</span>
              </button>

              <button
                type="button"
                className={`mini-toggle-btn ${autoReturn ? 'is-active' : ''}`}
                onClick={onToggleAutoReturn}
                aria-pressed={autoReturn}
              >
                AUTO RETURN
              </button>
            </div>
          </div>

          {/* Pitch Fader + Volume + Stereo VU Meters */}
          <div className="precision-console">
            <div className="pitch-control-box">
              <div className="control-label-row">
                <span>PITCH ±8%</span>
                <button
                  type="button"
                  className={`quartz-badge ${quartzLocked ? 'is-locked' : ''}`}
                  onClick={() => onSetPitchPercent(0)}
                  title="Click to snap back to Quartz 0.0%"
                >
                  {quartzLocked
                    ? 'QUARTZ 0.0%'
                    : `${pitchPercent > 0 ? '+' : ''}${pitchPercent.toFixed(1)}%`}
                </button>
              </div>
              <input
                type="range"
                className="hi-fi-slider"
                min={-8}
                max={8}
                step={0.1}
                value={pitchPercent}
                disabled={!powerOn}
                onChange={(e) => onSetPitchPercent(Number(e.target.value))}
                aria-label="Turntable pitch control percentage"
              />
            </div>

            <div className="volume-control-box">
              <div className="control-label-row">
                <span>OUTPUT GAIN</span>
                <button
                  type="button"
                  className="mute-chip"
                  onClick={onToggleMute}
                  aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                >
                  {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                  <span>{muted ? 'MUTE' : `${Math.round(volume * 100)}%`}</span>
                </button>
              </div>
              <input
                type="range"
                className="hi-fi-slider"
                min={0}
                max={1}
                step={0.01}
                value={muted ? 0 : volume}
                onChange={(e) => onSetVolume(Number(e.target.value))}
                aria-label="Master output volume"
              />
            </div>

            <VUMeterPair powerOn={powerOn} />
          </div>
        </div>
      </div>
    </section>
  );
}

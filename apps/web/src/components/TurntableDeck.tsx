import { useState } from 'react';
import { useDroppable } from '@dnd-kit/core';
import type { PlinthFinish, RecordAlbum, Track, TurntableRPM } from '@vinyl/shared';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Layers,
  Play,
  Power,
  RotateCw,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { RotaryKnob } from './RotaryKnob';
import { VUMeterPair } from './VUMeterPair';
import {
  Turntable3DScene,
  type CameraPreset,
  type ScrubPreviewInfo,
} from './turntable3d/Turntable3DScene';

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
  dustCoverOpen: boolean;
  volume: number;
  muted: boolean;
  plinthFinish: PlinthFinish;
  analogFxEnabled: boolean;
  warmthLevel: number;
  crackleLevel: number;
  foleyEnabled: boolean;
  flipTrigger: number;
  onTogglePower: () => void;
  onToggleStartStop: () => void;
  onSetRpm: (rpm: TurntableRPM) => void;
  onSetPitchPercent: (pitch: number) => void;
  onToggleCueLever: () => void;
  onToggleAutoReturn: () => void;
  onToggleDustCover: () => void;
  onFlipSide: () => void;
  onSetVolume: (vol: number) => void;
  onToggleMute: () => void;
  onTogglePlinthFinish: () => void;
  onToggleAnalogFx: () => void;
  onSetWarmthLevel: (val: number) => void;
  onSetCrackleLevel: (val: number) => void;
  onToggleFoley: () => void;
  onNeedleDrop: (trackIndex: number, seekSeconds: number) => void;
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
  dustCoverOpen,
  volume,
  muted,
  plinthFinish,
  analogFxEnabled,
  warmthLevel,
  crackleLevel,
  foleyEnabled,
  flipTrigger,
  onTogglePower,
  onToggleStartStop,
  onSetRpm,
  onSetPitchPercent,
  onToggleCueLever,
  onToggleAutoReturn,
  onToggleDustCover,
  onFlipSide,
  onSetVolume,
  onToggleMute,
  onTogglePlinthFinish,
  onToggleAnalogFx,
  onSetWarmthLevel,
  onSetCrackleLevel,
  onToggleFoley,
  onNeedleDrop,
}: TurntableDeckProps) {
  const { setNodeRef: setPlatterDropRef, isOver } = useDroppable({
    id: 'turntable-platter',
  });

  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('studio');
  const [, setScrubPreview] = useState<ScrubPreviewInfo | null>(null);

  const quartzLocked = Math.abs(pitchPercent) < 0.05;

  return (
    <section
      className="hifi-turntable-unit"
      data-powered={powerOn ? 'true' : 'false'}
      aria-label="Photorealistic 3D Vinyl Turntable and Tactile Control Console"
    >
      {/* Top Hero Stage: Photorealistic 3D Hardware Turntable */}
      <div
        ref={setPlatterDropRef}
        className={`turntable-stage-frame ${isOver ? 'is-drop-target' : ''}`}
        data-testid="platter-drop-zone"
      >
        {/* Minimal Floating Studio HUD Bar */}
        <div className="stage-overlay-bar">
          <div className="camera-pills" role="group" aria-label="Camera angle presets">
            <Camera size={12} className="camera-icon" />
            {(
              [
                { id: 'studio', label: '3/4 实机视角' },
                { id: 'top', label: '俯视落针' },
                { id: 'macro', label: '唱针微距' },
              ] as const
            ).map((cam) => (
              <button
                key={cam.id}
                type="button"
                className={`hud-chip ${cameraPreset === cam.id ? 'is-active' : ''}`}
                onClick={() => setCameraPreset(cam.id)}
              >
                {cam.label}
              </button>
            ))}
          </div>

          <div className="stage-right-pills">
            <button
              type="button"
              className={`hud-chip ${dustCoverOpen ? 'is-active' : ''}`}
              onClick={onToggleDustCover}
              title="开合亚克力防尘盖"
            >
              <Layers size={12} />
              <span>{dustCoverOpen ? '防尘盖：开启' : '防尘盖：闭合'}</span>
            </button>

            <button
              type="button"
              className="hud-chip"
              onClick={onTogglePlinthFinish}
              title="切换拉丝银铝 / 缎面胡桃木底座材质"
            >
              {plinthFinish === 'silver' ? '机身：拉丝银铝' : '机身：缎面胡桃木'}
            </button>
          </div>
        </div>

        <Turntable3DScene
          album={album}
          activeSide={activeSide}
          sideTracks={sideTracks}
          currentTrackIndex={currentTrackIndex}
          powerOn={powerOn}
          spinning={spinning}
          rpm={rpm}
          pitchPercent={pitchPercent}
          cueLeverUp={cueLeverUp}
          dustCoverOpen={dustCoverOpen}
          plinthFinish={plinthFinish}
          cameraPreset={cameraPreset}
          flipTrigger={flipTrigger}
          isDropHover={isOver}
          onTogglePower={onTogglePower}
          onToggleStartStop={onToggleStartStop}
          onSetRpm={onSetRpm}
          onToggleCueLever={onToggleCueLever}
          onToggleDustCover={onToggleDustCover}
          onNeedleDrop={onNeedleDrop}
          onScrubPreviewChange={setScrubPreview}
        />
      </div>

      {/* Bottom Docked McIntosh / Luxman Skeuomorphic Brushed-Aluminum Preamp Faceplate */}
      <div className="preamp-faceplate">
        {/* Corner machined hex screws */}
        <span className="chassis-screw tl" aria-hidden="true" />
        <span className="chassis-screw tr" aria-hidden="true" />
        <span className="chassis-screw bl" aria-hidden="true" />
        <span className="chassis-screw br" aria-hidden="true" />

        {/* Left Cluster: Mechanical Transport & Tonearm Hardware Switches */}
        <div className="console-block transport-block">
          <div className="block-engraving">DIRECT-DRIVE TRANSPORT</div>

          <div className="hardware-switch-row">
            <button
              type="button"
              className={`metal-switch power-switch ${powerOn ? 'is-on' : ''}`}
              onClick={onTogglePower}
              aria-pressed={powerOn}
            >
              <span className="led-dot" />
              <Power size={13} />
              <span>POWER</span>
            </button>

            <button
              type="button"
              className={`metal-switch start-switch ${spinning && powerOn ? 'is-engaged' : ''}`}
              onClick={onToggleStartStop}
              disabled={!powerOn || !album}
              title="Start / Stop Platter (Space)"
            >
              {spinning && powerOn ? <Square size={13} /> : <Play size={13} />}
              <span>START · STOP</span>
            </button>
          </div>

          <div className="hardware-switch-row">
            <div className="rpm-metal-pair" role="group" aria-label="Platter RPM">
              <button
                type="button"
                className={`metal-micro ${rpm === 33.333 && powerOn ? 'is-active' : ''}`}
                disabled={!powerOn}
                onClick={() => onSetRpm(33.333)}
              >
                33⅓
              </button>
              <button
                type="button"
                className={`metal-micro ${rpm === 45 && powerOn ? 'is-active' : ''}`}
                disabled={!powerOn}
                onClick={() => onSetRpm(45)}
              >
                45
              </button>
            </div>

            <button
              type="button"
              className={`metal-micro ${!cueLeverUp && powerOn ? 'is-active' : ''}`}
              disabled={!powerOn || !album}
              onClick={onToggleCueLever}
              title="液压唱臂抬放杆 (L)"
            >
              {cueLeverUp ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              <span>{cueLeverUp ? 'CUE UP' : 'CUE DN'}</span>
            </button>

            <button
              type="button"
              className={`metal-micro ${autoReturn ? 'is-active' : ''}`}
              onClick={onToggleAutoReturn}
              aria-pressed={autoReturn}
            >
              AUTO RET
            </button>

            {album?.hasSideB && (
              <button
                type="button"
                className="metal-micro flip-micro"
                onClick={onFlipSide}
                title="3D 翻转黑胶 A/B 面"
              >
                <RotateCw size={12} />
                <span>FLIP {activeSide === 'A' ? 'B' : 'A'}</span>
              </button>
            )}
          </div>

          {/* Machined Pitch Fader Slot */}
          <div className="pitch-fader-recess">
            <div className="pitch-fader-meta">
              <span>PITCH ±8%</span>
              <button
                type="button"
                className={`quartz-pill ${quartzLocked ? 'is-locked' : ''}`}
                onClick={() => onSetPitchPercent(0)}
                title="点击复位至石英锁相 0.0%"
              >
                <span className="quartz-led" />
                {quartzLocked
                  ? 'QUARTZ 0.0%'
                  : `${pitchPercent > 0 ? '+' : ''}${pitchPercent.toFixed(1)}%`}
              </button>
            </div>
            <input
              type="range"
              className="fader-track-input"
              min={-8}
              max={8}
              step={0.1}
              value={pitchPercent}
              disabled={!powerOn}
              onChange={(e) => onSetPitchPercent(Number(e.target.value))}
              aria-label="Pitch percentage control"
            />
          </div>
        </div>

        {/* Center Cluster: Warm Backlit Stereo Analog VU Meters */}
        <div className="console-block vu-console-block">
          <div className="block-engraving">IEC 60268-17 OUTPUT LEVEL</div>
          <VUMeterPair powerOn={powerOn} />
        </div>

        {/* Right Cluster: Knurled Aluminum Rotary Knobs + Pure Direct / Analog FX */}
        <div className="console-block preamp-knobs-block">
          <div className="preamp-top-toggles">
            <button
              type="button"
              className={`mode-brass-toggle ${!analogFxEnabled ? 'is-pure' : 'is-analog'}`}
              onClick={onToggleAnalogFx}
              title="默认 Pure Direct 无染色直通；开启 Analog FX 混入胆机暖声与黑胶底噪"
            >
              <SlidersHorizontal size={12} />
              <span>{analogFxEnabled ? 'ANALOG FX' : 'PURE DIRECT'}</span>
            </button>

            <button
              type="button"
              className={`metal-micro ${foleyEnabled ? 'is-active' : ''}`}
              onClick={onToggleFoley}
              title="机械开关与落针拟音"
            >
              FOLEY {foleyEnabled ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              className={`metal-micro ${muted ? 'is-muted' : ''}`}
              onClick={onToggleMute}
              aria-label={muted ? '取消静音' : '静音'}
            >
              {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
            </button>
          </div>

          <div className="rotary-knobs-row">
            <RotaryKnob
              label="OUTPUT"
              value={muted ? 0 : volume}
              defaultValue={0.85}
              displayValue={muted ? 'MUTE' : `${Math.round(volume * 100)}%`}
              onChange={onSetVolume}
            />
            <RotaryKnob
              label="WARMTH"
              value={warmthLevel}
              defaultValue={0.35}
              disabled={!analogFxEnabled}
              displayValue={analogFxEnabled ? `${Math.round(warmthLevel * 100)}%` : 'BYPASS'}
              onChange={onSetWarmthLevel}
            />
            <RotaryKnob
              label="CRACKLE"
              value={crackleLevel}
              defaultValue={0.28}
              disabled={!analogFxEnabled}
              displayValue={analogFxEnabled ? `${Math.round(crackleLevel * 100)}%` : 'BYPASS'}
              onChange={onSetCrackleLevel}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

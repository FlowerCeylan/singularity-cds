import { useRef } from 'react';
import { useDroppable } from '@dnd-kit/core';
import type { PlinthFinish, RecordAlbum, Track, TurntableRPM } from '@vinyl/shared';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Disc3,
  Layers,
  Play,
  Power,
  RotateCcw,
  RotateCw,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  Weight,
} from 'lucide-react';
import { foleyEngine } from '../audio/FoleyEngine';
import { formatDuration, snapPitchWithCenterDetent } from '../utils/turntableMath';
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
  activeTrack: Track | null;
  currentTrackIndex: number;
  currentTimeSec: number;
  powerOn: boolean;
  spinning: boolean;
  rpm: TurntableRPM;
  pitchPercent: number;
  cueLeverUp: boolean;
  tonearmOverPlatter: boolean;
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
  cameraPreset: CameraPreset;
  recordWeightMounted: boolean;
  brushingActive: boolean;
  dustCleaned: boolean;
  ritualStatusText: string;
  isBusyRitual: boolean;
  onChangeCameraPreset: (preset: CameraPreset) => void;
  onTogglePower: () => void;
  onToggleStartStop: () => void;
  onSetRpm: (rpm: TurntableRPM) => void;
  onSetPitchPercent: (pitch: number) => void;
  onToggleCueLever: () => void;
  onToggleAutoReturn: () => void;
  onToggleDustCover: () => void;
  onToggleRecordWeight: () => void;
  onTriggerBrush: () => void;
  onFlipSide: () => void;
  onEjectToSleeve: () => void;
  onSetVolume: (vol: number) => void;
  onToggleMute: () => void;
  onTogglePlinthFinish: () => void;
  onToggleAnalogFx: () => void;
  onSetWarmthLevel: (val: number) => void;
  onSetCrackleLevel: (val: number) => void;
  onToggleFoley: () => void;
  onNeedleDrop: (trackIndex: number, seekSeconds: number) => void;
  onBlockedByDustCover: (actionLabel: string) => void;
  onFocusLinerNotes: () => void;
}

export function TurntableDeck({
  album,
  activeSide,
  sideTracks,
  activeTrack,
  currentTrackIndex,
  currentTimeSec,
  powerOn,
  spinning,
  rpm,
  pitchPercent,
  cueLeverUp,
  tonearmOverPlatter,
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
  cameraPreset,
  recordWeightMounted,
  brushingActive,
  dustCleaned,
  ritualStatusText,
  isBusyRitual,
  onChangeCameraPreset,
  onTogglePower,
  onToggleStartStop,
  onSetRpm,
  onSetPitchPercent,
  onToggleCueLever,
  onToggleAutoReturn,
  onToggleDustCover,
  onToggleRecordWeight,
  onTriggerBrush,
  onFlipSide,
  onEjectToSleeve,
  onSetVolume,
  onToggleMute,
  onTogglePlinthFinish,
  onToggleAnalogFx,
  onSetWarmthLevel,
  onSetCrackleLevel,
  onToggleFoley,
  onNeedleDrop,
  onBlockedByDustCover,
  onFocusLinerNotes,
}: TurntableDeckProps) {
  const { setNodeRef: setPlatterDropRef, isOver } = useDroppable({
    id: 'turntable-platter',
  });

  const lastZeroSnapRef = useRef(Math.abs(pitchPercent) < 0.05);
  const quartzLocked = Math.abs(pitchPercent) < 0.05;
  const quality = activeTrack?.quality;

  const handleSliderPitchChange = (raw: number) => {
    const { value, snappedToZero } = snapPitchWithCenterDetent(raw, 0.25);
    if (snappedToZero && !lastZeroSnapRef.current) {
      foleyEngine.playDetentClick();
    }
    lastZeroSnapRef.current = snappedToZero;
    onSetPitchPercent(value);
  };

  const noopScrub = (_preview: ScrubPreviewInfo | null) => {};

  return (
    <section
      className="hifi-turntable-unit"
      data-powered={powerOn ? 'true' : 'false'}
      aria-label="Physical 3D Vinyl Turntable and Brushed-Metal Tube Preamp"
    >
      {/* Borderless 3D Listening Desk Stage (zero floating SaaS pills!) */}
      <div
        ref={setPlatterDropRef}
        className={`turntable-stage-frame ${isOver ? 'is-drop-target' : ''}`}
        data-testid="platter-drop-zone"
      >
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
          tonearmOverPlatter={tonearmOverPlatter}
          dustCoverOpen={dustCoverOpen}
          plinthFinish={plinthFinish}
          cameraPreset={cameraPreset}
          flipTrigger={flipTrigger}
          isDropHover={isOver}
          recordWeightMounted={recordWeightMounted}
          brushingActive={brushingActive}
          onTogglePower={onTogglePower}
          onToggleStartStop={onToggleStartStop}
          onSetRpm={onSetRpm}
          onSetPitchPercent={onSetPitchPercent}
          onToggleCueLever={onToggleCueLever}
          onToggleDustCover={onToggleDustCover}
          onToggleRecordWeight={onToggleRecordWeight}
          onTriggerBrush={onTriggerBrush}
          onNeedleDrop={onNeedleDrop}
          onBlockedByDustCover={onBlockedByDustCover}
          onChangeCameraPreset={onChangeCameraPreset}
          onFocusLinerNotes={onFocusLinerNotes}
          onScrubPreviewChange={noopScrub}
        />
      </div>

      {/* Slim Machined Instrument Strip: Lid, Chassis Finish, Desk Tools & Camera Angles */}
      <div className="chassis-utility-strip">
        <div className="utility-strip-group" role="group" aria-label="观察视角切换">
          <Camera size={12} className="strip-icon" />
          {(
            [
              { id: 'studio', label: '书桌实景' },
              { id: 'top', label: '俯视盘面' },
              { id: 'macro', label: '唱针微距' },
            ] as const
          ).map((cam) => (
            <button
              key={cam.id}
              type="button"
              className={`strip-rocker-btn ${cameraPreset === cam.id ? 'is-active' : ''}`}
              onClick={() => {
                foleyEngine.playSwitchClick(1.04);
                onChangeCameraPreset(cam.id);
              }}
            >
              {cam.label}
            </button>
          ))}
        </div>

        <div className="utility-strip-group">
          <button
            type="button"
            className={`strip-rocker-btn ${dustCoverOpen ? 'is-active' : ''}`}
            onClick={onToggleDustCover}
            title="掀开或合上亚克力防尘盖"
          >
            <Layers size={12} />
            <span>{dustCoverOpen ? '防尘盖：掀开' : '防尘盖：闭合'}</span>
          </button>

          <button
            type="button"
            className={`strip-rocker-btn ${recordWeightMounted ? 'is-active' : ''}`}
            disabled={!album || isBusyRitual}
            onClick={onToggleRecordWeight}
            title="点击放上/取下桌面黄铜唱片镇"
          >
            <Weight size={12} />
            <span>{recordWeightMounted ? '唱片镇：已压盘' : '黄铜唱片镇'}</span>
          </button>

          <button
            type="button"
            className={`strip-rocker-btn ${brushingActive ? 'is-active' : ''}`}
            disabled={!album || brushingActive || isBusyRitual}
            onClick={onTriggerBrush}
            title="转盘转动且唱臂抬起时，用碳纤维毛刷清扫浮尘"
          >
            <Sparkles size={12} />
            <span>
              {brushingActive ? '清灰中...' : dustCleaned ? '已清灰' : '碳纤维刷'}
            </span>
          </button>

          <button
            type="button"
            className="strip-rocker-btn"
            onClick={onTogglePlinthFinish}
            title="切换拉丝银铝 / 缎面胡桃木底座材质"
          >
            <span>{plinthFinish === 'silver' ? '机身：拉丝银铝' : '机身：缎面胡桃木'}</span>
          </button>
        </div>
      </div>

      {/* Stacked McIntosh / Luxman Brushed-Metal Tube Phono Preamp Faceplate */}
      <div className="preamp-faceplate">
        <span className="chassis-screw tl" aria-hidden="true" />
        <span className="chassis-screw tr" aria-hidden="true" />
        <span className="chassis-screw bl" aria-hidden="true" />
        <span className="chassis-screw br" aria-hidden="true" />

        {/* Left Cluster: Direct-Drive Mechanical Transport & Handling Controls */}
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
              disabled={!powerOn || isBusyRitual}
              title="启动 / 制动转盘直驱电机 (Space)"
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
              disabled={!powerOn || !album || isBusyRitual}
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
          </div>

          <div className="hardware-switch-row">
            {album?.hasSideB && (
              <button
                type="button"
                className="metal-micro flip-micro"
                disabled={isBusyRitual}
                onClick={onFlipSide}
                title="按真实流程抬臂、停盘并 3D 翻转黑胶 A/B 面"
              >
                <RotateCw size={12} />
                <span>翻至 SIDE {activeSide === 'A' ? 'B' : 'A'}</span>
              </button>
            )}

            {album && (
              <button
                type="button"
                className="metal-micro eject-micro"
                disabled={isBusyRitual}
                onClick={onEjectToSleeve}
                title="抬臂归位、停盘并收起黑胶回纸袋"
              >
                <RotateCcw size={12} />
                <span>收碟回袋</span>
              </button>
            )}
          </div>

          {/* Machined Pitch Fader Slot with 0.0% Quartz Detent */}
          <div className="pitch-fader-recess">
            <div className="pitch-fader-meta">
              <span>PITCH ±8%</span>
              <button
                type="button"
                className={`quartz-pill ${quartzLocked ? 'is-locked' : ''}`}
                onClick={() => {
                  foleyEngine.playDetentClick();
                  onSetPitchPercent(0);
                }}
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
              onChange={(e) => handleSliderPitchChange(Number(e.target.value))}
              aria-label="Pitch percentage control"
            />
          </div>
        </div>

        {/* Center Cluster: Amber VFD Mechanical Telemetry + Stereo Analog VU Meters */}
        <div className="console-block vu-console-block">
          <div className="vfd-window" data-powered={powerOn ? 'true' : 'false'}>
            <div className="vfd-top-row">
              <span className="vfd-status-text">{ritualStatusText}</span>
              <span className="vfd-timecode">
                {activeTrack
                  ? `${formatDuration(currentTimeSec)} / ${formatDuration(activeTrack.duration)}`
                  : '--:-- / --:--'}
              </span>
            </div>
            <div className="vfd-led-matrix">
              <span className={`vfd-dot-led ${powerOn && quality?.lossless ? 'is-lit' : ''}`}>
                LOSSLESS
              </span>
              <span className={`vfd-dot-led ${powerOn && quality?.format ? 'is-lit' : ''}`}>
                {quality?.format ?? 'PCM'}
              </span>
              <span
                className={`vfd-dot-led ${powerOn && (quality?.sampleRate ?? 0) >= 88200 ? 'is-hi' : powerOn && quality?.sampleRate ? 'is-lit' : ''}`}
              >
                {quality?.sampleRate
                  ? `${(quality.sampleRate / 1000).toFixed(quality.sampleRate % 1000 === 0 ? 0 : 1)}kHz`
                  : '— kHz'}
              </span>
              <span className={`vfd-dot-led ${powerOn && !analogFxEnabled ? 'is-green' : ''}`}>
                PURE DIRECT
              </span>
              <span className={`vfd-dot-led ${powerOn && analogFxEnabled ? 'is-lit' : ''}`}>
                TUBE PHONO
              </span>
            </div>
          </div>

          <VUMeterPair powerOn={powerOn} />
        </div>

        {/* Right Cluster: Dual 12AX7 Vacuum Tube Glow Window + Knurled Potentiometers */}
        <div className="console-block preamp-knobs-block">
          <div className="preamp-tube-header">
            <div className="block-engraving">PHONO STAGE · 12AX7</div>
            {/* Visible Dual Vacuum Tube Filament Viewport */}
            <div
              className={`tube-viewport ${powerOn && analogFxEnabled ? 'is-glowing' : ''}`}
              title={
                analogFxEnabled
                  ? '12AX7 胆前级已接入（灯丝点亮）'
                  : 'Pure Direct 直通旁路（电子管断开）'
              }
              aria-hidden="true"
            >
              <span className="vacuum-tube" />
              <span className="vacuum-tube" />
            </div>
          </div>

          <div className="preamp-top-toggles">
            <button
              type="button"
              className={`mode-brass-toggle ${!analogFxEnabled ? 'is-pure' : 'is-analog'}`}
              onClick={onToggleAnalogFx}
              title="默认 Pure Direct 零染色无损直通；切换 Tube Phono 接入胆机暖声与黑胶表面底噪"
            >
              <Disc3 size={12} />
              <span>{analogFxEnabled ? 'TUBE PHONO' : 'PURE DIRECT'}</span>
            </button>

            <button
              type="button"
              className={`metal-micro ${foleyEnabled ? 'is-active' : ''}`}
              onClick={onToggleFoley}
              title="机械开关、抽碟与落针拟音"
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
              displayValue={
                analogFxEnabled
                  ? dustCleaned
                    ? `${Math.round(crackleLevel * 100)}%·净`
                    : `${Math.round(crackleLevel * 100)}%`
                  : 'BYPASS'
              }
              onChange={onSetCrackleLevel}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

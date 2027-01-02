import {
  Component,
  type ComponentRef,
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { PlinthFinish, RecordAlbum, Track, TurntableRPM } from '@vinyl/shared';
import { audioEngine } from '../../audio/AudioEngine';
import { foleyEngine } from '../../audio/FoleyEngine';
import {
  computeGrooveBands,
  computeVinylWarpHeight,
  formatDuration,
  radialFractionToPlayback,
  snapPitchWithCenterDetent,
  type GrooveBand,
} from '../../utils/turntableMath';
import { DeskProps3D } from './DeskProps3D';
import { Preamp3D } from './Preamp3D';
import {
  createAlbumJacketTexture,
  createBrushedAluminumTextures,
  createCenterLabelTexture,
  createKnurledMetalBumpTexture,
  createListeningDeskWoodTextures,
  createPitchScaleTexture,
  createPlatterStrobeRimTextures,
  createRadialAnisotropyMap,
  createRubberMatTexture,
  createVinylGrooveTextures,
  createWalnutWoodTextures,
  extractDominantColorFromImage,
} from './proceduralTextures';

export type CameraPreset = 'panorama' | 'deck' | 'macro' | 'preamp' | 'crate' | 'sleeve';

export interface ScrubPreviewInfo {
  trackNo: number;
  trackTitle: string;
  seekSeconds: number;
}

interface Turntable3DSceneProps {
  album: RecordAlbum | null;
  albums: RecordAlbum[];
  activeSide: 'A' | 'B';
  sideTracks: Track[];
  currentTrackIndex: number;
  powerOn: boolean;
  spinning: boolean;
  rpm: TurntableRPM;
  pitchPercent: number;
  cueLeverUp: boolean;
  tonearmOverPlatter: boolean;
  dustCoverOpen: boolean;
  plinthFinish: PlinthFinish;
  cameraPreset: CameraPreset;
  flipTrigger: number;
  recordWeightMounted: boolean;
  brushingActive: boolean;
  analogFxEnabled: boolean;
  volume: number;
  muted: boolean;
  warmthLevel: number;
  crackleLevel: number;
  onTogglePower: () => void;
  onToggleStartStop: () => void;
  onSetRpm: (rpm: TurntableRPM) => void;
  onSetPitchPercent: (pitch: number) => void;
  onToggleCueLever: () => void;
  onToggleDustCover: () => void;
  onToggleRecordWeight: () => void;
  onTriggerBrush: () => void;
  onToggleAnalogFx: () => void;
  onToggleMute: () => void;
  onSetVolume: (v: number) => void;
  onSetWarmthLevel: (v: number) => void;
  onSetCrackleLevel: (v: number) => void;
  onNeedleDrop: (trackIndex: number, seekSeconds: number) => void;
  onBlockedByDustCover: (actionLabel: string) => void;
  onChangeCameraPreset: (preset: CameraPreset) => void;
  onOpenCrate: () => void;
  onOpenLinerNotes: () => void;
  onHoverHint: (hint: string | null) => void;
}

// Physical SL-1200G scaled dimensions (1 unit ≈ 10cm)
const PLATTER_CENTER_X = -0.46;
const PLATTER_CENTER_Z = 0.02;
const VINYL_RADIUS = 1.5;
const OUTER_GROOVE_R = 1.42;
const INNER_GROOVE_R = 0.64;

// Exact pivot-to-spindle trigonometry for L_arm = 2.30 units
const ARM_PIVOT_X = 1.54;
const ARM_PIVOT_Y = 0.48;
const ARM_PIVOT_Z = -0.82;
const ARM_REST_YAW = (-11 * Math.PI) / 180;
const ARM_OUTER_YAW = (-30.32 * Math.PI) / 180;
const ARM_INNER_YAW = (-51.1 * Math.PI) / 180;
const ARM_LIFT_PITCH = -0.135;

// Pitch fader Z bounds on right deck plate
const PITCH_CENTER_Z = 0.56;
const PITCH_HALF_TRAVEL = 0.52;

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  panorama: { pos: [0.35, 3.85, 6.85], target: [0.1, 0.25, 0.05] },
  deck: { pos: [0.15, 3.35, 4.1], target: [-0.18, 0.2, 0.06] },
  macro: { pos: [1.3, 1.24, 2.26], target: [0.02, 0.36, 0.72] },
  preamp: { pos: [2.95, 1.28, 3.15], target: [3.48, 0.24, 0.14] },
  crate: { pos: [-2.2, 2.45, 4.05], target: [-3.42, 0.28, 1.22] },
  sleeve: { pos: [-1.95, 1.65, 2.2], target: [-3.48, 0.56, -0.92] },
};

function CameraRig({
  preset,
  isInteractingRef,
}: {
  preset: CameraPreset;
  isInteractingRef: RefObject<boolean>;
}) {
  const { camera } = useThree();
  const controlsRef = useRef<ComponentRef<typeof OrbitControls> | null>(null);
  const transitioningRef = useRef(true);
  const userOrbitedRef = useRef(false);
  const desiredPos = useRef(new THREE.Vector3(...CAMERA_PRESETS[preset].pos));
  const desiredTarget = useRef(new THREE.Vector3(...CAMERA_PRESETS[preset].target));

  useEffect(() => {
    desiredPos.current.set(...CAMERA_PRESETS[preset].pos);
    desiredTarget.current.set(...CAMERA_PRESETS[preset].target);
    transitioningRef.current = true;
    userOrbitedRef.current = false;
  }, [preset]);

  useFrame((state, delta) => {
    if (!controlsRef.current) return;
    controlsRef.current.enabled = !isInteractingRef.current;

    if (transitioningRef.current) {
      const alpha = 1 - Math.exp(-Math.min(delta, 0.05) * 5.8);
      camera.position.lerp(desiredPos.current, alpha);
      controlsRef.current.target.lerp(desiredTarget.current, alpha);
      controlsRef.current.update();

      if (
        camera.position.distanceTo(desiredPos.current) < 0.015 &&
        controlsRef.current.target.distanceTo(desiredTarget.current) < 0.015
      ) {
        transitioningRef.current = false;
      }
      return;
    }

    // Subtle cinematic breathing sway in wide panorama mode when untouched
    if (preset === 'panorama' && !userOrbitedRef.current && !isInteractingRef.current) {
      const t = state.clock.elapsedTime;
      const base = CAMERA_PRESETS.panorama.pos;
      camera.position.x = base[0] + Math.sin(t * 0.22) * 0.14;
      camera.position.y = base[1] + Math.cos(t * 0.17) * 0.05;
      controlsRef.current.update();
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enablePan={false}
      enableDamping
      dampingFactor={0.07}
      minDistance={1.85}
      maxDistance={10.5}
      minPolarAngle={0.14}
      maxPolarAngle={Math.PI / 2 - 0.12}
      onStart={() => {
        transitioningRef.current = false;
        userOrbitedRef.current = true;
      }}
    />
  );
}

interface TurntableAssemblyProps
  extends Omit<
    Turntable3DSceneProps,
    | 'cameraPreset'
    | 'albums'
    | 'analogFxEnabled'
    | 'volume'
    | 'muted'
    | 'warmthLevel'
    | 'crackleLevel'
    | 'onToggleAnalogFx'
    | 'onToggleMute'
    | 'onSetVolume'
    | 'onSetWarmthLevel'
    | 'onSetCrackleLevel'
    | 'onOpenCrate'
    | 'onOpenLinerNotes'
  > {
  grooveBands: GrooveBand[];
  isInteractingRef: RefObject<boolean>;
  coverImg: HTMLImageElement | null;
  onScrubPreviewChange: (preview: ScrubPreviewInfo | null) => void;
}

function TurntableAssembly({
  album,
  activeSide,
  currentTrackIndex,
  powerOn,
  spinning,
  rpm,
  pitchPercent,
  cueLeverUp,
  tonearmOverPlatter,
  dustCoverOpen,
  plinthFinish,
  flipTrigger,
  recordWeightMounted,
  brushingActive,
  grooveBands,
  isInteractingRef,
  coverImg,
  onTogglePower,
  onToggleStartStop,
  onSetRpm,
  onSetPitchPercent,
  onToggleCueLever,
  onToggleDustCover,
  onToggleRecordWeight,
  onTriggerBrush,
  onNeedleDrop,
  onBlockedByDustCover,
  onChangeCameraPreset,
  onHoverHint,
  onScrubPreviewChange,
}: TurntableAssemblyProps) {
  const platterSpinRef = useRef<THREE.Group | null>(null);
  const strobeRimRef = useRef<THREE.Mesh | null>(null);
  const vinylFlipGroupRef = useRef<THREE.Group | null>(null);
  const tonearmYawRef = useRef<THREE.Group | null>(null);
  const tonearmPitchRef = useRef<THREE.Group | null>(null);
  const dustCoverHingeRef = useRef<THREE.Group | null>(null);
  const startButtonRef = useRef<THREE.Mesh | null>(null);
  const cueLeverMeshRef = useRef<THREE.Group | null>(null);
  const recordWeightRef = useRef<THREE.Group | null>(null);
  const carbonBrushRef = useRef<THREE.Group | null>(null);

  const weightTargetPos = useRef(new THREE.Vector3());
  const brushTargetPos = useRef(new THREE.Vector3());

  const physRef = useRef({
    omega: 0,
    platterRot: 0,
    strobeRot: 0,
    armYaw: ARM_REST_YAW,
    armPitch: ARM_LIFT_PITCH,
    dustCoverAngle: dustCoverOpen ? -0.96 : 0,
    draggingNeedle: false,
    draggingPitch: false,
    nudgeBraking: false,
    lastPitchZeroSnap: Math.abs(pitchPercent) < 0.05,
    manualFrac: 0,
    flipProgress: 1,
    lastFlipTrigger: flipTrigger,
    brushPhase: 0,
  });

  const hardwareTextures = useMemo(() => {
    const alu = createBrushedAluminumTextures();
    const walnut = createWalnutWoodTextures();
    const strobe = createPlatterStrobeRimTextures();
    const mat = createRubberMatTexture();
    const aniso = createRadialAnisotropyMap();
    const pitchScale = createPitchScaleTexture();
    const knurl = createKnurledMetalBumpTexture();
    return { alu, walnut, strobe, mat, aniso, pitchScale, knurl };
  }, []);

  useEffect(() => {
    return () => {
      hardwareTextures.alu.map.dispose();
      hardwareTextures.alu.bumpMap.dispose();
      hardwareTextures.alu.roughnessMap.dispose();
      hardwareTextures.walnut.map.dispose();
      hardwareTextures.walnut.bumpMap.dispose();
      hardwareTextures.strobe.map.dispose();
      hardwareTextures.strobe.bumpMap.dispose();
      hardwareTextures.mat.dispose();
      hardwareTextures.aniso.dispose();
      hardwareTextures.pitchScale.dispose();
      hardwareTextures.knurl.dispose();
    };
  }, [hardwareTextures]);

  const waxColor = album?.pressing?.vinylColor || '#111113';
  const grooveTextures = useMemo(() => {
    return createVinylGrooveTextures(grooveBands, waxColor);
  }, [grooveBands, waxColor]);

  useEffect(() => {
    return () => {
      grooveTextures.map.dispose();
      grooveTextures.bumpMap.dispose();
      grooveTextures.roughnessMap.dispose();
    };
  }, [grooveTextures]);

  const centerLabelTex = useMemo(() => {
    if (!album) return null;
    return createCenterLabelTexture({
      title: album.title,
      artist: album.artist,
      side: activeSide,
      rpm,
      catalogNumber: album.pressing?.catalogNumber,
      recordLabel: album.pressing?.label,
      coverImage: coverImg,
    });
  }, [album, activeSide, rpm, coverImg]);

  useEffect(() => {
    return () => {
      centerLabelTex?.dispose();
    };
  }, [centerLabelTex]);

  const sArmGeometry = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, -0.05),
      new THREE.Vector3(0.02, 0, 0.36),
      new THREE.Vector3(0.135, 0, 0.78),
      new THREE.Vector3(0.095, -0.004, 1.24),
      new THREE.Vector3(-0.085, -0.012, 1.66),
      new THREE.Vector3(-0.015, -0.018, 1.98),
    ]);
    return new THREE.TubeGeometry(curve, 48, 0.026, 16, false);
  }, []);

  // Braided cloth RCA stereo cables curving cleanly from turntable rear into the 3D Tube Phono Preamp!
  const cableGeometries = useMemo(() => {
    const makeBridgeCable = (xStart: number, xEnd: number, zMid: number) =>
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(xStart, -0.02, -1.72),
          new THREE.Vector3(xStart, -0.18, -2.18),
          new THREE.Vector3((xStart + xEnd) * 0.5, -0.34, zMid),
          new THREE.Vector3(xEnd, -0.22, -1.15),
          new THREE.Vector3(xEnd + 0.12, -0.04, -0.62),
        ]),
        32,
        0.022,
        10,
        false,
      );
    return {
      leftRca: makeBridgeCable(0.65, 3.15, -2.6),
      rightRca: makeBridgeCable(0.88, 3.38, -2.42),
      ground: makeBridgeCable(0.45, 2.95, -2.72),
    };
  }, []);

  useEffect(() => {
    return () => {
      sArmGeometry.dispose();
      cableGeometries.leftRca.dispose();
      cableGeometries.rightRca.dispose();
      cableGeometries.ground.dispose();
    };
  }, [sArmGeometry, cableGeometries]);

  useEffect(() => {
    if (flipTrigger !== physRef.current.lastFlipTrigger) {
      physRef.current.lastFlipTrigger = flipTrigger;
      physRef.current.flipProgress = 0;
    }
  }, [flipTrigger]);

  const livePropsRef = useRef({
    powerOn,
    spinning,
    rpm,
    pitchPercent,
    cueLeverUp,
    tonearmOverPlatter,
    dustCoverOpen,
    hasAlbum: Boolean(album),
    grooveBands,
    currentTrackIndex,
    recordWeightMounted,
    brushingActive,
  });

  useEffect(() => {
    livePropsRef.current = {
      powerOn,
      spinning,
      rpm,
      pitchPercent,
      cueLeverUp,
      tonearmOverPlatter,
      dustCoverOpen,
      hasAlbum: Boolean(album),
      grooveBands,
      currentTrackIndex,
      recordWeightMounted,
      brushingActive,
    };
  });

  useFrame((_state, rawDelta) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDelta));
    const p = livePropsRef.current;
    const phys = physRef.current;

    const motorActive = p.powerOn && p.spinning;
    const nudgeScale = phys.nudgeBraking && motorActive ? 0.86 : 1.0;
    const targetOmega = motorActive
      ? ((2 * Math.PI * p.rpm) / 60) * (1 + p.pitchPercent / 100) * nudgeScale
      : 0;

    if (motorActive) {
      const alpha = 1 - Math.exp(-dt / (phys.nudgeBraking ? 0.08 : 0.14));
      phys.omega += (targetOmega - phys.omega) * alpha;
    } else {
      phys.omega *= Math.exp(-dt / 0.24);
      if (phys.omega < 0.002) phys.omega = 0;
    }

    phys.platterRot -= phys.omega * dt;
    if (platterSpinRef.current) {
      platterSpinRef.current.rotation.y = phys.platterRot;
    }

    if (strobeRimRef.current) {
      const nominalOmega = (2 * Math.PI * p.rpm) / 60;
      const slip = phys.omega > 0.08 ? phys.omega - nominalOmega : phys.omega;
      phys.strobeRot -= slip * dt;
      strobeRimRef.current.rotation.y = phys.strobeRot;
    }

    const warpHeight =
      p.hasAlbum && phys.flipProgress >= 1
        ? computeVinylWarpHeight(phys.platterRot, 0.72, 0.0042)
        : 0;

    if (vinylFlipGroupRef.current) {
      if (phys.flipProgress < 1) {
        phys.flipProgress = Math.min(1, phys.flipProgress + dt * 1.25);
        const t = phys.flipProgress;
        const eased = t * t * (3 - 2 * t);
        const lift = Math.sin(t * Math.PI) * 0.78;
        vinylFlipGroupRef.current.position.y = 0.358 + lift;
        vinylFlipGroupRef.current.rotation.x = eased * Math.PI * 2;
        vinylFlipGroupRef.current.rotation.z = 0;
      } else {
        vinylFlipGroupRef.current.position.y = 0.358 + warpHeight * 0.35;
        vinylFlipGroupRef.current.rotation.x = Math.sin(phys.platterRot) * 0.0024;
        vinylFlipGroupRef.current.rotation.z = Math.cos(phys.platterRot) * 0.0024;
      }
    }

    let targetYaw = ARM_REST_YAW;
    let targetPitch = ARM_LIFT_PITCH;

    if (phys.draggingNeedle && p.hasAlbum) {
      targetYaw = ARM_OUTER_YAW + phys.manualFrac * (ARM_INNER_YAW - ARM_OUTER_YAW);
      targetPitch = ARM_LIFT_PITCH * 0.88;
    } else if (p.hasAlbum && p.grooveBands.length > 0 && p.tonearmOverPlatter) {
      const band = p.grooveBands[p.currentTrackIndex];
      let frac = 0;
      if (band) {
        const trackDur = Math.max(1, band.track.duration);
        const curSec = audioEngine.getCurrentTime();
        const inTrack = Math.max(0, Math.min(1, curSec / trackDur));
        frac = band.startFrac + inTrack * (band.endFrac - band.startFrac);
      }
      targetYaw = ARM_OUTER_YAW + frac * (ARM_INNER_YAW - ARM_OUTER_YAW);
      const isStylusResting = !p.cueLeverUp && p.powerOn && phys.flipProgress >= 1;
      targetPitch = isStylusResting ? -warpHeight * 0.95 : ARM_LIFT_PITCH;
    }

    const yawTau = phys.draggingNeedle ? 0.03 : 0.16;
    const lowering = targetPitch > phys.armPitch;
    const pitchTau = lowering ? 0.19 : 0.085;
    phys.armYaw += (targetYaw - phys.armYaw) * (1 - Math.exp(-dt / yawTau));
    phys.armPitch += (targetPitch - phys.armPitch) * (1 - Math.exp(-dt / pitchTau));

    if (tonearmYawRef.current) tonearmYawRef.current.rotation.y = phys.armYaw;
    if (tonearmPitchRef.current) tonearmPitchRef.current.rotation.x = phys.armPitch;

    const targetLidAngle = p.dustCoverOpen ? -0.98 : 0;
    phys.dustCoverAngle += (targetLidAngle - phys.dustCoverAngle) * (1 - Math.exp(-dt / 0.15));
    if (dustCoverHingeRef.current) {
      dustCoverHingeRef.current.rotation.x = phys.dustCoverAngle;
    }

    if (startButtonRef.current) {
      const targetY = p.spinning && p.powerOn ? 0.172 : 0.188;
      startButtonRef.current.position.y += (targetY - startButtonRef.current.position.y) * 0.25;
    }
    if (cueLeverMeshRef.current) {
      const targetLeverRot = p.cueLeverUp ? -0.44 : 0.24;
      cueLeverMeshRef.current.rotation.x += (targetLeverRot - cueLeverMeshRef.current.rotation.x) * 0.18;
    }

    if (recordWeightRef.current) {
      const onSpindle = p.recordWeightMounted && p.hasAlbum && phys.flipProgress >= 1;
      weightTargetPos.current.set(
        onSpindle ? PLATTER_CENTER_X : 2.52,
        onSpindle ? 0.445 : -0.275,
        onSpindle ? PLATTER_CENTER_Z : 1.54,
      );
      recordWeightRef.current.position.lerp(weightTargetPos.current, 1 - Math.exp(-dt / 0.12));
      if (onSpindle) recordWeightRef.current.rotation.y = phys.platterRot;
    }

    if (carbonBrushRef.current) {
      if (p.brushingActive && p.hasAlbum) {
        phys.brushPhase += dt * 1.4;
        const sweepOffset = Math.sin(phys.brushPhase) * 0.18;
        brushTargetPos.current.set(
          PLATTER_CENTER_X - 0.88 + sweepOffset,
          0.46,
          PLATTER_CENTER_Z + 0.56,
        );
        carbonBrushRef.current.position.lerp(brushTargetPos.current, 1 - Math.exp(-dt / 0.12));
        carbonBrushRef.current.rotation.y += (0.48 - carbonBrushRef.current.rotation.y) * 0.14;
        carbonBrushRef.current.rotation.z += (-0.16 - carbonBrushRef.current.rotation.z) * 0.14;
      } else {
        phys.brushPhase = 0;
        brushTargetPos.current.set(-1.72, -0.32, 2.22);
        carbonBrushRef.current.position.lerp(brushTargetPos.current, 1 - Math.exp(-dt / 0.14));
        carbonBrushRef.current.rotation.y += (0.14 - carbonBrushRef.current.rotation.y) * 0.12;
        carbonBrushRef.current.rotation.z += (0 - carbonBrushRef.current.rotation.z) * 0.12;
      }
    }
  });

  const computeGrooveFracFromPoint = (pt: THREE.Vector3): number => {
    const r = Math.hypot(pt.x - PLATTER_CENTER_X, pt.z - PLATTER_CENTER_Z);
    const clampedR = Math.max(INNER_GROOVE_R, Math.min(OUTER_GROOVE_R, r));
    return (OUTER_GROOVE_R - clampedR) / (OUTER_GROOVE_R - INNER_GROOVE_R);
  };

  const beginNeedleDrag = (point: THREE.Vector3) => {
    if (!dustCoverOpen) {
      onBlockedByDustCover('手动移臂落针');
      return;
    }
    if (!album || grooveBands.length === 0) return;

    if (!tonearmOverPlatter) foleyEngine.playTonearmClip(false);
    const frac = computeGrooveFracFromPoint(point);
    physRef.current.draggingNeedle = true;
    isInteractingRef.current = true;
    physRef.current.manualFrac = frac;
    audioEngine.fadeForCue(true, 80);

    const resolved = radialFractionToPlayback(grooveBands, frac);
    if (resolved) {
      onScrubPreviewChange({
        trackNo: resolved.track.trackNo || resolved.trackIndex + 1,
        trackTitle: resolved.track.title,
        seekSeconds: resolved.seekSeconds,
      });
    }
  };

  const handleVinylPointerDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    beginNeedleDrag(e.point);
  };

  const handleVinylPointerMove = (e: ThreeEvent<PointerEvent>) => {
    if (!physRef.current.draggingNeedle) return;
    e.stopPropagation();
    const frac = computeGrooveFracFromPoint(e.point);
    physRef.current.manualFrac = frac;

    const resolved = radialFractionToPlayback(grooveBands, frac);
    if (resolved) {
      onScrubPreviewChange({
        trackNo: resolved.track.trackNo || resolved.trackIndex + 1,
        trackTitle: resolved.track.title,
        seekSeconds: resolved.seekSeconds,
      });
    }
  };

  const updatePitchFromWorldZ = (worldZ: number) => {
    const rawPitch = ((worldZ - PITCH_CENTER_Z) / PITCH_HALF_TRAVEL) * 8;
    const { value, snappedToZero } = snapPitchWithCenterDetent(rawPitch, 0.28);
    if (snappedToZero && !physRef.current.lastPitchZeroSnap) {
      foleyEngine.playDetentClick();
    }
    physRef.current.lastPitchZeroSnap = snappedToZero;
    onSetPitchPercent(value);
  };

  const handlePitchPointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (!dustCoverOpen) {
      e.stopPropagation();
      onBlockedByDustCover('调节 Pitch 调速推子');
      return;
    }
    if (!powerOn) return;
    e.stopPropagation();
    physRef.current.draggingPitch = true;
    isInteractingRef.current = true;
    updatePitchFromWorldZ(e.point.z);
  };

  const handlePitchPointerMove = (e: ThreeEvent<PointerEvent>) => {
    if (!physRef.current.draggingPitch) return;
    e.stopPropagation();
    updatePitchFromWorldZ(e.point.z);
  };

  const handleRimBrakeDown = (e: ThreeEvent<PointerEvent>) => {
    if (!dustCoverOpen) {
      e.stopPropagation();
      onBlockedByDustCover('指触转盘边缘控速');
      return;
    }
    if (!powerOn || !spinning) return;
    e.stopPropagation();
    physRef.current.nudgeBraking = true;
    isInteractingRef.current = true;
    audioEngine.setPlatterNudge(0.86);
  };

  const finishAllInteractions = () => {
    if (physRef.current.draggingNeedle) {
      const finalFrac = physRef.current.manualFrac;
      physRef.current.draggingNeedle = false;
      isInteractingRef.current = false;
      onScrubPreviewChange(null);

      const resolved = radialFractionToPlayback(grooveBands, finalFrac);
      if (resolved) onNeedleDrop(resolved.trackIndex, resolved.seekSeconds);
    }

    if (physRef.current.draggingPitch) {
      physRef.current.draggingPitch = false;
      isInteractingRef.current = false;
    }

    if (physRef.current.nudgeBraking) {
      physRef.current.nudgeBraking = false;
      isInteractingRef.current = false;
      audioEngine.setPlatterNudge(1.0);
    }
  };

  useEffect(() => {
    const onWindowUp = () => finishAllInteractions();
    window.addEventListener('pointerup', onWindowUp);
    return () => window.removeEventListener('pointerup', onWindowUp);
  });

  const isWalnut = plinthFinish === 'walnut';
  const quartzLocked = Math.abs(pitchPercent) < 0.05;
  const pitchKnobZ = PITCH_CENTER_Z + (pitchPercent / 8) * PITCH_HALF_TRAVEL;
  const isColoredWax = waxColor.toLowerCase() !== '#111113';

  return (
    <group position={[0, -0.05, 0]}>
      {/* Braided RCA Interconnects bridging Turntable Rear -> 3D Tube Phono Preamp */}
      <group>
        <mesh geometry={cableGeometries.leftRca} castShadow>
          <meshStandardMaterial color="#1f1d1b" roughness={0.85} metalness={0.12} />
        </mesh>
        <mesh geometry={cableGeometries.rightRca} castShadow>
          <meshStandardMaterial color="#381d1a" roughness={0.85} metalness={0.12} />
        </mesh>
        <mesh geometry={cableGeometries.ground} castShadow>
          <meshStandardMaterial color="#2b2926" roughness={0.75} metalness={0.25} />
        </mesh>
        {[0.65, 0.88].map((x, idx) => (
          <mesh key={idx} position={[x, -0.02, -1.78]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.045, 0.045, 0.14, 16]} />
            <meshStandardMaterial
              color={idx === 0 ? '#d8b464' : '#c84b3e'}
              roughness={0.24}
              metalness={0.9}
            />
          </mesh>
        ))}
      </group>

      {/* Isolation Feet & Multi-Layer Plinth */}
      {[
        [-1.92, -0.25, -1.42],
        [1.92, -0.25, -1.42],
        [-1.92, -0.25, 1.42],
        [1.92, -0.25, 1.42],
      ].map(([x, y, z], idx) => (
        <group key={idx} position={[x!, y!, z!]}>
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[0.21, 0.24, 0.14, 32]} />
            <meshStandardMaterial color="#181716" roughness={0.78} metalness={0.15} />
          </mesh>
          <mesh position={[0, 0.05, 0]}>
            <cylinderGeometry args={[0.225, 0.225, 0.03, 32]} />
            <meshStandardMaterial color="#c9c6be" roughness={0.26} metalness={0.9} />
          </mesh>
        </group>
      ))}

      <mesh position={[0, -0.1, 0]} castShadow receiveShadow>
        <boxGeometry args={[4.44, 0.18, 3.45]} />
        <meshStandardMaterial color="#151413" roughness={0.75} metalness={0.12} />
      </mesh>

      <mesh
        position={[0, 0.075, 0]}
        castShadow
        receiveShadow
        onDoubleClick={(e) => {
          e.stopPropagation();
          onChangeCameraPreset('deck');
        }}
      >
        <boxGeometry args={[4.52, 0.17, 3.53]} />
        {isWalnut ? (
          <meshPhysicalMaterial
            key="walnut"
            map={hardwareTextures.walnut.map}
            bumpMap={hardwareTextures.walnut.bumpMap}
            bumpScale={0.014}
            roughness={0.32}
            metalness={0.04}
            clearcoat={0.62}
            clearcoatRoughness={0.24}
          />
        ) : (
          <meshStandardMaterial
            key="silver"
            map={hardwareTextures.alu.map}
            bumpMap={hardwareTextures.alu.bumpMap}
            bumpScale={0.005}
            roughnessMap={hardwareTextures.alu.roughnessMap}
            roughness={0.3}
            metalness={0.86}
          />
        )}
      </mesh>

      {isWalnut && (
        <mesh position={[0, 0.163, 0]} receiveShadow>
          <boxGeometry args={[4.26, 0.008, 3.27]} />
          <meshStandardMaterial color="#181716" roughness={0.48} metalness={0.48} />
        </mesh>
      )}

      <mesh position={[PLATTER_CENTER_X, 0.164, PLATTER_CENTER_Z]} receiveShadow>
        <cylinderGeometry args={[1.71, 1.71, 0.01, 72]} />
        <meshStandardMaterial color="#121110" roughness={0.65} metalness={0.35} />
      </mesh>

      {/* Die-Cast Platter, 4-Row Strobe Rim & 180g Vinyl */}
      <group position={[PLATTER_CENTER_X, 0, PLATTER_CENTER_Z]}>
        <mesh
          ref={strobeRimRef}
          position={[0, 0.242, 0]}
          castShadow
          receiveShadow
          onPointerOver={(e) => {
            e.stopPropagation();
            if (spinning && powerOn) {
              document.body.style.cursor = 'grab';
              onHoverHint('铝制频闪盘缘 · 按住施加手指摩擦控速');
            }
          }}
          onPointerOut={() => {
            document.body.style.cursor = '';
            onHoverHint(null);
          }}
          onPointerDown={handleRimBrakeDown}
        >
          <cylinderGeometry args={[1.6, 1.66, 0.15, 96, 1, true]} />
          <meshStandardMaterial
            map={hardwareTextures.strobe.map}
            bumpMap={hardwareTextures.strobe.bumpMap}
            bumpScale={0.018}
            roughness={0.26}
            metalness={0.88}
          />
        </mesh>

        <group ref={platterSpinRef}>
          <mesh position={[0, 0.24, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[1.6, 1.64, 0.148, 72]} />
            <meshStandardMaterial color="#b9b7b0" roughness={0.26} metalness={0.9} />
          </mesh>

          <mesh position={[0, 0.328, 0]} receiveShadow>
            <cylinderGeometry args={[1.53, 1.54, 0.032, 72]} />
            <meshStandardMaterial map={hardwareTextures.mat} roughness={0.88} metalness={0.05} />
          </mesh>

          {album && (
            <group ref={vinylFlipGroupRef} position={[0, 0.358, 0]}>
              <mesh castShadow receiveShadow>
                <cylinderGeometry args={[VINYL_RADIUS, VINYL_RADIUS, 0.022, 96]} />
                <meshPhysicalMaterial
                  color={waxColor}
                  roughness={0.2}
                  metalness={0.06}
                  clearcoat={1.0}
                  clearcoatRoughness={0.12}
                  transparent={isColoredWax}
                  opacity={isColoredWax ? 0.92 : 1}
                />
              </mesh>

              <mesh
                position={[0, 0.012, 0]}
                rotation={[-Math.PI / 2, 0, 0]}
                receiveShadow
                onPointerOver={(e) => {
                  e.stopPropagation();
                  document.body.style.cursor = 'crosshair';
                  onHoverHint('180g 黑胶沟槽 · 点击或拖动精准落针定位曲目');
                }}
                onPointerOut={() => {
                  document.body.style.cursor = '';
                  onHoverHint(null);
                }}
                onPointerDown={handleVinylPointerDown}
                onPointerMove={handleVinylPointerMove}
              >
                <circleGeometry args={[VINYL_RADIUS - 0.004, 96]} />
                <meshPhysicalMaterial
                  map={grooveTextures.map}
                  bumpMap={grooveTextures.bumpMap}
                  bumpScale={0.009}
                  roughnessMap={grooveTextures.roughnessMap}
                  roughness={0.3}
                  metalness={0.14}
                  clearcoat={1.0}
                  clearcoatRoughness={0.1}
                  anisotropy={0.96}
                  anisotropyMap={hardwareTextures.aniso}
                  ior={1.52}
                />
              </mesh>

              {centerLabelTex && (
                <mesh position={[0, 0.0138, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
                  <circleGeometry args={[0.5, 64]} />
                  <meshStandardMaterial map={centerLabelTex} roughness={0.86} metalness={0.02} />
                </mesh>
              )}
            </group>
          )}
        </group>

        <mesh position={[0, 0.405, 0]} castShadow>
          <cylinderGeometry args={[0.028, 0.036, 0.16, 24]} />
          <meshStandardMaterial color="#e8e6e0" roughness={0.12} metalness={0.96} />
        </mesh>
        <mesh position={[0, 0.486, 0]}>
          <sphereGeometry args={[0.028, 20, 16]} />
          <meshStandardMaterial color="#f0eee8" roughness={0.1} metalness={0.96} />
        </mesh>
      </group>

      {/* Power Rotary Switch & Red-Orange Strobe Illuminator */}
      <group
        position={[-1.92, 0.16, 0.88]}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
          onHoverHint(powerOn ? 'POWER 电源旋钮（已通电）· 点击关闭电源' : 'POWER 电源旋钮（待机）· 点击旋开电源');
        }}
        onPointerOut={() => {
          document.body.style.cursor = '';
          onHoverHint(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          onTogglePower();
        }}
      >
        <mesh position={[0, 0.06, 0]} castShadow>
          <cylinderGeometry args={[0.16, 0.19, 0.12, 32]} />
          <meshStandardMaterial color="#201f1d" roughness={0.38} metalness={0.72} />
        </mesh>
        <mesh position={[0, 0.135, 0]} rotation={[0, powerOn ? 0.65 : -0.45, 0]} castShadow>
          <boxGeometry args={[0.07, 0.065, 0.25]} />
          <meshStandardMaterial color="#d2cfc8" roughness={0.24} metalness={0.92} />
        </mesh>
        <mesh position={[0.13, 0.075, -0.09]} rotation={[0, -0.58, 0]}>
          <boxGeometry args={[0.04, 0.06, 0.1]} />
          <meshStandardMaterial
            color={powerOn ? '#ff4d24' : '#3a1a14'}
            emissive={powerOn ? '#ff4218' : '#000000'}
            emissiveIntensity={powerOn ? 3.2 : 0}
          />
        </mesh>
        {powerOn && (
          <pointLight
            position={[0.32, 0.1, -0.26]}
            color="#ff5424"
            intensity={2.6}
            distance={1.7}
            decay={2}
          />
        )}
      </group>

      {/* Rectangular Beveled START · STOP Switch */}
      <group
        position={[-1.9, 0, 1.38]}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
          onHoverHint(
            !powerOn
              ? 'START · STOP 启停键（请先开启上方 POWER 电源）'
              : spinning
                ? 'START · STOP 直驱电机运转中 · 点击制动停盘 (Space)'
                : 'START · STOP 启停键 · 点击启动转盘 (Space)',
          );
        }}
        onPointerOut={() => {
          document.body.style.cursor = '';
          onHoverHint(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          onToggleStartStop();
        }}
      >
        <mesh position={[0, 0.164, 0]} receiveShadow>
          <boxGeometry args={[0.46, 0.014, 0.34]} />
          <meshStandardMaterial color="#181716" roughness={0.6} metalness={0.3} />
        </mesh>
        <mesh ref={startButtonRef} position={[0, 0.188, 0]} castShadow>
          <boxGeometry args={[0.4, 0.046, 0.28]} />
          <meshStandardMaterial
            color={spinning && powerOn ? '#e0ddd5' : '#c6c4bc'}
            roughness={0.24}
            metalness={0.88}
          />
        </mesh>
      </group>

      {/* 33⅓ & 45 RPM Illuminated Micro-Switches */}
      {[
        { label: 33.333 as TurntableRPM, x: -1.46, text: '33⅓ RPM' },
        { label: 45 as TurntableRPM, x: -1.18, text: '45 RPM' },
      ].map(({ label, x, text }) => {
        const active = powerOn && rpm === label;
        return (
          <group
            key={label}
            position={[x, 0.168, 1.46]}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
              onHoverHint(`${text} 转速档位 · 点击切换`);
            }}
            onPointerOut={() => {
              document.body.style.cursor = '';
              onHoverHint(null);
            }}
            onClick={(e) => {
              e.stopPropagation();
              onSetRpm(label);
            }}
          >
            <mesh castShadow>
              <boxGeometry args={[0.22, 0.032, 0.13]} />
              <meshStandardMaterial color="#2b2a28" roughness={0.38} metalness={0.65} />
            </mesh>
            <mesh position={[0, 0.018, -0.025]}>
              <boxGeometry args={[0.14, 0.008, 0.024]} />
              <meshStandardMaterial
                color={active ? '#ff5733' : '#3a221c'}
                emissive={active ? '#ff4d24' : '#000000'}
                emissiveIntensity={active ? 2.6 : 0}
              />
            </mesh>
          </group>
        );
      })}

      {/* Warm-White Stylus Target Illuminator */}
      <group position={[0.92, 0.16, 1.38]}>
        <mesh position={[0, 0.06, 0]} castShadow>
          <cylinderGeometry args={[0.075, 0.09, 0.12, 24]} />
          <meshStandardMaterial color="#c9c6be" roughness={0.22} metalness={0.92} />
        </mesh>
        <mesh position={[-0.04, 0.09, -0.05]}>
          <sphereGeometry args={[0.026, 16, 16]} />
          <meshStandardMaterial
            color={powerOn ? '#fff7d6' : '#3a362c'}
            emissive={powerOn ? '#ffe49e' : '#000000'}
            emissiveIntensity={powerOn ? 3.2 : 0}
          />
        </mesh>
        {powerOn && (
          <pointLight
            position={[-0.25, 0.24, -0.32]}
            color="#ffe5a3"
            intensity={1.6}
            distance={1.95}
            decay={2}
          />
        )}
      </group>

      {/* Recessed Machined ±8% Pitch Control Fader Plate */}
      <group
        position={[1.94, 0.163, PITCH_CENTER_Z]}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'ns-resize';
          onHoverHint(
            `PITCH ±8% 调速推子 · 当前 ${quartzLocked ? 'QUARTZ 0.0%' : `${pitchPercent > 0 ? '+' : ''}${pitchPercent.toFixed(1)}%`}（按住拖动调节）`,
          );
        }}
        onPointerOut={() => {
          document.body.style.cursor = '';
          onHoverHint(null);
        }}
        onPointerDown={handlePitchPointerDown}
        onPointerMove={handlePitchPointerMove}
      >
        <mesh receiveShadow>
          <boxGeometry args={[0.38, 0.008, 1.46]} />
          <meshStandardMaterial map={hardwareTextures.pitchScale} roughness={0.42} metalness={0.55} />
        </mesh>
        <mesh position={[0, 0.006, 0]}>
          <boxGeometry args={[0.036, 0.008, 1.12]} />
          <meshStandardMaterial color="#090908" roughness={0.9} />
        </mesh>
        <mesh position={[-0.12, 0.01, 0]}>
          <sphereGeometry args={[0.018, 14, 14]} />
          <meshStandardMaterial
            color={powerOn && quartzLocked ? '#4ade80' : '#1b2e21'}
            emissive={powerOn && quartzLocked ? '#22c55e' : '#000000'}
            emissiveIntensity={powerOn && quartzLocked ? 2.8 : 0}
          />
        </mesh>
      </group>

      {/* Sliding Machined Aluminum Pitch Fader Cap */}
      <group
        position={[1.94, 0.21, pitchKnobZ]}
        onPointerDown={handlePitchPointerDown}
        onPointerMove={handlePitchPointerMove}
      >
        <mesh castShadow>
          <boxGeometry args={[0.16, 0.075, 0.22]} />
          <meshStandardMaterial color="#c4c1b9" roughness={0.26} metalness={0.88} />
        </mesh>
        <mesh position={[0, 0.039, 0]}>
          <boxGeometry args={[0.164, 0.008, 0.018]} />
          <meshStandardMaterial color="#181716" roughness={0.5} />
        </mesh>
      </group>

      {/* 45 RPM Brass Adapter Puck Well */}
      <group position={[1.9, 0.17, -1.36]}>
        <mesh receiveShadow>
          <cylinderGeometry args={[0.17, 0.17, 0.012, 32]} />
          <meshStandardMaterial color="#141312" roughness={0.75} />
        </mesh>
        {rpm !== 45 && (
          <>
            <mesh position={[0, 0.032, 0]} castShadow>
              <cylinderGeometry args={[0.145, 0.15, 0.055, 32]} />
              <meshStandardMaterial color="#d4b062" roughness={0.24} metalness={0.92} />
            </mesh>
            <mesh position={[0, 0.061, 0]}>
              <cylinderGeometry args={[0.038, 0.038, 0.01, 20]} />
              <meshStandardMaterial color="#121110" roughness={0.8} />
            </mesh>
          </>
        )}
      </group>

      {/* Weighted S-Shaped Tonearm & Gimbal Assembly (with Knurled VTA & Counterweight!) */}
      <group position={[ARM_PIVOT_X, 0.16, ARM_PIVOT_Z]}>
        <mesh position={[0, 0.03, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.48, 0.52, 0.06, 48]} />
          <meshStandardMaterial color="#242321" roughness={0.44} metalness={0.68} />
        </mesh>
        <mesh position={[0, 0.085, 0]} castShadow>
          <cylinderGeometry args={[0.37, 0.4, 0.06, 48]} />
          <meshStandardMaterial
            color="#b7b5ae"
            bumpMap={hardwareTextures.knurl}
            bumpScale={0.008}
            roughness={0.26}
            metalness={0.9}
          />
        </mesh>
        <mesh position={[0.34, 0.095, 0.16]} castShadow>
          <cylinderGeometry args={[0.075, 0.08, 0.07, 24]} />
          <meshStandardMaterial color="#201f1d" roughness={0.42} metalness={0.6} />
        </mesh>

        {/* Interactive Hydraulic Cueing Lever */}
        <group
          position={[-0.28, 0.14, 0.34]}
          ref={cueLeverMeshRef}
          onPointerOver={(e) => {
            e.stopPropagation();
            document.body.style.cursor = 'pointer';
            onHoverHint(
              cueLeverUp
                ? '液压抬臂杆 CUE UP · 点击缓慢降下唱针 (L)'
                : '液压抬臂杆 CUE DN · 点击抬起唱臂离开沟槽 (L)',
            );
          }}
          onPointerOut={() => {
            document.body.style.cursor = '';
            onHoverHint(null);
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (!dustCoverOpen) {
              onBlockedByDustCover('拨动液压抬臂杆');
              return;
            }
            onToggleCueLever();
          }}
        >
          <mesh position={[0, 0, 0.14]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.016, 0.016, 0.28, 12]} />
            <meshStandardMaterial color="#d9d7d0" roughness={0.18} metalness={0.95} />
          </mesh>
          <mesh position={[0, 0, 0.28]} castShadow>
            <sphereGeometry args={[0.034, 16, 16]} />
            <meshStandardMaterial color="#181716" roughness={0.5} />
          </mesh>
        </group>

        <group position={[-0.14, 0.12, 0.88]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.028, 0.034, 0.24, 16]} />
            <meshStandardMaterial color="#262523" roughness={0.5} metalness={0.4} />
          </mesh>
          <mesh position={[0, 0.13, 0]}>
            <torusGeometry args={[0.045, 0.012, 10, 20, Math.PI * 1.25]} />
            <meshStandardMaterial color="#1c1b19" roughness={0.6} />
          </mesh>
        </group>
      </group>

      <group position={[ARM_PIVOT_X, ARM_PIVOT_Y, ARM_PIVOT_Z]}>
        <group ref={tonearmYawRef} rotation={[0, ARM_REST_YAW, 0]}>
          <mesh position={[0, -0.09, 0]} castShadow>
            <cylinderGeometry args={[0.16, 0.18, 0.18, 32]} />
            <meshStandardMaterial color="#232220" roughness={0.38} metalness={0.78} />
          </mesh>
          <mesh position={[-0.12, 0.03, 0]} castShadow>
            <boxGeometry args={[0.045, 0.18, 0.14]} />
            <meshStandardMaterial color="#c8c6be" roughness={0.22} metalness={0.92} />
          </mesh>
          <mesh position={[0.12, 0.03, 0]} castShadow>
            <boxGeometry args={[0.045, 0.18, 0.14]} />
            <meshStandardMaterial color="#c8c6be" roughness={0.22} metalness={0.92} />
          </mesh>
          <mesh position={[0, 0.11, 0]} castShadow>
            <boxGeometry args={[0.28, 0.04, 0.14]} />
            <meshStandardMaterial color="#c8c6be" roughness={0.22} metalness={0.92} />
          </mesh>

          <group ref={tonearmPitchRef} rotation={[ARM_LIFT_PITCH, 0, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.075, 0.075, 0.18, 24]} />
              <meshStandardMaterial color="#1d1c1a" roughness={0.35} metalness={0.82} />
            </mesh>
            <mesh position={[0, 0, -0.32]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.028, 0.028, 0.56, 20]} />
              <meshStandardMaterial color="#d4d2cb" roughness={0.2} metalness={0.94} />
            </mesh>
            {/* Knurled chrome counterweight */}
            <mesh position={[0, 0, -0.42]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.11, 0.11, 0.24, 36]} />
              <meshStandardMaterial
                color="#cbc9c2"
                bumpMap={hardwareTextures.knurl}
                bumpScale={0.01}
                roughness={0.24}
                metalness={0.92}
              />
            </mesh>
            <mesh position={[0, 0, -0.29]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.113, 0.113, 0.045, 36]} />
              <meshStandardMaterial color="#181716" roughness={0.5} metalness={0.4} />
            </mesh>

            <mesh geometry={sArmGeometry} castShadow>
              <meshStandardMaterial color="#e6e4de" roughness={0.12} metalness={0.97} />
            </mesh>

            <mesh position={[-0.015, -0.018, 1.98]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.042, 0.042, 0.06, 24]} />
              <meshStandardMaterial color="#1a1918" roughness={0.42} metalness={0.78} />
            </mesh>

            <group
              position={[-0.01, -0.02, 2.02]}
              rotation={[0, -0.34, 0]}
              onPointerOver={(e) => {
                e.stopPropagation();
                document.body.style.cursor = 'grab';
                onHoverHint('唱头与金属提把 · 按住拖动移臂落针 · 双击进入唱针微距');
              }}
              onPointerOut={() => {
                document.body.style.cursor = '';
                onHoverHint(null);
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                beginNeedleDrag(e.point);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onChangeCameraPreset('macro');
              }}
            >
              <mesh position={[0, 0.01, 0.17]} castShadow>
                <boxGeometry args={[0.12, 0.022, 0.34]} />
                <meshStandardMaterial color="#1b1a19" roughness={0.42} metalness={0.55} />
              </mesh>
              <mesh position={[0.095, 0.024, 0.19]} rotation={[0, 0, 0.34]} castShadow>
                <boxGeometry args={[0.1, 0.014, 0.028]} />
                <meshStandardMaterial color="#e6e4dc" roughness={0.14} metalness={0.96} />
              </mesh>
              <mesh position={[0, -0.032, 0.2]} castShadow>
                <boxGeometry args={[0.095, 0.068, 0.18]} />
                <meshStandardMaterial color="#2a2724" roughness={0.35} metalness={0.62} />
              </mesh>
              <mesh position={[0, -0.038, 0.295]}>
                <boxGeometry args={[0.082, 0.046, 0.04]} />
                <meshStandardMaterial color="#d4a348" roughness={0.24} metalness={0.9} />
              </mesh>
              <mesh position={[0, -0.082, 0.275]} rotation={[0.45, 0, 0]}>
                <coneGeometry args={[0.014, 0.048, 12]} />
                <meshStandardMaterial color="#f5f5f4" roughness={0.1} metalness={0.95} />
              </mesh>
            </group>
          </group>
        </group>
      </group>

      {/* Hinged Translucent Acrylic Dust Cover */}
      {[-1.55, 1.55].map((x, idx) => (
        <mesh key={idx} position={[x, 0.18, -1.74]} castShadow>
          <boxGeometry args={[0.24, 0.08, 0.08]} />
          <meshStandardMaterial color="#c4c2ba" roughness={0.24} metalness={0.9} />
        </mesh>
      ))}

      <group
        ref={dustCoverHingeRef}
        position={[0, 0.18, -1.74]}
        onPointerOver={(e) => {
          if (!dustCoverOpen) {
            e.stopPropagation();
            document.body.style.cursor = 'pointer';
            onHoverHint('亚克力防尘盖（闭合）· 点击掀开防尘盖');
          }
        }}
        onPointerOut={() => {
          document.body.style.cursor = '';
          onHoverHint(null);
        }}
        onClick={(e) => {
          if (!dustCoverOpen) {
            e.stopPropagation();
            onToggleDustCover();
          }
        }}
      >
        <mesh position={[0, 0.72, 1.74]}>
          <boxGeometry args={[4.48, 0.028, 3.49]} />
          <meshPhysicalMaterial
            color="#eef2f6"
            transparent
            opacity={0.14}
            roughness={0.05}
            metalness={0.02}
            clearcoat={1.0}
            clearcoatRoughness={0.04}
            ior={1.49}
            depthWrite={false}
          />
        </mesh>
        <mesh position={[0, 0.36, 3.47]}>
          <boxGeometry args={[4.48, 0.7, 0.028]} />
          <meshPhysicalMaterial
            color="#eef2f6"
            transparent
            opacity={0.16}
            roughness={0.05}
            clearcoat={1.0}
            ior={1.49}
            depthWrite={false}
          />
        </mesh>
        <mesh position={[0, 0.36, 0.015]}>
          <boxGeometry args={[4.48, 0.7, 0.028]} />
          <meshPhysicalMaterial
            color="#eef2f6"
            transparent
            opacity={0.16}
            roughness={0.05}
            clearcoat={1.0}
            ior={1.49}
            depthWrite={false}
          />
        </mesh>
        {[-2.226, 2.226].map((x, idx) => (
          <mesh key={idx} position={[x, 0.36, 1.74]}>
            <boxGeometry args={[0.028, 0.7, 3.49]} />
            <meshPhysicalMaterial
              color="#eef2f6"
              transparent
              opacity={0.16}
              roughness={0.05}
              clearcoat={1.0}
              ior={1.49}
              depthWrite={false}
            />
          </mesh>
        ))}
        <mesh
          position={[0, 0.735, 3.475]}
          onPointerOver={(e) => {
            if (dustCoverOpen) {
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
              onHoverHint('亚克力防尘盖（已掀开）· 点击合上防尘盖');
            }
          }}
          onPointerOut={() => {
            document.body.style.cursor = '';
            onHoverHint(null);
          }}
          onClick={(e) => {
            if (dustCoverOpen) {
              e.stopPropagation();
              onToggleDustCover();
            }
          }}
        >
          <boxGeometry args={[4.48, 0.02, 0.02]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.34} />
        </mesh>
      </group>

      {/* Pickable Machined Brass Record Stabilizer Weight + Stitched Leather Coaster */}
      <mesh position={[2.52, -0.365, 1.54]} receiveShadow>
        <cylinderGeometry args={[0.38, 0.39, 0.014, 36]} />
        <meshStandardMaterial color="#1f1916" roughness={0.88} metalness={0.04} />
      </mesh>
      <mesh position={[2.52, -0.356, 1.54]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.32, 0.335, 36]} />
        <meshBasicMaterial color="#9e7b44" transparent opacity={0.55} />
      </mesh>

      <group
        ref={recordWeightRef}
        position={[2.52, -0.275, 1.54]}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
          onHoverHint(
            recordWeightMounted
              ? '黄铜稳盘唱片镇（已压盘）· 点击取下放回皮革垫'
              : '黄铜稳盘唱片镇 · 点击压上中心主轴抑制谐振',
          );
        }}
        onPointerOut={() => {
          document.body.style.cursor = '';
          onHoverHint(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (!dustCoverOpen) {
            onBlockedByDustCover('放置/取下黄铜唱片镇');
            return;
          }
          onToggleRecordWeight();
        }}
      >
        <mesh castShadow receiveShadow>
          <cylinderGeometry args={[0.24, 0.27, 0.14, 40]} />
          <meshStandardMaterial
            color="#cfa653"
            bumpMap={hardwareTextures.knurl}
            bumpScale={0.009}
            roughness={0.24}
            metalness={0.94}
          />
        </mesh>
        <mesh position={[0, 0.095, 0]} castShadow>
          <cylinderGeometry args={[0.17, 0.21, 0.07, 40]} />
          <meshStandardMaterial color="#dfb866" roughness={0.18} metalness={0.95} />
        </mesh>
        <mesh position={[0, 0.132, 0]}>
          <cylinderGeometry args={[0.085, 0.085, 0.008, 24]} />
          <meshStandardMaterial color="#181715" roughness={0.4} metalness={0.4} />
        </mesh>
        <mesh position={[0, 0.137, 0]}>
          <cylinderGeometry args={[0.06, 0.06, 0.006, 20]} />
          <meshStandardMaterial
            color="#96c96a"
            emissive="#4c7a2c"
            emissiveIntensity={0.4}
            roughness={0.18}
          />
        </mesh>
      </group>

      {/* Interactive Carbon-Fiber Anti-Static Brush */}
      <group
        ref={carbonBrushRef}
        position={[-1.72, -0.32, 2.22]}
        rotation={[0, 0.14, 0]}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
          onHoverHint('防静电碳纤维唱片刷 · 旋转且抬臂时点击清扫表面浮尘');
        }}
        onPointerOut={() => {
          document.body.style.cursor = '';
          onHoverHint(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (!dustCoverOpen) {
            onBlockedByDustCover('使用碳纤维毛刷清灰');
            return;
          }
          onTriggerBrush();
        }}
      >
        <mesh position={[0, 0.055, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.78, 0.075, 0.16]} />
          <meshStandardMaterial color="#cac7bf" roughness={0.24} metalness={0.9} />
        </mesh>
        <mesh position={[0, 0.095, 0]}>
          <boxGeometry args={[0.54, 0.008, 0.075]} />
          <meshStandardMaterial color="#1d1c1a" roughness={0.5} metalness={0.5} />
        </mesh>
        <mesh position={[0, -0.015, -0.032]} castShadow>
          <boxGeometry args={[0.72, 0.07, 0.025]} />
          <meshStandardMaterial color="#0e0e0f" roughness={0.95} metalness={0.05} />
        </mesh>
        <mesh position={[0, -0.015, 0.032]} castShadow>
          <boxGeometry args={[0.72, 0.07, 0.025]} />
          <meshStandardMaterial color="#0e0e0f" roughness={0.95} metalness={0.05} />
        </mesh>
      </group>
    </group>
  );
}

class WebGLErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  override state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="webgl-fallback">
          <strong>3D WebGL 渲染初始化失败</strong>
          <span>请确认当前系统已启用 GPU 硬件加速。</span>
        </div>
      );
    }
    return this.props.children;
  }
}

export function Turntable3DScene({
  cameraPreset,
  albums,
  analogFxEnabled,
  volume,
  muted,
  warmthLevel,
  crackleLevel,
  onToggleAnalogFx,
  onToggleMute,
  onSetVolume,
  onSetWarmthLevel,
  onSetCrackleLevel,
  onOpenCrate,
  onOpenLinerNotes,
  ...assemblyProps
}: Turntable3DSceneProps) {
  const grooveBands = useMemo(
    () => computeGrooveBands(assemblyProps.sideTracks),
    [assemblyProps.sideTracks],
  );
  const [scrubHud, setScrubHud] = useState<ScrubPreviewInfo | null>(null);
  const isInteractingRef = useRef(false);

  const [coverImg, setCoverImg] = useState<HTMLImageElement | null>(null);
  const albumCoverUrl = assemblyProps.album?.coverUrl ?? null;

  useEffect(() => {
    if (!albumCoverUrl) {
      setCoverImg(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!cancelled) setCoverImg(img);
    };
    img.onerror = () => {
      if (!cancelled) setCoverImg(null);
    };
    img.src = albumCoverUrl;
    return () => {
      cancelled = true;
    };
  }, [albumCoverUrl]);

  const ambientTint = useMemo(() => extractDominantColorFromImage(coverImg), [coverImg]);

  const jacketTex = useMemo(() => {
    if (!assemblyProps.album) return null;
    return createAlbumJacketTexture({
      title: assemblyProps.album.title,
      artist: assemblyProps.album.artist,
      coverImage: coverImg,
    });
  }, [assemblyProps.album, coverImg]);

  useEffect(() => {
    return () => {
      jacketTex?.dispose();
    };
  }, [jacketTex]);

  const deskTextures = useMemo(() => createListeningDeskWoodTextures(), []);
  useEffect(() => {
    return () => {
      deskTextures.map.dispose();
      deskTextures.bumpMap.dispose();
    };
  }, [deskTextures]);

  return (
    <div className="panoramic-canvas-layer">
      <WebGLErrorBoundary>
        <Canvas
          shadows
          dpr={[1, 2]}
          camera={{ position: CAMERA_PRESETS[cameraPreset].pos, fov: 34, near: 0.1, far: 45 }}
          gl={{
            antialias: true,
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: assemblyProps.powerOn ? 1.14 : 0.9,
          }}
        >
          <color attach="background" args={['#0c0907']} />
          <fog attach="fog" args={['#0c0907', 11.5, 26]} />

          {/* 100% Local Procedural Studio HDRI Softboxes (zero network assets, tiny bundle!) */}
          <Environment resolution={256} frames={1}>
            <Lightformer
              form="rect"
              intensity={2.6}
              color="#fff2d9"
              position={[0, 6.2, 1.4]}
              rotation={[Math.PI / 2, 0, 0]}
              scale={[9, 3.6, 1]}
            />
            <Lightformer
              form="rect"
              intensity={2.1}
              color="#dce8ff"
              position={[-5.5, 3.6, -3.5]}
              rotation={[0.4, 0.7, 0]}
              scale={[6.5, 2.5, 1]}
            />
            <Lightformer
              form="ring"
              intensity={1.9}
              color="#ffd28a"
              position={[6, 2.8, 2.5]}
              rotation={[0, -Math.PI / 2.6, 0]}
              scale={3.8}
            />
          </Environment>

          <ambientLight intensity={assemblyProps.powerOn ? 0.3 : 0.18} color="#fff2df" />
          <directionalLight
            position={[3.8, 6.4, 3.8]}
            intensity={assemblyProps.powerOn ? 1.85 : 1.12}
            color="#ffefcf"
            castShadow
            shadow-mapSize-width={1024}
            shadow-mapSize-height={1024}
            shadow-bias={-0.0004}
          />
          <directionalLight position={[-4.8, 3.4, -3.4]} intensity={0.72} color="#cbd9f5" />

          {/* Cover-artwork ambient color spill across walnut desk & jacket stand */}
          <pointLight
            position={[-3.3, 2.0, -0.4]}
            color={ambientTint}
            intensity={assemblyProps.album ? (assemblyProps.powerOn ? 2.2 : 1.0) : 0.45}
            distance={8.5}
            decay={2}
          />

          {/* Full-Bleed Oiled American Walnut Listening Desk Tabletop */}
          <mesh
            position={[0, -0.375, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            receiveShadow
            onDoubleClick={() => assemblyProps.onChangeCameraPreset('panorama')}
          >
            <planeGeometry args={[30, 30]} />
            <meshPhysicalMaterial
              map={deskTextures.map}
              bumpMap={deskTextures.bumpMap}
              bumpScale={0.014}
              roughness={0.58}
              metalness={0.04}
              clearcoat={0.26}
              clearcoatRoughness={0.46}
            />
          </mesh>

          <ContactShadows
            position={[0, -0.37, 0]}
            opacity={0.78}
            scale={14}
            blur={2.1}
            far={2.8}
          />

          {/* 1. Architectural Listening Room, Lamp, Jacket Stand & 3D Walnut Crate */}
          <DeskProps3D
            album={assemblyProps.album}
            albums={albums}
            jacketTex={jacketTex}
            powerOn={assemblyProps.powerOn}
            onHoverHint={assemblyProps.onHoverHint}
            onOpenCrate={onOpenCrate}
            onOpenLinerNotes={onOpenLinerNotes}
          />

          {/* 2. Hero 3D Direct-Drive Turntable & Desk Accessories */}
          <TurntableAssembly
            {...assemblyProps}
            grooveBands={grooveBands}
            isInteractingRef={isInteractingRef}
            coverImg={coverImg}
            onScrubPreviewChange={setScrubHud}
          />

          {/* 3. Full 3D Brushed-Metal Tube Phono Preamp (Live 3D VU + Glowing 12AX7 Tubes + Knobs) */}
          <Preamp3D
            powerOn={assemblyProps.powerOn}
            analogFxEnabled={analogFxEnabled}
            volume={volume}
            muted={muted}
            warmthLevel={warmthLevel}
            crackleLevel={crackleLevel}
            isInteractingRef={isInteractingRef}
            onHoverHint={assemblyProps.onHoverHint}
            onFocusPreamp={() => assemblyProps.onChangeCameraPreset('preamp')}
            onToggleAnalogFx={onToggleAnalogFx}
            onToggleMute={onToggleMute}
            onSetVolume={onSetVolume}
            onSetWarmthLevel={onSetWarmthLevel}
            onSetCrackleLevel={onSetCrackleLevel}
          />

          <CameraRig preset={cameraPreset} isInteractingRef={isInteractingRef} />
        </Canvas>
      </WebGLErrorBoundary>

      {/* Live 3D Needle-Drop Groove Scrubbing HUD (appears ONLY while dragging needle) */}
      {scrubHud && (
        <div className="scene-scrub-hud" role="status" aria-live="polite">
          <span className="scrub-track-no">
            DROP NEEDLE · TRACK {String(scrubHud.trackNo).padStart(2, '0')}
          </span>
          <strong className="scrub-track-title">{scrubHud.trackTitle}</strong>
          <span className="scrub-time">{formatDuration(scrubHud.seekSeconds)}</span>
        </div>
      )}
    </div>
  );
}

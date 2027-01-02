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
import {
  createAlbumJacketTexture,
  createBrushedAluminumTextures,
  createCenterLabelTexture,
  createListeningDeskWoodTextures,
  createPitchScaleTexture,
  createPlatterStrobeRimTextures,
  createRadialAnisotropyMap,
  createRubberMatTexture,
  createVinylGrooveTextures,
  createWalnutWoodTextures,
  extractDominantColorFromImage,
} from './proceduralTextures';

export type CameraPreset = 'studio' | 'top' | 'macro';

export interface ScrubPreviewInfo {
  trackNo: number;
  trackTitle: string;
  seekSeconds: number;
}

interface Turntable3DSceneProps {
  album: RecordAlbum | null;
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
  isDropHover: boolean;
  recordWeightMounted: boolean;
  brushingActive: boolean;
  onTogglePower: () => void;
  onToggleStartStop: () => void;
  onSetRpm: (rpm: TurntableRPM) => void;
  onSetPitchPercent: (pitch: number) => void;
  onToggleCueLever: () => void;
  onToggleDustCover: () => void;
  onToggleRecordWeight: () => void;
  onTriggerBrush: () => void;
  onNeedleDrop: (trackIndex: number, seekSeconds: number) => void;
  onBlockedByDustCover: (actionLabel: string) => void;
  onChangeCameraPreset: (preset: CameraPreset) => void;
  onFocusLinerNotes: () => void;
  onScrubPreviewChange: (preview: ScrubPreviewInfo | null) => void;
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
const ARM_LIFT_PITCH = -0.135; // Negative X rotation lifts +Z headshell UP

// Pitch fader Z bounds on the right deck plate
const PITCH_CENTER_Z = 0.56;
const PITCH_HALF_TRAVEL = 0.52;

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  studio: { pos: [0.22, 3.62, 4.72], target: [-0.24, 0.16, 0.06] },
  top: { pos: [-0.15, 5.75, 0.84], target: [-0.2, 0.22, 0.04] },
  macro: { pos: [1.32, 1.32, 2.32], target: [0.02, 0.38, 0.72] },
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
  const desiredPos = useRef(new THREE.Vector3(...CAMERA_PRESETS[preset].pos));
  const desiredTarget = useRef(new THREE.Vector3(...CAMERA_PRESETS[preset].target));

  useEffect(() => {
    desiredPos.current.set(...CAMERA_PRESETS[preset].pos);
    desiredTarget.current.set(...CAMERA_PRESETS[preset].target);
    transitioningRef.current = true;
  }, [preset]);

  useFrame((_state, delta) => {
    if (!controlsRef.current) return;
    controlsRef.current.enabled = !isInteractingRef.current;

    if (!transitioningRef.current) return;
    const alpha = 1 - Math.exp(-Math.min(delta, 0.05) * 6.5);
    camera.position.lerp(desiredPos.current, alpha);
    controlsRef.current.target.lerp(desiredTarget.current, alpha);
    controlsRef.current.update();

    if (
      camera.position.distanceTo(desiredPos.current) < 0.015 &&
      controlsRef.current.target.distanceTo(desiredTarget.current) < 0.015
    ) {
      transitioningRef.current = false;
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
      maxDistance={8.4}
      minPolarAngle={0.12}
      maxPolarAngle={Math.PI / 2 - 0.14}
      onStart={() => {
        transitioningRef.current = false;
      }}
    />
  );
}

interface TurntableAssemblyProps extends Omit<Turntable3DSceneProps, 'cameraPreset'> {
  grooveBands: GrooveBand[];
  isInteractingRef: RefObject<boolean>;
  coverImg: HTMLImageElement | null;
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
  isDropHover,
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
  onFocusLinerNotes,
  onScrubPreviewChange,
}: TurntableAssemblyProps) {
  // Animated mesh refs (60/120fps physics mutated directly inside useFrame, zero React re-renders!)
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

  // Reusable vectors for zero-allocation useFrame interpolation
  const weightTargetPos = useRef(new THREE.Vector3());
  const brushTargetPos = useRef(new THREE.Vector3());

  // Mutable physics state inside ref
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
    flipProgress: 1, // 1 = idle, 0..1 = flipping animation
    lastFlipTrigger: flipTrigger,
    brushPhase: 0,
  });

  // Procedural static studio hardware textures (memoized & disposed on unmount)
  const hardwareTextures = useMemo(() => {
    const alu = createBrushedAluminumTextures();
    const walnut = createWalnutWoodTextures();
    const strobe = createPlatterStrobeRimTextures();
    const mat = createRubberMatTexture();
    const aniso = createRadialAnisotropyMap();
    const pitchScale = createPitchScaleTexture();
    return { alu, walnut, strobe, mat, aniso, pitchScale };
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
    };
  }, [hardwareTextures]);

  // Dynamic vinyl groove maps proportional to actual tracks on the active side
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

  const jacketTex = useMemo(() => {
    if (!album) return null;
    return createAlbumJacketTexture({
      title: album.title,
      artist: album.artist,
      coverImage: coverImg,
    });
  }, [album, coverImg]);

  useEffect(() => {
    return () => {
      jacketTex?.dispose();
    };
  }, [jacketTex]);

  // True S-shaped Technics SL-1200G chrome tonearm tube geometry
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

  // Braided rear RCA stereo & ground cables curving off back of plinth onto the desk
  const cableGeometries = useMemo(() => {
    const makeCable = (xStart: number, xEnd: number, zDip: number) =>
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(xStart, -0.02, -1.72),
          new THREE.Vector3(xStart, -0.14, -2.05),
          new THREE.Vector3((xStart + xEnd) * 0.5, -0.34, zDip),
          new THREE.Vector3(xEnd, -0.355, -3.55),
        ]),
        28,
        0.022,
        10,
        false,
      );
    return {
      leftRca: makeCable(-0.85, -1.15, -2.65),
      rightRca: makeCable(-0.62, -0.82, -2.72),
      ground: makeCable(-0.42, -0.55, -2.55),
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

  // Trigger 3D disc flip animation whenever flipTrigger increments
  useEffect(() => {
    if (flipTrigger !== physRef.current.lastFlipTrigger) {
      physRef.current.lastFlipTrigger = flipTrigger;
      physRef.current.flipProgress = 0;
    }
  }, [flipTrigger]);

  // Latest props ref so useFrame never triggers React re-renders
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

    // 1. Platter inertial angular velocity (tau_start ≈ 0.14s, tau_stop ≈ 0.24s) + finger rim brake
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

    // Clockwise when viewed from top = negative Y rotation in Three.js right-handed coordinates
    phys.platterRot -= phys.omega * dt;
    if (platterSpinRef.current) {
      platterSpinRef.current.rotation.y = phys.platterRot;
    }

    // Quartz strobe optical phase lock: stationary at 0% pitch, drifting visibly on pitch or finger nudge
    if (strobeRimRef.current) {
      const nominalOmega = (2 * Math.PI * p.rpm) / 60;
      const slip = phys.omega > 0.08 ? phys.omega - nominalOmega : phys.omega;
      phys.strobeRot -= slip * dt;
      strobeRimRef.current.rotation.y = phys.strobeRot;
    }

    // 2. 3D Side A <-> Side B Disc Flip Animation + Subtle Authentic 180g Vinyl Micro-Warp Breathing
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

    // 3. Tonearm Yaw & Hydraulic Vertical Cueing Pitch (with live stylus warp tracking!)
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
      // When resting on spinning wax, ride the microscopic disc warp vertically!
      targetPitch = isStylusResting ? -warpHeight * 0.95 : ARM_LIFT_PITCH;
    }

    const yawTau = phys.draggingNeedle ? 0.03 : 0.16;
    // Authentic viscous silicone hydraulic damping when lowering cue lever (slower descent than lift!)
    const lowering = targetPitch > phys.armPitch;
    const pitchTau = lowering ? 0.19 : 0.085;
    phys.armYaw += (targetYaw - phys.armYaw) * (1 - Math.exp(-dt / yawTau));
    phys.armPitch += (targetPitch - phys.armPitch) * (1 - Math.exp(-dt / pitchTau));

    if (tonearmYawRef.current) {
      tonearmYawRef.current.rotation.y = phys.armYaw;
    }
    if (tonearmPitchRef.current) {
      tonearmPitchRef.current.rotation.x = phys.armPitch;
    }

    // 4. Hinged Acrylic Dust Cover Spring Damping
    const targetLidAngle = p.dustCoverOpen ? -0.98 : 0;
    phys.dustCoverAngle += (targetLidAngle - phys.dustCoverAngle) * (1 - Math.exp(-dt / 0.15));
    if (dustCoverHingeRef.current) {
      dustCoverHingeRef.current.rotation.x = phys.dustCoverAngle;
    }

    // 5. Physical Start/Stop switch travel & Cue Lever angle
    if (startButtonRef.current) {
      const targetY = p.spinning && p.powerOn ? 0.172 : 0.188;
      startButtonRef.current.position.y += (targetY - startButtonRef.current.position.y) * 0.25;
    }
    if (cueLeverMeshRef.current) {
      const targetLeverRot = p.cueLeverUp ? -0.44 : 0.24;
      cueLeverMeshRef.current.rotation.x += (targetLeverRot - cueLeverMeshRef.current.rotation.x) * 0.18;
    }

    // 6. Machined Brass Record Weight Stabilizer (moves smoothly between desk leather coaster & center spindle)
    if (recordWeightRef.current) {
      const onSpindle = p.recordWeightMounted && p.hasAlbum && phys.flipProgress >= 1;
      weightTargetPos.current.set(
        onSpindle ? PLATTER_CENTER_X : 2.75,
        onSpindle ? 0.445 : -0.275,
        onSpindle ? PLATTER_CENTER_Z : 0.94,
      );
      const wAlpha = 1 - Math.exp(-dt / 0.12);
      recordWeightRef.current.position.lerp(weightTargetPos.current, wAlpha);
      if (onSpindle) {
        recordWeightRef.current.rotation.y = phys.platterRot;
      }
    }

    // 7. Interactive Carbon-Fiber Anti-Static Brush (sweeps gently across outer-to-inner grooves)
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
        brushTargetPos.current.set(-2.9, -0.32, 0.98);
        carbonBrushRef.current.position.lerp(brushTargetPos.current, 1 - Math.exp(-dt / 0.14));
        carbonBrushRef.current.rotation.y += (0.22 - carbonBrushRef.current.rotation.y) * 0.12;
        carbonBrushRef.current.rotation.z += (0 - carbonBrushRef.current.rotation.z) * 0.12;
      }
    }
  });

  // Compute radial fraction [0..1] from any 3D pointer hit on the spinning vinyl disc or arm sweep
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

    if (!tonearmOverPlatter) {
      foleyEngine.playTonearmClip(false);
    }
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
      onBlockedByDustCover('调节机身 Pitch 推子');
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
      if (resolved) {
        onNeedleDrop(resolved.trackIndex, resolved.seekSeconds);
      }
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
      {/* =================================================================
          0. BRAIDED REAR RCA INTERCONNECTS & GROUND WIRE
         ================================================================= */}
      <group>
        <mesh geometry={cableGeometries.leftRca} castShadow>
          <meshStandardMaterial color="#1f1d1b" roughness={0.85} metalness={0.12} />
        </mesh>
        <mesh geometry={cableGeometries.rightRca} castShadow>
          <meshStandardMaterial color="#2a1917" roughness={0.85} metalness={0.12} />
        </mesh>
        <mesh geometry={cableGeometries.ground} castShadow>
          <meshStandardMaterial color="#2b2926" roughness={0.75} metalness={0.25} />
        </mesh>
        {/* Gold-plated RCA plug collars emerging from rear chassis */}
        {[-0.85, -0.62].map((x, idx) => (
          <mesh key={idx} position={[x, -0.02, -1.78]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.045, 0.045, 0.14, 16]} />
            <meshStandardMaterial
              color={idx === 0 ? '#d8b464' : '#c84b3e'}
              roughness={0.25}
              metalness={0.88}
            />
          </mesh>
        ))}
      </group>

      {/* =================================================================
          1. HEAVY ANTI-RESONANT PLINTH & ISOLATION FEET (Technics SL-1200G)
         ================================================================= */}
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
            <meshStandardMaterial color="#c9c6be" roughness={0.28} metalness={0.88} />
          </mesh>
        </group>
      ))}

      {/* Heavy Matte-Black Rubberized Lower Sub-Chassis */}
      <mesh position={[0, -0.1, 0]} castShadow receiveShadow>
        <boxGeometry args={[4.44, 0.18, 3.45]} />
        <meshStandardMaterial color="#151413" roughness={0.75} metalness={0.12} />
      </mesh>

      {/* Main Brushed Silver Aluminum OR Satin American Walnut Plinth Deck */}
      <mesh
        position={[0, 0.075, 0]}
        castShadow
        receiveShadow
        onDoubleClick={(e) => {
          e.stopPropagation();
          onChangeCameraPreset('studio');
        }}
      >
        <boxGeometry args={[4.52, 0.17, 3.53]} />
        {isWalnut ? (
          <meshPhysicalMaterial
            key="walnut"
            map={hardwareTextures.walnut.map}
            bumpMap={hardwareTextures.walnut.bumpMap}
            bumpScale={0.012}
            roughness={0.34}
            metalness={0.04}
            clearcoat={0.55}
            clearcoatRoughness={0.28}
          />
        ) : (
          <meshStandardMaterial
            key="silver"
            map={hardwareTextures.alu.map}
            bumpMap={hardwareTextures.alu.bumpMap}
            bumpScale={0.004}
            roughnessMap={hardwareTextures.alu.roughnessMap}
            roughness={0.34}
            metalness={0.84}
          />
        )}
      </mesh>

      {/* Walnut Top Matte-Black Anodized Sub-Deck Trim (Thorens/Linn contrast plate) */}
      {isWalnut && (
        <mesh position={[0, 0.163, 0]} receiveShadow>
          <boxGeometry args={[4.26, 0.008, 3.27]} />
          <meshStandardMaterial color="#1a1918" roughness={0.52} metalness={0.45} />
        </mesh>
      )}

      {/* Recessed Machined Platter Well Ring */}
      <mesh position={[PLATTER_CENTER_X, 0.164, PLATTER_CENTER_Z]} receiveShadow>
        <cylinderGeometry args={[1.71, 1.71, 0.01, 72]} />
        <meshStandardMaterial
          color={isDropHover ? (dustCoverOpen ? '#4d3612' : '#4a1c17') : '#121110'}
          roughness={0.65}
          metalness={0.35}
        />
      </mesh>

      {/* Drop-target warm amber halo ring when dragging a record from crate */}
      {isDropHover && (
        <mesh position={[PLATTER_CENTER_X, 0.175, PLATTER_CENTER_Z]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[1.64, 1.74, 72]} />
          <meshBasicMaterial
            color={dustCoverOpen ? '#f59e0b' : '#ef4444'}
            transparent
            opacity={0.9}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {/* =================================================================
          2. DIE-CAST MACHINED PLATTER, 4-ROW STROBE RIM & 180g VINYL DISC
         ================================================================= */}
      <group position={[PLATTER_CENTER_X, 0, PLATTER_CENTER_Z]}>
        {/* Outer Beveled Aluminum Strobe Rim (supports Finger Brake / Platter Nudge!) */}
        <mesh
          ref={strobeRimRef}
          position={[0, 0.242, 0]}
          castShadow
          receiveShadow
          onPointerDown={handleRimBrakeDown}
        >
          <cylinderGeometry args={[1.6, 1.66, 0.15, 96, 1, true]} />
          <meshStandardMaterial
            map={hardwareTextures.strobe.map}
            bumpMap={hardwareTextures.strobe.bumpMap}
            bumpScale={0.018}
            roughness={0.28}
            metalness={0.85}
          />
        </mesh>

        {/* Rotating Platter Core + Rubber Mat */}
        <group ref={platterSpinRef}>
          <mesh position={[0, 0.24, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[1.6, 1.64, 0.148, 72]} />
            <meshStandardMaterial color="#b9b7b0" roughness={0.28} metalness={0.88} />
          </mesh>

          {/* Anti-Static Matte Rubber Mat */}
          <mesh position={[0, 0.328, 0]} receiveShadow>
            <cylinderGeometry args={[1.53, 1.54, 0.032, 72]} />
            <meshStandardMaterial map={hardwareTextures.mat} roughness={0.88} metalness={0.05} />
          </mesh>

          {/* 180g Anisotropic Vinyl Record + Paper Center Label */}
          {album && (
            <group ref={vinylFlipGroupRef} position={[0, 0.358, 0]}>
              {/* Outer 180g Vinyl Rim Cylinder */}
              <mesh castShadow receiveShadow>
                <cylinderGeometry args={[VINYL_RADIUS, VINYL_RADIUS, 0.022, 96]} />
                <meshPhysicalMaterial
                  color={waxColor}
                  roughness={0.22}
                  metalness={0.06}
                  clearcoat={1.0}
                  clearcoatRoughness={0.14}
                  transparent={isColoredWax}
                  opacity={isColoredWax ? 0.92 : 1}
                />
              </mesh>

              {/* Top Grooved Surface with Physically-Based Radial GGX Anisotropy (Bow-Tie Specular!) */}
              <mesh
                position={[0, 0.012, 0]}
                rotation={[-Math.PI / 2, 0, 0]}
                receiveShadow
                onPointerDown={handleVinylPointerDown}
                onPointerMove={handleVinylPointerMove}
              >
                <circleGeometry args={[VINYL_RADIUS - 0.004, 96]} />
                <meshPhysicalMaterial
                  map={grooveTextures.map}
                  bumpMap={grooveTextures.bumpMap}
                  bumpScale={0.008}
                  roughnessMap={grooveTextures.roughnessMap}
                  roughness={0.32}
                  metalness={0.12}
                  clearcoat={1.0}
                  clearcoatRoughness={0.12}
                  anisotropy={0.95}
                  anisotropyMap={hardwareTextures.aniso}
                  ior={1.52}
                />
              </mesh>

              {/* Matte Paper Center Label (rotates locked to vinyl) */}
              {centerLabelTex && (
                <mesh position={[0, 0.0138, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
                  <circleGeometry args={[0.5, 64]} />
                  <meshStandardMaterial map={centerLabelTex} roughness={0.86} metalness={0.02} />
                </mesh>
              )}
            </group>
          )}
        </group>

        {/* Machined Stainless-Steel Center Spindle */}
        <mesh position={[0, 0.405, 0]} castShadow>
          <cylinderGeometry args={[0.028, 0.036, 0.16, 24]} />
          <meshStandardMaterial color="#e8e6e0" roughness={0.14} metalness={0.96} />
        </mesh>
        <mesh position={[0, 0.486, 0]}>
          <sphereGeometry args={[0.028, 20, 16]} />
          <meshStandardMaterial color="#f0eee8" roughness={0.12} metalness={0.96} />
        </mesh>
      </group>

      {/* =================================================================
          3. ON-PLINTH PHYSICAL HARDWARE SWITCHES, STROBE LAMP & PITCH FADER
         ================================================================= */}
      {/* Front-Left Power Rotary Knob & Warm Orange-Red Strobe Illuminator Tower */}
      <group
        position={[-1.92, 0.16, 0.88]}
        onClick={(e) => {
          e.stopPropagation();
          onTogglePower();
        }}
      >
        <mesh position={[0, 0.06, 0]} castShadow>
          <cylinderGeometry args={[0.16, 0.19, 0.12, 32]} />
          <meshStandardMaterial color="#201f1d" roughness={0.4} metalness={0.7} />
        </mesh>
        {/* Rotary power switch bar */}
        <mesh position={[0, 0.135, 0]} rotation={[0, powerOn ? 0.65 : -0.45, 0]} castShadow>
          <boxGeometry args={[0.07, 0.065, 0.25]} />
          <meshStandardMaterial color="#d2cfc8" roughness={0.25} metalness={0.9} />
        </mesh>
        {/* Red-Orange Strobe Prism Window aimed at platter rim */}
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

      {/* Classic Rectangular Beveled START · STOP Switch */}
      <group
        position={[-1.9, 0, 1.38]}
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
            color={spinning && powerOn ? '#d9d6ce' : '#c6c4bc'}
            roughness={0.26}
            metalness={0.86}
          />
        </mesh>
      </group>

      {/* 33⅓ & 45 RPM Illuminated Micro-Switches */}
      {[
        { label: 33.333 as TurntableRPM, x: -1.46 },
        { label: 45 as TurntableRPM, x: -1.18 },
      ].map(({ label, x }) => {
        const active = powerOn && rpm === label;
        return (
          <group
            key={label}
            position={[x, 0.168, 1.46]}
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

      {/* Pop-Up Warm-White Stylus Target Illuminator Tower */}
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
            intensity={1.55}
            distance={1.95}
            decay={2}
          />
        )}
      </group>

      {/* Recessed Machined ±8% Pitch Control Fader Plate (Interactive 3D Drag!) */}
      <group
        position={[1.94, 0.163, PITCH_CENTER_Z]}
        onPointerDown={handlePitchPointerDown}
        onPointerMove={handlePitchPointerMove}
      >
        <mesh receiveShadow>
          <boxGeometry args={[0.38, 0.008, 1.46]} />
          <meshStandardMaterial
            map={hardwareTextures.pitchScale}
            roughness={0.42}
            metalness={0.55}
          />
        </mesh>
        {/* Dark fader channel slot */}
        <mesh position={[0, 0.006, 0]}>
          <boxGeometry args={[0.036, 0.008, 1.12]} />
          <meshStandardMaterial color="#090908" roughness={0.9} />
        </mesh>
        {/* Green Quartz Lock 0.0% LED */}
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
          <meshStandardMaterial color="#c4c1b9" roughness={0.28} metalness={0.86} />
        </mesh>
        <mesh position={[0, 0.039, 0]}>
          <boxGeometry args={[0.164, 0.008, 0.018]} />
          <meshStandardMaterial color="#181716" roughness={0.5} />
        </mesh>
      </group>

      {/* Iconic 45 RPM Machined Brass Adapter Puck in Rear-Right Well */}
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

      {/* =================================================================
          4. PRECISION WEIGHTED S-SHAPED TONEARM & GIMBAL ASSEMBLY
         ================================================================= */}
      <group position={[ARM_PIVOT_X, 0.16, ARM_PIVOT_Z]}>
        <mesh position={[0, 0.03, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.48, 0.52, 0.06, 48]} />
          <meshStandardMaterial color="#242321" roughness={0.44} metalness={0.68} />
        </mesh>
        <mesh position={[0, 0.085, 0]} castShadow>
          <cylinderGeometry args={[0.37, 0.4, 0.06, 48]} />
          <meshStandardMaterial color="#b7b5ae" roughness={0.28} metalness={0.88} />
        </mesh>
        <mesh position={[0.34, 0.095, 0.16]} castShadow>
          <cylinderGeometry args={[0.075, 0.08, 0.07, 24]} />
          <meshStandardMaterial color="#201f1d" roughness={0.42} metalness={0.6} />
        </mesh>

        {/* Interactive Hydraulic Cueing Lever */}
        <group
          position={[-0.28, 0.14, 0.34]}
          ref={cueLeverMeshRef}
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
            <meshStandardMaterial color="#d9d7d0" roughness={0.2} metalness={0.94} />
          </mesh>
          <mesh position={[0, 0, 0.28]} castShadow>
            <sphereGeometry args={[0.034, 16, 16]} />
            <meshStandardMaterial color="#181716" roughness={0.5} />
          </mesh>
        </group>

        {/* Tonearm Rest Post & Clip */}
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

      {/* Articulated Gimbal + S-Curve Tube + Counterweight + Headshell + Phono Cartridge */}
      <group position={[ARM_PIVOT_X, ARM_PIVOT_Y, ARM_PIVOT_Z]}>
        <group ref={tonearmYawRef} rotation={[0, ARM_REST_YAW, 0]}>
          {/* Outer Gimbal U-Yoke */}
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

          {/* Vertical Pitch Lift Group (rotates around X to lift/lower stylus) */}
          <group ref={tonearmPitchRef} rotation={[ARM_LIFT_PITCH, 0, 0]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.075, 0.075, 0.18, 24]} />
              <meshStandardMaterial color="#1d1c1a" roughness={0.35} metalness={0.82} />
            </mesh>

            {/* Rear Counterweight Stub & Knurled Chrome Counterweight */}
            <mesh position={[0, 0, -0.32]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.028, 0.028, 0.56, 20]} />
              <meshStandardMaterial color="#d4d2cb" roughness={0.2} metalness={0.94} />
            </mesh>
            <mesh position={[0, 0, -0.42]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.11, 0.11, 0.24, 36]} />
              <meshStandardMaterial color="#cbc9c2" roughness={0.26} metalness={0.9} />
            </mesh>
            <mesh position={[0, 0, -0.29]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.113, 0.113, 0.045, 36]} />
              <meshStandardMaterial color="#181716" roughness={0.5} metalness={0.4} />
            </mesh>

            {/* Authentic S-Curved Polished Chrome Tonearm Tube */}
            <mesh geometry={sArmGeometry} castShadow>
              <meshStandardMaterial color="#e6e4de" roughness={0.14} metalness={0.96} />
            </mesh>

            {/* SME Bayonet Locking Collar */}
            <mesh position={[-0.015, -0.018, 1.98]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.042, 0.042, 0.06, 24]} />
              <meshStandardMaterial color="#1a1918" roughness={0.42} metalness={0.78} />
            </mesh>

            {/* Angled Matte-Black Headshell + Draggable Finger Lift + Phono Cartridge + Stylus */}
            <group
              position={[-0.01, -0.02, 2.02]}
              rotation={[0, -0.34, 0]}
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
              {/* Curved Metallic Finger Lift (interactive grab target!) */}
              <mesh position={[0.095, 0.024, 0.19]} rotation={[0, 0, 0.34]} castShadow>
                <boxGeometry args={[0.1, 0.014, 0.028]} />
                <meshStandardMaterial color="#e6e4dc" roughness={0.16} metalness={0.95} />
              </mesh>
              {/* Moving-Magnet Phono Cartridge Body */}
              <mesh position={[0, -0.032, 0.2]} castShadow>
                <boxGeometry args={[0.095, 0.068, 0.18]} />
                <meshStandardMaterial color="#2a2724" roughness={0.35} metalness={0.62} />
              </mesh>
              {/* Cartridge Brass Accent Nose */}
              <mesh position={[0, -0.038, 0.295]}>
                <boxGeometry args={[0.082, 0.046, 0.04]} />
                <meshStandardMaterial color="#d4a348" roughness={0.25} metalness={0.88} />
              </mesh>
              {/* Diamond Stylus Cantilever & Tip */}
              <mesh position={[0, -0.082, 0.275]} rotation={[0.45, 0, 0]}>
                <coneGeometry args={[0.014, 0.048, 12]} />
                <meshStandardMaterial color="#f5f5f4" roughness={0.1} metalness={0.95} />
              </mesh>
            </group>
          </group>
        </group>
      </group>

      {/* =================================================================
          5. HINGED TRANSLUCENT ACRYLIC DUST COVER
         ================================================================= */}
      {[-1.55, 1.55].map((x, idx) => (
        <mesh key={idx} position={[x, 0.18, -1.74]} castShadow>
          <boxGeometry args={[0.24, 0.08, 0.08]} />
          <meshStandardMaterial color="#c4c2ba" roughness={0.24} metalness={0.9} />
        </mesh>
      ))}

      <group
        ref={dustCoverHingeRef}
        position={[0, 0.18, -1.74]}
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
            roughness={0.06}
            metalness={0.02}
            clearcoat={1.0}
            clearcoatRoughness={0.05}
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
            roughness={0.06}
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
            roughness={0.06}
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
              roughness={0.06}
              clearcoat={1.0}
              ior={1.49}
              depthWrite={false}
            />
          </mesh>
        ))}
        <mesh position={[0, 0.735, 3.475]}>
          <boxGeometry args={[4.48, 0.01, 0.012]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.32} />
        </mesh>
      </group>

      {/* =================================================================
          6. PHYSICAL DESKTOP HI-FI ACCESSORIES (Stand, Brass Weight, Carbon Brush)
         ================================================================= */}

      {/* 6A. American Walnut "Now Spinning" 12" Cardboard Sleeve Stand (Left-Rear on Desk) */}
      <group
        position={[-3.35, -0.32, -0.78]}
        rotation={[0, 0.44, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onFocusLinerNotes();
        }}
      >
        {/* Slotted solid walnut stand block */}
        <mesh position={[0, 0.05, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.18, 0.11, 0.42]} />
          <meshPhysicalMaterial
            map={hardwareTextures.walnut.map}
            bumpMap={hardwareTextures.walnut.bumpMap}
            bumpScale={0.008}
            roughness={0.42}
            clearcoat={0.35}
          />
        </mesh>
        {/* Small front brass "NOW SPINNING" accent plate */}
        <mesh position={[0, 0.05, 0.214]}>
          <boxGeometry args={[0.62, 0.042, 0.008]} />
          <meshStandardMaterial color="#cfa658" roughness={0.28} metalness={0.88} />
        </mesh>
        {/* Physical 12" Cardboard Album Jacket leaning in the slot */}
        {album && jacketTex && (
          <group position={[0, 0.88, -0.04]} rotation={[-0.17, 0, 0]}>
            {/* Cardboard core thickness */}
            <mesh castShadow receiveShadow>
              <boxGeometry args={[1.56, 1.56, 0.042]} />
              <meshStandardMaterial color="#211d19" roughness={0.88} />
            </mesh>
            {/* Front printed cover */}
            <mesh position={[0, 0, 0.022]}>
              <planeGeometry args={[1.54, 1.54]} />
              <meshStandardMaterial map={jacketTex} roughness={0.62} metalness={0.04} />
            </mesh>
          </group>
        )}
      </group>

      {/* 6B. Stitched Dark Leather Coaster & Pickable Machined Brass Record Stabilizer Weight */}
      <mesh position={[2.75, -0.365, 0.94]} receiveShadow>
        <cylinderGeometry args={[0.38, 0.39, 0.014, 36]} />
        <meshStandardMaterial color="#1f1916" roughness={0.88} metalness={0.04} />
      </mesh>
      <mesh position={[2.75, -0.356, 0.94]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.32, 0.335, 36]} />
        <meshBasicMaterial color="#9e7b44" transparent opacity={0.55} />
      </mesh>

      <group
        ref={recordWeightRef}
        position={[2.75, -0.275, 0.94]}
        onClick={(e) => {
          e.stopPropagation();
          if (!dustCoverOpen) {
            onBlockedByDustCover('放置/取下黄铜唱片镇');
            return;
          }
          onToggleRecordWeight();
        }}
      >
        {/* Heavy knurled lower brass base */}
        <mesh castShadow receiveShadow>
          <cylinderGeometry args={[0.24, 0.27, 0.14, 40]} />
          <meshStandardMaterial color="#cfa653" roughness={0.26} metalness={0.93} />
        </mesh>
        {/* Upper gripping collar */}
        <mesh position={[0, 0.095, 0]} castShadow>
          <cylinderGeometry args={[0.17, 0.21, 0.07, 40]} />
          <meshStandardMaterial color="#dfb866" roughness={0.2} metalness={0.95} />
        </mesh>
        {/* Recessed matte-black bubble spirit level ring on top */}
        <mesh position={[0, 0.132, 0]}>
          <cylinderGeometry args={[0.085, 0.085, 0.008, 24]} />
          <meshStandardMaterial color="#181715" roughness={0.4} metalness={0.4} />
        </mesh>
        <mesh position={[0, 0.137, 0]}>
          <cylinderGeometry args={[0.06, 0.06, 0.006, 20]} />
          <meshStandardMaterial
            color="#96c96a"
            emissive="#4c7a2c"
            emissiveIntensity={0.35}
            roughness={0.18}
          />
        </mesh>
      </group>

      {/* 6C. Interactive Carbon-Fiber Anti-Static Record Brush (Front-Left Desk Prop) */}
      <group
        ref={carbonBrushRef}
        position={[-2.9, -0.32, 0.98]}
        rotation={[0, 0.22, 0]}
        onClick={(e) => {
          e.stopPropagation();
          if (!dustCoverOpen) {
            onBlockedByDustCover('使用碳纤维毛刷清灰');
            return;
          }
          onTriggerBrush();
        }}
      >
        {/* Brushed aluminum grip body */}
        <mesh position={[0, 0.055, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.78, 0.075, 0.16]} />
          <meshStandardMaterial color="#cac7bf" roughness={0.26} metalness={0.88} />
        </mesh>
        {/* Engraved dark handle center strip */}
        <mesh position={[0, 0.095, 0]}>
          <boxGeometry args={[0.54, 0.008, 0.075]} />
          <meshStandardMaterial color="#1d1c1a" roughness={0.5} metalness={0.5} />
        </mesh>
        {/* Dense fine matte-black carbon-fiber bristle rows */}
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

class WebGLErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  override state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="webgl-fallback">
          <strong>3D WebGL 视图初始化失败</strong>
          <span>请确认当前系统已启用 GPU 硬件加速。</span>
        </div>
      );
    }
    return this.props.children;
  }
}

export function Turntable3DScene({ cameraPreset, ...assemblyProps }: Turntable3DSceneProps) {
  const grooveBands = useMemo(
    () => computeGrooveBands(assemblyProps.sideTracks),
    [assemblyProps.sideTracks],
  );
  const [scrubHud, setScrubHud] = useState<ScrubPreviewInfo | null>(null);
  const isInteractingRef = useRef(false);

  // Load cover image once for center label, 3D jacket stand, and ambient desk spill color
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

  const ambientTint = useMemo(
    () => extractDominantColorFromImage(coverImg),
    [coverImg],
  );

  const deskTextures = useMemo(() => createListeningDeskWoodTextures(), []);
  useEffect(() => {
    return () => {
      deskTextures.map.dispose();
      deskTextures.bumpMap.dispose();
    };
  }, [deskTextures]);

  const handleScrubPreview = (preview: ScrubPreviewInfo | null) => {
    setScrubHud(preview);
    assemblyProps.onScrubPreviewChange(preview);
  };

  return (
    <div className="turntable-3d-viewport">
      <WebGLErrorBoundary>
        <Canvas
          shadows
          dpr={[1, 2]}
          camera={{ position: CAMERA_PRESETS[cameraPreset].pos, fov: 33, near: 0.1, far: 40 }}
          gl={{
            antialias: true,
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: assemblyProps.powerOn ? 1.12 : 0.88,
          }}
        >
          {/* Warm evening listening-room depth backdrop */}
          <color attach="background" args={['#0e0b09']} />
          <fog attach="fog" args={['#0e0b09', 10.5, 22]} />

          {/* 100% Local Procedural Studio HDRI Softboxes (zero network requests!) */}
          <Environment resolution={256} frames={1}>
            {/* Overhead warm studio softbox for crisp vinyl bow-tie specular */}
            <Lightformer
              form="rect"
              intensity={2.6}
              color="#fff2d9"
              position={[0, 6, 1.4]}
              rotation={[Math.PI / 2, 0, 0]}
              scale={[8, 3.2, 1]}
            />
            {/* Cool key rim strip from back-left to outline aluminum chamfer & chrome tonearm */}
            <Lightformer
              form="rect"
              intensity={2.0}
              color="#dce8ff"
              position={[-5, 3.5, -4]}
              rotation={[0.4, 0.7, 0]}
              scale={[6, 2.4, 1]}
            />
            {/* Warm tungsten desk lamp accent from right */}
            <Lightformer
              form="ring"
              intensity={1.85}
              color="#ffd28a"
              position={[5.5, 2.8, 2.5]}
              rotation={[0, -Math.PI / 2.6, 0]}
              scale={3.6}
            />
          </Environment>

          <ambientLight intensity={assemblyProps.powerOn ? 0.3 : 0.18} color="#fff2df" />
          {/* Warm tungsten reading lamp casting crisp plinth & tonearm shadows onto the walnut desk */}
          <directionalLight
            position={[3.8, 6.2, 3.6]}
            intensity={assemblyProps.powerOn ? 1.85 : 1.15}
            color="#ffefcf"
            castShadow
            shadow-mapSize-width={1024}
            shadow-mapSize-height={1024}
            shadow-bias={-0.0004}
          />
          <directionalLight position={[-4.4, 3.2, -3.4]} intensity={0.72} color="#cbd9f5" />

          {/* Subtle album-cover dominant-color ambient wash over desk & jacket stand */}
          <pointLight
            position={[-3.2, 1.85, -0.3]}
            color={ambientTint}
            intensity={assemblyProps.album ? (assemblyProps.powerOn ? 2.1 : 1.0) : 0.5}
            distance={7.5}
            decay={2}
          />

          {/* Full-Bleed Oiled American Walnut Listening Desk Surface */}
          <mesh
            position={[0, -0.375, 0]}
            rotation={[-Math.PI / 2, 0, 0]}
            receiveShadow
            onDoubleClick={() => assemblyProps.onChangeCameraPreset('studio')}
          >
            <planeGeometry args={[28, 28]} />
            <meshPhysicalMaterial
              map={deskTextures.map}
              bumpMap={deskTextures.bumpMap}
              bumpScale={0.014}
              roughness={0.62}
              metalness={0.04}
              clearcoat={0.22}
              clearcoatRoughness={0.5}
            />
          </mesh>

          <ContactShadows
            position={[0, -0.37, 0]}
            opacity={0.76}
            scale={11}
            blur={2.0}
            far={2.6}
          />

          <TurntableAssembly
            {...assemblyProps}
            grooveBands={grooveBands}
            isInteractingRef={isInteractingRef}
            coverImg={coverImg}
            onScrubPreviewChange={handleScrubPreview}
          />

          <CameraRig preset={cameraPreset} isInteractingRef={isInteractingRef} />
        </Canvas>
      </WebGLErrorBoundary>

      {/* Live 3D Needle-Drop Groove Scrubbing HUD */}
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

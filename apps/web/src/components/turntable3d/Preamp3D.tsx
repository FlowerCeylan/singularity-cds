import { type RefObject, useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { audioEngine } from '../../audio/AudioEngine';
import { dbfsToNormalizedVU, stepCriticallyDampedVU } from '../../utils/turntableMath';
import {
  createKnurledMetalBumpTexture,
  createPreampFaceplateTexture,
  createVuDialTexture,
  createWalnutWoodTextures,
} from './proceduralTextures';

interface Preamp3DProps {
  powerOn: boolean;
  analogFxEnabled: boolean;
  volume: number;
  muted: boolean;
  warmthLevel: number;
  crackleLevel: number;
  isInteractingRef: RefObject<boolean>;
  onHoverHint: (hint: string | null) => void;
  onFocusPreamp: () => void;
  onToggleAnalogFx: () => void;
  onToggleMute: () => void;
  onSetVolume: (v: number) => void;
  onSetWarmthLevel: (v: number) => void;
  onSetCrackleLevel: (v: number) => void;
}

type ActiveKnob = 'volume' | 'warmth' | 'crackle' | null;

/**
 * Full 3D Class-A Tube Phono Preamp (McIntosh / Luxman / Braun aesthetic)
 * sitting physically beside the turntable on the listening desk:
 * - Twin 3D recessed analog VU meters with IEC 60268-17 critically-damped needles in useFrame
 * - Twin exposed 3D glass 12AX7 vacuum tubes that glow amber when Tube Phono is engaged
 * - Three interactive 3D knurled aluminum rotary potentiometers (vertical drag + scroll)
 * - Physical 3D metal toggle switches for Pure Direct / Tube Phono and Mute
 */
export function Preamp3D({
  powerOn,
  analogFxEnabled,
  volume,
  muted,
  warmthLevel,
  crackleLevel,
  isInteractingRef,
  onHoverHint,
  onFocusPreamp,
  onToggleAnalogFx,
  onToggleMute,
  onSetVolume,
  onSetWarmthLevel,
  onSetCrackleLevel,
}: Preamp3DProps) {
  const needleLRef = useRef<THREE.Group | null>(null);
  const needleRRef = useRef<THREE.Group | null>(null);
  const peakLMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const peakRMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const dialLMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const dialRMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const tubeFilamentLRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const tubeFilamentRRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const tubeLightRef = useRef<THREE.PointLight | null>(null);

  const vuPhysRef = useRef({
    xL: 0,
    vL: 0,
    xR: 0,
    vR: 0,
    peakL: false,
    peakR: false,
    lampWarmth: powerOn ? 1 : 0,
    tubeWarmth: powerOn && analogFxEnabled ? 1 : 0,
    wasPowered: powerOn,
  });

  const dragKnobRef = useRef<{
    knob: ActiveKnob;
    startY: number;
    startVal: number;
  }>({
    knob: null,
    startY: 0,
    startVal: 0,
  });

  const liveRef = useRef({
    powerOn,
    analogFxEnabled,
    onSetVolume,
    onSetWarmthLevel,
    onSetCrackleLevel,
  });

  useEffect(() => {
    liveRef.current = {
      powerOn,
      analogFxEnabled,
      onSetVolume,
      onSetWarmthLevel,
      onSetCrackleLevel,
    };
  });

  // Power-on analog meter voltage kick
  useEffect(() => {
    const s = vuPhysRef.current;
    if (powerOn && !s.wasPowered) {
      s.vL = 2.35;
      s.vR = 2.1;
    }
    s.wasPowered = powerOn;
  }, [powerOn]);

  const textures = useMemo(() => {
    const faceplate = createPreampFaceplateTexture();
    const vuL = createVuDialTexture('L');
    const vuR = createVuDialTexture('R');
    const knurl = createKnurledMetalBumpTexture();
    const walnut = createWalnutWoodTextures();
    return { faceplate, vuL, vuR, knurl, walnut };
  }, []);

  useEffect(() => {
    return () => {
      textures.faceplate.dispose();
      textures.vuL.dispose();
      textures.vuR.dispose();
      textures.knurl.dispose();
      textures.walnut.map.dispose();
      textures.walnut.bumpMap.dispose();
    };
  }, [textures]);

  // Global window pointer move/up handlers for smooth vertical 3D rotary knob dragging
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = dragKnobRef.current;
      if (!drag.knob) return;
      const dy = drag.startY - e.clientY;
      const next = Math.max(0, Math.min(1, drag.startVal + dy / 145));
      if (drag.knob === 'volume') liveRef.current.onSetVolume(next);
      else if (drag.knob === 'warmth') liveRef.current.onSetWarmthLevel(next);
      else if (drag.knob === 'crackle') liveRef.current.onSetCrackleLevel(next);
    };

    const onUp = () => {
      if (!dragKnobRef.current.knob) return;
      dragKnobRef.current.knob = null;
      isInteractingRef.current = false;
      document.body.style.cursor = '';
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isInteractingRef]);

  useFrame((_state, rawDelta) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDelta));
    const s = vuPhysRef.current;
    const { powerOn: isPowered, analogFxEnabled: isTube } = liveRef.current;

    // 1. IEC 60268-17 stereo analog VU meter ballistics (zero React re-renders!)
    const reading = isPowered ? audioEngine.getStereoRmsDb() : { leftDb: -60, rightDb: -60 };
    const targetL = isPowered ? dbfsToNormalizedVU(reading.leftDb) : 0;
    const targetR = isPowered ? dbfsToNormalizedVU(reading.rightDb) : 0;

    const nextL = stepCriticallyDampedVU(s.xL, s.vL, targetL, dt);
    const nextR = stepCriticallyDampedVU(s.xR, s.vR, targetR, dt);
    s.xL = nextL.x;
    s.vL = nextL.v;
    s.xR = nextR.x;
    s.vR = nextR.v;

    // Rotate 3D meter needles from +42deg (left/-20VU) to -42deg (right/+3VU) around Z
    if (needleLRef.current) {
      needleLRef.current.rotation.z = ((42 - s.xL * 84) * Math.PI) / 180;
    }
    if (needleRRef.current) {
      needleRRef.current.rotation.z = ((42 - s.xR * 84) * Math.PI) / 180;
    }

    // Peak latch LEDs
    if (isPowered && reading.leftDb > -3) s.peakL = true;
    if (isPowered && reading.rightDb > -3) s.peakR = true;
    if (!isPowered) {
      s.peakL = false;
      s.peakR = false;
    }
    if (peakLMatRef.current) {
      peakLMatRef.current.emissiveIntensity = s.peakL ? 3.2 : 0;
    }
    if (peakRMatRef.current) {
      peakRMatRef.current.emissiveIntensity = s.peakR ? 3.2 : 0;
    }

    // 2. Smooth incandescent VU lamp & 12AX7 vacuum tube filament warm-up
    const targetLamp = isPowered ? 1 : 0;
    const targetTube = isPowered && isTube ? 1 : 0;
    s.lampWarmth += (targetLamp - s.lampWarmth) * (1 - Math.exp(-dt / 0.32));
    s.tubeWarmth += (targetTube - s.tubeWarmth) * (1 - Math.exp(-dt / 0.45));

    if (dialLMatRef.current) dialLMatRef.current.emissiveIntensity = s.lampWarmth * 0.72;
    if (dialRMatRef.current) dialRMatRef.current.emissiveIntensity = s.lampWarmth * 0.72;
    if (tubeFilamentLRef.current) tubeFilamentLRef.current.emissiveIntensity = s.tubeWarmth * 4.2;
    if (tubeFilamentRRef.current) tubeFilamentRRef.current.emissiveIntensity = s.tubeWarmth * 4.2;
    if (tubeLightRef.current) tubeLightRef.current.intensity = s.tubeWarmth * 1.45;
  });

  const startKnobDrag = (
    knob: Exclude<ActiveKnob, null>,
    currentValue: number,
    e: ThreeEvent<PointerEvent>,
  ) => {
    e.stopPropagation();
    dragKnobRef.current = { knob, startY: e.clientY, startVal: currentValue };
    isInteractingRef.current = true;
    document.body.style.cursor = 'ns-resize';
  };

  const handleKnobWheel = (
    knob: Exclude<ActiveKnob, null>,
    currentValue: number,
    e: ThreeEvent<WheelEvent>,
  ) => {
    e.stopPropagation();
    const delta = e.deltaY < 0 ? 0.04 : -0.04;
    const next = Math.max(0, Math.min(1, currentValue + delta));
    if (knob === 'volume') onSetVolume(next);
    else if (knob === 'warmth') onSetWarmthLevel(next);
    else onSetCrackleLevel(next);
  };

  const knobs = [
    {
      id: 'volume' as const,
      x: -0.58,
      value: muted ? 0 : volume,
      disabled: false,
      hint: `OUTPUT 音量 · ${muted ? '静音' : `${Math.round(volume * 100)}%`}（上下拖拽或滚轮调节）`,
    },
    {
      id: 'warmth' as const,
      x: 0,
      value: warmthLevel,
      disabled: !analogFxEnabled,
      hint: analogFxEnabled
        ? `TUBE WARMTH 胆机暖度 · ${Math.round(warmthLevel * 100)}%（上下拖拽调节）`
        : 'TUBE WARMTH（当前 Pure Direct 直通，点击上方电子管开启胆前级）',
    },
    {
      id: 'crackle' as const,
      x: 0.58,
      value: crackleLevel,
      disabled: !analogFxEnabled,
      hint: analogFxEnabled
        ? `SURFACE DUST 黑胶底噪 · ${Math.round(crackleLevel * 100)}%（上下拖拽调节）`
        : 'SURFACE DUST（当前 Pure Direct 直通，点击上方电子管开启）',
    },
  ];

  return (
    <group
      position={[3.52, -0.03, 0.08]}
      rotation={[0, -0.26, 0]}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onFocusPreamp();
      }}
    >
      {/* 4 Brushed Brass Isolation Feet */}
      {[
        [-0.9, -0.29, -0.58],
        [0.9, -0.29, -0.58],
        [-0.9, -0.29, 0.58],
        [0.9, -0.29, 0.58],
      ].map(([x, y, z], idx) => (
        <mesh key={idx} position={[x!, y!, z!]} castShadow receiveShadow>
          <cylinderGeometry args={[0.11, 0.125, 0.09, 24]} />
          <meshStandardMaterial color="#b8944c" roughness={0.28} metalness={0.9} />
        </mesh>
      ))}

      {/* Main Heavy Brushed-Black Anodized Preamp Chassis */}
      <mesh position={[0, 0.16, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.1, 0.82, 1.48]} />
        <meshStandardMaterial color="#181716" roughness={0.44} metalness={0.74} />
      </mesh>

      {/* Left & Right Satin American Walnut Side Cheek Panels (Luxman / McIntosh tribute) */}
      {[-1.08, 1.08].map((x, idx) => (
        <mesh key={idx} position={[x, 0.16, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.08, 0.84, 1.52]} />
          <meshPhysicalMaterial
            map={textures.walnut.map}
            bumpMap={textures.walnut.bumpMap}
            bumpScale={0.01}
            roughness={0.36}
            clearcoat={0.5}
          />
        </mesh>
      ))}

      {/* Top Recessed Brass-Trimmed Ventilation Deck */}
      <mesh position={[0, 0.575, 0.02]} receiveShadow>
        <boxGeometry args={[1.92, 0.016, 1.32]} />
        <meshStandardMaterial color="#121110" roughness={0.55} metalness={0.62} />
      </mesh>

      {/* Front Machined Laser-Etched Aluminum Faceplate */}
      <mesh position={[0, 0.16, 0.745]} receiveShadow>
        <planeGeometry args={[2.06, 0.8]} />
        <meshStandardMaterial map={textures.faceplate} roughness={0.36} metalness={0.78} />
      </mesh>

      {/* =================================================================
          TWIN RECESSED 3D ANALOG VU METERS (IEC 60268-17 Live 3D Needles!)
         ================================================================= */}
      {(['L', 'R'] as const).map((ch, idx) => {
        const xPos = idx === 0 ? -0.49 : 0.49;
        const dialTex = idx === 0 ? textures.vuL : textures.vuR;
        const needleRef = idx === 0 ? needleLRef : needleRRef;
        const dialMatRef = idx === 0 ? dialLMatRef : dialRMatRef;
        const peakMatRef = idx === 0 ? peakLMatRef : peakRMatRef;

        return (
          <group
            key={ch}
            position={[xPos, 0.27, 0.748]}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverHint(`模拟 VU 表 CH-${ch}（点击可复位峰值灯 · 双击拉近胆前级视角）`);
            }}
            onPointerOut={() => onHoverHint(null)}
            onClick={(e) => {
              e.stopPropagation();
              if (ch === 'L') vuPhysRef.current.peakL = false;
              else vuPhysRef.current.peakR = false;
            }}
          >
            {/* Dark recessed brass-rimmed meter bezel */}
            <mesh position={[0, 0, -0.005]}>
              <boxGeometry args={[0.84, 0.44, 0.025]} />
              <meshStandardMaterial color="#0d0c0b" roughness={0.4} metalness={0.6} />
            </mesh>
            {/* Cream paper VU dial backplate with warm incandescent emissive */}
            <mesh position={[0, 0, 0.01]}>
              <planeGeometry args={[0.78, 0.39]} />
              <meshStandardMaterial
                ref={dialMatRef}
                map={dialTex}
                emissive="#f6c978"
                emissiveMap={dialTex}
                emissiveIntensity={powerOn ? 0.72 : 0}
                roughness={0.85}
              />
            </mesh>
            {/* 3D Animated Black-Enamel Meter Needle pivoting from bottom center */}
            <group ref={needleRef} position={[0, -0.21, 0.018]} rotation={[0, 0, (42 * Math.PI) / 180]}>
              <mesh position={[0, 0.19, 0]}>
                <boxGeometry args={[0.011, 0.35, 0.004]} />
                <meshStandardMaterial color="#14110e" roughness={0.4} />
              </mesh>
            </group>
            {/* Needle pivot cap */}
            <mesh position={[0, -0.18, 0.02]}>
              <cylinderGeometry args={[0.042, 0.042, 0.012, 16]} />
              <meshStandardMaterial color="#1a1816" roughness={0.35} metalness={0.7} />
            </mesh>
            {/* Red Jewel PEAK LED */}
            <mesh position={[0.32, 0.145, 0.018]}>
              <sphereGeometry args={[0.018, 12, 12]} />
              <meshStandardMaterial
                ref={peakMatRef}
                color="#4d1414"
                emissive="#ff2a1f"
                emissiveIntensity={0}
              />
            </mesh>
            {/* Anti-glare crystal glass meter lens */}
            <mesh position={[0, 0, 0.028]}>
              <planeGeometry args={[0.8, 0.41]} />
              <meshPhysicalMaterial
                color="#ffffff"
                transparent
                opacity={0.14}
                roughness={0.05}
                clearcoat={1}
                ior={1.5}
              />
            </mesh>
          </group>
        );
      })}

      {/* =================================================================
          THREE INTERACTIVE 3D KNURLED ALUMINUM ROTARY POTENTIOMETERS
         ================================================================= */}
      {knobs.map((k) => {
        // Rotate -135deg to +135deg around Z axis (facing +Z)
        const angleRad = ((135 - k.value * 270) * Math.PI) / 180;
        return (
          <group
            key={k.id}
            position={[k.x, -0.09, 0.785]}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = k.disabled ? 'not-allowed' : 'ns-resize';
              onHoverHint(k.hint);
            }}
            onPointerOut={() => {
              if (!dragKnobRef.current.knob) document.body.style.cursor = '';
              onHoverHint(null);
            }}
            onPointerDown={(e) => {
              if (k.disabled) return;
              startKnobDrag(k.id, k.value, e);
            }}
            onWheel={(e) => {
              if (k.disabled) return;
              handleKnobWheel(k.id, k.value, e);
            }}
          >
            {/* Recessed anodized bezel collar */}
            <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, -0.03]}>
              <cylinderGeometry args={[0.155, 0.165, 0.04, 32]} />
              <meshStandardMaterial color="#100f0e" roughness={0.6} metalness={0.4} />
            </mesh>
            {/* Rotating Knurled Machined Aluminum Knob Cap */}
            <group rotation={[0, 0, angleRad]}>
              <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
                <cylinderGeometry args={[0.132, 0.138, 0.13, 36]} />
                <meshStandardMaterial
                  color={k.disabled ? '#5e5b56' : '#cfcdc6'}
                  bumpMap={textures.knurl}
                  bumpScale={0.012}
                  roughness={0.28}
                  metalness={0.9}
                />
              </mesh>
              {/* Milled dark indicator line on front cap */}
              <mesh position={[0, 0.075, 0.068]}>
                <boxGeometry args={[0.014, 0.072, 0.008]} />
                <meshStandardMaterial color="#151311" roughness={0.5} />
              </mesh>
            </group>
          </group>
        );
      })}

      {/* =================================================================
          PHYSICAL 3D METAL TOGGLE SWITCHES (PURE DIRECT / TUBE & MUTE)
         ================================================================= */}
      {/* Pure Direct <-> Tube Phono Brass Toggle Switch */}
      <group
        position={[-0.86, -0.08, 0.76]}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
          onHoverHint(
            analogFxEnabled
              ? 'TUBE PHONO 电子管前级已开启 · 点击切回 Pure Direct 零染色直通'
              : 'PURE DIRECT 无损直通 · 点击切换至 12AX7 胆机暖声与黑胶底噪',
          );
        }}
        onPointerOut={() => {
          document.body.style.cursor = '';
          onHoverHint(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          onToggleAnalogFx();
        }}
      >
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.036, 0.042, 0.035, 16]} />
          <meshStandardMaterial color="#d0a95b" roughness={0.25} metalness={0.92} />
        </mesh>
        <mesh
          position={[0, analogFxEnabled ? 0.025 : -0.025, 0.045]}
          rotation={[analogFxEnabled ? -0.45 : 0.45, 0, 0]}
          castShadow
        >
          <cylinderGeometry args={[0.014, 0.01, 0.095, 12]} />
          <meshStandardMaterial color="#e5e2da" roughness={0.18} metalness={0.95} />
        </mesh>
        {/* Mode jewel indicator above switch */}
        <mesh position={[0, 0.085, 0.004]}>
          <sphereGeometry args={[0.017, 12, 12]} />
          <meshStandardMaterial
            color={powerOn ? (analogFxEnabled ? '#f59e0b' : '#34d399') : '#23201d'}
            emissive={powerOn ? (analogFxEnabled ? '#f59e0b' : '#22c55e') : '#000000'}
            emissiveIntensity={powerOn ? 2.6 : 0}
          />
        </mesh>
      </group>

      {/* Mute Metal Toggle Switch */}
      <group
        position={[0.86, -0.08, 0.76]}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
          onHoverHint(muted ? 'MUTE 已静音 · 点击恢复输出' : 'OUTPUT 正常输出 · 点击静音');
        }}
        onPointerOut={() => {
          document.body.style.cursor = '';
          onHoverHint(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          onToggleMute();
        }}
      >
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.036, 0.042, 0.035, 16]} />
          <meshStandardMaterial color="#b9b6ae" roughness={0.28} metalness={0.9} />
        </mesh>
        <mesh
          position={[0, muted ? 0.025 : -0.025, 0.045]}
          rotation={[muted ? -0.45 : 0.45, 0, 0]}
          castShadow
        >
          <cylinderGeometry args={[0.014, 0.01, 0.095, 12]} />
          <meshStandardMaterial color="#e5e2da" roughness={0.18} metalness={0.95} />
        </mesh>
        <mesh position={[0, 0.085, 0.004]}>
          <sphereGeometry args={[0.017, 12, 12]} />
          <meshStandardMaterial
            color={muted ? '#ef4444' : '#262320'}
            emissive={muted ? '#ef4444' : '#000000'}
            emissiveIntensity={muted ? 2.8 : 0}
          />
        </mesh>
      </group>

      {/* =================================================================
          TWIN EXPOSED 3D GLASS 12AX7 VACUUM TUBES ON TOP DECK
         ================================================================= */}
      {[-0.44, 0.44].map((tx, idx) => {
        const filRef = idx === 0 ? tubeFilamentLRef : tubeFilamentRRef;
        return (
          <group
            key={idx}
            position={[tx, 0.585, -0.08]}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
              onHoverHint(
                analogFxEnabled
                  ? '12AX7 真空电子管点亮中 · 点击切回 Pure Direct 直通旁路'
                  : '12AX7 真空电子管（当前旁路熄灭）· 点击点亮并接入胆机暖声',
              );
            }}
            onPointerOut={() => {
              document.body.style.cursor = '';
              onHoverHint(null);
            }}
            onClick={(e) => {
              e.stopPropagation();
              onToggleAnalogFx();
            }}
          >
            {/* Brushed brass tube socket collar */}
            <mesh position={[0, 0.025, 0]} castShadow>
              <cylinderGeometry args={[0.17, 0.19, 0.05, 28]} />
              <meshStandardMaterial color="#cfa658" roughness={0.26} metalness={0.92} />
            </mesh>
            {/* Internal dark grey anode plate structure */}
            <mesh position={[0, 0.21, 0]}>
              <cylinderGeometry args={[0.068, 0.068, 0.26, 16]} />
              <meshStandardMaterial color="#2a292b" roughness={0.5} metalness={0.8} />
            </mesh>
            {/* Central glowing orange-amber heater cathode filament */}
            <mesh position={[0, 0.24, 0]}>
              <cylinderGeometry args={[0.024, 0.024, 0.24, 12]} />
              <meshStandardMaterial
                ref={filRef}
                color="#3a2315"
                emissive="#ff7a1f"
                emissiveIntensity={powerOn && analogFxEnabled ? 4.2 : 0}
              />
            </mesh>
            {/* Clear blown-glass vacuum tube envelope */}
            <mesh position={[0, 0.23, 0]}>
              <cylinderGeometry args={[0.125, 0.125, 0.36, 24]} />
              <meshPhysicalMaterial
                color="#f5f8fc"
                transparent
                opacity={0.24}
                roughness={0.05}
                clearcoat={1}
                ior={1.5}
                depthWrite={false}
              />
            </mesh>
            {/* Rounded glass dome tip */}
            <mesh position={[0, 0.41, 0]}>
              <sphereGeometry args={[0.125, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
              <meshPhysicalMaterial
                color="#f5f8fc"
                transparent
                opacity={0.28}
                roughness={0.05}
                clearcoat={1}
                ior={1.5}
                depthWrite={false}
              />
            </mesh>
          </group>
        );
      })}

      {/* Warm amber local point light emitted by glowing 12AX7 filaments */}
      <pointLight
        ref={tubeLightRef}
        position={[0, 0.92, -0.05]}
        color="#ff8c2e"
        intensity={powerOn && analogFxEnabled ? 1.45 : 0}
        distance={3.2}
        decay={2}
      />
    </group>
  );
}

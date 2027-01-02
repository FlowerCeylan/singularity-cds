import { useEffect, useMemo } from 'react';
import type * as THREE from 'three';
import type { RecordAlbum } from '@vinyl/shared';
import {
  createAcousticSlatWallTextures,
  createWalnutWoodTextures,
} from './proceduralTextures';

interface DeskProps3DProps {
  album: RecordAlbum | null;
  albums: RecordAlbum[];
  jacketTex: THREE.CanvasTexture | null;
  powerOn: boolean;
  onHoverHint: (hint: string | null) => void;
  onOpenCrate: () => void;
  onOpenLinerNotes: () => void;
}

const CRATE_SPINE_PALETTE = [
  '#7c2d23',
  '#28405c',
  '#8c6a32',
  '#254736',
  '#4c3457',
  '#9c542b',
  '#35312c',
  '#633928',
];

/**
 * Physical Listening-Room Architecture & Desk Props:
 * - Acoustic walnut slat rear wall (eliminates floating-in-black-void CG feel)
 * - Sculptural matte-black & brushed-brass architect desk lamp
 * - 3D American Walnut "Now Spinning" 12" cardboard jacket stand
 * - 3D Slatted Walnut Vinyl Record Crate holding upright 3D LP jackets
 */
export function DeskProps3D({
  album,
  albums,
  jacketTex,
  powerOn,
  onHoverHint,
  onOpenCrate,
  onOpenLinerNotes,
}: DeskProps3DProps) {
  const textures = useMemo(() => {
    const slatWall = createAcousticSlatWallTextures();
    const walnut = createWalnutWoodTextures();
    return { slatWall, walnut };
  }, []);

  useEffect(() => {
    return () => {
      textures.slatWall.map.dispose();
      textures.slatWall.bumpMap.dispose();
      textures.walnut.map.dispose();
      textures.walnut.bumpMap.dispose();
    };
  }, [textures]);

  const crateDiscCount = Math.max(5, Math.min(11, albums.length || 6));

  return (
    <group>
      {/* =================================================================
          1. ARCHITECTURAL ACOUSTIC WALNUT SLAT LISTENING-ROOM WALL
         ================================================================= */}
      <mesh position={[0, 2.5, -4.45]} receiveShadow>
        <planeGeometry args={[28, 10]} />
        <meshStandardMaterial
          map={textures.slatWall.map}
          bumpMap={textures.slatWall.bumpMap}
          bumpScale={0.055}
          roughness={0.78}
          metalness={0.06}
        />
      </mesh>
      {/* Walnut Desk Rear Edge Baseboard Trim */}
      <mesh position={[0, -0.26, -4.38]} receiveShadow>
        <boxGeometry args={[26, 0.24, 0.12]} />
        <meshStandardMaterial color="#1a120d" roughness={0.68} />
      </mesh>

      {/* =================================================================
          2. SCULPTURAL BRUSHED-BRASS & MATTE-BLACK ARCHITECT DESK LAMP
         ================================================================= */}
      <group position={[4.55, -0.37, -1.75]} rotation={[0, -0.68, 0]}>
        {/* Heavy cast-iron base */}
        <mesh position={[0, 0.05, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.38, 0.42, 0.1, 32]} />
          <meshStandardMaterial color="#171615" roughness={0.5} metalness={0.55} />
        </mesh>
        {/* Brushed brass riser stem */}
        <mesh position={[0, 1.15, -0.08]} rotation={[0.1, 0, 0]} castShadow>
          <cylinderGeometry args={[0.032, 0.038, 2.25, 16]} />
          <meshStandardMaterial color="#cfa658" roughness={0.26} metalness={0.92} />
        </mesh>
        {/* Upper articulated arm */}
        <mesh position={[-0.45, 2.38, 0.16]} rotation={[0.25, 0, 1.18]} castShadow>
          <cylinderGeometry args={[0.025, 0.028, 1.15, 16]} />
          <meshStandardMaterial color="#cfa658" roughness={0.26} metalness={0.92} />
        </mesh>
        {/* Conical matte-black lamp shade with warm brass inner reflector */}
        <group position={[-0.95, 2.42, 0.34]} rotation={[0.32, 0, 0.38]}>
          <mesh castShadow>
            <coneGeometry args={[0.42, 0.48, 32, 1, true]} />
            <meshStandardMaterial
              color="#191817"
              roughness={0.42}
              metalness={0.55}
              side={2}
            />
          </mesh>
          {/* Glowing warm tungsten Edison bulb */}
          <mesh position={[0, -0.1, 0]}>
            <sphereGeometry args={[0.11, 16, 16]} />
            <meshStandardMaterial
              color="#fff1cc"
              emissive="#ffca72"
              emissiveIntensity={powerOn ? 3.2 : 1.7}
            />
          </mesh>
          <pointLight
            position={[0, -0.25, 0]}
            color="#ffcf82"
            intensity={powerOn ? 3.2 : 1.65}
            distance={12}
            decay={1.8}
          />
        </group>
      </group>

      {/* =================================================================
          3. AMERICAN WALNUT "NOW SPINNING" 12" CARDBOARD JACKET STAND
         ================================================================= */}
      <group
        position={[-3.55, -0.37, -0.95]}
        rotation={[0, 0.46, 0]}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
          onHoverHint(
            album
              ? `NOW SPINNING 封套架 · 《${album.title}》（点击查看印刷曲目内页卡与翻面）`
              : 'NOW SPINNING 实木封套立架（放盘后将在此立起 12 寸纸质封套）',
          );
        }}
        onPointerOut={() => {
          document.body.style.cursor = '';
          onHoverHint(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          onOpenLinerNotes();
        }}
      >
        <mesh position={[0, 0.055, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.24, 0.11, 0.44]} />
          <meshPhysicalMaterial
            map={textures.walnut.map}
            bumpMap={textures.walnut.bumpMap}
            bumpScale={0.009}
            roughness={0.4}
            clearcoat={0.38}
          />
        </mesh>
        {/* Engraved brass front plaque */}
        <mesh position={[0, 0.055, 0.224]}>
          <boxGeometry args={[0.66, 0.044, 0.008]} />
          <meshStandardMaterial color="#cfa658" roughness={0.26} metalness={0.9} />
        </mesh>

        {/* Physical 12" Cardboard Album Jacket leaning in the slot */}
        {album && jacketTex && (
          <group position={[0, 0.9, -0.04]} rotation={[-0.17, 0, 0]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[1.58, 1.58, 0.045]} />
              <meshStandardMaterial color="#211d19" roughness={0.88} />
            </mesh>
            <mesh position={[0, 0, 0.024]}>
              <planeGeometry args={[1.55, 1.55]} />
              <meshStandardMaterial map={jacketTex} roughness={0.62} metalness={0.04} />
            </mesh>
          </group>
        )}
      </group>

      {/* =================================================================
          4. 3D SLATTED AMERICAN WALNUT VINYL RECORD CRATE (Front-Left Desk)
         ================================================================= */}
      <group
        position={[-3.48, -0.37, 1.24]}
        rotation={[0, 0.36, 0]}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
          onHoverHint(
            albums.length > 0
              ? `实木黑胶唱片箱 · 共 ${albums.length} 张藏碟（点击翻箱抽碟）`
              : '实木黑胶唱片箱（空）· 点击导入本地无损母带或登录网易云 VIP',
          );
        }}
        onPointerOut={() => {
          document.body.style.cursor = '';
          onHoverHint(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          onOpenCrate();
        }}
      >
        {/* Crate solid floor */}
        <mesh position={[0, 0.035, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.66, 0.07, 1.38]} />
          <meshStandardMaterial
            map={textures.walnut.map}
            bumpMap={textures.walnut.bumpMap}
            roughness={0.55}
          />
        </mesh>

        {/* 4 Corner wooden posts */}
        {[
          [-0.78, 0.42, -0.64],
          [0.78, 0.42, -0.64],
          [-0.78, 0.42, 0.64],
          [0.78, 0.42, 0.64],
        ].map(([x, y, z], idx) => (
          <mesh key={idx} position={[x!, y!, z!]} castShadow receiveShadow>
            <boxGeometry args={[0.09, 0.84, 0.09]} />
            <meshPhysicalMaterial
              map={textures.walnut.map}
              bumpMap={textures.walnut.bumpMap}
              roughness={0.44}
              clearcoat={0.28}
            />
          </mesh>
        ))}

        {/* Horizontal slatted walnut front & back rails */}
        {[0.18, 0.44, 0.7].map((y, idx) => (
          <group key={idx}>
            <mesh position={[0, y, 0.65]} castShadow receiveShadow>
              <boxGeometry args={[1.64, 0.16, 0.05]} />
              <meshPhysicalMaterial
                map={textures.walnut.map}
                bumpMap={textures.walnut.bumpMap}
                roughness={0.42}
                clearcoat={0.3}
              />
            </mesh>
            <mesh position={[0, y, -0.65]} castShadow receiveShadow>
              <boxGeometry args={[1.64, 0.16, 0.05]} />
              <meshPhysicalMaterial
                map={textures.walnut.map}
                bumpMap={textures.walnut.bumpMap}
                roughness={0.42}
                clearcoat={0.3}
              />
            </mesh>
            <mesh position={[-0.79, y, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.05, 0.16, 1.32]} />
              <meshPhysicalMaterial
                map={textures.walnut.map}
                bumpMap={textures.walnut.bumpMap}
                roughness={0.42}
                clearcoat={0.3}
              />
            </mesh>
            <mesh position={[0.79, y, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.05, 0.16, 1.32]} />
              <meshPhysicalMaterial
                map={textures.walnut.map}
                bumpMap={textures.walnut.bumpMap}
                roughness={0.42}
                clearcoat={0.3}
              />
            </mesh>
          </group>
        ))}

        {/* Front brass label holder plaque */}
        <mesh position={[0, 0.44, 0.682]}>
          <boxGeometry args={[0.56, 0.09, 0.012]} />
          <meshStandardMaterial color="#cfa658" roughness={0.28} metalness={0.9} />
        </mesh>

        {/* Upright Leaning 3D Cardboard Vinyl Sleeves inside the crate */}
        {Array.from({ length: crateDiscCount }).map((_, idx) => {
          const t = crateDiscCount > 1 ? idx / (crateDiscCount - 1) : 0.5;
          const z = -0.44 + t * 0.86;
          const tilt = -0.14 + t * 0.18;
          const alb = albums[idx];
          const color =
            alb?.pressing?.vinylColor && alb.pressing.vinylColor !== '#111113'
              ? alb.pressing.vinylColor
              : CRATE_SPINE_PALETTE[idx % CRATE_SPINE_PALETTE.length]!;
          return (
            <group key={idx} position={[0, 0.68, z]} rotation={[tilt, 0, 0]}>
              <mesh castShadow receiveShadow>
                <boxGeometry args={[1.44, 1.34, 0.036]} />
                <meshStandardMaterial color={color} roughness={0.76} metalness={0.05} />
              </mesh>
              {/* Crisp ivory cardboard edge trim along top opening */}
              <mesh position={[0, 0.672, 0]}>
                <boxGeometry args={[1.42, 0.012, 0.022]} />
                <meshStandardMaterial color="#ded5c3" roughness={0.85} />
              </mesh>
            </group>
          );
        })}
      </group>
    </group>
  );
}

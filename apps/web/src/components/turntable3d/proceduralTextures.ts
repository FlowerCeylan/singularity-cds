import * as THREE from 'three';
import type { GrooveBand } from '../../utils/turntableMath';

function configureTexture(
  canvas: HTMLCanvasElement,
  options: { srgb?: boolean; repeatX?: number; repeatY?: number; wrap?: boolean } = {},
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = options.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (options.wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    if (options.repeatX || options.repeatY) {
      tex.repeat.set(options.repeatX ?? 1, options.repeatY ?? 1);
    }
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates brushed anodized silver aluminum albedo + bump maps (Technics SL-1200G / Braun Atelier).
 */
export function createBrushedAluminumTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const aCtx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d')!;

  const grad = aCtx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#d7d5cf');
  grad.addColorStop(0.5, '#c2c0ba');
  grad.addColorStop(1, '#aeaca6');
  aCtx.fillStyle = grad;
  aCtx.fillRect(0, 0, w, h);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#5c5c5c';
  rCtx.fillRect(0, 0, w, h);

  // Fine horizontal machined hairlines
  for (let y = 0; y < h; y++) {
    const streak = (Math.random() - 0.5) * 18;
    const base = 198 + streak;
    aCtx.fillStyle = `rgba(${Math.round(base)}, ${Math.round(base - 2)}, ${Math.round(base - 5)}, 0.34)`;
    aCtx.fillRect(0, y, w, 1);

    const bVal = Math.max(0, Math.min(255, Math.round(128 + streak * 2.4)));
    bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
    bCtx.fillRect(0, y, w, 1);

    const rVal = Math.max(40, Math.min(180, Math.round(92 + streak * 1.6)));
    rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
    rCtx.fillRect(0, y, w, 1);
  }

  return {
    map: configureTexture(albedoCanvas, { srgb: true, wrap: true, repeatX: 2, repeatY: 2 }),
    bumpMap: configureTexture(bumpCanvas, { wrap: true, repeatX: 2, repeatY: 2 }),
    roughnessMap: configureTexture(roughCanvas, { wrap: true, repeatX: 2, repeatY: 2 }),
  };
}

/**
 * Generates rich satin American walnut veneer albedo + bump maps (Thorens / Linn Sondek aesthetic).
 */
export function createWalnutWoodTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const aCtx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;

  aCtx.fillStyle = '#4e3120';
  aCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, w, h);

  // Flowing dark/warm walnut wood grain bands
  for (let i = 0; i < 240; i++) {
    const y = (i / 240) * h;
    const wave = Math.sin(i * 0.12) * 10 + Math.cos(i * 0.04) * 14;
    const tone = Math.sin(i * 0.35) * 0.5 + 0.5;
    const r = Math.round(52 + tone * 46);
    const g = Math.round(30 + tone * 28);
    const b = Math.round(18 + tone * 16);

    aCtx.strokeStyle = `rgba(${r},${g},${b},0.65)`;
    aCtx.lineWidth = 1.5 + Math.random() * 2.5;
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.bezierCurveTo(w * 0.33, y + wave, w * 0.66, y - wave * 0.8, w, y + (Math.random() - 0.5) * 4);
    aCtx.stroke();

    const bv = Math.round(108 + tone * 40);
    bCtx.strokeStyle = `rgba(${bv},${bv},${bv},0.45)`;
    bCtx.lineWidth = 1.4;
    bCtx.beginPath();
    bCtx.moveTo(0, y);
    bCtx.bezierCurveTo(w * 0.33, y + wave, w * 0.66, y - wave * 0.8, w, y);
    bCtx.stroke();
  }

  return {
    map: configureTexture(albedoCanvas, { srgb: true, wrap: true, repeatX: 1.5, repeatY: 1.5 }),
    bumpMap: configureTexture(bumpCanvas, { wrap: true, repeatX: 1.5, repeatY: 1.5 }),
  };
}

/**
 * Generates authentic 4-row machined Technics SL-1200G platter rim strobe dots texture.
 */
export function createPlatterStrobeRimTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 1024;
  const h = 128;

  const albedo = document.createElement('canvas');
  albedo.width = w;
  albedo.height = h;
  const ctx = albedo.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = w;
  bump.height = h;
  const bCtx = bump.getContext('2d')!;

  // Dark anodized recessed rim band with machined top/bottom silver edges
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#c8c6c0');
  bg.addColorStop(0.14, '#242321');
  bg.addColorStop(0.86, '#1a1918');
  bg.addColorStop(1, '#9e9c96');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  bCtx.fillStyle = '#404040';
  bCtx.fillRect(0, 0, w, h);

  // 4 authentic Technics strobe rows (+6%, +3.3%, 0% big dots, -3.3%)
  const rows = [
    { y: 28, r: 3.1, count: 108 },
    { y: 48, r: 3.6, count: 100 },
    { y: 74, r: 6.4, count: 90 }, // Primary 0.0% quartz-lock large dots
    { y: 100, r: 3.4, count: 84 },
  ];

  for (const row of rows) {
    for (let i = 0; i < row.count; i++) {
      const x = ((i + 0.5) / row.count) * w;
      const dotGrad = ctx.createRadialGradient(x - 1, row.y - 1, 0.5, x, row.y, row.r);
      dotGrad.addColorStop(0, '#faf8f2');
      dotGrad.addColorStop(0.75, '#d4d1c9');
      dotGrad.addColorStop(1, '#6c6a65');
      ctx.fillStyle = dotGrad;
      ctx.beginPath();
      ctx.arc(x, row.y, row.r, 0, Math.PI * 2);
      ctx.fill();

      bCtx.fillStyle = '#ffffff';
      bCtx.beginPath();
      bCtx.arc(x, row.y, row.r, 0, Math.PI * 2);
      bCtx.fill();
    }
  }

  return {
    map: configureTexture(albedo, { srgb: true, wrap: true }),
    bumpMap: configureTexture(bump, { wrap: true }),
  };
}

/**
 * Generates high-resolution procedural vinyl micro-groove bump, roughness, and albedo-modulation maps
 * with exact track-proportional radial lead-gap rings!
 */
export function createVinylGrooveTextures(
  bands: GrooveBand[],
  waxHex: string,
): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 1024;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size * 0.495;

  // Map physical radii (1.50 outer vinyl, 1.44 outer groove, 0.62 inner runout, 0.50 label) to pixels
  const pxOuterGroove = maxR * (1.44 / 1.5);
  const pxInnerGroove = maxR * (0.62 / 1.5);
  const pxLabelEdge = maxR * (0.505 / 1.5);

  const albedo = document.createElement('canvas');
  albedo.width = size;
  albedo.height = size;
  const aCtx = albedo.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bCtx = bump.getContext('2d')!;

  const rough = document.createElement('canvas');
  rough.width = size;
  rough.height = size;
  const rCtx = rough.getContext('2d')!;

  // Base wax fill
  aCtx.fillStyle = waxHex || '#111113';
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Glossy outer rim & inner run-out dead wax (low roughness = bright reflections)
  rCtx.fillStyle = '#242424';
  rCtx.fillRect(0, 0, size, size);

  // Draw dense concentric micro-grooves across playable wax zone
  for (let r = pxOuterGroove; r >= pxInnerGroove; r -= 1.35) {
    const wave = Math.sin(r * 2.7) * 0.5 + 0.5;
    const micro = 0.5 + 0.5 * Math.sin(r * 0.37);

    // Subtle groove tone variation (louder/quieter musical modulation look on real vinyl!)
    const alpha = 0.045 + micro * 0.055;
    aCtx.strokeStyle = wave > 0.5 ? `rgba(255,255,255,${alpha.toFixed(3)})` : `rgba(0,0,0,${(alpha * 1.4).toFixed(3)})`;
    aCtx.lineWidth = 0.9;
    aCtx.beginPath();
    aCtx.arc(cx, cy, r, 0, Math.PI * 2);
    aCtx.stroke();

    // Micro-groove normal/bump ridge
    const bLevel = Math.round(92 + wave * 84);
    bCtx.strokeStyle = `rgb(${bLevel},${bLevel},${bLevel})`;
    bCtx.lineWidth = 0.85;
    bCtx.beginPath();
    bCtx.arc(cx, cy, r, 0, Math.PI * 2);
    bCtx.stroke();

    // Grooved area is slightly more satin-diffuse than smooth lead-gaps
    const rLevel = Math.round(58 + micro * 38);
    rCtx.strokeStyle = `rgb(${rLevel},${rLevel},${rLevel})`;
    rCtx.lineWidth = 1.1;
    rCtx.beginPath();
    rCtx.arc(cx, cy, r, 0, Math.PI * 2);
    rCtx.stroke();
  }

  // Distinct smooth glossy lead-gap dividers between tracks so you can spot Track 1, 2, 3 visually
  const grooveSpan = pxOuterGroove - pxInnerGroove;
  for (const band of bands) {
    const rGap = pxOuterGroove - band.endFrac * grooveSpan;
    // Smooth dark glossy lead-gap ring (low roughness, flat bump)
    aCtx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    aCtx.lineWidth = 2.6;
    aCtx.beginPath();
    aCtx.arc(cx, cy, rGap, 0, Math.PI * 2);
    aCtx.stroke();

    bCtx.strokeStyle = '#808080';
    bCtx.lineWidth = 3.2;
    bCtx.beginPath();
    bCtx.arc(cx, cy, rGap, 0, Math.PI * 2);
    bCtx.stroke();

    rCtx.strokeStyle = '#181818';
    rCtx.lineWidth = 3.2;
    rCtx.beginPath();
    rCtx.arc(cx, cy, rGap, 0, Math.PI * 2);
    rCtx.stroke();
  }

  // Smooth inner dead-wax run-out spiral groove
  aCtx.strokeStyle = 'rgba(255,255,255,0.08)';
  aCtx.lineWidth = 1.2;
  aCtx.beginPath();
  for (let i = 0; i <= 180; i++) {
    const t = i / 180;
    const angle = t * Math.PI * 4.5;
    const r = pxInnerGroove - t * (pxInnerGroove - pxLabelEdge - 10);
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) aCtx.moveTo(x, y);
    else aCtx.lineTo(x, y);
  }
  aCtx.stroke();

  // Hand-etched deadwax matrix run-out stamp (subtly catches oblique studio light)
  const matrixText = 'SGL-180G · STERLING · MASTERDISK';
  const matrixRadius = (pxInnerGroove + pxLabelEdge) * 0.5;
  aCtx.save();
  bCtx.save();
  aCtx.font = 'italic 600 11px "SF Mono", Menlo, monospace';
  bCtx.font = 'italic 600 11px "SF Mono", Menlo, monospace';
  aCtx.fillStyle = 'rgba(255, 252, 240, 0.14)';
  bCtx.fillStyle = '#c8c8c8';
  aCtx.textAlign = 'center';
  bCtx.textAlign = 'center';
  for (let i = 0; i < matrixText.length; i++) {
    const ch = matrixText[i]!;
    const angle = -0.75 + i * 0.048;
    aCtx.save();
    aCtx.translate(cx + Math.cos(angle) * matrixRadius, cy + Math.sin(angle) * matrixRadius);
    aCtx.rotate(angle + Math.PI / 2);
    aCtx.fillText(ch, 0, 0);
    aCtx.restore();

    bCtx.save();
    bCtx.translate(cx + Math.cos(angle) * matrixRadius, cy + Math.sin(angle) * matrixRadius);
    bCtx.rotate(angle + Math.PI / 2);
    bCtx.fillText(ch, 0, 0);
    bCtx.restore();
  }
  aCtx.restore();
  bCtx.restore();

  // Outer beveled vinyl lip highlight
  aCtx.strokeStyle = 'rgba(255,255,255,0.16)';
  aCtx.lineWidth = 3;
  aCtx.beginPath();
  aCtx.arc(cx, cy, maxR - 2, 0, Math.PI * 2);
  aCtx.stroke();

  return {
    map: configureTexture(albedo, { srgb: true }),
    bumpMap: configureTexture(bump),
    roughnessMap: configureTexture(rough),
  };
}

/**
 * Generates a physically-based radial tangent map for Three.js MeshPhysicalMaterial.anisotropyMap
 * so overhead studio light produces the authentic dual-wedge bow-tie reflection on spinning vinyl.
 */
export function createRadialAnisotropyMap(): THREE.CanvasTexture {
  const size = 512;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size * 0.495;
  const minR = maxR * (0.52 / 1.5);

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      const idx = (y * size + x) * 4;

      if (r >= minR && r <= maxR) {
        // Concentric groove tangent vector (-sin(theta), cos(theta))
        const tx = -dy / r;
        const ty = dx / r;
        data[idx] = Math.round((tx * 0.5 + 0.5) * 255);
        data[idx + 1] = Math.round((ty * 0.5 + 0.5) * 255);
        data[idx + 2] = 255;
        data[idx + 3] = 255;
      } else {
        data[idx] = 128;
        data[idx + 1] = 128;
        data[idx + 2] = 0;
        data[idx + 3] = 255;
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return configureTexture(canvas);
}

/**
 * Generates matte rubber anti-static platter mat texture with concentric rings.
 */
export function createRubberMatTexture(): THREE.CanvasTexture {
  const size = 512;
  const cx = size / 2;
  const cy = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#181716';
  ctx.fillRect(0, 0, size, size);

  for (const r of [246, 224, 180, 134, 88]) {
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 2.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  return configureTexture(canvas, { srgb: true });
}

/**
 * Generates an authentic circular matte paper center label texture combining cover artwork
 * and vintage record label typography (SIDE A/B, 33⅓ RPM, catalog stamp, subtle paper grain).
 */
export function createCenterLabelTexture(params: {
  title: string;
  artist: string;
  side: 'A' | 'B';
  rpm: number;
  catalogNumber?: string;
  recordLabel?: string;
  coverImage?: HTMLImageElement | null;
}): THREE.CanvasTexture {
  const size = 512;
  const cx = size / 2;
  const cy = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  ctx.clip();

  if (params.coverImage) {
    ctx.drawImage(params.coverImage, 0, 0, size, size);
    // Subtle matte vintage paper vignette over cover art
    const vig = ctx.createRadialGradient(cx, cy, 40, cx, cy, size / 2);
    vig.addColorStop(0, 'rgba(18, 16, 14, 0.22)');
    vig.addColorStop(0.65, 'rgba(18, 16, 14, 0.16)');
    vig.addColorStop(1, 'rgba(14, 12, 10, 0.72)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, size, size);
  } else {
    // Classic warm Blue Note / Verve inspired pressing label when no artwork exists
    const bg = ctx.createRadialGradient(cx, cy, 20, cx, cy, size / 2);
    bg.addColorStop(0, '#d99a3e');
    bg.addColorStop(0.7, '#9e621c');
    bg.addColorStop(1, '#5c340b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);
  }

  // Subtle matte paper fiber grain speckles
  for (let i = 0; i < 650; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,248,236,0.035)' : 'rgba(16,12,8,0.045)';
    ctx.fillRect(px, py, 2, 1.5);
  }

  // Outer gold/cream label border rings
  ctx.strokeStyle = 'rgba(248, 242, 228, 0.72)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.455, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(248, 242, 228, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.43, 0, Math.PI * 2);
  ctx.stroke();

  // Embossed pressing ring around spindle (authentic vinyl stamper ring with highlight & shadow)
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.46)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.175, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 250, 238, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.184, 0, Math.PI * 2);
  ctx.stroke();

  // Typography bands
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fbf7ee';
  ctx.shadowColor = 'rgba(0,0,0,0.85)';
  ctx.shadowBlur = 8;

  ctx.font = '700 18px "SF Mono", Menlo, monospace';
  ctx.fillText(`SIDE ${params.side}  ·  ${params.rpm === 45 ? '45 RPM' : '33⅓ RPM'}`, cx, 92);

  ctx.font = '700 22px -apple-system, BlinkMacSystemFont, sans-serif';
  const safeTitle = params.title.length > 22 ? `${params.title.slice(0, 21)}…` : params.title;
  ctx.fillText(safeTitle, cx, 134);

  ctx.font = '500 16px -apple-system, BlinkMacSystemFont, sans-serif';
  const safeArtist = params.artist.length > 26 ? `${params.artist.slice(0, 25)}…` : params.artist;
  ctx.fillText(safeArtist, cx, 396);

  ctx.font = '600 13px "SF Mono", Menlo, monospace';
  ctx.fillStyle = 'rgba(245, 236, 215, 0.86)';
  ctx.fillText(params.catalogNumber || params.recordLabel || 'STEREO · HIGH FIDELITY', cx, 434);

  // Spindle hole cutout
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#0e0d0c';
  ctx.beginPath();
  ctx.arc(cx, cy, 18, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
  return configureTexture(canvas, { srgb: true });
}

/**
 * Generates an engraved aluminum pitch fader scale plate (+8 ... 0 ... -8).
 */
export function createPitchScaleTexture(): THREE.CanvasTexture {
  const w = 160;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#232220';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(235, 232, 224, 0.65)';
  ctx.fillStyle = 'rgba(235, 232, 224, 0.82)';
  ctx.font = '600 18px "SF Mono", Menlo, monospace';
  ctx.textAlign = 'right';

  const marks = [-8, -6, -4, -2, 0, 2, 4, 6, 8];
  for (const val of marks) {
    const t = (val + 8) / 16;
    const y = 46 + t * (h - 92);
    const isZero = val === 0;
    ctx.strokeStyle = isZero ? '#5eb37a' : 'rgba(235, 232, 224, 0.58)';
    ctx.lineWidth = isZero ? 3.5 : 2;
    ctx.beginPath();
    ctx.moveTo(28, y);
    ctx.lineTo(isZero ? 62 : 52, y);
    ctx.moveTo(w - (isZero ? 62 : 52), y);
    ctx.lineTo(w - 28, y);
    ctx.stroke();

    ctx.fillStyle = isZero ? '#5eb37a' : 'rgba(235, 232, 224, 0.78)';
    ctx.fillText(val > 0 ? `+${val}` : `${val}`, 24, y + 6);
  }

  ctx.textAlign = 'center';
  ctx.font = '700 14px "SF Mono", Menlo, monospace';
  ctx.fillStyle = 'rgba(235, 232, 224, 0.65)';
  ctx.fillText('PITCH %', w / 2, 24);
  ctx.fillText('QUARTZ', w / 2, h - 14);

  return configureTexture(canvas, { srgb: true });
}

/**
 * Generates deep oiled walnut listening-desk tabletop albedo + bump textures
 * with long plank seams and fine wood pore texture.
 */
export function createListeningDeskWoodTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 1024;
  const h = 1024;

  const albedo = document.createElement('canvas');
  albedo.width = w;
  albedo.height = h;
  const aCtx = albedo.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = w;
  bump.height = h;
  const bCtx = bump.getContext('2d')!;

  aCtx.fillStyle = '#231812';
  aCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#7e7e7e';
  bCtx.fillRect(0, 0, w, h);

  // Horizontal oiled walnut plank grain
  for (let i = 0; i < 420; i++) {
    const y = (i / 420) * h;
    const wave = Math.sin(i * 0.09) * 14 + Math.cos(i * 0.03) * 18;
    const tone = Math.sin(i * 0.28) * 0.5 + 0.5;
    const r = Math.round(28 + tone * 28);
    const g = Math.round(18 + tone * 17);
    const b = Math.round(12 + tone * 10);

    aCtx.strokeStyle = `rgba(${r},${g},${b},0.65)`;
    aCtx.lineWidth = 1.6 + (i % 3) * 0.9;
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.bezierCurveTo(w * 0.35, y + wave, w * 0.7, y - wave * 0.65, w, y);
    aCtx.stroke();

    const bv = Math.round(108 + tone * 34);
    bCtx.strokeStyle = `rgba(${bv},${bv},${bv},0.4)`;
    bCtx.lineWidth = 1.5;
    bCtx.beginPath();
    bCtx.moveTo(0, y);
    bCtx.bezierCurveTo(w * 0.35, y + wave, w * 0.7, y - wave * 0.65, w, y);
    bCtx.stroke();
  }

  // Subtle butcher-block / walnut plank join lines
  for (const seamY of [256, 512, 768]) {
    aCtx.fillStyle = 'rgba(8, 5, 3, 0.55)';
    aCtx.fillRect(0, seamY, w, 2);
    bCtx.fillStyle = '#383838';
    bCtx.fillRect(0, seamY, w, 2);
  }

  return {
    map: configureTexture(albedo, { srgb: true, wrap: true, repeatX: 2.5, repeatY: 2.5 }),
    bumpMap: configureTexture(bump, { wrap: true, repeatX: 2.5, repeatY: 2.5 }),
  };
}

/**
 * Generates a realistic 12" cardboard record jacket front texture for the 3D "Now Spinning" stand.
 */
export function createAlbumJacketTexture(params: {
  title: string;
  artist: string;
  coverImage?: HTMLImageElement | null;
}): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  if (params.coverImage) {
    ctx.drawImage(params.coverImage, 0, 0, size, size);
  } else {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#30271e');
    grad.addColorStop(0.6, '#1f1914');
    grad.addColorStop(1, '#14110e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(226, 174, 96, 0.45)';
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 28, size - 56, size - 56);

    ctx.fillStyle = '#f2e8d5';
    ctx.font = '700 32px Georgia, "Times New Roman", serif';
    ctx.fillText(params.title.slice(0, 18), 48, 220);
    ctx.fillStyle = '#bfa98a';
    ctx.font = '500 20px "SF Mono", Menlo, monospace';
    ctx.fillText(params.artist.slice(0, 24), 48, 265);
  }

  // Left cardboard spine crease + subtle ringwear vignette for authentic physical jacket feel
  const spineGrad = ctx.createLinearGradient(0, 0, 30, 0);
  spineGrad.addColorStop(0, 'rgba(0,0,0,0.42)');
  spineGrad.addColorStop(0.35, 'rgba(255,255,255,0.12)');
  spineGrad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  spineGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = spineGrad;
  ctx.fillRect(0, 0, 30, size);

  // Subtle circular disc impression sheen (classic LP jacket ringwear)
  ctx.strokeStyle = 'rgba(255, 250, 238, 0.065)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.5, size * 0.44, 0, Math.PI * 2);
  ctx.stroke();

  // Edge cardboard trim
  ctx.strokeStyle = 'rgba(255, 246, 230, 0.14)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  return configureTexture(canvas, { srgb: true });
}

/**
 * Extracts a warm, tastefully desaturated ambient tint hex from an album cover image
 * for the listening-desk ambient light spill (zero external dependencies).
 */
export function extractDominantColorFromImage(img: HTMLImageElement | null): string {
  if (!img) return '#d99643';
  try {
    const sample = document.createElement('canvas');
    sample.width = 16;
    sample.height = 16;
    const ctx = sample.getContext('2d');
    if (!ctx) return '#d99643';
    ctx.drawImage(img, 0, 0, 16, 16);
    const { data } = ctx.getImageData(0, 0, 16, 16);
    let r = 0;
    let g = 0;
    let b = 0;
    let weight = 0;
    for (let i = 0; i < data.length; i += 4) {
      const cr = data[i] ?? 0;
      const cg = data[i + 1] ?? 0;
      const cb = data[i + 2] ?? 0;
      const max = Math.max(cr, cg, cb);
      const min = Math.min(cr, cg, cb);
      const sat = max > 0 ? (max - min) / max : 0;
      const w = 0.25 + sat * 1.5;
      r += cr * w;
      g += cg * w;
      b += cb * w;
      weight += w;
    }
    if (weight <= 0) return '#d99643';
    // Blend 35% toward warm tungsten so desk lighting always remains refined & hi-fi
    const fr = Math.round((r / weight) * 0.65 + 225 * 0.35);
    const fg = Math.round((g / weight) * 0.65 + 165 * 0.35);
    const fb = Math.round((b / weight) * 0.65 + 95 * 0.35);
    return `#${fr.toString(16).padStart(2, '0')}${fg.toString(16).padStart(2, '0')}${fb.toString(16).padStart(2, '0')}`;
  } catch {
    return '#d99643';
  }
}

/**
 * Generates diamond/vertical machined knurling bump map for rotary potentiometer knobs,
 * tonearm counterweight, and VTA collar so rim light catches authentic milled ridges.
 */
export function createKnurledMetalBumpTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#505050';
  ctx.fillRect(0, 0, w, h);

  const ridges = 64;
  const step = w / ridges;
  for (let i = 0; i < ridges; i++) {
    const x = i * step;
    const grad = ctx.createLinearGradient(x, 0, x + step, 0);
    grad.addColorStop(0, '#2a2a2a');
    grad.addColorStop(0.5, '#f2f2f2');
    grad.addColorStop(1, '#2a2a2a');
    ctx.fillStyle = grad;
    ctx.fillRect(x, 12, step, h - 24);
  }

  return configureTexture(canvas, { wrap: true, repeatX: 1, repeatY: 1 });
}

/**
 * Generates warm architectural acoustic walnut slat wall textures for the listening-room backdrop.
 */
export function createAcousticSlatWallTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;

  const albedo = document.createElement('canvas');
  albedo.width = w;
  albedo.height = h;
  const aCtx = albedo.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = w;
  bump.height = h;
  const bCtx = bump.getContext('2d')!;

  // Dark acoustic felt backing
  aCtx.fillStyle = '#0d0b0a';
  aCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#181818';
  bCtx.fillRect(0, 0, w, h);

  const slatCount = 12;
  const pitch = w / slatCount;
  const slatW = pitch * 0.62;

  for (let i = 0; i < slatCount; i++) {
    const x = i * pitch + (pitch - slatW) * 0.5;
    const grad = aCtx.createLinearGradient(x, 0, x + slatW, 0);
    grad.addColorStop(0, '#1e140e');
    grad.addColorStop(0.35, '#332217');
    grad.addColorStop(0.75, '#291b12');
    grad.addColorStop(1, '#18100b');
    aCtx.fillStyle = grad;
    aCtx.fillRect(x, 0, slatW, h);

    // Subtle vertical wood grain
    for (let g = 0; g < 10; g++) {
      const gx = x + 3 + (g / 10) * (slatW - 6);
      aCtx.fillStyle = g % 2 === 0 ? 'rgba(0,0,0,0.22)' : 'rgba(255,216,170,0.04)';
      aCtx.fillRect(gx, 0, 1.5, h);
    }

    bCtx.fillStyle = '#d8d8d8';
    bCtx.fillRect(x, 0, slatW, h);
  }

  return {
    map: configureTexture(albedo, { srgb: true, wrap: true, repeatX: 5, repeatY: 2 }),
    bumpMap: configureTexture(bump, { wrap: true, repeatX: 5, repeatY: 2 }),
  };
}

/**
 * Generates an authentic cream-paper IEC 60268-17 analog VU meter dial texture
 * for the 3D Tube Phono Preamp meter bays.
 */
export function createVuDialTexture(channel: 'L' | 'R'): THREE.CanvasTexture {
  const w = 512;
  const h = 288;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Warm archival cream dial face with subtle incandescent side-lamp vignette
  const bg = ctx.createRadialGradient(w * 0.5, h * 1.05, 30, w * 0.5, h * 0.65, w * 0.65);
  bg.addColorStop(0, '#faebc4');
  bg.addColorStop(0.6, '#ebd299');
  bg.addColorStop(1, '#ba9450');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Inner brass shadow vignette
  const edge = ctx.createLinearGradient(0, 0, 0, h);
  edge.addColorStop(0, 'rgba(38, 24, 10, 0.34)');
  edge.addColorStop(0.16, 'rgba(38, 24, 10, 0)');
  edge.addColorStop(0.86, 'rgba(38, 24, 10, 0)');
  edge.addColorStop(1, 'rgba(38, 24, 10, 0.42)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * 1.06;
  const arcR = 205;

  // Main black scale arc (-42deg to +16deg -> -20 to 0 VU)
  ctx.strokeStyle = '#241b13';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, arcR, (-132 * Math.PI) / 180, (-74 * Math.PI) / 180);
  ctx.stroke();

  // Red overload zone (0 to +3 VU)
  ctx.strokeStyle = '#b9261d';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(cx, cy, arcR, (-74 * Math.PI) / 180, (-48 * Math.PI) / 180);
  ctx.stroke();

  // Minor radial ticks
  for (let deg = -42; deg <= 42; deg += 6) {
    const rad = ((deg - 90) * Math.PI) / 180;
    const isRed = deg >= 16;
    ctx.strokeStyle = isRed ? '#b9261d' : '#241b13';
    ctx.lineWidth = deg % 12 === 0 ? 3.5 : 1.8;
    const r0 = arcR - 14;
    const r1 = deg % 12 === 0 ? arcR + 14 : arcR + 6;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * r0, cy + Math.sin(rad) * r0);
    ctx.lineTo(cx + Math.cos(rad) * r1, cy + Math.sin(rad) * r1);
    ctx.stroke();
  }

  // Scale labels
  const labels = [
    { text: '-20', deg: -41, red: false },
    { text: '-10', deg: -26, red: false },
    { text: '-5', deg: -10, red: false },
    { text: '-2', deg: 5, red: false },
    { text: '0', deg: 17, red: true },
    { text: '+3', deg: 39, red: true },
  ];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const item of labels) {
    const rad = ((item.deg - 90) * Math.PI) / 180;
    const r = arcR + 30;
    ctx.fillStyle = item.red ? '#b9261d' : '#241b13';
    ctx.font = item.red ? '700 22px "SF Mono", Menlo, monospace' : '600 20px "SF Mono", Menlo, monospace';
    ctx.fillText(item.text, cx + Math.cos(rad) * r, cy + Math.sin(rad) * r);
  }

  ctx.fillStyle = '#241b13';
  ctx.font = '700 32px Georgia, "Times New Roman", serif';
  ctx.fillText('VU', cx, h * 0.62);

  ctx.fillStyle = 'rgba(36, 27, 19, 0.7)';
  ctx.font = '600 15px "SF Mono", Menlo, monospace';
  ctx.fillText(`CH ${channel} · IEC 60268-17`, cx, h * 0.76);

  return configureTexture(canvas, { srgb: true });
}

/**
 * Generates brushed dark-anodized aluminum preamp faceplate texture with laser-etched markings.
 */
export function createPreampFaceplateTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 440;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#2a2826');
  grad.addColorStop(0.45, '#1d1c1a');
  grad.addColorStop(1, '#141312');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Horizontal micro-brushed hairline texture
  for (let y = 0; y < h; y += 2) {
    const alpha = 0.015 + Math.random() * 0.025;
    ctx.fillStyle = y % 4 === 0 ? `rgba(255,248,236,${alpha})` : `rgba(0,0,0,${alpha * 1.4})`;
    ctx.fillRect(0, y, w, 1);
  }

  // Hairline engraved border & model badge
  ctx.strokeStyle = 'rgba(218, 180, 114, 0.34)';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  ctx.fillStyle = '#d4b06b';
  ctx.font = '700 20px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.fillText('SINGULARITY  PHONO-01', w * 0.5, 48);

  ctx.fillStyle = 'rgba(232, 224, 210, 0.68)';
  ctx.font = '600 13px "SF Mono", Menlo, monospace';
  ctx.fillText('CLASS-A  TUBE  PHONO  STAGE  ·  PURE  DIRECT', w * 0.5, 70);

  // Bottom engraved knob legends (aligned to the 3 rotary knobs)
  const knobLabels = [
    { x: w * 0.22, label: 'OUTPUT' },
    { x: w * 0.5, label: 'WARMTH' },
    { x: w * 0.78, label: 'DUST' },
  ];
  ctx.fillStyle = 'rgba(236, 228, 214, 0.8)';
  ctx.font = '700 16px "SF Mono", Menlo, monospace';
  for (const k of knobLabels) {
    ctx.fillText(k.label, k.x, h - 32);
  }

  return configureTexture(canvas, { srgb: true });
}

import * as THREE from 'three';
import { SCENARIOS, SCENARIO_ORDER } from '../data/scenarios';
import type { HardwareId, HardwareSpec, Lang, ScenarioId, TvMode } from '../types/domain';
import { PALETTE } from './palette';

export interface UvRect {
  readonly uMin: number;
  readonly uMax: number;
  readonly vMin: number;
  readonly vMax: number;
}

export interface MiMiPanelDrawParams {
  scenario: ScenarioId;
  dimmerLevel: number;
  lang: Lang;
  rippleUv?: readonly [number, number] | null;
}

export interface SceneTexturePack {
  parquetMap: THREE.CanvasTexture;
  parquetRoughness: THREE.CanvasTexture;
  parquetBump: THREE.CanvasTexture;
  marbleMap: THREE.CanvasTexture;
  marbleRoughness: THREE.CanvasTexture;
  marbleBump: THREE.CanvasTexture;
  microcementMap: THREE.CanvasTexture;
  microcementRoughness: THREE.CanvasTexture;
  microcementBump: THREE.CanvasTexture;
  aluminumMap: THREE.CanvasTexture;
  aluminumRoughness: THREE.CanvasTexture;
  dinAtlasMap: THREE.CanvasTexture;
  pcbMap: THREE.CanvasTexture;
  dispose: () => void;
}

export type DinFaceSpec = Pick<HardwareSpec, 'id' | 'model'> & {
  channels?: string;
  dinUnits?: number;
};

/**
 * Pixel-exact UV hit zones for the 3D clickable MiMiPanel screen.
 * CanvasTexture uses flipY=true so:
 *   x = u * W
 *   y = (1 - v) * H
 */
export const MIMIPANEL_HIT_ZONES: {
  readonly scenarios: Record<ScenarioId, UvRect>;
  readonly dimmerBar: UvRect;
} = {
  scenarios: {
    morning: { uMin: 0.05, uMax: 0.218, vMin: 0.3, vMax: 0.54 },
    evening: { uMin: 0.233, uMax: 0.401, vMin: 0.3, vMax: 0.54 },
    cinema: { uMin: 0.416, uMax: 0.584, vMin: 0.3, vMax: 0.54 },
    night: { uMin: 0.599, uMax: 0.767, vMin: 0.3, vMax: 0.54 },
    leak: { uMin: 0.782, uMax: 0.95, vMin: 0.3, vMax: 0.54 },
  },
  dimmerBar: { uMin: 0.05, uMax: 0.95, vMin: 0.08, vMax: 0.23 },
} as const;

// ---------------------------------------------------------------------------
// Internal deterministic math & canvas helpers
// ---------------------------------------------------------------------------

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let total = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    total += valueNoise2D(x * freq, y * freq, seed + i * 31) * amp;
    norm += amp;
    freq *= 2.02;
    amp *= 0.5;
  }
  return total / norm;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  options: {
    srgb: boolean;
    repeat?: boolean;
    anisotropy?: number;
  },
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = options.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = options.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = options.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = options.anisotropy ?? 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

// ---------------------------------------------------------------------------
// 1. Procedural Chevron Oak Parquet (map + roughness + bump)
// ---------------------------------------------------------------------------

function buildChevronParquet(
  width: number,
  height: number,
  anisotropy: number,
): {
  parquetMap: THREE.CanvasTexture;
  parquetRoughness: THREE.CanvasTexture;
  parquetBump: THREE.CanvasTexture;
} {
  const colorCanvas = createCanvas(width, height);
  const roughCanvas = createCanvas(width, height);
  const bumpCanvas = createCanvas(width, height);

  const colorCtx = colorCanvas.getContext('2d')!;
  const roughCtx = roughCanvas.getContext('2d')!;
  const bumpCtx = bumpCanvas.getContext('2d')!;

  const colorImg = colorCtx.createImageData(width, height);
  const roughImg = roughCtx.createImageData(width, height);
  const bumpImg = bumpCtx.createImageData(width, height);

  const cols = 8; // 8 chevron columns across X
  const rowsPerCol = 6; // 6 planks vertically per column
  const colW = width / cols;
  const rowH = height / rowsPerCol;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const col = Math.floor(x / colW);
      const localX = (x - col * colW) / colW; // 0..1 across chevron column
      const isOddCol = (col & 1) === 1;

      // 45-degree chevron shear
      const shear = isOddCol ? 1 - localX : localX;
      const chevronY = y + shear * colW * 0.72;
      const row = Math.floor(chevronY / rowH);
      const localY = (chevronY - row * rowH) / rowH; // 0..1 across plank width

      // Deterministic per-plank variation
      const plankSeed = hash2D(col, row, 17);
      const toneShift = (plankSeed - 0.5) * 0.24;

      // Longitudinal wood fiber coordinates aligned along the 45-deg plank axis
      const fiberAlong = (localX + shear * 0.5) * 3.8 + plankSeed * 19.0;
      const fiberAcross = localY * 22.0 + plankSeed * 11.0;
      const ringWave = Math.sin(
        fiberAcross + fbm2D(fiberAlong * 0.85, fiberAcross * 0.16, 41, 3) * 5.2,
      );
      const fineGrain = (valueNoise2D(fiberAlong * 9.0, fiberAcross * 2.2, 83) - 0.5) * 0.16;
      const woodPattern = ringWave * 0.10 + fineGrain;

      // Bevel groove at column spine and between adjacent planks
      const edgeX = Math.min(localX, 1 - localX);
      const edgeY = Math.min(localY, 1 - localY);
      const grooveX = edgeX < 0.028 ? edgeX / 0.028 : 1.0;
      const grooveY = edgeY < 0.055 ? edgeY / 0.055 : 1.0;
      const bevel = Math.min(grooveX, grooveY);
      const bevelDarken = 0.36 + 0.64 * bevel;

      // Warm smoked walnut/oak palette (#4A3728 .. #624A36)
      const baseR = 86;
      const baseG = 63;
      const baseB = 45;
      const mod = (1.0 + toneShift + woodPattern) * bevelDarken;

      const idx = (y * width + x) * 4;
      colorImg.data[idx] = Math.min(255, Math.max(0, Math.round(baseR * mod)));
      colorImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(baseG * mod)));
      colorImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(baseB * mod)));
      colorImg.data[idx + 3] = 255;

      // Roughness 0.38..0.58 (bevels slightly rougher)
      const roughVal = Math.min(
        255,
        Math.max(
          0,
          Math.round((0.44 + (0.5 - plankSeed) * 0.10 - woodPattern * 0.18 + (1 - bevel) * 0.32) * 255),
        ),
      );
      roughImg.data[idx] = roughVal;
      roughImg.data[idx + 1] = roughVal;
      roughImg.data[idx + 2] = roughVal;
      roughImg.data[idx + 3] = 255;

      // Bump: recessed plank chamfers + gentle wood pore relief
      const bumpVal = Math.min(
        255,
        Math.max(0, Math.round((bevel * 0.78 + 0.12 + woodPattern * 0.25) * 255)),
      );
      bumpImg.data[idx] = bumpVal;
      bumpImg.data[idx + 1] = bumpVal;
      bumpImg.data[idx + 2] = bumpVal;
      bumpImg.data[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  return {
    parquetMap: finalizeTexture(colorCanvas, { srgb: true, repeat: true, anisotropy }),
    parquetRoughness: finalizeTexture(roughCanvas, { srgb: false, repeat: true, anisotropy }),
    parquetBump: finalizeTexture(bumpCanvas, { srgb: false, repeat: true, anisotropy }),
  };
}

// ---------------------------------------------------------------------------
// 2. Dark Architectural Marble / Travertine (map + roughness + bump)
// ---------------------------------------------------------------------------

function buildDarkMarble(
  size: number,
  anisotropy: number,
): {
  marbleMap: THREE.CanvasTexture;
  marbleRoughness: THREE.CanvasTexture;
  marbleBump: THREE.CanvasTexture;
} {
  const colorCanvas = createCanvas(size, size);
  const roughCanvas = createCanvas(size, size);
  const bumpCanvas = createCanvas(size, size);

  const colorCtx = colorCanvas.getContext('2d')!;
  const roughCtx = roughCanvas.getContext('2d')!;
  const bumpCtx = bumpCanvas.getContext('2d')!;

  const colorImg = colorCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);
  const bumpImg = bumpCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;

      // Domain-warped diagonal mineral veins
      const warpA = fbm2D(nx * 4.2, ny * 4.2, 101, 4);
      const warpB = fbm2D(nx * 8.4 + warpA * 1.4, ny * 8.4 - warpA * 1.1, 211, 3);

      const diag = (nx * 1.65 + ny * 1.15) * Math.PI * 2.0 + warpA * 6.2 + warpB * 2.1;
      const primaryVein = Math.pow(Math.max(0, 1.0 - Math.abs(Math.sin(diag))), 9.0);
      const hairVein = Math.pow(
        Math.max(0, 1.0 - Math.abs(Math.sin(diag * 2.1 + warpB * 3.8))),
        16.0,
      );
      const cloud = fbm2D(nx * 5.0 + 3.1, ny * 5.0 + 7.2, 307, 3);

      // Deep graphite slate (#1B2028) + champagne/silver mineral veins (#8F8271 / #CBB89D)
      const baseR = 24 + cloud * 14;
      const baseG = 29 + cloud * 15;
      const baseB = 37 + cloud * 16;

      const veinMix = Math.min(1, primaryVein * 0.72 + hairVein * 0.55);
      const warmTint = 0.5 + 0.5 * warpB;
      const veinR = 148 + warmTint * 52;
      const veinG = 134 + warmTint * 42;
      const veinB = 114 + warmTint * 24;

      const idx = (y * size + x) * 4;
      colorImg.data[idx] = Math.min(255, Math.round(baseR * (1 - veinMix) + veinR * veinMix));
      colorImg.data[idx + 1] = Math.min(255, Math.round(baseG * (1 - veinMix) + veinG * veinMix));
      colorImg.data[idx + 2] = Math.min(255, Math.round(baseB * (1 - veinMix) + veinB * veinMix));
      colorImg.data[idx + 3] = 255;

      // Polished stone roughness 0.17..0.35 (veins slightly matte)
      const roughVal = Math.min(
        255,
        Math.max(0, Math.round((0.18 + cloud * 0.10 + veinMix * 0.12) * 255)),
      );
      roughImg.data[idx] = roughVal;
      roughImg.data[idx + 1] = roughVal;
      roughImg.data[idx + 2] = roughVal;
      roughImg.data[idx + 3] = 255;

      const bumpVal = Math.min(
        255,
        Math.max(0, Math.round((0.55 + cloud * 0.18 - veinMix * 0.28) * 255)),
      );
      bumpImg.data[idx] = bumpVal;
      bumpImg.data[idx + 1] = bumpVal;
      bumpImg.data[idx + 2] = bumpVal;
      bumpImg.data[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  return {
    marbleMap: finalizeTexture(colorCanvas, { srgb: true, repeat: true, anisotropy }),
    marbleRoughness: finalizeTexture(roughCanvas, { srgb: false, repeat: true, anisotropy }),
    marbleBump: finalizeTexture(bumpCanvas, { srgb: false, repeat: true, anisotropy }),
  };
}

// ---------------------------------------------------------------------------
// 3. Tactile Microcement Plaster (map + roughness + bump)
// ---------------------------------------------------------------------------

function buildMicrocement(
  size: number,
  anisotropy: number,
): {
  microcementMap: THREE.CanvasTexture;
  microcementRoughness: THREE.CanvasTexture;
  microcementBump: THREE.CanvasTexture;
} {
  const colorCanvas = createCanvas(size, size);
  const roughCanvas = createCanvas(size, size);
  const bumpCanvas = createCanvas(size, size);

  const colorCtx = colorCanvas.getContext('2d')!;
  const roughCtx = roughCanvas.getContext('2d')!;
  const bumpCtx = bumpCanvas.getContext('2d')!;

  const colorImg = colorCtx.createImageData(size, size);
  const roughImg = roughCtx.createImageData(size, size);
  const bumpImg = bumpCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;

      const trowel = fbm2D(nx * 5.2, ny * 3.6, 409, 4);
      const mineral = valueNoise2D(nx * 36.0, ny * 36.0, 503);
      const microPore = hash2D(x, y, 607);
      const delta = (trowel - 0.5) * 18 + (mineral - 0.5) * 8 + (microPore - 0.5) * 5;

      // #262B34 warm graphite architectural microcement
      const idx = (y * size + x) * 4;
      colorImg.data[idx] = Math.min(255, Math.max(0, Math.round(38 + delta)));
      colorImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(43 + delta)));
      colorImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(52 + delta * 1.05)));
      colorImg.data[idx + 3] = 255;

      const roughVal = Math.min(
        255,
        Math.max(0, Math.round((0.66 + (trowel - 0.5) * 0.18 + (mineral - 0.5) * 0.1) * 255)),
      );
      roughImg.data[idx] = roughVal;
      roughImg.data[idx + 1] = roughVal;
      roughImg.data[idx + 2] = roughVal;
      roughImg.data[idx + 3] = 255;

      const bumpVal = Math.min(
        255,
        Math.max(0, Math.round((0.5 + (trowel - 0.5) * 0.42 + (mineral - 0.5) * 0.28) * 255)),
      );
      bumpImg.data[idx] = bumpVal;
      bumpImg.data[idx + 1] = bumpVal;
      bumpImg.data[idx + 2] = bumpVal;
      bumpImg.data[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  return {
    microcementMap: finalizeTexture(colorCanvas, { srgb: true, repeat: true, anisotropy }),
    microcementRoughness: finalizeTexture(roughCanvas, { srgb: false, repeat: true, anisotropy }),
    microcementBump: finalizeTexture(bumpCanvas, { srgb: false, repeat: true, anisotropy }),
  };
}

// ---------------------------------------------------------------------------
// 4. Brushed Anodized Aluminum (map + roughness)
// ---------------------------------------------------------------------------

function buildBrushedAluminum(
  width: number,
  height: number,
  anisotropy: number,
): {
  aluminumMap: THREE.CanvasTexture;
  aluminumRoughness: THREE.CanvasTexture;
} {
  const colorCanvas = createCanvas(width, height);
  const roughCanvas = createCanvas(width, height);
  const colorCtx = colorCanvas.getContext('2d')!;
  const roughCtx = roughCanvas.getContext('2d')!;

  const rng = makeRng(90125);

  // Base metallic gradient
  const baseGrad = colorCtx.createLinearGradient(0, 0, width, height);
  baseGrad.addColorStop(0, '#7B8494');
  baseGrad.addColorStop(0.5, '#96A0B0');
  baseGrad.addColorStop(1, '#778090');
  colorCtx.fillStyle = baseGrad;
  colorCtx.fillRect(0, 0, width, height);

  roughCtx.fillStyle = '#484848'; // ~0.28 roughness
  roughCtx.fillRect(0, 0, width, height);

  // Horizontal directional brushed micro-streaks
  for (let y = 0; y < height; y++) {
    const streakTone = Math.round(118 + (rng() - 0.5) * 34);
    const alpha = 0.14 + rng() * 0.24;
    colorCtx.fillStyle = `rgba(${streakTone}, ${streakTone + 5}, ${streakTone + 14}, ${alpha.toFixed(3)})`;
    colorCtx.fillRect(0, y, width, 1);

    const rTone = Math.round(58 + rng() * 34);
    roughCtx.fillStyle = `rgba(${rTone}, ${rTone}, ${rTone}, 0.45)`;
    roughCtx.fillRect(0, y, width, 1);
  }

  // Fine broken micro-scratches
  for (let i = 0; i < Math.round(height * 1.8); i++) {
    const sx = rng() * width;
    const sy = rng() * height;
    const sw = 24 + rng() * (width * 0.45);
    const bright = rng() > 0.5;
    colorCtx.fillStyle = bright ? 'rgba(220,230,245,0.14)' : 'rgba(20,26,35,0.12)';
    colorCtx.fillRect(sx, sy, sw, 1);
  }

  return {
    aluminumMap: finalizeTexture(colorCanvas, { srgb: true, repeat: true, anisotropy }),
    aluminumRoughness: finalizeTexture(roughCanvas, { srgb: false, repeat: true, anisotropy }),
  };
}

// ---------------------------------------------------------------------------
// 5. DIN Module Silkscreen Faceplates & 7-Band Atlas
// ---------------------------------------------------------------------------

interface DinSilkscreenProfile {
  id: HardwareId;
  model: string;
  subtitle: string;
  channels: readonly string[];
  leds: readonly string[];
  wiring: string;
  accentHex: string;
  serial: string;
}

const DIN_PROFILES: readonly DinSilkscreenProfile[] = [
  {
    id: 'cm9',
    model: 'CM9 / CUARM5M',
    subtitle: 'MASTER CONTROLLER',
    channels: ['ETH 100M', 'CAN/i3 A', 'CAN/i3 B', 'RS-485'],
    leds: ['PWR', 'RUN', 'TX', 'RX', 'ALM'],
    wiring: 'CAN-H · CAN-L · +24V · GND',
    accentHex: PALETTE.cyan400,
    serial: 'MM26-CM9-0841',
  },
  {
    id: 'gw5x2',
    model: 'GW5X2',
    subtitle: 'CAN/i3 GATEWAY',
    channels: ['BUS 1', 'BUS 2', 'ETH', 'ISO 2.5kV'],
    leds: ['PWR', 'TX1', 'RX1', 'TX2'],
    wiring: 'CAN1 H/L · CAN2 H/L · 24V',
    accentHex: PALETTE.cyan400,
    serial: 'MM26-GW5-0318',
  },
  {
    id: 'dali2',
    model: 'DALI-2',
    subtitle: 'LIGHTING MASTER',
    channels: ['DA+', 'DA-', '64 ADDR', '16 GRP'],
    leds: ['PWR', 'DALI', 'TX', 'ERR'],
    wiring: 'DA+ · DA- · CAN H/L · 24V',
    accentHex: PALETTE.warm400,
    serial: 'MM26-DL2-0529',
  },
  {
    id: 'rs485',
    model: 'RS485',
    subtitle: 'MODBUS / HVAC',
    channels: ['A(+)', 'B(-)', 'GND', '115.2k'],
    leds: ['PWR', 'TX', 'RX', 'BUS'],
    wiring: 'RS485 A/B · CAN H/L · 24V',
    accentHex: PALETTE.cyan400,
    serial: 'MM26-RS4-0194',
  },
  {
    id: 'rhx8',
    model: 'RHX8-S2',
    subtitle: '8×16A RELAY',
    channels: ['CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6', 'CH7', 'CH8'],
    leds: ['PWR', 'CAN', 'CH1-4', 'CH5-8'],
    wiring: 'L-IN · CH1..CH8 · 230V~',
    accentHex: PALETTE.emerald400,
    serial: 'MM26-RH8-0712',
  },
  {
    id: 'dmd4',
    model: 'DMD4-S2',
    subtitle: '4CH DIMMER',
    channels: ['CH1', 'CH2', 'CH3', 'CH4'],
    leds: ['PWR', 'CAN', 'DIM1', 'DIM2'],
    wiring: 'L · N · DIM CH1..CH4',
    accentHex: PALETTE.warm500,
    serial: 'MM26-DM4-0466',
  },
  {
    id: 'psu24',
    model: 'UPS 24V',
    subtitle: 'PSU 24V / BATT',
    channels: ['+24V', 'GND', 'BAT+', 'BAT-'],
    leds: ['AC', 'DC OK', 'CHG', 'BAT'],
    wiring: '230V~ → 24V DC 5A UPS',
    accentHex: PALETTE.emerald400,
    serial: 'MM26-UPS-0905',
  },
];

function resolveDinProfile(spec: DinFaceSpec): DinSilkscreenProfile {
  const matched = DIN_PROFILES.find((p) => p.id === spec.id);
  if (matched) {
    return {
      ...matched,
      model: spec.model || matched.model,
    };
  }
  return {
    id: spec.id,
    model: spec.model,
    subtitle: 'CAN/i3 MODULE',
    channels: spec.channels ? spec.channels.split(/[\s,/]+/).slice(0, 8) : ['CH1', 'CH2', 'CH3', 'CH4'],
    leds: ['PWR', 'TX', 'RX', 'CAN'],
    wiring: 'CAN-H · CAN-L · +24V · GND',
    accentHex: PALETTE.cyan400,
    serial: 'MM26-MOD-0001',
  };
}

function drawDinFaceOnRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  profile: DinSilkscreenProfile,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Matte graphite DIN polymer housing background
  const bg = ctx.createLinearGradient(x, y, x, y + h);
  bg.addColorStop(0, '#1D2430');
  bg.addColorStop(0.5, '#151B24');
  bg.addColorStop(1, '#1A212C');
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  // Subtle top & bottom terminal recesses
  ctx.fillStyle = '#0D1219';
  ctx.fillRect(x + 4, y + 6, w - 8, h * 0.105);
  ctx.fillRect(x + 4, y + h * 0.885, w - 8, h * 0.105);

  // Outer fine panel border
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = Math.max(1, w * 0.008);
  ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);

  // Accent top stripe under top terminal block
  const headerY = y + h * 0.135;
  ctx.fillStyle = profile.accentHex;
  ctx.fillRect(x + w * 0.08, headerY, w * 0.84, Math.max(2, h * 0.008));

  // Brand logo text
  ctx.fillStyle = PALETTE.textMuted;
  ctx.font = `600 ${Math.max(8, Math.round(w * 0.085))}px "Inter", system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('MiMiSmart', x + w * 0.08, headerY + h * 0.022);

  // Model title
  ctx.fillStyle = PALETTE.textPrimary;
  ctx.font = `700 ${Math.max(10, Math.round(w * 0.115))}px "JetBrains Mono", monospace`;
  ctx.fillText(profile.model, x + w * 0.08, headerY + h * 0.072, w * 0.84);

  // Subtitle
  ctx.fillStyle = profile.accentHex;
  ctx.font = `600 ${Math.max(7, Math.round(w * 0.068))}px "JetBrains Mono", monospace`;
  ctx.fillText(profile.subtitle, x + w * 0.08, headerY + h * 0.132, w * 0.84);

  // Status LED silkscreen legend strip
  const ledY = y + h * 0.35;
  ctx.fillStyle = 'rgba(7, 10, 15, 0.65)';
  drawRoundedRect(ctx, x + w * 0.07, ledY, w * 0.86, h * 0.095, 4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.09)';
  ctx.stroke();

  const ledStep = (w * 0.82) / profile.leds.length;
  ctx.textAlign = 'center';
  ctx.font = `600 ${Math.max(6, Math.round(w * 0.055))}px "JetBrains Mono", monospace`;
  profile.leds.forEach((label, i) => {
    const cx = x + w * 0.09 + ledStep * (i + 0.5);
    ctx.fillStyle = i === 0 ? PALETTE.emerald400 : profile.accentHex;
    ctx.beginPath();
    ctx.arc(cx, ledY + h * 0.032, Math.max(2, w * 0.018), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.textSecondary;
    ctx.fillText(label, cx, ledY + h * 0.055, ledStep * 0.92);
  });

  // Channel schematic grid (CH1..CH8 or bus terminals)
  const gridY = y + h * 0.475;
  const gridH = h * 0.21;
  ctx.fillStyle = 'rgba(11, 16, 24, 0.72)';
  drawRoundedRect(ctx, x + w * 0.07, gridY, w * 0.86, gridH, 4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.20)';
  ctx.stroke();

  const chCount = profile.channels.length;
  const cols = chCount > 4 ? 4 : Math.min(2, chCount);
  const rows = Math.ceil(chCount / cols);
  const cellW = (w * 0.80) / cols;
  const cellH = (gridH * 0.84) / rows;
  ctx.font = `600 ${Math.max(6, Math.round(w * 0.058))}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  profile.channels.forEach((ch, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const cx = x + w * 0.10 + c * cellW + cellW * 0.5;
    const cy = gridY + gridH * 0.08 + r * cellH + cellH * 0.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.strokeRect(cx - cellW * 0.44, cy - cellH * 0.38, cellW * 0.88, cellH * 0.76);
    ctx.fillStyle = PALETTE.textPrimary;
    ctx.fillText(ch, cx, cy, cellW * 0.82);
  });

  // Wiring legend + CAN schematic line
  const wireY = y + h * 0.715;
  ctx.fillStyle = PALETTE.textSecondary;
  ctx.font = `500 ${Math.max(6, Math.round(w * 0.055))}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(profile.wiring, x + w * 0.5, wireY, w * 0.86);

  // Vector barcode + serial number
  const barY = y + h * 0.768;
  const barH = h * 0.052;
  const barStartX = x + w * 0.12;
  const barTotalW = w * 0.76;
  const bars = 26;
  const rng = makeRng(profile.serial.split('').reduce((acc, ch) => acc + ch.charCodeAt(0) * 31, 7));
  ctx.fillStyle = 'rgba(244, 247, 251, 0.82)';
  for (let i = 0; i < bars; i++) {
    if (rng() > 0.36) {
      const bx = barStartX + (i / bars) * barTotalW;
      const bw = Math.max(1, (barTotalW / bars) * (0.45 + rng() * 0.4));
      ctx.fillRect(bx, barY, bw, barH);
    }
  }

  ctx.fillStyle = PALETTE.textMuted;
  ctx.font = `500 ${Math.max(6, Math.round(w * 0.052))}px "JetBrains Mono", monospace`;
  ctx.fillText(`SN ${profile.serial} · 24V`, x + w * 0.5, barY + barH + h * 0.012, w * 0.86);

  ctx.restore();
}

function buildDinAtlas(width: number, height: number, anisotropy: number): THREE.CanvasTexture {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#141A24';
  ctx.fillRect(0, 0, width, height);

  const bandW = width / DIN_PROFILES.length;
  DIN_PROFILES.forEach((profile, index) => {
    drawDinFaceOnRect(ctx, Math.floor(index * bandW), 0, Math.ceil(bandW), height, profile);
  });

  return finalizeTexture(canvas, { srgb: true, repeat: false, anisotropy });
}

export function createDinFaceTexture(spec: DinFaceSpec): THREE.CanvasTexture {
  const canvas = createCanvas(256, 512);
  const ctx = canvas.getContext('2d')!;
  const profile = resolveDinProfile(spec);
  drawDinFaceOnRect(ctx, 0, 0, 256, 512, profile);
  return finalizeTexture(canvas, { srgb: true, repeat: false, anisotropy: 4 });
}

// ---------------------------------------------------------------------------
// 6. Multilayer CM9 PCB Texture
// ---------------------------------------------------------------------------

function buildCm9PcbCanvas(size: number): HTMLCanvasElement {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d')!;
  const s = size / 512;

  // Deep emerald soldermask (#0B3B2E)
  const maskGrad = ctx.createLinearGradient(0, 0, size, size);
  maskGrad.addColorStop(0, '#0D4435');
  maskGrad.addColorStop(0.5, PALETTE.pcbGreen);
  maskGrad.addColorStop(1, '#072B21');
  ctx.fillStyle = maskGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle copper ground-plane mesh texture
  ctx.strokeStyle = 'rgba(22, 108, 82, 0.28)';
  ctx.lineWidth = 1 * s;
  for (let i = 0; i <= 512; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i * s, 0);
    ctx.lineTo(i * s, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * s);
    ctx.lineTo(size, i * s);
    ctx.stroke();
  }

  // Board perimeter copper guard trace
  ctx.strokeStyle = PALETTE.pcbCopper;
  ctx.lineWidth = 4 * s;
  ctx.strokeRect(10 * s, 10 * s, 492 * s, 492 * s);

  // Routed gold/copper bus traces (45-deg mitered bus lanes from MCU center)
  ctx.strokeStyle = '#C9984D';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const drawTrace = (pts: ReadonlyArray<readonly [number, number]>, widthPx = 2.4) => {
    ctx.lineWidth = widthPx * s;
    ctx.beginPath();
    pts.forEach(([px, py], i) => {
      if (i === 0) ctx.moveTo(px * s, py * s);
      else ctx.lineTo(px * s, py * s);
    });
    ctx.stroke();
  };

  // Upper bus fanout (CAN/i3 + ETH)
  for (let i = 0; i < 10; i++) {
    const startX = 186 + i * 15;
    const endX = 56 + i * 44;
    drawTrace(
      [
        [startX, 200],
        [startX, 146 - (i % 3) * 10],
        [endX, 92],
        [endX, 34],
      ],
      i === 4 || i === 5 ? 3.2 : 2.1,
    );
  }

  // Lower bus fanout (Power + I/O terminals)
  for (let i = 0; i < 10; i++) {
    const startX = 186 + i * 15;
    const endX = 56 + i * 44;
    drawTrace(
      [
        [startX, 312],
        [startX, 366 + (i % 3) * 10],
        [endX, 422],
        [endX, 478],
      ],
      2.2,
    );
  }

  // Left & right lateral traces (CAN transceiver & optocouplers)
  for (let i = 0; i < 6; i++) {
    const sy = 216 + i * 16;
    drawTrace([
      [186, sy],
      [120, sy],
      [88, sy - 24],
      [42, sy - 24],
    ]);
    drawTrace([
      [326, sy],
      [392, sy],
      [424, sy + 20],
      [470, sy + 20],
    ]);
  }

  // Gold solder pads (top & bottom DIN terminal headers)
  const drawVia = (vx: number, vy: number, outer = 6, inner = 2.6) => {
    ctx.fillStyle = '#E2B66A';
    ctx.beginPath();
    ctx.arc(vx * s, vy * s, outer * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#071E17';
    ctx.beginPath();
    ctx.arc(vx * s, vy * s, inner * s, 0, Math.PI * 2);
    ctx.fill();
  };

  for (let i = 0; i < 10; i++) {
    drawVia(56 + i * 44, 34, 8, 3.8);
    drawVia(56 + i * 44, 478, 8, 3.8);
    drawVia(68 + i * 40, 128 + (i % 2) * 14, 4.2, 1.8);
    drawVia(68 + i * 40, 384 - (i % 2) * 14, 4.2, 1.8);
  }

  // Central ARM Cortex-M3 QFP-64 IC package pad footprint
  ctx.fillStyle = '#091118';
  drawRoundedRect(ctx, 186 * s, 196 * s, 140 * s, 120 * s, 6 * s);
  ctx.fill();
  ctx.strokeStyle = PALETTE.pcbCopper;
  ctx.lineWidth = 2 * s;
  ctx.stroke();

  // QFP gold pins around chip perimeter
  ctx.fillStyle = '#E5BE75';
  for (let i = 0; i < 12; i++) {
    const px = 196 + i * 11;
    ctx.fillRect(px * s, 186 * s, 5 * s, 10 * s);
    ctx.fillRect(px * s, 316 * s, 5 * s, 10 * s);
  }
  for (let i = 0; i < 10; i++) {
    const py = 206 + i * 10.5;
    ctx.fillRect(176 * s, py * s, 10 * s, 5 * s);
    ctx.fillRect(326 * s, py * s, 10 * s, 5 * s);
  }

  // SMD components silkscreen & copper pads
  const smdBlocks: ReadonlyArray<readonly [number, number, number, number]> = [
    [42, 170, 56, 36],
    [42, 224, 56, 36],
    [42, 278, 56, 36],
    [414, 178, 58, 42],
    [414, 242, 58, 42],
    [414, 306, 58, 42],
  ];
  smdBlocks.forEach(([bx, by, bw, bh]) => {
    ctx.strokeStyle = 'rgba(244, 247, 251, 0.72)';
    ctx.lineWidth = 1.4 * s;
    ctx.strokeRect(bx * s, by * s, bw * s, bh * s);
    ctx.fillStyle = '#D4A359';
    ctx.fillRect((bx + 4) * s, (by + 4) * s, 8 * s, (bh - 8) * s);
    ctx.fillRect((bx + bw - 12) * s, (by + 4) * s, 8 * s, (bh - 8) * s);
  });

  // Crisp white PCB silkscreen markings
  ctx.fillStyle = '#EDF5F2';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.round(15 * s)}px "JetBrains Mono", monospace`;
  ctx.fillText('ARM CORTEX-M3', 256 * s, 246 * s);
  ctx.fillStyle = '#9FE2CC';
  ctx.font = `600 ${Math.round(11 * s)}px "JetBrains Mono", monospace`;
  ctx.fillText('STM32 · 16MHz', 256 * s, 268 * s);

  ctx.fillStyle = '#F4F7FB';
  ctx.font = `700 ${Math.round(16 * s)}px "JetBrains Mono", monospace`;
  ctx.fillText('MiMiSmart CM9 REV.8', 256 * s, 72 * s);

  ctx.fillStyle = PALETTE.pcbCopper;
  ctx.font = `600 ${Math.round(12 * s)}px "JetBrains Mono", monospace`;
  ctx.fillText('CAN/i3 BUS · ISO 2500V · 24V DC', 256 * s, 444 * s);

  // Pin 1 orientation dot
  ctx.fillStyle = '#F4F7FB';
  ctx.beginPath();
  ctx.arc(198 * s, 208 * s, 3.5 * s, 0, Math.PI * 2);
  ctx.fill();

  return canvas;
}

export function createCm9PcbTexture(): THREE.CanvasTexture {
  const canvas = buildCm9PcbCanvas(512);
  return finalizeTexture(canvas, { srgb: true, repeat: false, anisotropy: 4 });
}

// ---------------------------------------------------------------------------
// Unified SceneTexturePack Factory
// ---------------------------------------------------------------------------

export function createSceneTexturePack(isMobile: boolean): SceneTexturePack {
  const anisotropy = isMobile ? 2 : 4;
  const parquetW = isMobile ? 512 : 1024;
  const parquetH = isMobile ? 256 : 512;
  const squareSize = isMobile ? 256 : 512;
  const aluW = isMobile ? 256 : 512;
  const aluH = isMobile ? 128 : 256;
  const dinW = isMobile ? 512 : 1024;
  const dinH = isMobile ? 256 : 512;

  const parquet = buildChevronParquet(parquetW, parquetH, anisotropy);
  const marble = buildDarkMarble(squareSize, anisotropy);
  const microcement = buildMicrocement(squareSize, anisotropy);
  const aluminum = buildBrushedAluminum(aluW, aluH, anisotropy);
  const dinAtlasMap = buildDinAtlas(dinW, dinH, anisotropy);
  const pcbMap = finalizeTexture(buildCm9PcbCanvas(squareSize), {
    srgb: true,
    repeat: false,
    anisotropy,
  });

  const allTextures: THREE.CanvasTexture[] = [
    parquet.parquetMap,
    parquet.parquetRoughness,
    parquet.parquetBump,
    marble.marbleMap,
    marble.marbleRoughness,
    marble.marbleBump,
    microcement.microcementMap,
    microcement.microcementRoughness,
    microcement.microcementBump,
    aluminum.aluminumMap,
    aluminum.aluminumRoughness,
    dinAtlasMap,
    pcbMap,
  ];

  return {
    ...parquet,
    ...marble,
    ...microcement,
    ...aluminum,
    dinAtlasMap,
    pcbMap,
    dispose: () => {
      for (const tex of allTextures) {
        tex.dispose();
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 7. Live Clickable MiMiPanel Screen (1024x680)
// ---------------------------------------------------------------------------

const PANEL_SCENARIO_LABELS: Record<Lang, Record<ScenarioId, string>> = {
  ru: {
    morning: 'Утро',
    evening: 'Вечер',
    cinema: 'Кино',
    night: 'Ночь',
    leak: 'Протечка',
  },
  en: {
    morning: 'Morning',
    evening: 'Evening',
    cinema: 'Cinema',
    night: 'Night',
    leak: 'Leak',
  },
};

function uvRectToPx(rect: UvRect, width: number, height: number) {
  return {
    x: rect.uMin * width,
    y: (1 - rect.vMax) * height,
    w: (rect.uMax - rect.uMin) * width,
    h: (rect.vMax - rect.vMin) * height,
  };
}

export function drawMiMiPanelScreen(
  ctx: CanvasRenderingContext2D,
  params: MiMiPanelDrawParams,
): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const scenario = SCENARIOS[params.scenario];
  const isLeak = scenario.leakActive;
  const dimmer = Math.min(1, Math.max(0.1, Number.isFinite(params.dimmerLevel) ? params.dimmerLevel : 0.72));

  // Deep obsidian dark glass background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, isLeak ? '#190B10' : '#0A101A');
  bg.addColorStop(0.55, isLeak ? '#11080C' : '#080D15');
  bg.addColorStop(1, '#06090F');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Ambient corner glow matching active scenario accent
  const cornerGlow = ctx.createRadialGradient(W * 0.14, H * 0.12, 10, W * 0.14, H * 0.12, W * 0.55);
  cornerGlow.addColorStop(0, isLeak ? 'rgba(239, 68, 68, 0.24)' : 'rgba(245, 199, 122, 0.14)');
  cornerGlow.addColorStop(1, 'rgba(7, 10, 15, 0)');
  ctx.fillStyle = cornerGlow;
  ctx.fillRect(0, 0, W, H);

  // Subtle top bar divider
  ctx.strokeStyle = isLeak ? 'rgba(239, 68, 68, 0.38)' : 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(W * 0.05, H * 0.155);
  ctx.lineTo(W * 0.95, H * 0.155);
  ctx.stroke();

  // Brand mark + clock
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.warm400;
  ctx.font = '700 22px "Manrope", system-ui, sans-serif';
  ctx.fillText('MiMiSmart', W * 0.05, H * 0.082);

  ctx.fillStyle = PALETTE.textPrimary;
  ctx.font = '600 42px "JetBrains Mono", monospace';
  ctx.fillText(scenario.clockText, W * 0.24, H * 0.082);

  // Right status pill: CAN/i3 LOCAL or WLS4 LEAK ALARM
  const pillW = isLeak ? W * 0.48 : W * 0.28;
  const pillH = H * 0.072;
  const pillX = W * 0.95 - pillW;
  const pillY = H * 0.082 - pillH * 0.5;
  ctx.fillStyle = isLeak ? 'rgba(239, 68, 68, 0.22)' : 'rgba(52, 211, 153, 0.14)';
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH * 0.5);
  ctx.fill();
  ctx.strokeStyle = isLeak ? PALETTE.alarm500 : 'rgba(52, 211, 153, 0.45)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = isLeak ? PALETTE.alarm500 : PALETTE.emerald400;
  ctx.beginPath();
  ctx.arc(pillX + 22, pillY + pillH * 0.5, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isLeak ? '#FCA5A5' : PALETTE.emerald400;
  ctx.font = '700 17px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  const busLabel = isLeak
    ? params.lang === 'ru'
      ? 'ТРЕВОГА WLS4 · КРАН ПЕРЕКРЫТ (<10 мс)'
      : 'WLS4 LEAK · VALVE CLOSED (<10 ms)'
    : 'CAN/i3 · LOCAL · <10ms';
  ctx.fillText(busLabel, pillX + 38, pillY + pillH * 0.5, pillW - 50);

  // Telemetry row (3 architectural glass cards: Temp, Humidity, CO2)
  const cardsY = H * 0.195;
  const cardsH = H * 0.225;
  const gap = W * 0.022;
  const cardW = (W * 0.90 - gap * 2) / 3;
  const metrics = [
    {
      label: params.lang === 'ru' ? 'ТЕМПЕРАТУРА' : 'CLIMATE',
      value: `${scenario.hvacTempC.toFixed(1)}°C`,
      sub: `${scenario.cctKelvin}K DALI-2`,
      accent: PALETTE.warm400,
    },
    {
      label: params.lang === 'ru' ? 'ВЛАЖНОСТЬ' : 'HUMIDITY',
      value: `${scenario.humidityPct}%`,
      sub: isLeak
        ? params.lang === 'ru'
          ? 'WLS4 · АКТИВЕН'
          : 'WLS4 · TRIGGERED'
        : params.lang === 'ru'
          ? 'WLS4 · НОРМА'
          : 'WLS4 · NORMAL',
      accent: isLeak ? PALETTE.alarm500 : PALETTE.cyan400,
    },
    {
      label: params.lang === 'ru' ? 'ВОЗДУХ CO₂' : 'AIR QUALITY',
      value: `${scenario.co2Ppm} ppm`,
      sub: params.lang === 'ru' ? 'ПРИТОК АВТО' : 'FRESH AIR AUTO',
      accent: PALETTE.emerald400,
    },
  ];

  metrics.forEach((m, i) => {
    const cx = W * 0.05 + i * (cardW + gap);
    ctx.fillStyle = 'rgba(20, 28, 42, 0.72)';
    drawRoundedRect(ctx, cx, cardsY, cardW, cardsH, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.textMuted;
    ctx.font = '600 15px "JetBrains Mono", monospace';
    ctx.fillText(m.label, cx + 22, cardsY + 34);

    ctx.fillStyle = PALETTE.textPrimary;
    ctx.font = '700 44px "JetBrains Mono", monospace';
    ctx.fillText(m.value, cx + 22, cardsY + 92);

    ctx.fillStyle = m.accent;
    ctx.font = '600 15px "JetBrains Mono", monospace';
    ctx.fillText(m.sub, cx + 22, cardsY + 132);
  });

  // 5 Tactile Scenario Tiles (pixel-aligned to MIMIPANEL_HIT_ZONES.scenarios)
  SCENARIO_ORDER.forEach((id) => {
    const rect = uvRectToPx(MIMIPANEL_HIT_ZONES.scenarios[id], W, H);
    const active = id === params.scenario;
    const item = SCENARIOS[id];
    const isLeakBtn = id === 'leak';

    ctx.fillStyle = active
      ? isLeakBtn
        ? 'rgba(239, 68, 68, 0.28)'
        : 'rgba(245, 199, 122, 0.18)'
      : 'rgba(18, 25, 37, 0.85)';
    drawRoundedRect(ctx, rect.x, rect.y, rect.w, rect.h, 16);
    ctx.fill();

    ctx.strokeStyle = active
      ? isLeakBtn
        ? PALETTE.alarm500
        : PALETTE.warm400
      : 'rgba(255, 255, 255, 0.11)';
    ctx.lineWidth = active ? 2.6 : 1.4;
    ctx.stroke();

    // Glowing LED dot at top-left of tile
    ctx.fillStyle = item.accentHex;
    ctx.beginPath();
    ctx.arc(rect.x + 24, rect.y + 28, active ? 7 : 5.5, 0, Math.PI * 2);
    ctx.fill();

    // Active top-right status indicator
    if (active) {
      ctx.fillStyle = isLeakBtn ? '#FCA5A5' : PALETTE.warm400;
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText('ON', rect.x + rect.w - 18, rect.y + 28);
    }

    // Scenario title
    ctx.textAlign = 'left';
    ctx.fillStyle = active ? PALETTE.textPrimary : PALETTE.textSecondary;
    ctx.font = '700 24px "Manrope", system-ui, sans-serif';
    ctx.fillText(PANEL_SCENARIO_LABELS[params.lang][id], rect.x + 20, rect.y + rect.h * 0.58, rect.w - 32);

    // Sub-metric (CCT or ALARM)
    ctx.fillStyle = active ? item.accentHex : PALETTE.textMuted;
    ctx.font = '500 15px "JetBrains Mono", monospace';
    ctx.fillText(
      isLeakBtn ? 'WLS4 90°' : `${item.cctKelvin}K`,
      rect.x + 20,
      rect.y + rect.h * 0.80,
      rect.w - 32,
    );
  });

  // Dimmer Bar (pixel-aligned to MIMIPANEL_HIT_ZONES.dimmerBar)
  const dimRect = uvRectToPx(MIMIPANEL_HIT_ZONES.dimmerBar, W, H);
  ctx.fillStyle = 'rgba(16, 23, 35, 0.88)';
  drawRoundedRect(ctx, dimRect.x, dimRect.y, dimRect.w, dimRect.h, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Dimmer labels
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.textSecondary;
  ctx.font = '600 16px "JetBrains Mono", monospace';
  ctx.fillText(
    params.lang === 'ru' ? 'ДИММЕР ОСВЕЩЕНИЯ · DALI-2' : 'LIGHTING DIMMER · DALI-2',
    dimRect.x + 24,
    dimRect.y + 30,
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = PALETTE.warm400;
  ctx.font = '700 24px "JetBrains Mono", monospace';
  ctx.fillText(`${Math.round(dimmer * 100)}%`, dimRect.x + dimRect.w - 24, dimRect.y + 30);

  // Slider track + active fill + glowing thumb
  const trackX = dimRect.x + 24;
  const trackW = dimRect.w - 48;
  const trackY = dimRect.y + dimRect.h - 32;
  const trackH = 12;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  drawRoundedRect(ctx, trackX, trackY, trackW, trackH, 6);
  ctx.fill();

  const fillFrac = (dimmer - 0.1) / 0.9;
  const fillW = Math.max(12, trackW * fillFrac);
  const trackGrad = ctx.createLinearGradient(trackX, trackY, trackX + trackW, trackY);
  trackGrad.addColorStop(0, '#D98245');
  trackGrad.addColorStop(1, isLeak ? PALETTE.alarm500 : PALETTE.warm400);
  ctx.fillStyle = trackGrad;
  drawRoundedRect(ctx, trackX, trackY, fillW, trackH, 6);
  ctx.fill();

  const thumbX = trackX + trackW * fillFrac;
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(thumbX, trackY + trackH * 0.5, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = isLeak ? PALETTE.alarm500 : PALETTE.warm400;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // Tactile click ripple ring feedback
  if (params.rippleUv) {
    const rx = params.rippleUv[0] * W;
    const ry = (1 - params.rippleUv[1]) * H;
    const rippleGrad = ctx.createRadialGradient(rx, ry, 4, rx, ry, 58);
    rippleGrad.addColorStop(0, 'rgba(245, 199, 122, 0.55)');
    rippleGrad.addColorStop(0.6, 'rgba(56, 189, 248, 0.25)');
    rippleGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = rippleGrad;
    ctx.beginPath();
    ctx.arc(rx, ry, 58, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function createMiMiPanelTexture(): {
  texture: THREE.CanvasTexture;
  update: (params: MiMiPanelDrawParams) => void;
  dispose: () => void;
} {
  const canvas = createCanvas(1024, 680);
  const ctx = canvas.getContext('2d')!;
  drawMiMiPanelScreen(ctx, {
    scenario: 'evening',
    dimmerLevel: SCENARIOS.evening.defaultDimmer,
    lang: 'ru',
  });
  const texture = finalizeTexture(canvas, { srgb: true, repeat: false, anisotropy: 4 });

  return {
    texture,
    update: (params: MiMiPanelDrawParams) => {
      drawMiMiPanelScreen(ctx, params);
      texture.needsUpdate = true;
    },
    dispose: () => {
      texture.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// 8. Living Room OLED TV Screen Texture (512x288)
// ---------------------------------------------------------------------------

function drawTvScreen(ctx: CanvasRenderingContext2D, mode: TvMode, lang: Lang): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;

  if (mode === 'off') {
    ctx.fillStyle = '#05070B';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W * 0.45, 0);
    ctx.lineTo(W * 0.22, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.emerald400;
    ctx.beginPath();
    ctx.arc(W - 18, H - 14, 2.5, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (mode === 'alert') {
    ctx.fillStyle = '#2B090E';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = PALETTE.alarm500;
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, W - 20, H - 20);

    ctx.fillStyle = PALETTE.alarm500;
    drawRoundedRect(ctx, W * 0.16, H * 0.22, W * 0.68, 42, 8);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 20px "JetBrains Mono", monospace';
    ctx.fillText(lang === 'ru' ? 'ТРЕВОГА WLS4' : 'WLS4 LEAK ALERT', W * 0.5, H * 0.22 + 21);

    ctx.fillStyle = '#F4F7FB';
    ctx.font = '700 24px "Manrope", system-ui, sans-serif';
    ctx.fillText(
      lang === 'ru' ? 'ПРОТЕЧКА · КРАН ПЕРЕКРЫТ' : 'WATER VALVE CLOSED 90°',
      W * 0.5,
      H * 0.58,
    );

    ctx.fillStyle = '#FCA5A5';
    ctx.font = '500 15px "JetBrains Mono", monospace';
    ctx.fillText('CAN/i3 LOCAL · <10 ms · NO CLOUD', W * 0.5, H * 0.76);
    return;
  }

  if (mode === 'cinema') {
    // Widescreen cinematic twilight alpine vista with 2.39:1 letterbox
    ctx.fillStyle = '#04060A';
    ctx.fillRect(0, 0, W, H);
    const barH = 34;
    const grad = ctx.createLinearGradient(0, barH, 0, H - barH);
    grad.addColorStop(0, '#0C1B33');
    grad.addColorStop(0.55, '#29486E');
    grad.addColorStop(0.75, '#E39A52');
    grad.addColorStop(1, '#101622');
    ctx.fillStyle = grad;
    ctx.fillRect(0, barH, W, H - barH * 2);

    // Mountain silhouette
    ctx.fillStyle = '#090F1A';
    ctx.beginPath();
    ctx.moveTo(0, H - barH);
    ctx.lineTo(0, H * 0.66);
    ctx.lineTo(W * 0.24, H * 0.46);
    ctx.lineTo(W * 0.46, H * 0.62);
    ctx.lineTo(W * 0.72, H * 0.40);
    ctx.lineTo(W, H * 0.64);
    ctx.lineTo(W, H - barH);
    ctx.closePath();
    ctx.fill();

    // Subtle glowing cinema badge
    ctx.fillStyle = 'rgba(245, 199, 122, 0.85)';
    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText('4K HDR · DOLBY 5.1', W - 18, H - 14);
    return;
  }

  if (mode === 'art') {
    // Minimalist architectural warm-gold gallery artwork
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#161C26');
    grad.addColorStop(1, '#0C1018');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const orb = ctx.createRadialGradient(W * 0.62, H * 0.46, 12, W * 0.62, H * 0.46, 130);
    orb.addColorStop(0, 'rgba(255, 184, 107, 0.85)');
    orb.addColorStop(0.5, 'rgba(217, 130, 69, 0.28)');
    orb.addColorStop(1, 'rgba(217, 130, 69, 0)');
    ctx.fillStyle = orb;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(245, 199, 122, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(W * 0.62, H * 0.46, 68, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.strokeRect(48, 44, W * 0.34, H - 88);
    return;
  }

  // 'ambient': serene morning weather + clock
  const ambGrad = ctx.createLinearGradient(0, 0, W, H);
  ambGrad.addColorStop(0, '#1A2D47');
  ambGrad.addColorStop(1, '#0E1726');
  ctx.fillStyle = ambGrad;
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#F4F7FB';
  ctx.font = '600 54px "JetBrains Mono", monospace';
  ctx.fillText('07:30', 42, H * 0.42);

  ctx.fillStyle = '#FFE7CC';
  ctx.font = '600 20px "Manrope", system-ui, sans-serif';
  ctx.fillText(lang === 'ru' ? 'Москва · +18°C · Ясно' : 'Moscow · +18°C · Clear', 44, H * 0.66);
  ctx.fillStyle = PALETTE.cyan400;
  ctx.font = '500 14px "JetBrains Mono", monospace';
  ctx.fillText('MiMiSmart · MORNING SCENE', 44, H * 0.82);
}

export function createTvScreenTexture(): {
  texture: THREE.CanvasTexture;
  update: (mode: TvMode, lang: Lang) => void;
  dispose: () => void;
} {
  const canvas = createCanvas(512, 288);
  const ctx = canvas.getContext('2d')!;
  drawTvScreen(ctx, 'art', 'ru');
  const texture = finalizeTexture(canvas, { srgb: true, repeat: false, anisotropy: 4 });

  return {
    texture,
    update: (mode: TvMode, lang: Lang) => {
      drawTvScreen(ctx, mode, lang);
      texture.needsUpdate = true;
    },
    dispose: () => {
      texture.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// 9. Smartphone Companion App Screen Texture (256x512)
// ---------------------------------------------------------------------------

function drawPhoneScreen(
  ctx: CanvasRenderingContext2D,
  params: { scenario: ScenarioId; dimmerLevel: number; lang: Lang },
): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  const sc = SCENARIOS[params.scenario];
  const isLeak = sc.leakActive;
  const dimmer = Math.min(1, Math.max(0.1, params.dimmerLevel));

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, isLeak ? '#1E0A10' : '#0B1220');
  bg.addColorStop(1, '#06090F');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Dynamic Island / notch bar
  ctx.fillStyle = '#030508';
  drawRoundedRect(ctx, W * 0.34, 12, W * 0.32, 16, 8);
  ctx.fill();

  // Header
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.warm400;
  ctx.font = '700 16px "Manrope", system-ui, sans-serif';
  ctx.fillText('MiMiSmart', 20, 56);

  ctx.textAlign = 'right';
  ctx.fillStyle = PALETTE.textMuted;
  ctx.font = '600 14px "JetBrains Mono", monospace';
  ctx.fillText(sc.clockText, W - 20, 56);

  // Active Scenario Hero Card
  ctx.fillStyle = isLeak ? 'rgba(239, 68, 68, 0.24)' : 'rgba(245, 199, 122, 0.14)';
  drawRoundedRect(ctx, 18, 82, W - 36, 114, 18);
  ctx.fill();
  ctx.strokeStyle = isLeak ? PALETTE.alarm500 : PALETTE.warm400;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = isLeak ? '#FCA5A5' : PALETTE.warm400;
  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.fillText(params.lang === 'ru' ? 'АКТИВНЫЙ СЦЕНАРИЙ' : 'ACTIVE SCENE', 32, 108);

  ctx.fillStyle = PALETTE.textPrimary;
  ctx.font = '700 26px "Manrope", system-ui, sans-serif';
  ctx.fillText(PANEL_SCENARIO_LABELS[params.lang][params.scenario], 32, 142);

  ctx.fillStyle = PALETTE.textSecondary;
  ctx.font = '500 12px "JetBrains Mono", monospace';
  ctx.fillText(
    isLeak
      ? params.lang === 'ru'
        ? 'WLS4 · Кран 90°'
        : 'WLS4 · Valve 90°'
      : `${sc.cctKelvin}K · ${Math.round(dimmer * 100)}%`,
    32,
    174,
  );

  // Climate & Sensors 2x2 grid
  const tiles = [
    { label: 'TEMP', value: `${sc.hvacTempC.toFixed(1)}°`, col: PALETTE.warm400 },
    { label: 'HUM', value: `${sc.humidityPct}%`, col: PALETTE.cyan400 },
    { label: 'CO₂', value: `${sc.co2Ppm}`, col: PALETTE.emerald400 },
    { label: 'WLS4', value: isLeak ? 'ALARM' : 'OK', col: isLeak ? PALETTE.alarm500 : PALETTE.emerald400 },
  ];

  tiles.forEach((tile, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const tx = 18 + col * 114;
    const ty = 214 + row * 90;
    ctx.fillStyle = 'rgba(20, 28, 42, 0.85)';
    drawRoundedRect(ctx, tx, ty, 106, 78, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = PALETTE.textMuted;
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText(tile.label, tx + 14, ty + 24);

    ctx.fillStyle = tile.col;
    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.fillText(tile.value, tx + 14, ty + 54);
  });

  // Dimmer bar
  ctx.fillStyle = 'rgba(20, 28, 42, 0.85)';
  drawRoundedRect(ctx, 18, 404, W - 36, 56, 14);
  ctx.fill();
  ctx.fillStyle = PALETTE.textMuted;
  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.fillText('DALI-2 DIMMER', 32, 422);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  drawRoundedRect(ctx, 32, 438, W - 64, 8, 4);
  ctx.fill();
  ctx.fillStyle = isLeak ? PALETTE.alarm500 : PALETTE.warm400;
  drawRoundedRect(ctx, 32, 438, (W - 64) * ((dimmer - 0.1) / 0.9), 8, 4);
  ctx.fill();

  // Footer bus badge
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.emerald400;
  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.fillText('iOS · Android · RuStore · CAN/i3', W * 0.5, 486);
}

export function createPhoneScreenTexture(): {
  texture: THREE.CanvasTexture;
  update: (params: { scenario: ScenarioId; dimmerLevel: number; lang: Lang }) => void;
  dispose: () => void;
} {
  const canvas = createCanvas(256, 512);
  const ctx = canvas.getContext('2d')!;
  drawPhoneScreen(ctx, {
    scenario: 'evening',
    dimmerLevel: SCENARIOS.evening.defaultDimmer,
    lang: 'ru',
  });
  const texture = finalizeTexture(canvas, { srgb: true, repeat: false, anisotropy: 4 });

  return {
    texture,
    update: (params: { scenario: ScenarioId; dimmerLevel: number; lang: Lang }) => {
      drawPhoneScreen(ctx, params);
      texture.needsUpdate = true;
    },
    dispose: () => {
      texture.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// 10. Motorized Valve Status Plate Texture (512x128)
// ---------------------------------------------------------------------------

function drawValveBadge(ctx: CanvasRenderingContext2D, closed: boolean, lang: Lang): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;

  ctx.fillStyle = closed ? '#23090D' : '#091A16';
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = closed ? PALETTE.alarm500 : PALETTE.emerald400;
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 6, 6, W - 12, H - 12, 16);
  ctx.stroke();

  ctx.fillStyle = closed ? PALETTE.alarm500 : PALETTE.emerald400;
  ctx.beginPath();
  ctx.arc(46, H * 0.5, 13, 0, Math.PI * 2);
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = PALETTE.textPrimary;
  ctx.font = '700 32px "JetBrains Mono", monospace';
  const mainText = closed
    ? lang === 'ru'
      ? 'КРАН ЗАКРЫТ · 90°'
      : 'VALVE CLOSED · 90°'
    : lang === 'ru'
      ? 'КРАН ОТКРЫТ · НОРМА'
      : 'VALVE OPEN · OK';
  ctx.fillText(mainText, 78, H * 0.42, W - 98);

  ctx.fillStyle = closed ? '#FCA5A5' : PALETTE.emerald400;
  ctx.font = '600 17px "JetBrains Mono", monospace';
  const subText = closed
    ? lang === 'ru'
      ? 'WLS4 · ЛОКАЛЬНО · <10 мс · БЕЗ ОБЛАКА'
      : 'WLS4 · LOCAL · <10 ms · NO CLOUD'
    : lang === 'ru'
      ? 'WLS4 Ø20 ММ · ДЕЖУРНЫЙ РЕЖИМ'
      : 'WLS4 Ø20 MM · ARMED STANDBY';
  ctx.fillText(subText, 78, H * 0.75, W - 98);
}

export interface ValveBadgeDrawParams {
  closed: boolean;
  lang: Lang;
}

export interface ValveBadgeTextureHandle {
  texture: THREE.CanvasTexture;
  update(closed: boolean, lang: Lang): void;
  update(params: ValveBadgeDrawParams): void;
  dispose: () => void;
}

export function createValveBadgeTexture(): ValveBadgeTextureHandle {
  const canvas = createCanvas(512, 128);
  const ctx = canvas.getContext('2d')!;
  drawValveBadge(ctx, false, 'ru');
  const texture = finalizeTexture(canvas, { srgb: true, repeat: false, anisotropy: 4 });

  function update(closed: boolean, lang: Lang): void;
  function update(params: ValveBadgeDrawParams): void;
  function update(closedOrParams: boolean | ValveBadgeDrawParams, maybeLang?: Lang): void {
    const closed = typeof closedOrParams === 'boolean' ? closedOrParams : closedOrParams.closed;
    const lang: Lang =
      typeof closedOrParams === 'boolean' ? (maybeLang ?? 'ru') : closedOrParams.lang;
    drawValveBadge(ctx, closed, lang);
    texture.needsUpdate = true;
  }

  return {
    texture,
    update,
    dispose: () => {
      texture.dispose();
    },
  };
}

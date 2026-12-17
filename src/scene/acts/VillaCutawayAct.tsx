import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ACT_PRESENCE_RANGES } from '../../data/acts';
import { SCENARIOS, getEffectiveTrackIntensity } from '../../data/scenarios';
import { worldStore } from '../../state/worldStore';
import { PALETTE } from '../palette';
import { createCanPulseMaterial, createWaterMaterial } from '../shaders';
import type { SceneTexturePack } from '../textures';

export interface VillaCutawayActProps {
  scrollProgressRef: MutableRefObject<number>;
  textures: SceneTexturePack;
  reducedMotion: boolean;
  isMobile?: boolean;
}

const TEMP_COLOR = new THREE.Color();
const TARGET_LIGHT_COLOR = new THREE.Color();
const TARGET_SKY_COLOR = new THREE.Color();
const ALARM_COLOR = new THREE.Color(PALETTE.alarm500);
const WARM_GOLD = new THREE.Color(PALETTE.warm400);
const CYAN_COLOR = new THREE.Color(PALETTE.cyan400);

function normalizeForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
  if (nonIndexed !== geo) {
    geo.dispose();
  }
  if (!nonIndexed.getAttribute('normal')) {
    nonIndexed.computeVertexNormals();
  }
  if (!nonIndexed.getAttribute('uv')) {
    const count = nonIndexed.getAttribute('position').count;
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  for (const key of Object.keys(nonIndexed.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      nonIndexed.deleteAttribute(key);
    }
  }
  return nonIndexed;
}

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map(normalizeForMerge);
  const merged = mergeGeometries(normalized, false);
  for (const part of normalized) {
    part.dispose();
  }
  if (!merged) {
    return new THREE.BoxGeometry(0.01, 0.01, 0.01);
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Creates a translated BoxGeometry with world-proportional UVs per face
 * so architectural slabs, walls, and millwork have uniform PBR texture density.
 */
function boxPart(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  uvScale = 0.35,
  rotY = 0,
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  // BoxGeometry face order: +X (d,h), -X (d,h), +Y (w,d), -Y (w,d), +Z (w,h), -Z (w,h)
  const faceDims: readonly [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let face = 0; face < 6; face++) {
    const [su, sv] = faceDims[face];
    const base = face * 4;
    for (let i = 0; i < 4; i++) {
      uv.setXY(base + i, uv.getX(base + i) * su * uvScale, uv.getY(base + i) * sv * uvScale);
    }
  }
  uv.needsUpdate = true;
  if (rotY !== 0) {
    geo.rotateY(rotY);
  }
  geo.translate(x, y, z);
  return geo;
}

function cylPart(
  rt: number,
  rb: number,
  h: number,
  segs: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(rt, rb, h, segs);
  if (rx !== 0) geo.rotateX(rx);
  if (ry !== 0) geo.rotateY(ry);
  if (rz !== 0) geo.rotateZ(rz);
  geo.translate(x, y, z);
  return geo;
}

function spherePart(
  radius: number,
  x: number,
  y: number,
  z: number,
  sx = 1,
  sy = 1,
  sz = 1,
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, 12, 10);
  if (sx !== 1 || sy !== 1 || sz !== 1) {
    geo.scale(sx, sy, sz);
  }
  geo.translate(x, y, z);
  return geo;
}

function ringPart(
  innerR: number,
  outerR: number,
  x: number,
  y: number,
  z: number,
  rx = -Math.PI / 2,
): THREE.BufferGeometry {
  const geo = new THREE.RingGeometry(innerR, outerR, 36);
  if (rx !== 0) geo.rotateX(rx);
  geo.translate(x, y, z);
  return geo;
}

export function VillaCutawayAct({
  scrollProgressRef,
  textures,
  reducedMotion,
}: VillaCutawayActProps) {
  // InstancedMesh refs
  const mullionsRef = useRef<THREE.InstancedMesh>(null);
  const slatsRef = useRef<THREE.InstancedMesh>(null);
  const stairTreadsRef = useRef<THREE.InstancedMesh>(null);
  const stairLedsRef = useRef<THREE.InstancedMesh>(null);

  // Dynamic material & visibility refs (zero React re-renders per frame)
  const coveMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const stairLedMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const dinTeaserGroupRef = useRef<THREE.Group>(null);
  const act6GroupRef = useRef<THREE.Group>(null);

  // Act 6 individual proxy layer refs
  const proxyLightingRef = useRef<THREE.Group>(null);
  const proxyClimateRef = useRef<THREE.Group>(null);
  const proxyCurtainsRef = useRef<THREE.Group>(null);
  const proxySecurityRef = useRef<THREE.Group>(null);
  const proxyMultiroomRef = useRef<THREE.Group>(null);
  const proxyPanelRef = useRef<THREE.Group>(null);
  const proxyCurtainMeshRef = useRef<THREE.Mesh>(null);
  const proxyMultiroomMeshRef = useRef<THREE.Mesh>(null);
  const proxySecurityBeaconMatRef = useRef<THREE.MeshBasicMaterial>(null);

  // Damped scalar state for smooth transitions
  const animState = useRef({
    coveIntensity: SCENARIOS.evening.coveIntensity,
    trackIntensity: SCENARIOS.evening.trackIntensity,
    warmIntensity: 0.85,
    alarmMix: 0,
    time: 0,
    lightColor: new THREE.Color(SCENARIOS.evening.lightHex),
    skyColor: new THREE.Color(SCENARIOS.evening.skyHorizonHex),
  });

  // 1. Custom GLSL shaders (disposed on unmount)
  const waterMaterial = useMemo(() => createWaterMaterial(), []);
  const dinTeaserPulseMat = useMemo(() => createCanPulseMaterial(PALETTE.cyan400), []);

  // 2. Merged architectural geometries (1 draw call per PBR material!)
  const geometries = useMemo(() => {
    // --- A. Concrete / Architectural Microcement Shell (1 DC) ---
    const concreteParts: THREE.BufferGeometry[] = [
      // Left sub-foundation plinth under living room + terrace (STRICTLY X <= +1.8)
      boxPart(9.3, 3.16, 14.8, -2.85, -1.94, 1.8, 0.22),
      // Right sunken basement floor plinth (X in [+1.8, +7.35], Z in [+1.25, +7.8])
      boxPart(5.55, 0.36, 6.55, 4.575, -3.38, 4.525, 0.25),
      // Right basement rear technical room wall (front face at Z = +1.78, flush behind DinCabinetAct at Z = +1.80)
      boxPart(5.2, 2.98, 0.28, 4.4, -1.71, 1.64, 0.3),
      // Right basement east wall
      boxPart(0.28, 2.98, 3.45, 6.86, -1.71, 3.28, 0.3),
      // Basement technical recessed floor curb / cable trench border
      boxPart(2.6, 0.08, 0.72, 4.4, -3.16, 2.12, 0.4),

      // Main ground-floor slab (Y in [-0.24, 0.0], X in [-7.05, +7.05], Z in [-5.5, +5.05])
      boxPart(14.1, 0.24, 10.55, 0.0, -0.12, -0.225, 0.24),

      // Terrace concrete coping surround (STRICTLY X in [-7.5, +1.8], Z in [+5.0, +9.2])
      // South coping beam beyond infinity pool
      boxPart(9.3, 0.34, 0.34, -2.85, -0.19, 9.03, 0.3),
      // West coping edge
      boxPart(0.75, 0.34, 4.2, -7.125, -0.19, 7.1, 0.3),
      // East retaining edge at X = +1.8 (separates terrace from sunken basement cutaway)
      boxPart(0.36, 0.36, 4.2, 1.62, -0.20, 7.1, 0.3),
      // Deck apron concrete sub-slab under teak decking (Z in [+5.0, +6.25])
      boxPart(9.3, 0.30, 1.25, -2.85, -0.21, 5.625, 0.26),

      // North rear main exterior wall (Z in [-5.5, -5.22], full 2 stories Y in [0, 6.3])
      boxPart(14.0, 6.3, 0.28, 0.0, 3.15, -5.36, 0.25),
      // West exterior wall piers framing the massive double-height panoramic window (Z in [-3.3, +4.6])
      boxPart(0.28, 6.3, 2.2, -6.86, 3.15, -4.4, 0.28),
      boxPart(0.28, 6.3, 0.42, -6.86, 3.15, 4.79, 0.28),
      boxPart(0.28, 0.22, 7.9, -6.86, 0.11, 0.65, 0.28),
      boxPart(0.28, 0.28, 7.9, -6.86, 6.16, 0.65, 0.28),
      // East exterior wall (X in [+6.72, +7.0], Y in [0, 6.3], Z in [-5.5, +5.0])
      boxPart(0.28, 6.3, 10.5, 6.86, 3.15, -0.25, 0.25),

      // Ground-floor partition wall behind Act 4 MiMiPanel (front face Z = -0.09, clean clearance behind MiMiPanelAct wall)
      boxPart(4.17, 3.22, 0.24, 4.635, 1.61, -0.21, 0.32),
      // Structural spine pier supporting staircase & mezzanine at X = +2.50
      boxPart(0.24, 3.22, 2.4, 2.52, 1.61, -1.25, 0.32),

      // Second-floor slab — Right wing (Master Suite: X in [+1.8, +7.05], Z in [-5.5, +5.05])
      boxPart(5.25, 0.24, 10.55, 4.425, 3.30, -0.225, 0.25),
      // Second-floor cantilevered mezzanine walkway over living room back (X in [-6.8, +1.8], Z in [-5.3, -3.15])
      boxPart(8.6, 0.22, 2.15, -2.5, 3.31, -4.225, 0.26),
      // Second-floor partition wall between mezzanine gallery and master bedroom (X = +1.88, rear portion)
      boxPart(0.18, 2.8, 3.6, 1.88, 4.82, -3.45, 0.32),

      // Main cantilevered roof slab (Y in [+6.22, +6.58], X in [-7.45, +7.45], Z in [-5.75, +5.55])
      boxPart(14.9, 0.36, 11.3, 0.0, 6.40, -0.10, 0.22),
      // Recessed roof parapet perimeter walls for museum-grade architectural silhouette
      boxPart(14.9, 0.22, 0.28, 0.0, 6.69, -5.61, 0.25),
      boxPart(0.28, 0.22, 11.3, -7.31, 6.69, -0.10, 0.25),
      boxPart(0.28, 0.22, 11.3, 7.31, 6.69, -0.10, 0.25),
      boxPart(14.9, 0.14, 0.24, 0.0, 6.65, 5.43, 0.25),

      // Architectural terrace concrete planters (left & center edge, strictly X <= +1.4)
      boxPart(0.85, 0.44, 0.85, -6.95, 0.18, 5.65, 0.4),
      boxPart(0.75, 0.38, 0.75, 1.15, 0.15, 5.62, 0.4),
    ];

    // --- B. Dark Obsidian Cutaway Section Caps, Pool Basin & Shadow-Gap Baseboards (1 DC) ---
    const cutawayParts: THREE.BufferGeometry[] = [
      // South cutaway crisp architectural edges on slabs & walls (Z = +5.055)
      boxPart(14.12, 0.25, 0.04, 0.0, -0.12, 5.06, 0.5),
      boxPart(5.26, 0.25, 0.04, 4.425, 3.30, 5.06, 0.5),
      boxPart(14.92, 0.37, 0.04, 0.0, 6.40, 5.56, 0.5),
      boxPart(0.30, 6.32, 0.04, -6.86, 3.15, 5.02, 0.5),
      boxPart(0.30, 6.32, 0.04, 6.86, 3.15, 5.02, 0.5),
      boxPart(0.30, 3.00, 0.04, 6.86, -1.71, 5.02, 0.5),
      // Clean retaining wall cutaway cap at X = +1.805 facing the sunken basement
      boxPart(0.04, 3.24, 4.22, 1.81, -1.64, 7.1, 0.5),
      boxPart(0.04, 3.16, 3.75, 1.81, -1.80, 3.15, 0.5),
      // Dark infinity pool basin floor & inner walls (X in [-6.75, +1.45], Z in [+6.25, +8.86])
      boxPart(8.2, 0.08, 2.65, -2.65, -0.34, 7.55, 0.4),
      boxPart(8.2, 0.32, 0.06, -2.65, -0.19, 6.26, 0.4),
      boxPart(8.2, 0.32, 0.06, -2.65, -0.19, 8.85, 0.4),
      boxPart(0.06, 0.32, 2.65, -6.74, -0.19, 7.55, 0.4),
      boxPart(0.06, 0.32, 2.65, 1.44, -0.19, 7.55, 0.4),
      // Shadow-gap baseboards (ground & 2nd floor)
      boxPart(13.6, 0.06, 0.05, 0.0, 0.03, -5.20, 0.5),
      boxPart(4.8, 0.06, 0.05, 4.3, 3.45, -5.20, 0.5),
      boxPart(0.05, 0.06, 9.8, 6.70, 3.45, -0.25, 0.5),
      // Recessed kitchen tall matte-obsidian cabinetry (X in [-0.55, +2.05], Z in [-5.20, -4.62])
      boxPart(2.6, 0.92, 0.58, 0.75, 0.46, -4.91, 0.4),
      boxPart(2.6, 1.54, 0.58, 0.75, 2.45, -4.91, 0.4),
      boxPart(0.55, 3.22, 0.60, -0.28, 1.61, -4.90, 0.4),
      boxPart(0.55, 3.22, 0.60, 1.78, 1.61, -4.90, 0.4),
      // Basement technical room floor mat / cable channel cover
      boxPart(5.0, 0.03, 5.4, 4.35, -3.185, 4.2, 0.4),
      // Planter soil inserts
      boxPart(0.74, 0.06, 0.74, -6.95, 0.38, 5.65, 0.5),
      boxPart(0.64, 0.06, 0.64, 1.15, 0.32, 5.62, 0.5),
    ];

    // --- C. Warm Architectural Oak Woodwork (1 DC, parquet PBR maps) ---
    const woodParts: THREE.BufferGeometry[] = [
      // Terrace hardwood teak decking apron (STRICTLY X in [-7.42, +1.55], Z in [+5.02, +6.25])
      boxPart(8.95, 0.06, 1.22, -2.94, -0.02, 5.63, 0.45),
      // Terrace west deck strip beside pool
      boxPart(0.66, 0.06, 2.65, -7.09, -0.02, 7.56, 0.45),
      // Ground-floor right-wing gallery oak floor (X in [+1.8, +6.72], Z in [-5.2, +4.98])
      boxPart(4.92, 0.03, 10.18, 4.26, 0.015, -0.11, 0.42),
      // Second-floor master suite oak floor (X in [+1.85, +6.72], Z in [-5.2, +4.95])
      boxPart(4.87, 0.04, 10.15, 4.285, 3.44, -0.125, 0.42),
      // Second-floor mezzanine oak floor (X in [-6.72, +1.85], Z in [-5.2, -3.18])
      boxPart(8.57, 0.04, 2.02, -2.435, 3.44, -4.19, 0.42),
      // Mezzanine architectural bookshelf frame & 4 shelves (X in [-5.2, -1.4], Z = -5.06)
      boxPart(3.8, 0.05, 0.34, -3.3, 3.95, -5.04, 0.6),
      boxPart(3.8, 0.05, 0.34, -3.3, 4.55, -5.04, 0.6),
      boxPart(3.8, 0.05, 0.34, -3.3, 5.15, -5.04, 0.6),
      boxPart(3.8, 0.05, 0.34, -3.3, 5.75, -5.04, 0.6),
      boxPart(0.06, 2.35, 0.34, -5.18, 4.65, -5.04, 0.6),
      boxPart(0.06, 2.35, 0.34, -3.30, 4.65, -5.04, 0.6),
      boxPart(0.06, 2.35, 0.34, -1.42, 4.65, -5.04, 0.6),
      // Master suite floating bedside nightstands
      boxPart(0.62, 0.24, 0.46, 2.74, 3.84, -4.78, 0.7),
      boxPart(0.62, 0.24, 0.46, 5.86, 3.84, -4.78, 0.7),
      // Master bed oak plinth
      boxPart(2.38, 0.16, 2.34, 4.30, 3.56, -3.65, 0.55),
      // Walk-in wardrobe oak shelving carcass (east wall 2nd floor, X in [+6.08, +6.68])
      boxPart(0.56, 2.66, 3.6, 6.38, 4.79, 0.85, 0.5),
      // Two terrace minimalist teak sun lounger bases (on deck apron, X in [-5.6, -2.4])
      boxPart(0.76, 0.10, 1.02, -5.2, 0.18, 5.65, 0.6, 0.12),
      boxPart(0.76, 0.10, 1.02, -3.8, 0.18, 5.65, 0.6, -0.06),
      // Terrace low teak coffee table
      boxPart(0.55, 0.06, 0.55, -4.5, 0.24, 5.65, 0.7),
    ];

    // --- D. Dark Marble / Travertine Accents (1 DC, marble PBR maps) ---
    const marbleParts: THREE.BufferGeometry[] = [
      // Kitchen waterfall island monolith (X in [-0.35, +1.85], Y in [0, 0.94], Z in [-4.30, -3.45])
      boxPart(2.2, 0.10, 0.88, 0.75, 0.89, -3.88, 0.45),
      boxPart(0.10, 0.86, 0.88, -0.30, 0.43, -3.88, 0.45),
      boxPart(0.10, 0.86, 0.88, 1.80, 0.43, -3.88, 0.45),
      boxPart(2.02, 0.78, 0.78, 0.75, 0.47, -3.88, 0.45),
      // Kitchen recessed backsplash wall niche (X in [0.0, +1.5], Y in [0.92, 1.68], Z = -4.96)
      boxPart(1.52, 0.78, 0.08, 0.75, 1.30, -5.12, 0.5),
      // Master suite nightstand marble tops
      boxPart(0.64, 0.03, 0.48, 2.74, 3.975, -4.78, 0.7),
      boxPart(0.64, 0.03, 0.48, 5.86, 3.975, -4.78, 0.7),
      // Master suite architectural marble hearth/console along south-east corner
      boxPart(1.8, 0.42, 0.44, 4.30, 3.67, 2.45, 0.55),
    ];

    // --- E. Anodized Brushed Aluminum & Architectural Metal Trim (1 DC) ---
    const metalParts: THREE.BufferGeometry[] = [
      // Cantilevered staircase structural steel stringer beam (along X = +2.44)
      boxPart(0.08, 0.24, 4.35, 2.44, 1.82, 0.28, 0.5),
      // Mezzanine glass balustrade base clamp rail (Z = -3.18)
      boxPart(8.56, 0.06, 0.06, -2.43, 3.49, -3.18, 0.8),
      // Second-floor balcony south rail clamp (X in [+1.85, +6.72], Z = +4.92)
      boxPart(4.86, 0.05, 0.06, 4.28, 3.48, 4.92, 0.8),
      // West panoramic window top & bottom aluminum tracks
      boxPart(0.08, 0.07, 7.9, -6.82, 0.24, 0.65, 0.7),
      boxPart(0.08, 0.07, 7.9, -6.82, 6.00, 0.65, 0.7),
      // South facade roof aluminum fascia trim
      boxPart(14.8, 0.05, 0.06, 0.0, 6.23, 5.00, 0.6),
      // 3 kitchen bar stool dark metal bases & stems
      ...([-0.02, 0.75, 1.52] as const).flatMap((sx) => [
        cylPart(0.18, 0.20, 0.03, 12, sx, 0.025, -3.16),
        cylPart(0.025, 0.025, 0.64, 8, sx, 0.35, -3.16),
      ]),
      // 4 terrace architectural bollard lamp columns (strictly X <= +1.4)
      ...([-6.3, -3.8, -1.2, 1.35] as const).map((bx) =>
        cylPart(0.055, 0.065, 0.58, 10, bx, 0.28, 6.18),
      ),
      // Sun lounger slim legs
      ...([-5.5, -4.9, -4.1, -3.5] as const).flatMap((lx) => [
        cylPart(0.018, 0.018, 0.14, 6, lx, 0.08, 5.25),
        cylPart(0.018, 0.018, 0.14, 6, lx, 0.08, 6.02),
      ]),
      // Master suite wardrobe thin vertical aluminum frame dividers
      boxPart(0.03, 2.66, 0.04, 6.08, 4.79, -0.92, 0.8),
      boxPart(0.03, 2.66, 0.04, 6.08, 4.79, 0.28, 0.8),
      boxPart(0.03, 2.66, 0.04, 6.08, 4.79, 1.48, 0.8),
      boxPart(0.03, 2.66, 0.04, 6.08, 4.79, 2.64, 0.8),
    ];

    // --- F. Soft Architectural Upholstery, Linen & Landscape Foliage (1 DC) ---
    const fabricParts: THREE.BufferGeometry[] = [
      // Master bed mattress & tailored duvet
      boxPart(2.22, 0.26, 2.16, 4.30, 3.77, -3.62, 0.5),
      // Folded throw blanket at foot of bed
      boxPart(2.26, 0.08, 0.68, 4.30, 3.92, -2.86, 0.5),
      // Plush upholstered headboard panel
      boxPart(2.54, 0.96, 0.14, 4.30, 4.18, -4.88, 0.5),
      // 4 plump pillows (slightly sculpted spheres/boxes)
      boxPart(0.68, 0.18, 0.36, 3.82, 4.00, -4.52, 0.8),
      boxPart(0.68, 0.18, 0.36, 4.78, 4.00, -4.52, 0.8),
      boxPart(0.50, 0.16, 0.22, 3.88, 3.98, -4.24, 0.8),
      boxPart(0.50, 0.16, 0.22, 4.72, 3.98, -4.24, 0.8),
      // Master suite sculptural lounge chair (X = +3.1, Z = +1.3)
      boxPart(0.84, 0.32, 0.82, 3.10, 3.68, 1.35, 0.6, 0.35),
      boxPart(0.84, 0.52, 0.22, 2.98, 4.02, 1.06, 0.6, 0.35),
      // Master bedroom woven area rug
      boxPart(3.8, 0.02, 3.4, 4.30, 3.465, -3.10, 0.4),
      // 3 kitchen bar stool upholstered seats & curved low backs
      ...([-0.02, 0.75, 1.52] as const).flatMap((sx) => [
        cylPart(0.20, 0.18, 0.08, 12, sx, 0.68, -3.16),
        boxPart(0.34, 0.18, 0.06, sx, 0.80, -3.00, 0.8),
      ]),
      // Terrace sun lounger cushions + angled headrests
      boxPart(0.68, 0.09, 0.94, -5.2, 0.27, 5.65, 0.6, 0.12),
      boxPart(0.68, 0.09, 0.94, -3.8, 0.27, 5.65, 0.6, -0.06),
      // Minimalist sculpted architectural greenery in terrace planters (matte dark olive-charcoal)
      spherePart(0.36, -6.95, 0.78, 5.65, 1.0, 1.25, 1.0),
      spherePart(0.24, -6.78, 0.62, 5.72, 1.0, 1.1, 1.0),
      spherePart(0.30, 1.15, 0.68, 5.62, 1.0, 1.3, 1.0),
    ];

    // --- G. Warm Brushed Brass / Champagne Accents (1 DC) ---
    const brassParts: THREE.BufferGeometry[] = [
      // Kitchen island linear suspended brass pendant bar + 2 slender drop rods
      boxPart(1.88, 0.05, 0.06, 0.75, 2.38, -3.88, 0.8),
      cylPart(0.008, 0.008, 0.88, 6, 0.05, 2.82, -3.88),
      cylPart(0.008, 0.008, 0.88, 6, 1.45, 2.82, -3.88),
      // Minimalist brass kitchen faucet arch
      cylPart(0.015, 0.018, 0.34, 8, 0.75, 1.11, -4.08),
      boxPart(0.03, 0.03, 0.18, 0.75, 1.27, -3.99, 0.8),
      // 2nd-floor floating cylindrical brass bedside wall sconces
      cylPart(0.04, 0.04, 0.36, 10, 2.74, 4.46, -5.06),
      cylPart(0.04, 0.04, 0.36, 10, 5.86, 4.46, -5.06),
      // Master suite brass side table next to lounge chair
      cylPart(0.24, 0.24, 0.025, 14, 3.85, 3.92, 1.55),
      cylPart(0.022, 0.03, 0.48, 8, 3.85, 3.68, 1.55),
      // 4 terrace bollard brass caps
      ...([-6.3, -3.8, -1.2, 1.35] as const).map((bx) =>
        cylPart(0.062, 0.062, 0.04, 10, bx, 0.59, 6.18),
      ),
    ];

    // --- H. Single-Pass Architectural Glass (NO transmission! 1 DC) ---
    const glassParts: THREE.BufferGeometry[] = [
      // West panoramic double-height glazing (X = -6.82, Y in [0.24, 6.00], Z in [-3.3, +4.6])
      boxPart(0.025, 5.74, 7.86, -6.82, 3.12, 0.65, 0.25),
      // Second-floor south panoramic glazing (Master Suite front bay, Z = +4.92)
      boxPart(4.82, 2.72, 0.025, 4.28, 4.82, 4.92, 0.25),
      // Second-floor mezzanine frameless glass balustrade (Z = -3.18)
      boxPart(8.56, 1.04, 0.025, -2.43, 4.02, -3.18, 0.3),
      // Cantilevered staircase sloped glass guard rail (along X = +1.54)
      (() => {
        const g = new THREE.BoxGeometry(0.025, 1.02, 4.2);
        g.rotateX(-0.67);
        g.translate(1.54, 2.34, 0.28);
        return g;
      })(),
    ];

    // --- I. Warm Cove LED Channels, Bookshelf LEDs, Pendant & Bollard Halos (1 DC) ---
    const coveParts: THREE.BufferGeometry[] = [
      // Double-height atrium ceiling perimeter cove (Y = +6.19)
      boxPart(8.4, 0.035, 0.06, -2.4, 6.19, -5.12, 0.5),
      boxPart(0.06, 0.035, 9.8, -6.66, 6.19, -0.25, 0.5),
      boxPart(8.4, 0.035, 0.06, -2.4, 6.19, 4.78, 0.5),
      // Ground-floor right-wing & kitchen ceiling cove (Y = +3.19)
      boxPart(4.6, 0.03, 0.05, 4.35, 3.19, -0.02, 0.5),
      boxPart(0.05, 0.03, 4.8, 6.66, 3.19, 2.35, 0.5),
      // Kitchen under-cabinet LED wash strip
      boxPart(1.50, 0.025, 0.04, 0.75, 1.67, -4.92, 0.5),
      // Kitchen linear pendant glowing diffuser strip
      boxPart(1.82, 0.025, 0.04, 0.75, 2.345, -3.88, 0.5),
      // Mezzanine bookshelf recessed shelf LEDs (4 tiers)
      boxPart(3.68, 0.018, 0.025, -3.3, 3.92, -5.12, 0.5),
      boxPart(3.68, 0.018, 0.025, -3.3, 4.52, -5.12, 0.5),
      boxPart(3.68, 0.018, 0.025, -3.3, 5.12, -5.12, 0.5),
      boxPart(3.68, 0.018, 0.025, -3.3, 5.72, -5.12, 0.5),
      // 2nd-floor Master Suite ceiling perimeter cove (Y = +6.19)
      boxPart(4.65, 0.035, 0.06, 4.28, 6.19, -5.12, 0.5),
      boxPart(4.65, 0.035, 0.06, 4.28, 6.19, 4.78, 0.5),
      boxPart(0.06, 0.035, 9.8, 6.66, 6.19, -0.15, 0.5),
      // 2nd-floor headboard indirect backlit strip & bedside sconce lenses
      boxPart(2.58, 0.03, 0.03, 4.30, 4.68, -4.98, 0.5),
      cylPart(0.046, 0.046, 0.06, 10, 2.74, 4.66, -5.06),
      cylPart(0.046, 0.046, 0.06, 10, 5.86, 4.66, -5.06),
      // Master wardrobe vertical LED light strips
      boxPart(0.025, 2.52, 0.025, 6.12, 4.79, -0.32, 0.5),
      boxPart(0.025, 2.52, 0.025, 6.12, 4.79, 0.88, 0.5),
      boxPart(0.025, 2.52, 0.025, 6.12, 4.79, 2.08, 0.5),
      // 4 terrace bollard lamp warm diffuser rings
      ...([-6.3, -3.8, -1.2, 1.35] as const).map((bx) =>
        cylPart(0.058, 0.058, 0.09, 10, bx, 0.525, 6.18),
      ),
      // Infinity pool subtle underwater perimeter strip (strictly X in [-6.6, +1.3])
      boxPart(7.9, 0.03, 0.03, -2.65, -0.14, 6.30, 0.5),
    ];

    // --- J. Act 6 Lightweight Configurator Proxy Layers (strictly <= 1 DC each, visible only >= 0.84) ---
    const proxyLightingGeo = mergeParts([
      // Glowing DALI track accents across living room, kitchen, and master suite
      boxPart(4.8, 0.07, 0.09, -3.2, 6.08, -1.5, 0.5),
      boxPart(4.8, 0.07, 0.09, -3.2, 6.08, 1.4, 0.5),
      boxPart(3.4, 0.07, 0.09, 4.3, 6.08, -1.6, 0.5),
      boxPart(3.4, 0.07, 0.09, 4.3, 3.12, 1.8, 0.5),
      // Glowing light pools on floor
      ringPart(0.35, 1.65, -3.2, 0.05, -0.6),
      ringPart(0.30, 1.25, 4.3, 3.48, -1.6),
    ]);

    // Serpentine floor heat + HVAC cyan strips for Act 6 climate proxy
    const proxyClimateFloorParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const z = -2.8 + i * 0.95;
      proxyClimateFloorParts.push(boxPart(5.2, 0.025, 0.08, -2.8, 0.055, z, 0.5));
    }
    for (let i = 0; i < 4; i++) {
      const z = -3.2 + i * 1.1;
      proxyClimateFloorParts.push(boxPart(3.4, 0.025, 0.08, 4.2, 3.485, z, 0.5));
    }
    const proxyClimateFloorGeo = mergeParts(proxyClimateFloorParts);

    const proxyClimateHvacGeo = mergeParts([
      boxPart(4.6, 0.06, 0.16, -3.0, 5.95, -4.4, 0.5),
      boxPart(3.6, 0.06, 0.16, 4.3, 5.95, -4.6, 0.5),
      // Curved downward airflow ribbons
      boxPart(0.14, 2.2, 0.04, -4.4, 4.6, -3.9, 0.5),
      boxPart(0.14, 2.2, 0.04, -2.0, 4.6, -3.9, 0.5),
      boxPart(0.14, 1.6, 0.04, 4.3, 5.0, -4.2, 0.5),
    ]);

    const proxyCurtainsGeo = mergeParts([
      // Illuminated motorized cornice rails
      boxPart(0.12, 0.08, 7.6, -6.48, 5.98, 0.65, 0.5),
      boxPart(4.7, 0.08, 0.12, 4.28, 6.04, 4.78, 0.5),
      // Translucent architectural drape proxy panels
      boxPart(0.06, 5.65, 2.2, -6.45, 3.05, -2.0, 0.5),
      boxPart(0.06, 5.65, 2.2, -6.45, 3.05, 3.3, 0.5),
      boxPart(1.3, 2.55, 0.06, 2.55, 4.75, 4.75, 0.5),
      boxPart(1.3, 2.55, 0.06, 6.00, 4.75, 4.75, 0.5),
    ]);

    const proxySecurityGeo = mergeParts([
      // Perimeter rooftop & terrace corner beacons
      spherePart(0.16, -7.1, 6.85, 5.2),
      spherePart(0.16, 7.1, 6.85, 5.2),
      spherePart(0.16, -7.1, 6.85, -5.3),
      spherePart(0.16, 7.1, 6.85, -5.3),
      // WLS4 wet-zone marker ring at real bathroom node (+2.8, +0.06, +3.6)
      ringPart(0.28, 0.48, 2.8, 0.08, 3.6),
      spherePart(0.14, 2.8, 0.22, 3.6),
      // Basement UPS / DIN cabinet security halo frame at (+4.4, -1.55, +2.40)
      boxPart(2.05, 0.05, 0.05, 4.4, -0.35, 2.40, 0.5),
      boxPart(2.05, 0.05, 0.05, 4.4, -2.75, 2.40, 0.5),
      boxPart(0.05, 2.45, 0.05, 3.38, -1.55, 2.40, 0.5),
      boxPart(0.05, 2.45, 0.05, 5.42, -1.55, 2.40, 0.5),
    ]);

    const proxyMultiroomGeo = mergeParts([
      // Concentric acoustic wave rings over living room & master suite
      ringPart(0.45, 0.56, -2.6, 4.2, -0.8),
      ringPart(1.05, 1.16, -2.6, 4.2, -0.8),
      ringPart(1.65, 1.76, -2.6, 4.2, -0.8),
      ringPart(0.35, 0.45, 4.3, 5.4, -2.2),
      ringPart(0.85, 0.95, 4.3, 5.4, -2.2),
      // TV zone warm wall halo
      boxPart(2.3, 1.35, 0.04, -3.2, 2.05, -4.72, 0.5),
    ]);

    const proxyPanelGeo = mergeParts([
      // Warm amber MiMiPanel frame beacon at (+4.05, +1.85, +0.06)
      boxPart(0.82, 0.58, 0.06, 4.05, 1.85, 0.06, 0.5),
      ringPart(0.45, 0.55, 4.05, 1.85, 0.12, 0),
      // Vertical CAN backbone highlight link down to basement DIN proxy
      boxPart(0.06, 3.35, 0.06, 4.25, 0.12, 1.38, 0.5),
    ]);

    // --- K. DIN Cabinet Teaser Proxy (visible ONLY outside Act 3: p < 0.26 || p > 0.66) ---
    const dinTeaserBodyGeo = mergeParts([
      // Enclosure cabinet matching DinCabinetAct footprint: X=4.4, Y=-1.55, Z in [1.80, 2.35]
      boxPart(1.85, 2.25, 0.55, 4.4, -1.55, 2.075, 0.5),
      // Beveled front frame border
      boxPart(1.88, 0.08, 0.06, 4.4, -0.45, 2.36, 0.5),
      boxPart(1.88, 0.08, 0.06, 4.4, -2.65, 2.36, 0.5),
      boxPart(0.08, 2.25, 0.06, 3.50, -1.55, 2.36, 0.5),
      boxPart(0.08, 2.25, 0.06, 5.30, -1.55, 2.36, 0.5),
      // Internal DIN rail silhouettes visible behind front cutout
      boxPart(1.52, 0.34, 0.12, 4.4, -1.08, 2.32, 0.5),
      boxPart(1.52, 0.34, 0.12, 4.4, -1.96, 2.32, 0.5),
    ]);

    // CAN bus glowing teaser trace inside proxy cabinet
    const teaserCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(3.68, -1.08, 2.39),
      new THREE.Vector3(5.12, -1.08, 2.39),
      new THREE.Vector3(5.12, -1.52, 2.39),
      new THREE.Vector3(3.68, -1.52, 2.39),
      new THREE.Vector3(3.68, -1.96, 2.39),
      new THREE.Vector3(5.12, -1.96, 2.39),
    ]);
    const dinTeaserBusGeo = new THREE.TubeGeometry(teaserCurve, 44, 0.028, 6, false);

    // Instanced primitive geometries
    const mullionGeo = new THREE.BoxGeometry(0.055, 1.0, 0.085);
    const slatGeo = new THREE.BoxGeometry(0.055, 2.72, 0.065);
    const treadGeo = new THREE.BoxGeometry(0.94, 0.075, 0.30);
    const stairLedGeo = new THREE.BoxGeometry(0.86, 0.018, 0.032);
    const waterGeo = new THREE.PlaneGeometry(8.18, 2.58, 28, 12);
    waterGeo.rotateX(-Math.PI / 2);
    // Align vUv.y = 0 to house edge (-Z) so warm villa window reflections hug the terrace deck
    const waterUv = waterGeo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < waterUv.count; i++) {
      waterUv.setY(i, 1 - waterUv.getY(i));
    }
    waterUv.needsUpdate = true;

    return {
      concrete: mergeParts(concreteParts),
      cutaway: mergeParts(cutawayParts),
      wood: mergeParts(woodParts),
      marble: mergeParts(marbleParts),
      metal: mergeParts(metalParts),
      fabric: mergeParts(fabricParts),
      brass: mergeParts(brassParts),
      glass: mergeParts(glassParts),
      cove: mergeParts(coveParts),
      dinTeaserBody: dinTeaserBodyGeo,
      dinTeaserBus: dinTeaserBusGeo,
      mullion: mullionGeo,
      slat: slatGeo,
      tread: treadGeo,
      stairLed: stairLedGeo,
      water: waterGeo,
      proxyLighting: proxyLightingGeo,
      proxyClimateFloor: proxyClimateFloorGeo,
      proxyClimateHvac: proxyClimateHvacGeo,
      proxyCurtains: proxyCurtainsGeo,
      proxySecurity: proxySecurityGeo,
      proxyMultiroom: proxyMultiroomGeo,
      proxyPanel: proxyPanelGeo,
    };
  }, []);

  // 3. Populate InstancedMesh transforms once
  const mullionCount = 12;
  const slatCount = 24;
  const stairCount = 12;

  useEffect(() => {
    const dummy = new THREE.Object3D();

    // Panoramic window anodized mullions (West double-height wall + 2nd-floor South facade)
    if (mullionsRef.current) {
      let idx = 0;
      // 5 vertical mullions on West double-height panoramic window (X = -6.82)
      const westZs = [-3.28, -1.32, 0.65, 2.62, 4.58];
      for (const z of westZs) {
        dummy.position.set(-6.82, 3.12, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 5.76, 1);
        dummy.updateMatrix();
        mullionsRef.current.setMatrixAt(idx++, dummy.matrix);
      }
      // 4 vertical mullions on 2nd-floor South master suite facade (Z = +4.92)
      const south2Xs = [1.90, 3.50, 5.10, 6.68];
      for (const x of south2Xs) {
        dummy.position.set(x, 4.82, 4.92);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 2.74, 1);
        dummy.updateMatrix();
        mullionsRef.current.setMatrixAt(idx++, dummy.matrix);
      }
      // 3 framing slender cutaway mullions at far south edges (leaving living room + Act 4 wide open)
      const frameCols: readonly [number, number, number][] = [
        [-6.68, 3.12, 5.76],
        [1.82, 1.62, 3.18],
        [6.68, 1.62, 3.18],
      ];
      for (const [x, y, h] of frameCols) {
        dummy.position.set(x, y, 4.92);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1.1, h, 1.1);
        dummy.updateMatrix();
        mullionsRef.current.setMatrixAt(idx++, dummy.matrix);
      }
      mullionsRef.current.instanceMatrix.needsUpdate = true;
    }

    // 24 vertical decorative oak slats behind 2nd-floor master headboard (X in [+2.25, +6.35], Z = -5.16)
    if (slatsRef.current) {
      for (let i = 0; i < slatCount; i++) {
        const t = i / (slatCount - 1);
        const x = 2.25 + t * 4.10;
        dummy.position.set(x, 4.82, -5.16);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        slatsRef.current.setMatrixAt(i, dummy.matrix);
      }
      slatsRef.current.instanceMatrix.needsUpdate = true;
    }

    // 12 cantilevered floating staircase treads + 12 warm under-step LED strips
    if (stairTreadsRef.current && stairLedsRef.current) {
      for (let i = 0; i < stairCount; i++) {
        const y = 0.28 + i * 0.275;
        const z = 2.15 - i * 0.34;
        dummy.position.set(1.98, y, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        stairTreadsRef.current.setMatrixAt(i, dummy.matrix);

        dummy.position.set(1.96, y - 0.045, z + 0.12);
        dummy.updateMatrix();
        stairLedsRef.current.setMatrixAt(i, dummy.matrix);
      }
      stairTreadsRef.current.instanceMatrix.needsUpdate = true;
      stairLedsRef.current.instanceMatrix.needsUpdate = true;
    }
  }, []);

  // 4. Clean disposal of all procedurally created geometries and custom shader materials
  useEffect(() => {
    return () => {
      for (const geo of Object.values(geometries)) {
        geo.dispose();
      }
      waterMaterial.dispose();
      dinTeaserPulseMat.dispose();
    };
  }, [geometries, waterMaterial, dinTeaserPulseMat]);

  // 5. Synchronous zero-rerender animation loop
  useFrame((_state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const p = scrollProgressRef.current;
    const store = worldStore.getState();
    const sc = SCENARIOS[store.scenario];
    const isLeak = sc.leakActive;
    const lambda = reducedMotion ? 30 : isLeak ? 8.0 : 4.5;

    const st = animState.current;
    if (!reducedMotion) {
      st.time += dt;
    }

    const effectiveTrack = getEffectiveTrackIntensity(sc, store.dimmerLevel);
    const targetCove = sc.coveIntensity * (0.45 + 0.55 * store.dimmerLevel);
    st.coveIntensity = THREE.MathUtils.damp(st.coveIntensity, targetCove, lambda, dt);
    st.trackIntensity = THREE.MathUtils.damp(st.trackIntensity, effectiveTrack, lambda, dt);
    st.warmIntensity = THREE.MathUtils.damp(
      st.warmIntensity,
      Math.max(0.18, targetCove * 0.85),
      lambda,
      dt,
    );
    st.alarmMix = THREE.MathUtils.damp(st.alarmMix, isLeak ? 1 : 0, lambda, dt);

    TARGET_LIGHT_COLOR.set(sc.lightHex);
    TARGET_SKY_COLOR.set(sc.skyHorizonHex);
    st.lightColor.lerp(TARGET_LIGHT_COLOR, 1 - Math.exp(-lambda * dt));
    st.skyColor.lerp(TARGET_SKY_COLOR, 1 - Math.exp(-lambda * dt));

    // Update Cove & Stair LEDs
    const leakPulse = isLeak && !reducedMotion ? 0.65 + 0.35 * Math.sin(st.time * 7.0) : 1.0;
    const coveBrightness = THREE.MathUtils.clamp(st.coveIntensity * 1.15 * leakPulse, 0.14, 1.65);

    if (coveMatRef.current) {
      TEMP_COLOR.copy(st.lightColor).multiplyScalar(coveBrightness);
      coveMatRef.current.color.copy(TEMP_COLOR);
    }
    if (stairLedMatRef.current) {
      const stairBoost = store.scenario === 'night' ? 0.45 : coveBrightness;
      TEMP_COLOR.copy(st.lightColor).multiplyScalar(Math.max(0.22, stairBoost));
      stairLedMatRef.current.color.copy(TEMP_COLOR);
    }

    // Update Terrace Infinity Pool Water GLSL uniforms
    if (waterMaterial.uniforms.uTime) {
      waterMaterial.uniforms.uTime.value = st.time;
    }
    if (waterMaterial.uniforms.uWarmColor) {
      waterMaterial.uniforms.uWarmColor.value.copy(st.lightColor);
    }
    if (waterMaterial.uniforms.uSkyColor) {
      waterMaterial.uniforms.uSkyColor.value.copy(st.skyColor);
    }
    if (waterMaterial.uniforms.uWarmIntensity) {
      waterMaterial.uniforms.uWarmIntensity.value = st.warmIntensity;
    }

    // Toggle DIN Cabinet Teaser Proxy strictly outside DinCabinetAct range [0.26, 0.66]
    const showDinTeaser =
      p < ACT_PRESENCE_RANGES.dinCabinet[0] || p > ACT_PRESENCE_RANGES.dinCabinet[1];
    if (dinTeaserGroupRef.current) {
      dinTeaserGroupRef.current.visible = showDinTeaser;
    }
    if (showDinTeaser) {
      if (dinTeaserPulseMat.uniforms.uTime) {
        dinTeaserPulseMat.uniforms.uTime.value = st.time;
      }
      if (dinTeaserPulseMat.uniforms.uSpeed) {
        dinTeaserPulseMat.uniforms.uSpeed.value = reducedMotion ? 0 : sc.busSpeed * 0.9;
      }
      if (dinTeaserPulseMat.uniforms.uAlarmMix) {
        dinTeaserPulseMat.uniforms.uAlarmMix.value = st.alarmMix;
      }
      if (dinTeaserPulseMat.uniforms.uColor) {
        dinTeaserPulseMat.uniforms.uColor.value.set(sc.busColorHex);
      }
    }

    // Act 6 Configurator 6 Proxy Layers — STRICTLY active only when scrollProgress >= 0.84
    const inAct6 = p >= ACT_PRESENCE_RANGES.act6ProxyMin;
    if (act6GroupRef.current) {
      act6GroupRef.current.visible = inAct6;
    }
    if (inAct6) {
      const subs = store.configurator.subsystems;
      if (proxyLightingRef.current) proxyLightingRef.current.visible = subs.lighting;
      if (proxyClimateRef.current) proxyClimateRef.current.visible = subs.climate;
      if (proxyCurtainsRef.current) proxyCurtainsRef.current.visible = subs.curtains;
      if (proxySecurityRef.current) proxySecurityRef.current.visible = subs.security;
      if (proxyMultiroomRef.current) proxyMultiroomRef.current.visible = subs.multiroom;
      if (proxyPanelRef.current) proxyPanelRef.current.visible = subs.panel;

      if (!reducedMotion) {
        if (proxyCurtainMeshRef.current && subs.curtains) {
          proxyCurtainMeshRef.current.scale.z = 0.82 + 0.18 * Math.sin(st.time * 1.1);
        }
        if (proxyMultiroomMeshRef.current && subs.multiroom) {
          const pulse = 1.0 + 0.06 * Math.sin(st.time * 2.4);
          proxyMultiroomMeshRef.current.scale.set(pulse, 1, pulse);
        }
      }
      if (proxySecurityBeaconMatRef.current && subs.security) {
        const secColor = isLeak ? ALARM_COLOR : CYAN_COLOR;
        const secPulse = reducedMotion ? 1.0 : 0.72 + 0.28 * Math.sin(st.time * (isLeak ? 7 : 2.2));
        proxySecurityBeaconMatRef.current.color.copy(secColor).multiplyScalar(secPulse);
      }
    }
  });

  return (
    <group name="villa-cutaway-act">
      {/* 1. Architectural Microcement Concrete Shell (1 DC) */}
      <mesh geometry={geometries.concrete} castShadow receiveShadow>
        <meshStandardMaterial
          color="#E4EAF2"
          map={textures.microcementMap}
          roughnessMap={textures.microcementRoughness}
          bumpMap={textures.microcementBump}
          bumpScale={0.022}
          roughness={1.0}
          metalness={0.06}
        />
      </mesh>

      {/* 2. Dark Obsidian Cutaway Section Edges, Pool Basin & Shadow-Gap Baseboards (1 DC) */}
      <mesh geometry={geometries.cutaway} receiveShadow>
        <meshStandardMaterial color="#0D1118" roughness={0.86} metalness={0.12} />
      </mesh>

      {/* 3. Warm Architectural Oak Decking, Floors & Millwork (1 DC) */}
      <mesh geometry={geometries.wood} castShadow receiveShadow>
        <meshStandardMaterial
          color="#F5EBE0"
          map={textures.parquetMap}
          roughnessMap={textures.parquetRoughness}
          bumpMap={textures.parquetBump}
          bumpScale={0.018}
          roughness={1.0}
          metalness={0.04}
        />
      </mesh>

      {/* 4. Dark Marble Waterfall Kitchen Island & Accents (1 DC) */}
      <mesh geometry={geometries.marble} castShadow receiveShadow>
        <meshStandardMaterial
          color="#FFFFFF"
          map={textures.marbleMap}
          roughnessMap={textures.marbleRoughness}
          bumpMap={textures.marbleBump}
          bumpScale={0.012}
          roughness={1.0}
          metalness={0.14}
        />
      </mesh>

      {/* 5. Brushed Anodized Aluminum Trim & Fixtures (1 DC) */}
      <mesh geometry={geometries.metal} castShadow>
        <meshStandardMaterial
          color="#B8C2D1"
          map={textures.aluminumMap}
          roughnessMap={textures.aluminumRoughness}
          metalness={0.86}
          roughness={1.0}
        />
      </mesh>

      {/* 6. Soft Architectural Upholstery, Master Bed Linen & Planter Greenery (1 DC) */}
      <mesh geometry={geometries.fabric} castShadow receiveShadow>
        <meshStandardMaterial color="#3B4352" roughness={0.90} metalness={0.02} />
      </mesh>

      {/* 7. Warm Brushed Brass / Champagne Accents (1 DC) */}
      <mesh geometry={geometries.brass} castShadow>
        <meshStandardMaterial color={PALETTE.warm400} metalness={0.88} roughness={0.22} />
      </mesh>

      {/* 8. Instanced Panoramic Window Anodized Mullions (1 DC) */}
      <instancedMesh
        ref={mullionsRef}
        args={[geometries.mullion, undefined, mullionCount]}
        castShadow
      >
        <meshStandardMaterial
          color="#788292"
          map={textures.aluminumMap}
          roughnessMap={textures.aluminumRoughness}
          metalness={0.86}
          roughness={1.0}
        />
      </instancedMesh>

      {/* 9. Instanced 2nd-Floor Vertical Oak Headboard Slats (1 DC) */}
      <instancedMesh ref={slatsRef} args={[geometries.slat, undefined, slatCount]}>
        <meshStandardMaterial
          color="#E6D2BE"
          map={textures.parquetMap}
          roughnessMap={textures.parquetRoughness}
          roughness={1.0}
          metalness={0.04}
        />
      </instancedMesh>

      {/* 10. Instanced Cantilevered Staircase Oak Treads (1 DC) */}
      <instancedMesh
        ref={stairTreadsRef}
        args={[geometries.tread, undefined, stairCount]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial
          color="#F0DFCC"
          map={textures.parquetMap}
          roughnessMap={textures.parquetRoughness}
          bumpMap={textures.parquetBump}
          bumpScale={0.014}
          roughness={1.0}
          metalness={0.05}
        />
      </instancedMesh>

      {/* 11. Instanced Under-Step Warm LED Strips (1 DC) */}
      <instancedMesh ref={stairLedsRef} args={[geometries.stairLed, undefined, stairCount]}>
        <meshBasicMaterial ref={stairLedMatRef} color={PALETTE.warm500} toneMapped={false} />
      </instancedMesh>

      {/* 12. Single-Pass Architectural Glass — NO transmission (1 DC) */}
      <mesh geometry={geometries.glass}>
        <meshPhysicalMaterial
          color="#9DB6D4"
          transparent
          opacity={0.18}
          roughness={0.06}
          metalness={0.08}
          clearcoat={1.0}
          clearcoatRoughness={0.06}
          envMapIntensity={1.7}
          depthWrite={false}
        />
      </mesh>

      {/* 13. Continuous Cove LED Niches, Bookshelf LEDs & Terrace Bollard Halos (1 DC) */}
      <mesh geometry={geometries.cove}>
        <meshBasicMaterial ref={coveMatRef} color={PALETTE.warm500} toneMapped={false} />
      </mesh>

      {/* 14. Terrace Infinity Pool Water Surface — strictly X in [-6.8, +1.4], Z in [+6.25, +8.86] (1 DC) */}
      <mesh geometry={geometries.water} position={[-2.65, -0.06, 7.55]} material={waterMaterial} />

      {/* 15-16. Lightweight DIN Cabinet Teaser Proxy (visible ONLY outside Act 3: p < 0.26 || p > 0.66) */}
      <group ref={dinTeaserGroupRef} name="din-cabinet-teaser-proxy">
        <mesh geometry={geometries.dinTeaserBody} castShadow>
          <meshStandardMaterial
            color="#202631"
            map={textures.aluminumMap}
            roughnessMap={textures.aluminumRoughness}
            metalness={0.78}
            roughness={0.34}
          />
        </mesh>
        <mesh geometry={geometries.dinTeaserBus} material={dinTeaserPulseMat} />
      </group>

      {/* Act 6 Lightweight 3D Configurator Proxy Layers (strictly visible ONLY when p >= 0.84) */}
      <group ref={act6GroupRef} visible={false} name="act6-configurator-proxies">
        <group ref={proxyLightingRef}>
          <mesh geometry={geometries.proxyLighting}>
            <meshBasicMaterial
              color={WARM_GOLD}
              transparent
              opacity={0.68}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </group>

        <group ref={proxyClimateRef}>
          <mesh geometry={geometries.proxyClimateFloor}>
            <meshBasicMaterial
              color="#FF8A4C"
              transparent
              opacity={0.55}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <mesh geometry={geometries.proxyClimateHvac}>
            <meshBasicMaterial
              color={PALETTE.cyan400}
              transparent
              opacity={0.52}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </group>

        <group ref={proxyCurtainsRef}>
          <mesh ref={proxyCurtainMeshRef} geometry={geometries.proxyCurtains}>
            <meshBasicMaterial
              color="#D8C2A2"
              transparent
              opacity={0.34}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              side={THREE.DoubleSide}
            />
          </mesh>
        </group>

        <group ref={proxySecurityRef}>
          <mesh geometry={geometries.proxySecurity}>
            <meshBasicMaterial
              ref={proxySecurityBeaconMatRef}
              color={PALETTE.emerald400}
              transparent
              opacity={0.78}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </group>

        <group ref={proxyMultiroomRef}>
          <mesh ref={proxyMultiroomMeshRef} geometry={geometries.proxyMultiroom}>
            <meshBasicMaterial
              color={PALETTE.cyan400}
              transparent
              opacity={0.55}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              side={THREE.DoubleSide}
              toneMapped={false}
            />
          </mesh>
        </group>

        <group ref={proxyPanelRef}>
          <mesh geometry={geometries.proxyPanel}>
            <meshBasicMaterial
              color={PALETTE.warm400}
              transparent
              opacity={0.82}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              side={THREE.DoubleSide}
              toneMapped={false}
            />
          </mesh>
        </group>
      </group>
    </group>
  );
}

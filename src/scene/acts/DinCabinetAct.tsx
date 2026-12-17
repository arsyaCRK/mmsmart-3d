import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ACT_PRESENCE_RANGES } from '../../data/acts';
import { HARDWARE_MODULES } from '../../data/hardware';
import { SCENARIOS } from '../../data/scenarios';
import { computeCm9ExplodeFactor, worldStore } from '../../state/worldStore';
import type { HardwareId } from '../../types/domain';
import { PALETTE } from '../palette';
import { createCanPulseMaterial } from '../shaders';
import type { SceneTexturePack } from '../textures';
import { useActPresence } from '../useActPresence';

export interface DinCabinetActProps {
  scrollProgressRef: MutableRefObject<number>;
  textures: SceneTexturePack;
  reducedMotion: boolean;
}

interface ModuleLayout {
  id: HardwareId;
  atlasIndex: number;
  rail: 'top' | 'bottom';
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
}

interface LedMeta {
  moduleId: HardwareId;
  x: number;
  y: number;
  z: number;
  localX: number;
  localY: number;
  kind: 'pwr' | 'tx' | 'rx' | 'ch' | 'alarm';
  phase: number;
  freq: number;
  channelIndex: number;
}

const ATLAS_ORDER: Record<HardwareId, number> = {
  cm9: 0,
  gw5x2: 1,
  dali2: 2,
  rs485: 3,
  rhx8: 4,
  dmd4: 5,
  psu24: 6,
};

const CABINET_W = 1.85;
const CABINET_H = 2.25;
const CABINET_D = 0.55;
const TOP_RAIL_Y = 0.43;
const BOT_RAIL_Y = -0.45;
const MODULE_H = 0.49;
const MODULE_D = 0.24;
const RAIL_Z = 0.085;

function normalizeForMerge(raw: THREE.BufferGeometry, vertexColor?: THREE.Color): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  const pos = g.getAttribute('position');
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  }
  if (vertexColor) {
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      colors[i * 3] = vertexColor.r;
      colors[i * 3 + 1] = vertexColor.g;
      colors[i * 3 + 2] = vertexColor.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  } else if (g.getAttribute('color')) {
    g.deleteAttribute('color');
  }
  return g;
}

function mergeList(parts: THREE.BufferGeometry[], useColor = false): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) {
    p.dispose();
  }
  if (!merged) {
    const fallback = new THREE.BoxGeometry(0.01, 0.01, 0.01);
    return useColor ? normalizeForMerge(fallback, new THREE.Color('#ffffff')) : fallback;
  }
  return merged;
}

function makeTranslatedBox(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color?: THREE.Color,
): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(w, h, d);
  box.translate(x, y, z);
  const norm = normalizeForMerge(box, color);
  box.dispose();
  return norm;
}

function makeUvSlicedPlane(w: number, h: number, sliceIndex: number, totalSlices: number): THREE.PlaneGeometry {
  const geom = new THREE.PlaneGeometry(w, h);
  const uv = geom.getAttribute('uv');
  const u0 = sliceIndex / totalSlices;
  const u1 = (sliceIndex + 1) / totalSlices;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    uv.setX(i, u0 + u * (u1 - u0));
  }
  uv.needsUpdate = true;
  return geom;
}

function computeDoorOpenTarget(progress: number): number {
  if (progress <= 0.355) return 0;
  if (progress < 0.415) {
    const t = (progress - 0.355) / 0.06;
    return t * t * (3 - 2 * t);
  }
  if (progress <= 0.555) return 1;
  if (progress < 0.615) {
    const t = 1 - (progress - 0.555) / 0.06;
    return t * t * (3 - 2 * t);
  }
  return 0;
}

export function DinCabinetAct({ scrollProgressRef, textures, reducedMotion }: DinCabinetActProps) {
  const rootRef = useRef<THREE.Group>(null);
  const doorPivotRef = useRef<THREE.Group>(null);
  const serviceLightRef = useRef<THREE.PointLight>(null);
  const serviceStripMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const selectionOutlineRef = useRef<THREE.Mesh>(null);
  const selectionMatRef = useRef<THREE.MeshBasicMaterial>(null);

  // CM9 Exploded View layer refs
  const cm9PcbLayerRef = useRef<THREE.Group>(null);
  const cm9LightpipeLayerRef = useRef<THREE.Group>(null);
  const cm9CoverLayerRef = useRef<THREE.Group>(null);
  const cm9GuidesRef = useRef<THREE.InstancedMesh>(null);

  // Instanced refs
  const otherBodiesRef = useRef<THREE.InstancedMesh>(null);
  const screwsRef = useRef<THREE.InstancedMesh>(null);
  const ledsRef = useRef<THREE.InstancedMesh>(null);
  const pcbDarkPartsRef = useRef<THREE.InstancedMesh>(null);
  const pcbMetalPartsRef = useRef<THREE.InstancedMesh>(null);

  // Animated scalar refs (zero React re-render)
  const doorOpenRef = useRef(0);
  const explodeRef = useRef(0);
  const lastCm9ExplodeRenderedRef = useRef(-1);
  const alarmMixRef = useRef(0);

  // Reusable scratch math objects (zero per-frame GC allocations in useFrame)
  const scratch = useMemo(
    () => ({
      mat4: new THREE.Matrix4(),
      vecA: new THREE.Vector3(),
      vecB: new THREE.Vector3(),
      vecMid: new THREE.Vector3(),
      vecDir: new THREE.Vector3(),
      vecScale: new THREE.Vector3(),
      zAxis: new THREE.Vector3(0, 0, 1),
      quat: new THREE.Quaternion(),
      coverQuat: new THREE.Quaternion(),
      coverEuler: new THREE.Euler(),
      colorA: new THREE.Color(),
      colorB: new THREE.Color(),
    }),
    [],
  );

  useActPresence(rootRef, scrollProgressRef, ACT_PRESENCE_RANGES.dinCabinet);

  // Compute deterministic layout for all 7 DIN modules on 2 TH35 rails
  const { modules, cm9Module, otherModules, ledMetas, screwPositions } = useMemo(() => {
    const topList = HARDWARE_MODULES.filter((m) => m.rail === 'top');
    const botList = HARDWARE_MODULES.filter((m) => m.rail === 'bottom');

    const buildRail = (list: typeof HARDWARE_MODULES, railY: number): ModuleLayout[] => {
      const gap = 0.024;
      const usableW = 1.52;
      const totalUnits = Math.max(
        1,
        list.reduce((acc, m) => acc + m.dinUnits, 0),
      );
      const unitW = (usableW - gap * Math.max(0, list.length - 1)) / totalUnits;
      let cursor = -usableW / 2;
      return list.map((m) => {
        const width = unitW * m.dinUnits;
        const x = cursor + width / 2;
        cursor += width + gap;
        return {
          id: m.id,
          atlasIndex: ATLAS_ORDER[m.id] ?? 0,
          rail: m.rail,
          x,
          y: railY,
          width,
          height: MODULE_H,
          depth: MODULE_D,
        };
      });
    };

    const allMods = [...buildRail(topList, TOP_RAIL_Y), ...buildRail(botList, BOT_RAIL_Y)];
    const cm9 = allMods.find((m) => m.id === 'cm9') ?? allMods[0];
    const others = allMods.filter((m) => m.id !== cm9.id);

    // 112 terminal screws (16 per module: 8 top + 8 bottom)
    const screws: Array<{ x: number; y: number; z: number; isCm9: boolean }> = [];
    for (const mod of allMods) {
      const cols = 8;
      const span = mod.width * 0.8;
      for (let row = 0; row < 2; row++) {
        const sy = mod.y + (row === 0 ? mod.height * 0.42 : -mod.height * 0.42);
        for (let c = 0; c < cols; c++) {
          const t = cols > 1 ? c / (cols - 1) - 0.5 : 0;
          screws.push({
            x: mod.x + t * span,
            y: sy,
            z: RAIL_Z + mod.depth - 0.036,
            isCm9: mod.id === 'cm9',
          });
        }
      }
    }

    // 48 status LEDs across the 7 modules
    const ledCounts: Record<HardwareId, number> = {
      cm9: 8,
      gw5x2: 6,
      dali2: 6,
      rs485: 6,
      rhx8: 10,
      dmd4: 6,
      psu24: 6,
    };

    const leds: LedMeta[] = [];
    let globalIdx = 0;
    for (const mod of allMods) {
      const count = ledCounts[mod.id] ?? 6;
      const span = mod.width * 0.72;
      const localY = mod.height * 0.78 * 0.118;
      for (let i = 0; i < count; i++) {
        const t = count > 1 ? i / (count - 1) - 0.5 : 0;
        const localX = t * span;
        let kind: LedMeta['kind'] = 'ch';
        if (i === 0) kind = 'pwr';
        else if (i === 1) kind = 'tx';
        else if (i === 2 && mod.id !== 'rhx8' && mod.id !== 'dmd4') kind = 'rx';
        else if (mod.id === 'cm9' && i >= 6) kind = 'alarm';
        else if (mod.id === 'rhx8' && i === count - 1) kind = 'alarm';

        leds.push({
          moduleId: mod.id,
          x: mod.x + localX,
          y: mod.y + localY,
          z: RAIL_Z + mod.depth + 0.007,
          localX,
          localY,
          kind,
          phase: globalIdx * 1.37 + i * 0.83,
          freq: 2.3 + ((globalIdx * 7) % 5) * 0.85,
          channelIndex: i,
        });
        globalIdx += 1;
      }
    }

    return {
      modules: allMods,
      cm9Module: cm9,
      otherModules: others,
      ledMetas: leds,
      screwPositions: screws,
    };
  }, []);

  // Build merged static geometries (stable across texture/isMobile updates)
  const geometries = useMemo(() => {
    const hw = CABINET_W / 2;
    const hh = CABINET_H / 2;
    const tWall = 0.055;
    const bezelD = 0.06;

    // 1. Outer graphite cabinet enclosure
    const enclosureParts: THREE.BufferGeometry[] = [
      makeTranslatedBox(CABINET_W, CABINET_H, 0.04, 0, 0, 0.02),
      makeTranslatedBox(CABINET_W, tWall, CABINET_D, 0, hh - tWall / 2, CABINET_D / 2),
      makeTranslatedBox(CABINET_W, tWall, CABINET_D, 0, -hh + tWall / 2, CABINET_D / 2),
      makeTranslatedBox(tWall, CABINET_H - tWall * 2, CABINET_D, -hw + tWall / 2, 0, CABINET_D / 2),
      makeTranslatedBox(tWall, CABINET_H - tWall * 2, CABINET_D, hw - tWall / 2, 0, CABINET_D / 2),
      makeTranslatedBox(CABINET_W - 0.02, 0.028, bezelD, 0, hh - 0.065, CABINET_D - bezelD / 2),
      makeTranslatedBox(CABINET_W - 0.02, 0.028, bezelD, 0, -hh + 0.065, CABINET_D - bezelD / 2),
    ];
    const enclosureGeom = mergeList(enclosureParts);

    // 2. Internal perforated back chassis + 3 slotted wiring ducts
    const ductParts: THREE.BufferGeometry[] = [
      makeTranslatedBox(CABINET_W - 0.16, CABINET_H - 0.18, 0.022, 0, 0, 0.052),
    ];
    const ductYs = [0.87, -0.02, -0.89];
    for (const dy of ductYs) {
      ductParts.push(makeTranslatedBox(1.64, 0.105, 0.105, 0, dy, 0.115));
      for (let i = -9; i <= 9; i++) {
        ductParts.push(makeTranslatedBox(0.032, 0.125, 0.025, i * 0.082, dy, 0.172));
      }
    }
    ductParts.push(makeTranslatedBox(0.06, 1.82, 0.095, -0.82, 0, 0.11));
    ductParts.push(makeTranslatedBox(0.06, 1.82, 0.095, 0.82, 0, 0.11));
    const chassisAndDuctsGeom = mergeList(ductParts);

    // 3. 2 Perforated Steel TH35 DIN Rails
    const railParts: THREE.BufferGeometry[] = [];
    for (const ry of [TOP_RAIL_Y, BOT_RAIL_Y]) {
      railParts.push(makeTranslatedBox(1.62, 0.086, 0.016, 0, ry, RAIL_Z - 0.008));
      railParts.push(makeTranslatedBox(1.62, 0.014, 0.032, 0, ry + 0.038, RAIL_Z));
      railParts.push(makeTranslatedBox(1.62, 0.014, 0.032, 0, ry - 0.038, RAIL_Z));
    }
    const dinRailsGeom = mergeList(railParts);

    // 4. Hinged door outer frame + handle
    const doorW = CABINET_W - 0.06;
    const doorH = CABINET_H - 0.06;
    const fBar = 0.095;
    const doorParts: THREE.BufferGeometry[] = [
      makeTranslatedBox(doorW, fBar, 0.036, doorW / 2, doorH / 2 - fBar / 2, 0.018),
      makeTranslatedBox(doorW, fBar, 0.036, doorW / 2, -doorH / 2 + fBar / 2, 0.018),
      makeTranslatedBox(fBar, doorH - fBar * 2, 0.036, fBar / 2, 0, 0.018),
      makeTranslatedBox(fBar, doorH - fBar * 2, 0.036, doorW - fBar / 2, 0, 0.018),
      makeTranslatedBox(0.026, 0.34, 0.042, doorW - 0.048, 0, 0.052),
      makeTranslatedBox(0.022, 0.026, 0.028, doorW - 0.048, 0.145, 0.032),
      makeTranslatedBox(0.022, 0.026, 0.028, doorW - 0.048, -0.145, 0.032),
      makeTranslatedBox(0.024, 0.09, 0.038, 0.004, 0.72, 0.01),
      makeTranslatedBox(0.024, 0.09, 0.038, 0.004, -0.72, 0.01),
    ];
    const doorFrameGeom = mergeList(doorParts);
    const doorGlassGeom = new THREE.PlaneGeometry(doorW - fBar * 1.9, doorH - fBar * 1.9);

    // 5. Stepped DIN module unit housing geometry
    const modBodyParts: THREE.BufferGeometry[] = [
      makeTranslatedBox(1.0, 1.0, 0.66, 0, 0, -0.17),
      makeTranslatedBox(0.96, 0.78, 0.34, 0, 0, 0.33),
      makeTranslatedBox(0.96, 0.055, 0.16, 0, 0.47, 0.16),
      makeTranslatedBox(0.96, 0.055, 0.16, 0, -0.47, 0.16),
    ];
    const unitModuleBodyGeom = mergeList(modBodyParts);

    // 6. Silkscreen faceplate planes (each UV-mapped to its 1/7 atlas slice)
    const faceplateGeoms = new Map<HardwareId, THREE.PlaneGeometry>();
    for (const mod of modules) {
      faceplateGeoms.set(
        mod.id,
        makeUvSlicedPlane(mod.width * 0.94, mod.height * 0.76, mod.atlasIndex, 7),
      );
    }

    // 7. CM9 Rear DIN base clip (Layer 0)
    const cm9RearParts: THREE.BufferGeometry[] = [
      makeTranslatedBox(cm9Module.width, cm9Module.height, 0.085, 0, 0, 0.0425),
      makeTranslatedBox(0.065, 0.06, 0.02, 0, -cm9Module.height / 2 - 0.025, 0.02),
    ];
    const cm9RearGeom = mergeList(cm9RearParts);

    // 8. CM9 Layer 1 PCB plane + Layer 2 lightpipes & green terminal blocks
    const cm9PcbGeom = new THREE.BoxGeometry(cm9Module.width * 0.9, cm9Module.height * 0.84, 0.016);
    const termGreen = new THREE.Color('#1E6B47');
    const pipeAcrylic = new THREE.Color('#8CD9FF');
    const lpParts: THREE.BufferGeometry[] = [
      makeTranslatedBox(cm9Module.width * 0.86, 0.056, 0.052, 0, cm9Module.height * 0.4, 0, termGreen),
      makeTranslatedBox(cm9Module.width * 0.86, 0.056, 0.052, 0, -cm9Module.height * 0.4, 0, termGreen),
      makeTranslatedBox(cm9Module.width * 0.76, 0.026, 0.036, 0, cm9Module.height * 0.12, 0.018, pipeAcrylic),
    ];
    const cm9LightpipeGeom = mergeList(lpParts, true);

    // 9. CM9 Front cover shroud (Layer 3)
    const cm9CoverParts: THREE.BufferGeometry[] = [
      makeTranslatedBox(cm9Module.width * 0.98, cm9Module.height * 0.78, 0.042, 0, 0, -0.022),
      makeTranslatedBox(cm9Module.width * 0.96, 0.055, 0.055, 0, cm9Module.height * 0.46, -0.04),
      makeTranslatedBox(cm9Module.width * 0.96, 0.055, 0.055, 0, -cm9Module.height * 0.46, -0.04),
    ];
    const cm9CoverGeom = mergeList(cm9CoverParts);

    // 10. Color-coded wire looms (220V brown/blue, 24V red/charcoal) merged with vertex colors
    const wireParts: THREE.BufferGeometry[] = [];
    const addWireTube = (pts: [number, number, number][], radius: number, hex: string) => {
      const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
      const tube = new THREE.TubeGeometry(curve, 18, radius, 6, false);
      wireParts.push(normalizeForMerge(tube, new THREE.Color(hex)));
      tube.dispose();
    };

    const rhx = modules.find((m) => m.id === 'rhx8');
    const dmd = modules.find((m) => m.id === 'dmd4');
    const psu = modules.find((m) => m.id === 'psu24');
    if (rhx) {
      addWireTube(
        [
          [rhx.x - 0.1, -0.89, 0.14],
          [rhx.x - 0.1, -0.76, 0.22],
          [rhx.x - 0.1, BOT_RAIL_Y - MODULE_H * 0.42, 0.26],
        ],
        0.011,
        '#9B6439',
      );
      addWireTube(
        [
          [rhx.x + 0.08, -0.89, 0.14],
          [rhx.x + 0.08, -0.76, 0.22],
          [rhx.x + 0.08, BOT_RAIL_Y - MODULE_H * 0.42, 0.26],
        ],
        0.011,
        '#2A67D6',
      );
    }
    if (dmd) {
      addWireTube(
        [
          [dmd.x - 0.05, -0.89, 0.14],
          [dmd.x - 0.05, -0.75, 0.22],
          [dmd.x - 0.05, BOT_RAIL_Y - MODULE_H * 0.42, 0.26],
        ],
        0.01,
        '#9B6439',
      );
      addWireTube(
        [
          [dmd.x + 0.06, -0.89, 0.14],
          [dmd.x + 0.06, -0.75, 0.22],
          [dmd.x + 0.06, BOT_RAIL_Y - MODULE_H * 0.42, 0.26],
        ],
        0.01,
        '#2A67D6',
      );
    }
    if (psu) {
      addWireTube(
        [
          [psu.x - 0.04, BOT_RAIL_Y + MODULE_H * 0.42, 0.25],
          [psu.x - 0.04, -0.02, 0.16],
          [0.78, -0.02, 0.15],
          [0.78, 0.87, 0.15],
          [cm9Module.x - 0.14, 0.87, 0.16],
          [cm9Module.x - 0.14, TOP_RAIL_Y + MODULE_H * 0.42, 0.25],
        ],
        0.011,
        '#D93636',
      );
      addWireTube(
        [
          [psu.x + 0.04, BOT_RAIL_Y + MODULE_H * 0.42, 0.25],
          [psu.x + 0.04, -0.05, 0.14],
          [0.81, -0.05, 0.14],
          [0.81, 0.84, 0.14],
          [cm9Module.x - 0.08, 0.84, 0.15],
          [cm9Module.x - 0.08, TOP_RAIL_Y + MODULE_H * 0.42, 0.25],
        ],
        0.01,
        '#252D3A',
      );
    }
    const wireLoomGeom = mergeList(wireParts, true);

    // 11. Luminous CAN/i3 Bus Backbone
    const canPaths: [number, number, number][][] = [
      [
        [cm9Module.x, TOP_RAIL_Y - MODULE_H * 0.44, 0.27],
        [cm9Module.x, -0.02, 0.19],
        [0.64, -0.02, 0.19],
        [0.64, TOP_RAIL_Y - MODULE_H * 0.44, 0.27],
      ],
      [
        [cm9Module.x + 0.08, TOP_RAIL_Y - MODULE_H * 0.44, 0.27],
        [cm9Module.x + 0.08, -0.02, 0.2],
        [-0.76, -0.02, 0.18],
        [-0.76, BOT_RAIL_Y + MODULE_H * 0.44, 0.24],
        [0.62, BOT_RAIL_Y + MODULE_H * 0.44, 0.26],
      ],
    ];
    const canParts = canPaths.map((pts) => {
      const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
      const tube = new THREE.TubeGeometry(curve, 44, 0.013, 8, false);
      const norm = normalizeForMerge(tube);
      tube.dispose();
      return norm;
    });
    const canBackboneGeom = mergeList(canParts);

    // 12. Shared primitive geometries for InstancedMeshes
    const screwGeom = new THREE.CylinderGeometry(0.011, 0.011, 0.014, 8);
    screwGeom.rotateX(Math.PI / 2);
    const ledGeom = new THREE.SphereGeometry(0.0085, 8, 6);
    const unitBoxGeom = new THREE.BoxGeometry(1, 1, 1);
    const frameThick = 0.028;
    const outlineGeom = mergeList([
      makeTranslatedBox(1 + frameThick, frameThick, 0.008, 0, 0.5, 0),
      makeTranslatedBox(1 + frameThick, frameThick, 0.008, 0, -0.5, 0),
      makeTranslatedBox(frameThick, 1 - frameThick, 0.008, -0.5, 0, 0),
      makeTranslatedBox(frameThick, 1 - frameThick, 0.008, 0.5, 0, 0),
    ]);
    const guideRodGeom = new THREE.CylinderGeometry(0.0032, 0.0032, 1, 6);
    guideRodGeom.rotateX(Math.PI / 2);

    return {
      enclosureGeom,
      chassisAndDuctsGeom,
      dinRailsGeom,
      doorFrameGeom,
      doorGlassGeom,
      unitModuleBodyGeom,
      faceplateGeoms,
      cm9RearGeom,
      cm9PcbGeom,
      cm9LightpipeGeom,
      cm9CoverGeom,
      wireLoomGeom,
      canBackboneGeom,
      screwGeom,
      ledGeom,
      unitBoxGeom,
      outlineGeom,
      guideRodGeom,
    };
  }, [modules, cm9Module]);

  // Materials (recreated only when textures pack swaps across isMobile breakpoint)
  const materials = useMemo(() => {
    const enclosureMat = new THREE.MeshStandardMaterial({
      color: '#19202B',
      map: textures.aluminumMap,
      roughnessMap: textures.aluminumRoughness,
      metalness: 0.78,
      roughness: 0.36,
    });
    const ductMat = new THREE.MeshStandardMaterial({
      color: '#121822',
      metalness: 0.35,
      roughness: 0.65,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: '#A5AFBE',
      map: textures.aluminumMap,
      roughnessMap: textures.aluminumRoughness,
      metalness: 0.9,
      roughness: 0.25,
    });
    const doorGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#0C1420',
      transparent: true,
      opacity: 0.22,
      roughness: 0.07,
      metalness: 0.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.65,
      depthWrite: false,
    });
    const modBodyMat = new THREE.MeshStandardMaterial({
      color: '#1D2532',
      metalness: 0.22,
      roughness: 0.52,
    });
    const faceplateMat = new THREE.MeshStandardMaterial({
      map: textures.dinAtlasMap,
      roughness: 0.38,
      metalness: 0.18,
    });
    const pcbMat = new THREE.MeshStandardMaterial({
      map: textures.pcbMap,
      color: '#FFFFFF',
      roughness: 0.32,
      metalness: 0.28,
      emissive: '#06261C',
      emissiveIntensity: 0.35,
    });
    const pcbDarkMat = new THREE.MeshStandardMaterial({
      color: '#141820',
      roughness: 0.42,
      metalness: 0.18,
    });
    const pcbMetalMat = new THREE.MeshStandardMaterial({
      color: '#D2DAE6',
      metalness: 0.92,
      roughness: 0.22,
    });
    const lightpipeMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.25,
      metalness: 0.15,
    });
    const wireMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.55,
      metalness: 0.08,
    });
    const screwMat = new THREE.MeshStandardMaterial({
      color: '#C7B489',
      metalness: 0.88,
      roughness: 0.28,
    });
    const ledMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      toneMapped: false,
    });
    const canPulseMat = createCanPulseMaterial(PALETTE.cyan400);
    const guideMat = new THREE.MeshBasicMaterial({
      color: PALETTE.cyan400,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    return {
      enclosureMat,
      ductMat,
      railMat,
      doorGlassMat,
      modBodyMat,
      faceplateMat,
      pcbMat,
      pcbDarkMat,
      pcbMetalMat,
      lightpipeMat,
      wireMat,
      screwMat,
      ledMat,
      canPulseMat,
      guideMat,
    };
  }, [textures]);

  // Populate static InstancedMeshes (never wiped by material swaps because material is a prop, not in args)
  useEffect(() => {
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const col = new THREE.Color();

    if (otherBodiesRef.current) {
      otherModules.forEach((mod, i) => {
        pos.set(mod.x, mod.y, RAIL_Z + mod.depth / 2);
        scl.set(mod.width, mod.height, mod.depth);
        m.compose(pos, quat, scl);
        otherBodiesRef.current!.setMatrixAt(i, m);
      });
      otherBodiesRef.current.instanceMatrix.needsUpdate = true;
    }

    if (screwsRef.current) {
      screwPositions.forEach((s, i) => {
        m.makeTranslation(s.x, s.y, s.z);
        screwsRef.current!.setMatrixAt(i, m);
      });
      screwsRef.current.instanceMatrix.needsUpdate = true;
    }

    if (ledsRef.current) {
      ledMetas.forEach((l, i) => {
        m.makeTranslation(l.x, l.y, l.z);
        ledsRef.current!.setMatrixAt(i, m);
        ledsRef.current!.setColorAt(i, col.set(PALETTE.emerald400));
      });
      ledsRef.current.instanceMatrix.needsUpdate = true;
      if (ledsRef.current.instanceColor) {
        ledsRef.current.instanceColor.needsUpdate = true;
      }
    }

    if (pcbDarkPartsRef.current) {
      const darkItems: Array<[number, number, number, number, number, number]> = [
        // Main ARM Cortex-M3 QFP-64 processor
        [0, 0.03, 0.019, 0.115, 0.115, 0.024],
        // 4 miniature power relays along lower-mid PCB
        [-0.16, -0.095, 0.024, 0.068, 0.052, 0.034],
        [-0.06, -0.095, 0.024, 0.068, 0.052, 0.034],
        [0.05, -0.095, 0.024, 0.068, 0.052, 0.034],
        [0.15, -0.095, 0.024, 0.068, 0.052, 0.034],
        // 3 CAN bus optocouplers
        [-0.16, 0.095, 0.014, 0.034, 0.028, 0.016],
        [-0.11, 0.095, 0.014, 0.034, 0.028, 0.016],
        [0.14, 0.095, 0.014, 0.044, 0.032, 0.016],
        // CAN transceiver SOIC
        [0.14, 0.025, 0.013, 0.046, 0.03, 0.014],
      ];
      darkItems.forEach(([x, y, z, sx, sy, sz], i) => {
        pos.set(x, y, z);
        scl.set(sx, sy, sz);
        m.compose(pos, quat, scl);
        pcbDarkPartsRef.current!.setMatrixAt(i, m);
      });
      pcbDarkPartsRef.current.instanceMatrix.needsUpdate = true;
    }

    if (pcbMetalPartsRef.current) {
      const metalItems: Array<[number, number, number, number, number, number]> = [
        // Ethernet RJ45 shielded metallic port at bottom center
        [0.0, -0.155, 0.03, 0.075, 0.058, 0.046],
        // Quartz crystal oscillator
        [0.095, 0.055, 0.016, 0.022, 0.045, 0.016],
        // 4 electrolytic capacitors
        [-0.17, 0.02, 0.024, 0.03, 0.03, 0.036],
        [-0.17, -0.025, 0.024, 0.03, 0.03, 0.036],
        [0.18, -0.025, 0.024, 0.028, 0.028, 0.034],
        [0.18, 0.135, 0.022, 0.026, 0.026, 0.032],
      ];
      for (let side = 0; side < 4; side++) {
        for (let p = 0; p < 6; p++) {
          const offset = (p / 5 - 0.5) * 0.092;
          if (side === 0) metalItems.push([offset, 0.03 + 0.067, 0.012, 0.007, 0.022, 0.007]);
          else if (side === 1) metalItems.push([offset, 0.03 - 0.067, 0.012, 0.007, 0.022, 0.007]);
          else if (side === 2) metalItems.push([-0.067, 0.03 + offset, 0.012, 0.022, 0.007, 0.007]);
          else metalItems.push([0.067, 0.03 + offset, 0.012, 0.022, 0.007, 0.007]);
        }
      }
      metalItems.forEach(([x, y, z, sx, sy, sz], i) => {
        pos.set(x, y, z);
        scl.set(sx, sy, sz);
        m.compose(pos, quat, scl);
        pcbMetalPartsRef.current!.setMatrixAt(i, m);
      });
      pcbMetalPartsRef.current.instanceMatrix.needsUpdate = true;
    }

    return () => {
      document.body.style.cursor = 'auto';
    };
  }, [otherModules, screwPositions, ledMetas]);

  // Separate GPU disposal effects matching each useMemo's exact lifetime
  useEffect(() => {
    return () => {
      geometries.enclosureGeom.dispose();
      geometries.chassisAndDuctsGeom.dispose();
      geometries.dinRailsGeom.dispose();
      geometries.doorFrameGeom.dispose();
      geometries.doorGlassGeom.dispose();
      geometries.unitModuleBodyGeom.dispose();
      geometries.faceplateGeoms.forEach((g) => g.dispose());
      geometries.cm9RearGeom.dispose();
      geometries.cm9PcbGeom.dispose();
      geometries.cm9LightpipeGeom.dispose();
      geometries.cm9CoverGeom.dispose();
      geometries.wireLoomGeom.dispose();
      geometries.canBackboneGeom.dispose();
      geometries.screwGeom.dispose();
      geometries.ledGeom.dispose();
      geometries.unitBoxGeom.dispose();
      geometries.outlineGeom.dispose();
      geometries.guideRodGeom.dispose();
    };
  }, [geometries]);

  useEffect(() => {
    return () => {
      Object.values(materials).forEach((m) => m.dispose());
    };
  }, [materials]);

  const handleModuleClick = (id: HardwareId) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    worldStore.setSelectedHardware(id);
  };

  const handlePointerOver = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    document.body.style.cursor = 'pointer';
  };

  const handlePointerOut = () => {
    document.body.style.cursor = 'auto';
  };

  useFrame((state, rawDelta) => {
    if (!rootRef.current || !rootRef.current.visible) return;

    const dt = Math.min(rawDelta, 0.05);
    const p = scrollProgressRef.current;
    const t = reducedMotion ? 0 : state.clock.elapsedTime;

    const storeState = worldStore.getState();
    const scenario = SCENARIOS[storeState.scenario];
    const isLeak = scenario.leakActive;

    // 1. Animate hinged smoked-glass cabinet door (0 -> -106 deg)
    const targetDoor = computeDoorOpenTarget(p);
    doorOpenRef.current = reducedMotion
      ? targetDoor
      : THREE.MathUtils.damp(doorOpenRef.current, targetDoor, 5.5, dt);
    if (doorPivotRef.current) {
      doorPivotRef.current.rotation.y = -doorOpenRef.current * THREE.MathUtils.degToRad(106);
    }

    // 2. Internal service LED illumination & alarm tint
    const targetAlarm = isLeak ? 1 : 0;
    alarmMixRef.current = reducedMotion
      ? targetAlarm
      : THREE.MathUtils.damp(alarmMixRef.current, targetAlarm, 8.0, dt);

    if (serviceLightRef.current) {
      serviceLightRef.current.intensity = 0.55 + doorOpenRef.current * 1.55;
      scratch.colorA
        .set('#DCEBFF')
        .lerp(scratch.colorB.set(PALETTE.alarm500), alarmMixRef.current * 0.72);
      serviceLightRef.current.color.copy(scratch.colorA);
    }
    if (serviceStripMatRef.current) {
      scratch.colorA
        .set('#EAF4FF')
        .lerp(scratch.colorB.set(PALETTE.alarm500), alarmMixRef.current * 0.85);
      serviceStripMatRef.current.emissive.copy(scratch.colorA);
      serviceStripMatRef.current.emissiveIntensity = 0.8 + doorOpenRef.current * 1.1;
    }

    // 3. CAN/i3 backbone pulse shader uniforms
    materials.canPulseMat.uniforms.uTime.value = t;
    materials.canPulseMat.uniforms.uSpeed.value = scenario.busSpeed;
    materials.canPulseMat.uniforms.uColor.value.set(scenario.busColorHex);
    materials.canPulseMat.uniforms.uAlarmMix.value = alarmMixRef.current;

    // 4. Dramatic Front-Camera-Visible CM9 Exploded View
    const targetExplode = computeCm9ExplodeFactor(p, storeState.cm9ExplodeMode);
    explodeRef.current = reducedMotion
      ? targetExplode
      : THREE.MathUtils.damp(explodeRef.current, targetExplode, 6.2, dt);
    const e = explodeRef.current;

    const coverOffX = -0.46 * e;
    const coverOffY = 0.1 * e;
    const coverOffZ = MODULE_D + 0.24 * e;
    const coverRotY = -0.62 * e;
    const pcbZ = 0.11 + 0.24 * e;
    const lpY = 0.26 * e;
    const lpZ = 0.18 + 0.18 * e;

    // Layer 1: Multilayer emerald PCB glides cleanly forward in full front-camera view
    if (cm9PcbLayerRef.current) {
      cm9PcbLayerRef.current.position.set(0, 0, pcbZ);
      cm9PcbLayerRef.current.visible = e > 0.01;
    }
    // Layer 2: Acrylic lightpipes & green terminals lift upward-forward above the PCB
    if (cm9LightpipeLayerRef.current) {
      cm9LightpipeLayerRef.current.position.set(0, lpY, lpZ);
      cm9LightpipeLayerRef.current.visible = e > 0.01;
    }
    // Layer 3: Front cover swings left-up & angled outward so 100% of PCB & ARM Cortex-M3 are exposed!
    if (cm9CoverLayerRef.current) {
      cm9CoverLayerRef.current.position.set(coverOffX, coverOffY, coverOffZ);
      cm9CoverLayerRef.current.rotation.set(0, coverRotY, 0);
    }

    // 4 holographic cyan guide rails connecting PCB corners -> shifted/angled front cover corners
    if (cm9GuidesRef.current) {
      const showGuides = e > 0.02;
      cm9GuidesRef.current.visible = showGuides;
      if (showGuides) {
        scratch.coverEuler.set(0, coverRotY, 0);
        scratch.coverQuat.setFromEuler(scratch.coverEuler);
        const gx = cm9Module.width * 0.43;
        const gy = cm9Module.height * 0.34;
        const corners: readonly [number, number][] = [
          [-gx, gy],
          [gx, gy],
          [-gx, -gy],
          [gx, -gy],
        ];
        for (let idx = 0; idx < 4; idx++) {
          const [cx, cy] = corners[idx];
          // Start point on PCB corner
          scratch.vecA.set(cx, cy, pcbZ);
          // End point on rotated/shifted front cover corner
          scratch.vecB
            .set(cx, cy, 0)
            .applyQuaternion(scratch.coverQuat)
            .add(scratch.vecMid.set(coverOffX, coverOffY, coverOffZ));
          scratch.vecDir.subVectors(scratch.vecB, scratch.vecA);
          const len = Math.max(0.01, scratch.vecDir.length());
          scratch.vecMid.addVectors(scratch.vecA, scratch.vecB).multiplyScalar(0.5);
          scratch.vecDir.divideScalar(len);
          scratch.quat.setFromUnitVectors(scratch.zAxis, scratch.vecDir);
          scratch.vecScale.set(1, 1, len);
          scratch.mat4.compose(scratch.vecMid, scratch.quat, scratch.vecScale);
          cm9GuidesRef.current.setMatrixAt(idx, scratch.mat4);
        }
        cm9GuidesRef.current.instanceMatrix.needsUpdate = true;
        materials.guideMat.opacity = Math.min(0.65, e * 0.72);
      }
    }

    // 5. Update CM9 screws (follow Layer 2) & CM9 LEDs (follow angled Layer 3 cover) without allocations
    if (Math.abs(e - lastCm9ExplodeRenderedRef.current) > 0.002) {
      lastCm9ExplodeRenderedRef.current = e;
      if (screwsRef.current) {
        for (let i = 0; i < screwPositions.length; i++) {
          const s = screwPositions[i];
          if (s.isCm9) {
            scratch.mat4.makeTranslation(s.x, s.y + lpY, s.z + (lpZ - 0.18));
          } else {
            scratch.mat4.makeTranslation(s.x, s.y, s.z);
          }
          screwsRef.current.setMatrixAt(i, scratch.mat4);
        }
        screwsRef.current.instanceMatrix.needsUpdate = true;
      }
      if (ledsRef.current) {
        scratch.coverEuler.set(0, coverRotY, 0);
        scratch.coverQuat.setFromEuler(scratch.coverEuler);
        for (let i = 0; i < ledMetas.length; i++) {
          const l = ledMetas[i];
          if (l.moduleId === 'cm9') {
            scratch.vecA.set(l.localX, l.localY, 0.007).applyQuaternion(scratch.coverQuat);
            scratch.mat4.makeTranslation(
              cm9Module.x + coverOffX + scratch.vecA.x,
              cm9Module.y + coverOffY + scratch.vecA.y,
              RAIL_Z + coverOffZ + scratch.vecA.z,
            );
          } else {
            scratch.mat4.makeTranslation(l.x, l.y, l.z);
          }
          ledsRef.current.setMatrixAt(i, scratch.mat4);
        }
        ledsRef.current.instanceMatrix.needsUpdate = true;
      }
    }

    // 6. Animate 48 asynchronous status LEDs via InstancedMesh colors
    if (ledsRef.current) {
      const alarmFlash = reducedMotion ? 1 : Math.sin(t * 14.0) > 0 ? 1 : 0.18;
      const speedMult = scenario.busSpeed;
      for (let i = 0; i < ledMetas.length; i++) {
        const meta = ledMetas[i];
        if (meta.kind === 'pwr') {
          scratch.colorA.set(PALETTE.emerald400);
        } else if (meta.kind === 'alarm') {
          if (isLeak) {
            scratch.colorA.set(PALETTE.alarm500).multiplyScalar(0.35 + 1.35 * alarmFlash);
          } else {
            scratch.colorA.set('#1E3A32');
          }
        } else if (meta.kind === 'tx' || meta.kind === 'rx') {
          const pulse = reducedMotion
            ? 0.85
            : 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(t * meta.freq * speedMult + meta.phase), 3);
          scratch.colorA.set(isLeak ? PALETTE.alarm500 : PALETTE.cyan400).multiplyScalar(pulse * 1.25);
        } else {
          const activeBias =
            meta.moduleId === 'dmd4'
              ? 0.25 + 0.75 * storeState.dimmerLevel
              : 0.35 + 0.65 * Math.min(1, scenario.trackIntensity);
          const chPulse = reducedMotion
            ? activeBias
            : activeBias * (0.65 + 0.35 * Math.sin(t * 1.6 + meta.phase));
          scratch.colorA.set(isLeak ? PALETTE.alarmText : PALETTE.warm500).multiplyScalar(chPulse * 1.1);
        }
        ledsRef.current.setColorAt(i, scratch.colorA);
      }
      if (ledsRef.current.instanceColor) {
        ledsRef.current.instanceColor.needsUpdate = true;
      }
    }

    // 7. Highlight outline around currently selected DIN module (highlights PCB when CM9 is exploded)
    if (selectionOutlineRef.current && selectionMatRef.current) {
      const sel = modules.find((m) => m.id === storeState.selectedHardware) ?? cm9Module;
      const zSel =
        sel.id === 'cm9'
          ? e > 0.15
            ? RAIL_Z + pcbZ + 0.025
            : RAIL_Z + MODULE_D + 0.012
          : RAIL_Z + MODULE_D + 0.012;
      selectionOutlineRef.current.position.set(sel.x, sel.y, zSel);
      selectionOutlineRef.current.scale.set(sel.width * 1.03, sel.height * 0.84, 1);
      selectionMatRef.current.color.set(isLeak ? PALETTE.alarm500 : PALETTE.warm400);
      selectionMatRef.current.opacity = reducedMotion ? 0.85 : 0.62 + 0.28 * Math.sin(t * 3.2);
    }
  });

  const doorW = CABINET_W - 0.06;

  return (
    <group ref={rootRef} position={[4.4, -1.55, 1.8]} name="din-cabinet-act">
      {/* 1. Graphite metallic cabinet outer shell */}
      <mesh geometry={geometries.enclosureGeom} material={materials.enclosureMat} />

      {/* 2. Internal back mounting chassis & 3 slotted cable ducts */}
      <mesh geometry={geometries.chassisAndDuctsGeom} material={materials.ductMat} />

      {/* 3. Two perforated TH35 steel DIN rails */}
      <mesh geometry={geometries.dinRailsGeom} material={materials.railMat} />

      {/* 4. Internal top service LED bar + soft interior PointLight */}
      <mesh position={[0, CABINET_H / 2 - 0.085, 0.34]}>
        <boxGeometry args={[1.56, 0.018, 0.024]} />
        <meshStandardMaterial
          ref={serviceStripMatRef}
          color="#EAF4FF"
          emissive="#EAF4FF"
          emissiveIntensity={1.4}
          roughness={0.2}
        />
      </mesh>
      <pointLight
        ref={serviceLightRef}
        position={[0, 0.65, 0.48]}
        intensity={1.5}
        distance={4.8}
        decay={2}
        castShadow={false}
      />

      {/* 5. Color-coded power & 24V wire looms (1 merged draw call) */}
      <mesh geometry={geometries.wireLoomGeom} material={materials.wireMat} />

      {/* 6. Luminous CAN/i3 bidirectional telemetry bus backbone */}
      <mesh geometry={geometries.canBackboneGeom} material={materials.canPulseMat} />

      {/* 7. 6 Non-CM9 DIN module stepped bodies (1 InstancedMesh, material via prop) */}
      <instancedMesh
        ref={otherBodiesRef}
        args={[geometries.unitModuleBodyGeom, undefined, otherModules.length]}
        material={materials.modBodyMat}
      />

      {/* 8. 6 Clickable silkscreen faceplates for non-CM9 modules */}
      {otherModules.map((mod) => {
        const geom = geometries.faceplateGeoms.get(mod.id);
        if (!geom) return null;
        return (
          <mesh
            key={mod.id}
            geometry={geom}
            material={materials.faceplateMat}
            position={[mod.x, mod.y, RAIL_Z + mod.depth + 0.002]}
            onClick={handleModuleClick(mod.id)}
            onPointerOver={handlePointerOver}
            onPointerOut={handlePointerOut}
          />
        );
      })}

      {/* 9. Flagship CM9 / CUARM5M Controller with 4-Layer Front-Visible Exploded View */}
      <group position={[cm9Module.x, cm9Module.y, RAIL_Z]}>
        {/* Layer 0: Rear DIN base & latch clip */}
        <mesh geometry={geometries.cm9RearGeom} material={materials.modBodyMat} />

        {/* Layer 1: Multilayer emerald PCB + 3D ARM Cortex-M3, relays, caps, RJ45 (glides forward unobstructed) */}
        <group
          ref={cm9PcbLayerRef}
          position={[0, 0, 0.11]}
          visible={false}
          onClick={handleModuleClick('cm9')}
          onPointerOver={handlePointerOver}
          onPointerOut={handlePointerOut}
        >
          <mesh geometry={geometries.cm9PcbGeom} material={materials.pcbMat} />
          <instancedMesh
            ref={pcbDarkPartsRef}
            args={[geometries.unitBoxGeom, undefined, 9]}
            material={materials.pcbDarkMat}
          />
          <instancedMesh
            ref={pcbMetalPartsRef}
            args={[geometries.unitBoxGeom, undefined, 30]}
            material={materials.pcbMetalMat}
          />
        </group>

        {/* Layer 2: Acrylic LED lightpipes & green modular terminal headers */}
        <group ref={cm9LightpipeLayerRef} position={[0, 0, 0.18]} visible={false}>
          <mesh geometry={geometries.cm9LightpipeGeom} material={materials.lightpipeMat} />
        </group>

        {/* Layer 3: Front chamfered cover + clickable CM9 silkscreen faceplate (swings left-up & angled outward) */}
        <group ref={cm9CoverLayerRef} position={[0, 0, MODULE_D]}>
          <mesh geometry={geometries.cm9CoverGeom} material={materials.modBodyMat} />
          <mesh
            geometry={geometries.faceplateGeoms.get('cm9')!}
            material={materials.faceplateMat}
            position={[0, 0, 0.002]}
            onClick={handleModuleClick('cm9')}
            onPointerOver={handlePointerOver}
            onPointerOut={handlePointerOut}
          />
        </group>

        {/* Holographic cyan alignment guide rails connecting PCB to shifted/angled cover */}
        <instancedMesh
          ref={cm9GuidesRef}
          args={[geometries.guideRodGeom, undefined, 4]}
          material={materials.guideMat}
          visible={false}
        />
      </group>

      {/* 10. 112 Metallic Terminal Screws (1 InstancedMesh) */}
      <instancedMesh
        ref={screwsRef}
        args={[geometries.screwGeom, undefined, screwPositions.length]}
        material={materials.screwMat}
      />

      {/* 11. 48 Live Asynchronous Status LEDs (1 InstancedMesh) */}
      <instancedMesh
        ref={ledsRef}
        args={[geometries.ledGeom, undefined, ledMetas.length]}
        material={materials.ledMat}
      />

      {/* 12. Subtle glowing selection frame around selected hardware module */}
      <mesh ref={selectionOutlineRef} geometry={geometries.outlineGeom}>
        <meshBasicMaterial
          ref={selectionMatRef}
          color={PALETTE.warm400}
          transparent
          opacity={0.78}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>

      {/* 13. Hinged Smoked-Glass Cabinet Door (left-pivoted, swings open -106 deg) */}
      <group ref={doorPivotRef} position={[-CABINET_W / 2 + 0.03, 0, CABINET_D]}>
        <mesh geometry={geometries.doorFrameGeom} material={materials.enclosureMat} />
        <mesh
          geometry={geometries.doorGlassGeom}
          material={materials.doorGlassMat}
          position={[doorW / 2, 0, 0.022]}
        />
      </group>
    </group>
  );
}

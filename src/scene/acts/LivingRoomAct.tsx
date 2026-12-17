import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ACT_PRESENCE_RANGES } from '../../data/acts';
import { SCENARIOS, getEffectiveTrackIntensity } from '../../data/scenarios';
import { useWorldState, worldStore } from '../../state/worldStore';
import type { Lang } from '../../types/domain';
import { PALETTE } from '../palette';
import {
  createClimateFlowMaterial,
  createCurtainFabricMaterial,
  createFireplaceMaterial,
  createVolumetricBeamMaterial,
} from '../shaders';
import { createTvScreenTexture, type SceneTexturePack } from '../textures';
import { useActPresence } from '../useActPresence';

export interface LivingRoomActProps {
  scrollProgressRef: MutableRefObject<number>;
  textures: SceneTexturePack;
  reducedMotion: boolean;
  lang: Lang;
  isMobile?: boolean;
}

const TARGET_LIGHT_COLOR = new THREE.Color();
const AMBIENT_TV_COLOR = new THREE.Color();
const ALARM_COLOR = new THREE.Color(PALETTE.alarm500);
const CYAN_COLOR = new THREE.Color(PALETTE.cyan400);
const WARM_COLOR = new THREE.Color(PALETTE.warm500);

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

function boxPart(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  uvScale = 0.4,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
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
  if (rx !== 0) geo.rotateX(rx);
  if (ry !== 0) geo.rotateY(ry);
  if (rz !== 0) geo.rotateZ(rz);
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

/**
 * Builds a sleek aerodynamic curved ribbon strip along a 3D CatmullRomCurve3
 * with uv.x in [0..1] along flow direction and uv.y in [0..1] across width.
 */
function buildAirflowRibbon(
  points: THREE.Vector3[],
  width: number,
  segments = 28,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const pt = curve.getPoint(t);
    const halfW = width * (0.45 + 0.55 * t) * 0.5;
    positions.push(pt.x - halfW, pt.y, pt.z);
    positions.push(pt.x + halfW, pt.y, pt.z);
    uvs.push(t, 0);
    uvs.push(t, 1);

    if (i < segments) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const SPOT_POSITIONS: readonly { x: number; z: number; aimX: number; aimZ: number }[] = [
  { x: -4.55, z: -1.75, aimX: -4.35, aimZ: -2.45 },
  { x: -3.10, z: -1.75, aimX: -3.10, aimZ: -2.55 },
  { x: -1.65, z: -1.75, aimX: -1.85, aimZ: -2.35 },
  { x: -4.55, z: 1.15, aimX: -4.35, aimZ: 0.75 },
  { x: -3.10, z: 1.15, aimX: -3.10, aimZ: 0.55 },
  { x: -1.65, z: 1.15, aimX: -1.85, aimZ: 0.75 },
];

const SPEAKER_POSITIONS: readonly [number, number, number][] = [
  [-4.55, 6.06, -0.75],
  [-1.65, 6.06, -0.75],
];

export function LivingRoomAct({
  scrollProgressRef,
  textures,
  reducedMotion,
  lang,
}: LivingRoomActProps) {
  const groupRef = useRef<THREE.Group>(null);
  useActPresence(groupRef, scrollProgressRef, ACT_PRESENCE_RANGES.livingRoom);

  const slatsRef = useRef<THREE.InstancedMesh>(null);
  const spotHeadsRef = useRef<THREE.InstancedMesh>(null);
  const audioRingsRef = useRef<THREE.InstancedMesh>(null);
  const audioRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const tvHaloMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const tvScreenMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const interiorLightRef = useRef<THREE.PointLight>(null);
  const fireplaceLightRef = useRef<THREE.PointLight>(null);

  // Only subscribe React to scenario for infrequent CanvasTexture redraw of the OLED TV
  const scenarioId = useWorldState((s) => s.scenario);

  // Dynamic TV CanvasTexture (updated ONLY when scenario or lang changes, never per frame)
  const tvScreen = useMemo(() => createTvScreenTexture(), []);

  useEffect(() => {
    const sc = SCENARIOS[scenarioId];
    tvScreen.update(sc.tvMode, lang);
  }, [tvScreen, scenarioId, lang]);

  // Custom GLSL materials (all disposed on unmount)
  const materials = useMemo(() => {
    const beam = createVolumetricBeamMaterial(PALETTE.warm500);
    const fireplace = createFireplaceMaterial();
    const curtainSouth = createCurtainFabricMaterial('#1F2633');
    curtainSouth.uniforms.uSide.value = -1.0;
    const curtainNorth = createCurtainFabricMaterial('#1F2633');
    curtainNorth.uniforms.uSide.value = 1.0;
    const floorHeat = createClimateFlowMaterial('floor');
    const hvacFlow = createClimateFlowMaterial('hvac');

    return {
      beam,
      fireplace,
      curtainSouth,
      curtainNorth,
      floorHeat,
      hvacFlow,
    };
  }, []);

  // Merged architectural interior geometries (strictly <= 17 draw calls for LivingRoomAct)
  const geometries = useMemo(() => {
    // 1. Chevron Oak Parquet Floor (1 DC) with custom scaled UVs (does not mutate shared texture!)
    const floorGeo = new THREE.PlaneGeometry(8.46, 10.06, 1, 1);
    floorGeo.rotateX(-Math.PI / 2);
    const fUv = floorGeo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < fUv.count; i++) {
      fUv.setXY(i, fUv.getX(i) * 4.2, fUv.getY(i) * 5.0);
    }
    fUv.needsUpdate = true;
    floorGeo.translate(-2.42, 0.015, -0.12);

    // 2. Dark Marble Feature Monolith Wall + Bio-Fireplace Portal + Low Bench (1 DC)
    const marbleParts: THREE.BufferGeometry[] = [
      // Left & right full-height monolith flanking piers around fireplace portal
      boxPart(1.12, 5.95, 0.24, -4.79, 2.975, -4.92, 0.35),
      boxPart(1.12, 5.95, 0.24, -1.61, 2.975, -4.92, 0.35),
      // Upper monolith above fireplace niche (holds OLED TV cleanly at Z = -4.77)
      boxPart(2.08, 4.97, 0.24, -3.20, 3.465, -4.92, 0.35),
      // Recessed rear firebox back wall
      boxPart(2.14, 0.62, 0.08, -3.20, 0.72, -5.06, 0.4),
      // Sculptural cantilevered marble hearth bench along full monolith width
      boxPart(4.32, 0.44, 0.66, -3.20, 0.22, -4.62, 0.38),
      // Upper thin marble reveal shelf over firebox
      boxPart(2.16, 0.06, 0.28, -3.20, 0.99, -4.88, 0.45),
    ];

    // 3. Designer L-Shaped Modular Sofa + Rounded Cushions + Throw Pillows (1 DC)
    const sofaParts: THREE.BufferGeometry[] = [
      // Main 3-seat base frame (facing -Z toward fireplace & TV)
      boxPart(3.52, 0.26, 1.06, -3.12, 0.23, 1.15, 0.5),
      // Deep left chaise longue base extension
      boxPart(1.24, 0.26, 1.18, -4.26, 0.23, 0.04, 0.5),
      // Plush seat cushions (3 main + 1 chaise)
      boxPart(1.16, 0.16, 0.96, -4.26, 0.44, 1.12, 0.6),
      boxPart(1.12, 0.16, 0.96, -3.10, 0.44, 1.12, 0.6),
      boxPart(1.12, 0.16, 0.96, -1.96, 0.44, 1.12, 0.6),
      boxPart(1.16, 0.16, 1.14, -4.26, 0.44, 0.06, 0.6),
      // Low sculptural backrest frame
      boxPart(3.56, 0.56, 0.24, -3.12, 0.56, 1.62, 0.5),
      // Wide left & right architectural armrests
      boxPart(0.24, 0.42, 1.06, -4.82, 0.44, 1.15, 0.5),
      boxPart(0.24, 0.42, 1.06, -1.42, 0.44, 1.15, 0.5),
      // Slightly reclined backrest cushions (3 plump sections)
      boxPart(1.06, 0.38, 0.18, -4.24, 0.68, 1.44, 0.6, 0.16),
      boxPart(1.06, 0.38, 0.18, -3.10, 0.68, 1.44, 0.6, 0.16),
      boxPart(1.06, 0.38, 0.18, -1.96, 0.68, 1.44, 0.6, 0.16),
      // 4 angled decorative accent pillows
      boxPart(0.42, 0.34, 0.12, -4.48, 0.66, 1.24, 0.8, 0.18, 0.42),
      boxPart(0.38, 0.30, 0.11, -3.66, 0.64, 1.28, 0.8, 0.14, -0.22),
      boxPart(0.42, 0.34, 0.12, -2.26, 0.66, 1.26, 0.8, 0.18, 0.28),
      boxPart(0.36, 0.30, 0.11, -1.68, 0.64, 1.22, 0.8, 0.16, -0.45),
    ];

    // 4. Low-Pile Sculptural Woven Wool Rug (1 DC)
    const rugGeo = boxPart(4.55, 0.022, 3.65, -3.12, 0.028, -0.42, 0.35);

    // 5. Dark Smoked Glass/Metal Coffee Table, OLED Bezel, Tracks, Diffuser, Speakers, Burner (1 DC)
    const darkMetalParts: THREE.BufferGeometry[] = [
      // Low walnut/black plinth recess under sofa
      boxPart(3.40, 0.08, 0.94, -3.12, 0.06, 1.15, 0.5),
      boxPart(1.12, 0.08, 1.08, -4.26, 0.06, 0.04, 0.5),
      // Coffee table dark smoked stone/glass top + lower shelf
      boxPart(1.58, 0.045, 0.94, -2.95, 0.38, -1.35, 0.5),
      boxPart(1.42, 0.03, 0.82, -2.95, 0.16, -1.35, 0.5),
      // Coffee table stacked architectural art books
      boxPart(0.34, 0.032, 0.26, -3.28, 0.42, -1.24, 0.8, 0, 0.14),
      boxPart(0.28, 0.026, 0.22, -3.26, 0.448, -1.25, 0.8, 0, -0.08),
      // Linear bio-fireplace brushed dark steel burner trough
      boxPart(1.94, 0.055, 0.26, -3.20, 0.47, -4.68, 0.6),
      // Ultra-thin 85" OLED TV housing bezel (centered at (-3.20, 2.08, -4.775))
      boxPart(2.24, 1.29, 0.032, -3.20, 2.08, -4.785, 0.6),
      // 2 Recessed DALI-2 ceiling magnetic track rails (Y = +6.08)
      boxPart(4.35, 0.055, 0.075, -3.10, 6.10, -1.75, 0.6),
      boxPart(4.35, 0.055, 0.075, -3.10, 6.10, 1.15, 0.6),
      // Concealed motorized curtain cornice box along West panoramic wall (X = -6.50, Y = +6.04)
      boxPart(0.24, 0.12, 7.92, -6.50, 6.06, 0.65, 0.5),
      // Recessed linear slot HVAC diffuser along north ceiling (Y = +6.09, Z = -4.25)
      boxPart(4.65, 0.06, 0.18, -3.10, 6.11, -4.25, 0.6),
      // 2 Recessed architectural ceiling multiroom speaker housings
      ...SPEAKER_POSITIONS.map(([sx, sy, sz]) => cylPart(0.22, 0.22, 0.04, 20, sx, sy + 0.05, sz)),
    ];

    // 6. Warm Brushed Brass Coffee Table Legs, Sculptural Bowl & Subtle Trim (1 DC)
    const brassParts: THREE.BufferGeometry[] = [
      // 4 slender brushed-brass coffee table legs
      cylPart(0.018, 0.018, 0.36, 8, -3.68, 0.19, -1.76),
      cylPart(0.018, 0.018, 0.36, 8, -2.22, 0.19, -1.76),
      cylPart(0.018, 0.018, 0.36, 8, -3.68, 0.19, -0.94),
      cylPart(0.018, 0.018, 0.36, 8, -2.22, 0.19, -0.94),
      // Minimalist sculpted brass centerpiece bowl on coffee table
      cylPart(0.18, 0.10, 0.07, 16, -2.55, 0.435, -1.42),
      // Subtle brass trim accent strips on marble monolith edges
      boxPart(0.025, 5.92, 0.025, -5.36, 2.97, -4.79, 0.8),
      boxPart(0.025, 5.92, 0.025, -1.04, 2.97, -4.79, 0.8),
    ];

    // 7. Merged 6 Volumetric Light Cones (open-ended tapered cylinders, vUv.y = 1 top -> 0 floor, 1 DC!)
    const beamParts: THREE.BufferGeometry[] = SPOT_POSITIONS.map((sp) => {
      const h = 5.45;
      const cone = new THREE.CylinderGeometry(0.075, 1.08, h, 20, 1, true);
      // Slight subtle tilt toward aim target
      const dx = sp.aimX - sp.x;
      const dz = sp.aimZ - sp.z;
      const tiltX = Math.atan2(dz, h);
      const tiltZ = -Math.atan2(dx, h);
      cone.translate(0, -h / 2, 0);
      cone.rotateX(tiltX);
      cone.rotateZ(tiltZ);
      cone.translate(sp.x, 5.96, sp.z);
      return cone;
    });

    // 8. Curved Laminar HVAC Cooled Air Ribbons descending from linear ceiling slot diffuser (1 DC)
    const hvacRibbonParts: THREE.BufferGeometry[] = [-4.45, -3.10, -1.75].map((rx) =>
      buildAirflowRibbon(
        [
          new THREE.Vector3(rx, 6.02, -4.22),
          new THREE.Vector3(rx, 5.10, -3.55),
          new THREE.Vector3(rx, 3.85, -2.35),
          new THREE.Vector3(rx, 2.55, -0.95),
        ],
        0.92,
        26,
      ),
    );

    // 9. Standalone primitive geometries for shaders & InstancedMeshes
    const slatGeo = new THREE.BoxGeometry(0.042, 5.92, 0.055);
    const spotHeadGeo = new THREE.CylinderGeometry(0.058, 0.058, 0.16, 12);
    const curtainPanelGeo = new THREE.PlaneGeometry(3.94, 5.78, 44, 10);
    const fireplaceGeo = new THREE.PlaneGeometry(1.88, 0.44, 1, 1);
    const floorHeatGeo = new THREE.PlaneGeometry(5.65, 5.85, 1, 1);
    floorHeatGeo.rotateX(-Math.PI / 2);
    const tvScreenGeo = new THREE.PlaneGeometry(2.16, 1.22);
    const tvHaloGeo = new THREE.PlaneGeometry(2.72, 1.68);
    const audioRingGeo = new THREE.RingGeometry(0.92, 0.965, 40);
    audioRingGeo.rotateX(-Math.PI / 2);

    return {
      floor: floorGeo,
      marble: mergeParts(marbleParts),
      sofa: mergeParts(sofaParts),
      rug: rugGeo,
      darkMetal: mergeParts(darkMetalParts),
      brass: mergeParts(brassParts),
      beams: mergeParts(beamParts),
      hvacRibbons: mergeParts(hvacRibbonParts),
      slat: slatGeo,
      spotHead: spotHeadGeo,
      curtainPanel: curtainPanelGeo,
      fireplace: fireplaceGeo,
      floorHeat: floorHeatGeo,
      tvScreen: tvScreenGeo,
      tvHalo: tvHaloGeo,
      audioRing: audioRingGeo,
    };
  }, []);

  // Populate static InstancedMeshes once (20 oak slats + 6 DALI-2 spotlight heads)
  const slatCount = 20;
  const audioRingCount = 6; // 3 concentric rings per speaker x 2 speakers

  useEffect(() => {
    const dummy = new THREE.Object3D();

    if (slatsRef.current) {
      for (let i = 0; i < slatCount; i++) {
        const t = i / (slatCount - 1);
        const x = -6.54 + t * 1.08;
        dummy.position.set(x, 2.97, -4.96);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        slatsRef.current.setMatrixAt(i, dummy.matrix);
      }
      slatsRef.current.instanceMatrix.needsUpdate = true;
    }

    if (spotHeadsRef.current) {
      SPOT_POSITIONS.forEach((sp, i) => {
        const dx = sp.aimX - sp.x;
        const dz = sp.aimZ - sp.z;
        dummy.position.set(sp.x, 5.99, sp.z);
        dummy.rotation.set(Math.atan2(dz, 5.45), 0, -Math.atan2(dx, 5.45));
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        spotHeadsRef.current?.setMatrixAt(i, dummy.matrix);
      });
      spotHeadsRef.current.instanceMatrix.needsUpdate = true;
    }
  }, []);

  // Full resource disposal on unmount
  useEffect(() => {
    return () => {
      for (const geo of Object.values(geometries)) {
        geo.dispose();
      }
      for (const mat of Object.values(materials)) {
        mat.dispose();
      }
      tvScreen.dispose();
    };
  }, [geometries, materials, tvScreen]);

  // Damped animation state (zero React re-renders per frame)
  const animState = useRef({
    time: 0,
    trackIntensity: SCENARIOS.evening.trackIntensity,
    curtainOpen: SCENARIOS.evening.curtainOpen,
    fireplaceIntensity: SCENARIOS.evening.fireplaceIntensity,
    floorHeat: SCENARIOS.evening.floorHeat,
    hvacFlow: SCENARIOS.evening.hvacFlow,
    audioPulse: SCENARIOS.evening.audioPulse,
    tvBrightness: SCENARIOS.evening.tvBrightness,
    lightColor: new THREE.Color(SCENARIOS.evening.lightHex),
    dummy: new THREE.Object3D(),
  });

  useFrame((_state, rawDelta) => {
    if (!groupRef.current || !groupRef.current.visible) return;

    const dt = Math.min(rawDelta, 0.05);
    const store = worldStore.getState();
    const sc = SCENARIOS[store.scenario];
    const hl = store.highlightedLayer;
    const isLeak = sc.leakActive;
    const lambda = reducedMotion ? 30 : isLeak ? 8.0 : 4.5;

    const st = animState.current;
    if (!reducedMotion) {
      st.time += dt;
    }

    // Smoothly damp all scenario targets
    const targetTrack = getEffectiveTrackIntensity(sc, store.dimmerLevel);
    const lightBoost = hl === 'lighting' ? 1.55 : hl !== null ? 0.72 : 1.0;
    const curtainBoost = hl === 'curtains' ? 1.65 : 1.0;
    const climateBoost = hl === 'climate' ? 1.85 : hl !== null ? 0.45 : 0.75;
    const audioBoost = hl === 'multiroom' ? 1.55 : hl !== null ? 0.55 : 1.0;

    st.trackIntensity = THREE.MathUtils.damp(st.trackIntensity, targetTrack * lightBoost, lambda, dt);
    st.curtainOpen = THREE.MathUtils.damp(st.curtainOpen, sc.curtainOpen, lambda, dt);
    st.fireplaceIntensity = THREE.MathUtils.damp(
      st.fireplaceIntensity,
      sc.fireplaceIntensity,
      lambda,
      dt,
    );
    st.floorHeat = THREE.MathUtils.damp(st.floorHeat, sc.floorHeat * climateBoost, lambda, dt);
    st.hvacFlow = THREE.MathUtils.damp(st.hvacFlow, sc.hvacFlow * climateBoost, lambda, dt);
    st.audioPulse = THREE.MathUtils.damp(st.audioPulse, sc.audioPulse * audioBoost, lambda, dt);
    st.tvBrightness = THREE.MathUtils.damp(st.tvBrightness, sc.tvBrightness, lambda, dt);

    TARGET_LIGHT_COLOR.set(sc.lightHex);
    st.lightColor.lerp(TARGET_LIGHT_COLOR, 1 - Math.exp(-lambda * dt));

    // 1. Update DALI-2 volumetric light beams
    materials.beam.uniforms.uColor.value.copy(st.lightColor);
    materials.beam.uniforms.uIntensity.value = st.trackIntensity;

    // 2. Update Bio-Fireplace GLSL flame
    materials.fireplace.uniforms.uTime.value = st.time;
    materials.fireplace.uniforms.uIntensity.value = st.fireplaceIntensity;

    // 3. Update Motorized Curtains (both South & North panels)
    const warmGlow = Math.min(1.6, (0.28 + st.trackIntensity * 0.45) * curtainBoost);
    for (const cMat of [materials.curtainSouth, materials.curtainNorth]) {
      cMat.uniforms.uOpen.value = st.curtainOpen;
      cMat.uniforms.uTime.value = st.time;
      cMat.uniforms.uWarmGlow.value = warmGlow;
      if (cMat.uniforms.uWarmColor) {
        cMat.uniforms.uWarmColor.value.copy(st.lightColor);
      }
    }

    // 4. Update Hydronic Underfloor Heating & Laminar HVAC Airflows
    materials.floorHeat.uniforms.uTime.value = st.time;
    materials.floorHeat.uniforms.uIntensity.value =
      hl === 'climate' ? Math.max(0.95, st.floorHeat) : st.floorHeat * 0.52;

    materials.hvacFlow.uniforms.uTime.value = st.time;
    materials.hvacFlow.uniforms.uIntensity.value =
      hl === 'climate' ? Math.max(0.95, st.hvacFlow) : st.hvacFlow * 0.58;

    // 5. Update OLED TV brightness & Ambilight halo
    if (tvScreenMatRef.current) {
      const screenLevel = Math.max(0.08, st.tvBrightness);
      tvScreenMatRef.current.color.setScalar(screenLevel);
    }
    if (tvHaloMatRef.current) {
      const haloBoost = hl === 'multiroom' ? 1.35 : 1.0;
      const haloAlpha = THREE.MathUtils.clamp(st.tvBrightness * 0.42 * haloBoost, 0, 0.72);
      tvHaloMatRef.current.opacity = haloAlpha;
      if (sc.tvMode === 'alert') {
        const pulse = reducedMotion ? 1.0 : 0.65 + 0.35 * Math.sin(st.time * 7.5);
        tvHaloMatRef.current.color.copy(ALARM_COLOR).multiplyScalar(pulse);
      } else if (sc.tvMode === 'cinema') {
        AMBIENT_TV_COLOR.set('#4BA3FF').lerp(WARM_COLOR, 0.35);
        tvHaloMatRef.current.color.copy(AMBIENT_TV_COLOR);
      } else {
        tvHaloMatRef.current.color.copy(st.lightColor);
      }
    }

    // 6. Update Multiroom Ceiling Speaker Concentric Acoustic Wave Rings
    if (audioRingsRef.current && audioRingMatRef.current) {
      const activeAudio = st.audioPulse > 0.03 || hl === 'multiroom';
      audioRingsRef.current.visible = activeAudio;

      if (activeAudio) {
        const isMultiroomFocus = hl === 'multiroom';
        const effectiveAudio = Math.max(st.audioPulse, isMultiroomFocus ? 0.85 : 0);
        const targetOpacity = isMultiroomFocus
          ? THREE.MathUtils.clamp(effectiveAudio * 0.44, 0, 0.62)
          : THREE.MathUtils.clamp(effectiveAudio * 0.13, 0, 0.18);
        audioRingMatRef.current.opacity = THREE.MathUtils.damp(
          audioRingMatRef.current.opacity,
          targetOpacity,
          lambda,
          dt,
        );
        audioRingMatRef.current.color.copy(
          isLeak ? ALARM_COLOR : store.scenario === 'cinema' ? WARM_COLOR : CYAN_COLOR,
        );

        const dummy = st.dummy;
        let idx = 0;
        for (const [sx, sy, sz] of SPEAKER_POSITIONS) {
          for (let r = 0; r < 3; r++) {
            const phase = reducedMotion
              ? (r + 0.5) / 3
              : (st.time * (isLeak ? 1.1 : 0.44) + r / 3) % 1;
            const scale = 0.22 + phase * (isMultiroomFocus ? 1.35 : 1.10);
            const dropY = sy - 0.10 - phase * (isMultiroomFocus ? 1.75 : 1.35);
            dummy.position.set(sx, dropY, sz);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(scale, 1, scale);
            dummy.updateMatrix();
            audioRingsRef.current.setMatrixAt(idx++, dummy.matrix);
          }
        }
        audioRingsRef.current.instanceMatrix.needsUpdate = true;
      }
    }

    // 7. Update Shadow-Free Interior PointLights (max 2 lights, castShadow = false)
    if (interiorLightRef.current) {
      interiorLightRef.current.color.copy(st.lightColor);
      interiorLightRef.current.intensity = 1.2 + st.trackIntensity * 4.2;
    }
    if (fireplaceLightRef.current) {
      const flicker =
        st.fireplaceIntensity > 0.02 && !reducedMotion
          ? 0.92 + 0.08 * Math.sin(st.time * 9.3) + 0.05 * Math.cos(st.time * 14.7)
          : 1.0;
      fireplaceLightRef.current.intensity = st.fireplaceIntensity * 4.5 * flicker;
    }
  });

  return (
    <group ref={groupRef} name="living-room-act">
      {/* 1. Chevron Smoked Oak Parquet Floor (1 DC) */}
      <mesh geometry={geometries.floor} receiveShadow>
        <meshStandardMaterial
          color="#FFF7EE"
          map={textures.parquetMap}
          roughnessMap={textures.parquetRoughness}
          bumpMap={textures.parquetBump}
          bumpScale={0.022}
          roughness={1.0}
          metalness={0.04}
        />
      </mesh>

      {/* 2. Dark Marble Feature Monolith Wall + Bio-Fireplace Portal (1 DC) */}
      <mesh geometry={geometries.marble} castShadow receiveShadow>
        <meshStandardMaterial
          color="#FFFFFF"
          map={textures.marbleMap}
          roughnessMap={textures.marbleRoughness}
          bumpMap={textures.marbleBump}
          bumpScale={0.014}
          roughness={1.0}
          metalness={0.14}
        />
      </mesh>

      {/* 3. Decorative Vertical Oak Slat Panel — InstancedMesh (1 DC) */}
      <instancedMesh ref={slatsRef} args={[geometries.slat, undefined, slatCount]}>
        <meshStandardMaterial
          color="#F0DEC8"
          map={textures.parquetMap}
          roughnessMap={textures.parquetRoughness}
          roughness={1.0}
          metalness={0.04}
        />
      </instancedMesh>

      {/* 4. Designer L-Shaped Modular Sofa, Cushions & Accent Pillows (1 DC) */}
      <mesh geometry={geometries.sofa} castShadow receiveShadow>
        <meshStandardMaterial color="#424B5B" roughness={0.90} metalness={0.02} />
      </mesh>

      {/* 5. Sculptural Woven Wool Area Rug (1 DC) */}
      <mesh geometry={geometries.rug} receiveShadow>
        <meshStandardMaterial color="#272F3C" roughness={0.96} metalness={0.0} />
      </mesh>

      {/* 6. Dark Smoked Glass Coffee Table, OLED Bezel, Magnetic Tracks, Diffuser & Speakers (1 DC) */}
      <mesh geometry={geometries.darkMetal} castShadow receiveShadow>
        <meshStandardMaterial
          color="#3A4252"
          map={textures.aluminumMap}
          roughnessMap={textures.aluminumRoughness}
          metalness={0.78}
          roughness={1.0}
        />
      </mesh>

      {/* 7. Warm Brushed Brass Coffee Table Frame & Monolith Trim (1 DC) */}
      <mesh geometry={geometries.brass} castShadow>
        <meshStandardMaterial color={PALETTE.warm400} metalness={0.88} roughness={0.22} />
      </mesh>

      {/* 8. Living Bio-Fireplace GLSL Flame inside Marble Hearth (1 DC) */}
      <mesh
        geometry={geometries.fireplace}
        position={[-3.2, 0.72, -4.64]}
        material={materials.fireplace}
      />

      {/* 9. Layer `lighting`: DALI-2 Track Spotlight Housings — InstancedMesh (1 DC) */}
      <instancedMesh ref={spotHeadsRef} args={[geometries.spotHead, undefined, SPOT_POSITIONS.length]}>
        <meshStandardMaterial color="#181D26" metalness={0.82} roughness={0.28} />
      </instancedMesh>

      {/* 10. Layer `lighting`: 6 Merged Volumetric Light Cones — GLSL AdditiveBlending (1 DC) */}
      <mesh geometry={geometries.beams} material={materials.beam} />

      {/* 11-12. Layer `curtains`: Full-Height 5.78m Motorized Blackout Curtains on West Panoramic Wall (2 DCs) */}
      <mesh
        geometry={geometries.curtainPanel}
        position={[-6.52, 3.12, 2.61]}
        rotation={[0, Math.PI / 2, 0]}
        material={materials.curtainSouth}
      />
      <mesh
        geometry={geometries.curtainPanel}
        position={[-6.52, 3.12, -1.31]}
        rotation={[0, Math.PI / 2, 0]}
        material={materials.curtainNorth}
      />

      {/* 13. Layer `climate`: Hydronic Underfloor Heating Serpentine Grid under Parquet (1 DC) */}
      <mesh
        geometry={geometries.floorHeat}
        position={[-3.12, 0.036, -0.45]}
        material={materials.floorHeat}
      />

      {/* 14. Layer `climate`: Laminar HVAC Cooled Air Ribbons from Ceiling Slot Diffuser (1 DC) */}
      <mesh geometry={geometries.hvacRibbons} material={materials.hvacFlow} />

      {/* 15. Layer `multiroom`: Ultra-Thin 85" OLED TV Live CanvasTexture Screen (1 DC) */}
      <mesh geometry={geometries.tvScreen} position={[-3.2, 2.08, -4.765]}>
        <meshBasicMaterial ref={tvScreenMatRef} map={tvScreen.texture} toneMapped={false} />
      </mesh>

      {/* 16. Layer `multiroom`: OLED TV Soft Ambilight Wall Halo (1 DC) */}
      <mesh geometry={geometries.tvHalo} position={[-3.2, 2.08, -4.80]}>
        <meshBasicMaterial
          ref={tvHaloMatRef}
          color={PALETTE.warm500}
          transparent
          opacity={0.22}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>

      {/* 17. Layer `multiroom`: Expanding Concentric Ceiling Speaker Acoustic Wave Rings — InstancedMesh (1 DC) */}
      <instancedMesh
        ref={audioRingsRef}
        args={[geometries.audioRing, undefined, audioRingCount]}
      >
        <meshBasicMaterial
          ref={audioRingMatRef}
          color={PALETTE.cyan400}
          transparent
          opacity={0.12}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </instancedMesh>

      {/* Shadow-Free Architectural Interior Bounce Lights (max 2, castShadow = false) */}
      <pointLight
        ref={interiorLightRef}
        position={[-2.8, 3.8, -0.8]}
        color={PALETTE.warm500}
        intensity={4.5}
        distance={13}
        decay={1.8}
        castShadow={false}
      />
      <pointLight
        ref={fireplaceLightRef}
        position={[-3.2, 0.92, -3.9]}
        color="#FF7A2E"
        intensity={3.6}
        distance={7.5}
        decay={2.0}
        castShadow={false}
      />
    </group>
  );
}

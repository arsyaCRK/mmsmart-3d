import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ACT_PRESENCE_RANGES } from '../../data/acts';
import { SCENARIOS, getEffectiveTrackIntensity } from '../../data/scenarios';
import { worldStore } from '../../state/worldStore';
import { batchStaticMeshesByMaterial, disposeObject3D, loadDracoGlb } from '../glbLoader';
import { PALETTE } from '../palette';
import { createCanPulseMaterial, createWaterMaterial } from '../shaders';
import type { SceneTexturePack } from '../textures';

export interface VillaCutawayActProps {
  scrollProgressRef: MutableRefObject<number>;
  textures: SceneTexturePack;
  reducedMotion: boolean;
  isMobile?: boolean;
}

const PRESERVE_VILLA_NODES: ReadonlySet<string> = new Set([
  'Living_TV_Screen',
  'Bathroom_Mirror_Backlight',
  'WLS4_Zone',
]);

// Real Blender CAD coordinates from public/models/villa.glb (#63)
const POOL_WATER_POS: readonly [number, number, number] = [-3.6, -0.05, 7.3];
const POOL_WATER_SIZE: readonly [number, number] = [6.36, 2.86];
const DIN_ORIGIN: readonly [number, number, number] = [4.5, -1.3, 1.8];
const WLS4_ZONE: readonly [number, number, number] = [4.2, 0.02, 3.0];
const MIMIPANEL_MOUNT: readonly [number, number, number] = [4.05, 1.8, 0.155];

const TEMP_COLOR = new THREE.Color();
const TARGET_LIGHT_COLOR = new THREE.Color();
const TARGET_SKY_COLOR = new THREE.Color();
const WATER_WARM_COLOR = new THREE.Color();
const ALARM_COLOR = new THREE.Color(PALETTE.alarm500);
const WARM_GOLD = new THREE.Color(PALETTE.warm400);
const CYAN_COLOR = new THREE.Color(PALETTE.cyan400);
const LAWN_TWILIGHT_COLOR = new THREE.Color('#2B3B2F');
const LAWN_MORNING_COLOR = new THREE.Color('#394D3D');
const TARGET_LAWN_COLOR = new THREE.Color();

interface TintedMatEntry {
  mat: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  eveningScale: number;
  morningScale: number;
}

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
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(x, y, z);
  return geo;
}

function spherePart(radius: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, 12, 10);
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

function isStandardMat(mat: THREE.Material): mat is THREE.MeshStandardMaterial {
  return 'emissive' in mat && 'emissiveIntensity' in mat;
}

export function VillaCutawayAct({
  scrollProgressRef,
  textures: _textures,
  reducedMotion,
}: VillaCutawayActProps) {
  const { gl } = useThree();
  const [villaScene, setVillaScene] = useState<THREE.Group | null>(null);

  const villaGroupRef = useRef<THREE.Group>(null);
  const waterMeshRef = useRef<THREE.Mesh>(null);
  const dinTeaserGroupRef = useRef<THREE.Group>(null);
  const act6GroupRef = useRef<THREE.Group>(null);

  // Dynamic emissive & twilight outdoor material references extracted from villa.glb
  const ledWarmMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const bollardGlowMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);
  const outdoorStoneMatsRef = useRef<TintedMatEntry[]>([]);
  const lawnMatsRef = useRef<THREE.MeshStandardMaterial[]>([]);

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

  // Damped animation state (zero React re-renders per frame)
  const animState = useRef({
    coveIntensity: SCENARIOS.evening.coveIntensity,
    trackIntensity: SCENARIOS.evening.trackIntensity,
    warmIntensity: 0.85,
    alarmMix: 0,
    morningMix: 0,
    time: 0,
    lightColor: new THREE.Color(SCENARIOS.evening.lightHex),
    skyColor: new THREE.Color(SCENARIOS.evening.skyHorizonHex),
  });

  // Load photorealistic Blender CAD villa.glb, preserve dynamic nodes, batch static meshes
  useEffect(() => {
    let cancelled = false;
    let loadedGroup: THREE.Group | null = null;

    loadDracoGlb('models/villa.glb')
      .then((rawGroup) => {
        if (cancelled) {
          disposeObject3D(rawGroup);
          return;
        }

        const batched = batchStaticMeshesByMaterial(rawGroup, PRESERVE_VILLA_NODES);
        if (batched !== rawGroup) {
          disposeObject3D(rawGroup);
        }
        loadedGroup = batched;

        const ledSet = new Set<THREE.MeshStandardMaterial>();
        const bollardSet = new Set<THREE.MeshStandardMaterial>();
        const stoneSeen = new Set<THREE.MeshStandardMaterial>();
        const stoneEntries: TintedMatEntry[] = [];
        const lawnSet = new Set<THREE.MeshStandardMaterial>();

        batched.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          let isTransparent = false;
          for (const mat of mats) {
            if (!mat) continue;
            if (mat.transparent) isTransparent = true;
            if (isStandardMat(mat)) {
              if (mat.name === 'Mat_LED_Warm') {
                ledSet.add(mat);
              } else if (mat.name === 'Mat_Bollard_Glow') {
                bollardSet.add(mat);
              } else if (
                (mat.name === 'Mat_Travertine_Light' || mat.name === 'Mat_Gravel_Light') &&
                !stoneSeen.has(mat)
              ) {
                stoneSeen.add(mat);
                const baseColor = mat.color.clone();
                mat.color.copy(baseColor).multiplyScalar(0.78);
                stoneEntries.push({
                  mat,
                  baseColor,
                  eveningScale: 0.78,
                  morningScale: 0.94,
                });
              } else if (mat.name === 'Mat_Travertine_Deck' && !stoneSeen.has(mat)) {
                stoneSeen.add(mat);
                const baseColor = mat.color.clone();
                mat.color.copy(baseColor).multiplyScalar(0.84);
                stoneEntries.push({
                  mat,
                  baseColor,
                  eveningScale: 0.84,
                  morningScale: 0.96,
                });
              } else if (mat.name === 'Mat_Lawn_Twilight') {
                mat.color.copy(LAWN_TWILIGHT_COLOR);
                mat.roughness = Math.max(mat.roughness, 0.94);
                lawnSet.add(mat);
              }
            }
          }
          if (!isTransparent) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });

        ledWarmMatsRef.current = Array.from(ledSet);
        bollardGlowMatsRef.current = Array.from(bollardSet);
        outdoorStoneMatsRef.current = stoneEntries;
        lawnMatsRef.current = Array.from(lawnSet);

        setVillaScene(batched);
        gl.shadowMap.needsUpdate = true;
        window.dispatchEvent(
          new CustomEvent('mmsmart:glb-loaded', { detail: { name: 'villa.glb' } }),
        );
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('[VillaCutawayAct] Failed to load models/villa.glb:', err);
        }
      });

    return () => {
      cancelled = true;
      ledWarmMatsRef.current = [];
      bollardGlowMatsRef.current = [];
      outdoorStoneMatsRef.current = [];
      lawnMatsRef.current = [];
      if (loadedGroup) {
        disposeObject3D(loadedGroup);
      }
      setVillaScene(null);
    };
  }, [gl]);

  // Custom GLSL shaders (disposed on unmount)
  const waterMaterial = useMemo(() => createWaterMaterial(), []);
  const dinTeaserPulseMat = useMemo(() => createCanPulseMaterial(PALETTE.cyan400), []);

  // Lightweight geometries: pool water, DIN teaser proxy (outside Act 3), Act 6 configurator overlays
  const geometries = useMemo(() => {
    // 1. Live GLSL infinity pool water plane at Pool_Water_Plane (-3.60, -0.05, 7.30)
    const waterGeo = new THREE.PlaneGeometry(POOL_WATER_SIZE[0], POOL_WATER_SIZE[1], 24, 10);
    // Align vUv.y = 0 to house edge (-Z) once rotated by rotation.x = -Math.PI / 2
    const waterUv = waterGeo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < waterUv.count; i++) {
      waterUv.setY(i, 1 - waterUv.getY(i));
    }
    waterUv.needsUpdate = true;

    // 2. DIN Cabinet Teaser Proxy aligned to DIN_ORIGIN = (4.50, -1.30, 1.80) (visible ONLY outside Act 3)
    const [dx, dy, dz] = DIN_ORIGIN;
    const dinTeaserBodyGeo = mergeParts([
      boxPart(1.72, 2.05, 0.42, dx, dy, dz),
      boxPart(1.74, 0.06, 0.04, dx, dy + 0.99, dz + 0.21),
      boxPart(1.74, 0.06, 0.04, dx, dy - 0.99, dz + 0.21),
      boxPart(0.06, 2.05, 0.04, dx - 0.84, dy, dz + 0.21),
      boxPart(0.06, 2.05, 0.04, dx + 0.84, dy, dz + 0.21),
      boxPart(1.44, 0.30, 0.10, dx, dy + 0.41, dz + 0.16),
      boxPart(1.44, 0.30, 0.10, dx, dy - 0.43, dz + 0.16),
    ]);

    const teaserCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(dx - 0.65, dy + 0.41, dz + 0.22),
      new THREE.Vector3(dx + 0.65, dy + 0.41, dz + 0.22),
      new THREE.Vector3(dx + 0.65, dy, dz + 0.22),
      new THREE.Vector3(dx - 0.65, dy, dz + 0.22),
      new THREE.Vector3(dx - 0.65, dy - 0.43, dz + 0.22),
      new THREE.Vector3(dx + 0.65, dy - 0.43, dz + 0.22),
    ]);
    const dinTeaserBusGeo = new THREE.TubeGeometry(teaserCurve, 36, 0.024, 6, false);

    // 3. Act 6 Lightweight Configurator Subsystem Indicators (STRICTLY visible only when p >= 0.84)
    const proxyLightingGeo = mergeParts([
      // Living room DALI ceiling tracks & floor light pool
      boxPart(4.6, 0.06, 0.08, -3.2, 6.24, -1.28),
      boxPart(4.6, 0.06, 0.08, -3.2, 6.24, 1.35),
      // Kitchen island & Master bedroom tracks
      boxPart(2.8, 0.05, 0.07, 4.6, 3.12, -2.5),
      boxPart(3.4, 0.06, 0.08, 4.8, 6.22, -3.5),
      ringPart(0.35, 1.65, -3.2, 0.04, -1.0),
      ringPart(0.30, 1.30, 4.8, 3.49, -3.5),
    ]);

    const proxyClimateFloorParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const z = -2.4 + i * 0.85;
      proxyClimateFloorParts.push(boxPart(4.8, 0.02, 0.07, -3.15, 0.035, z));
    }
    for (let i = 0; i < 4; i++) {
      const z = -4.2 + i * 0.95;
      proxyClimateFloorParts.push(boxPart(3.2, 0.02, 0.07, 4.8, 3.485, z));
    }
    const proxyClimateFloorGeo = mergeParts(proxyClimateFloorParts);

    const proxyClimateHvacGeo = mergeParts([
      // Living room diffuser strictly below mezzanine slab (Y <= 3.05)
      boxPart(4.2, 0.05, 0.14, -3.2, 3.02, -2.55),
      boxPart(0.12, 1.15, 0.04, -4.4, 2.35, -1.75),
      boxPart(0.12, 1.15, 0.04, -2.0, 2.35, -1.75),
      // Master suite upper HVAC diffuser
      boxPart(3.4, 0.05, 0.14, 4.8, 6.08, -4.6),
      boxPart(0.12, 1.45, 0.04, 4.8, 5.25, -4.15),
    ]);

    const proxyCurtainsGeo = mergeParts([
      // West double-height panoramic cornice & drape panels at Curtain_Track_West (-6.58, 6.29, 1.12)
      boxPart(0.10, 0.08, 7.1, -6.58, 6.28, 1.15),
      boxPart(0.05, 6.18, 2.0, -6.56, 3.15, -1.35),
      boxPart(0.05, 6.18, 2.0, -6.56, 3.15, 3.65),
      // Master suite 2nd-floor south glazing curtain strip
      boxPart(4.4, 0.07, 0.10, 4.8, 6.12, 4.82),
      boxPart(1.15, 2.55, 0.05, 3.25, 4.80, 4.80),
      boxPart(1.15, 2.55, 0.05, 6.35, 4.80, 4.80),
    ]);

    const [wx, wy, wz] = WLS4_ZONE;
    const proxySecurityGeo = mergeParts([
      // Rooftop perimeter corner beacons
      spherePart(0.15, -7.1, 6.82, 5.1),
      spherePart(0.15, 7.1, 6.82, 5.1),
      spherePart(0.15, -7.1, 6.82, -5.2),
      spherePart(0.15, 7.1, 6.82, -5.2),
      // Real Bathroom WLS4 wet-zone beacon at WLS4_Zone (4.20, 0.02, 3.00)
      ringPart(0.28, 0.50, wx, wy + 0.03, wz),
      spherePart(0.13, wx, wy + 0.16, wz),
      // Real DIN cabinet security halo frame at DIN_ORIGIN (4.50, -1.30, 1.80)
      boxPart(1.88, 0.05, 0.05, dx, dy + 1.08, dz + 0.24),
      boxPart(1.88, 0.05, 0.05, dx, dy - 1.08, dz + 0.24),
      boxPart(0.05, 2.20, 0.05, dx - 0.94, dy, dz + 0.24),
      boxPart(0.05, 2.20, 0.05, dx + 0.94, dy, dz + 0.24),
    ]);

    const proxyMultiroomGeo = mergeParts([
      // Concentric acoustic wave rings over Living Room & Master Suite
      ringPart(0.45, 0.56, -3.2, 4.2, -1.28),
      ringPart(1.05, 1.16, -3.2, 4.2, -1.28),
      ringPart(1.65, 1.76, -3.2, 4.2, -1.28),
      ringPart(0.35, 0.45, 4.8, 5.4, -3.5),
      ringPart(0.85, 0.95, 4.8, 5.4, -3.5),
      // Living Room OLED TV halo aligned to Living_TV_Screen (-3.20, 1.815, -4.77)
      boxPart(2.05, 1.18, 0.04, -3.2, 1.815, -4.77),
    ]);

    const [mx, my, mz] = MIMIPANEL_MOUNT;
    const panelBackboneCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(mx, my, mz + 0.02),
      new THREE.Vector3(mx, 0.12, mz + 0.02),
      new THREE.Vector3(dx, -0.18, 1.62),
      new THREE.Vector3(dx, dy + 0.95, dz),
    ]);
    const panelBackboneTube = new THREE.TubeGeometry(panelBackboneCurve, 28, 0.032, 6, false);
    const proxyPanelGeo = mergeParts([
      // Warm amber MiMiPanel frame beacon at MiMiPanel_Mount (4.05, 1.80, 0.155)
      boxPart(0.76, 0.52, 0.05, mx, my, mz + 0.02),
      ringPart(0.42, 0.52, mx, my, mz + 0.06, 0),
      panelBackboneTube,
    ]);

    return {
      water: waterGeo,
      dinTeaserBody: dinTeaserBodyGeo,
      dinTeaserBus: dinTeaserBusGeo,
      proxyLighting: proxyLightingGeo,
      proxyClimateFloor: proxyClimateFloorGeo,
      proxyClimateHvac: proxyClimateHvacGeo,
      proxyCurtains: proxyCurtainsGeo,
      proxySecurity: proxySecurityGeo,
      proxyMultiroom: proxyMultiroomGeo,
      proxyPanel: proxyPanelGeo,
    };
  }, []);

  // Clean GPU disposal on unmount
  useEffect(() => {
    return () => {
      for (const geo of Object.values(geometries)) {
        geo.dispose();
      }
      waterMaterial.dispose();
      dinTeaserPulseMat.dispose();
    };
  }, [geometries, waterMaterial, dinTeaserPulseMat]);

  // Synchronous zero-rerender animation loop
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

    // Cull the entire villa & pool water during tight Act 4 close-up (p in [0.60, 0.68])
    // where mimipanel_suite.glb fills the viewport — saves ~35 draw calls!
    const hideForAct4 = p >= 0.6 && p <= 0.68;
    if (villaGroupRef.current && villaGroupRef.current.visible === hideForAct4) {
      villaGroupRef.current.visible = !hideForAct4;
    }
    if (waterMeshRef.current && waterMeshRef.current.visible === hideForAct4) {
      waterMeshRef.current.visible = !hideForAct4;
    }

    if (hideForAct4) {
      if (dinTeaserGroupRef.current && dinTeaserGroupRef.current.visible) {
        dinTeaserGroupRef.current.visible = false;
      }
      if (act6GroupRef.current && act6GroupRef.current.visible) {
        act6GroupRef.current.visible = false;
      }
      return;
    }

    const effectiveTrack = getEffectiveTrackIntensity(sc, store.dimmerLevel);
    const targetCove = sc.coveIntensity * (0.4 + 0.6 * store.dimmerLevel);
    st.coveIntensity = THREE.MathUtils.damp(st.coveIntensity, targetCove, lambda, dt);
    st.trackIntensity = THREE.MathUtils.damp(st.trackIntensity, effectiveTrack, lambda, dt);
    st.warmIntensity = THREE.MathUtils.damp(
      st.warmIntensity,
      Math.max(0.2, targetCove * 0.85),
      lambda,
      dt,
    );
    st.alarmMix = THREE.MathUtils.damp(st.alarmMix, isLeak ? 1 : 0, lambda, dt);
    st.morningMix = THREE.MathUtils.damp(
      st.morningMix,
      store.scenario === 'morning' ? 1 : 0,
      lambda,
      dt,
    );

    // Subtle twilight albedo grounding on outdoor travertine/gravel/lawn
    const stoneEntries = outdoorStoneMatsRef.current;
    for (let i = 0; i < stoneEntries.length; i++) {
      const entry = stoneEntries[i];
      const scale = THREE.MathUtils.lerp(entry.eveningScale, entry.morningScale, st.morningMix);
      entry.mat.color.copy(entry.baseColor).multiplyScalar(scale);
    }
    const lawnMats = lawnMatsRef.current;
    if (lawnMats.length > 0) {
      TARGET_LAWN_COLOR.copy(LAWN_TWILIGHT_COLOR).lerp(LAWN_MORNING_COLOR, st.morningMix);
      for (let i = 0; i < lawnMats.length; i++) {
        lawnMats[i].color.copy(TARGET_LAWN_COLOR);
      }
    }

    TARGET_LIGHT_COLOR.set(sc.lightHex);
    TARGET_SKY_COLOR.set(sc.skyHorizonHex);
    st.lightColor.lerp(TARGET_LIGHT_COLOR, 1 - Math.exp(-lambda * dt));
    st.skyColor.lerp(TARGET_SKY_COLOR, 1 - Math.exp(-lambda * dt));

    // Modulate Mat_LED_Warm and Mat_Bollard_Glow smoothly by scenario * dimmerLevel
    const leakPulse = isLeak && !reducedMotion ? 0.6 + 0.4 * Math.sin(st.time * 7.5) : 1.0;
    const ledStrength = THREE.MathUtils.clamp(st.coveIntensity * 3.8 * leakPulse, 0.35, 5.2);
    const bollardStrength = THREE.MathUtils.clamp(
      (0.55 + st.coveIntensity * 3.6) * leakPulse,
      0.55,
      6.0,
    );

    TEMP_COLOR.copy(st.lightColor).lerp(ALARM_COLOR, st.alarmMix * 0.72);

    const ledMats = ledWarmMatsRef.current;
    for (let i = 0; i < ledMats.length; i++) {
      ledMats[i].emissive.copy(TEMP_COLOR);
      ledMats[i].emissiveIntensity = ledStrength;
    }

    const bollardMats = bollardGlowMatsRef.current;
    for (let i = 0; i < bollardMats.length; i++) {
      bollardMats[i].emissive.copy(TEMP_COLOR);
      bollardMats[i].emissiveIntensity = bollardStrength;
    }

    // Update live GLSL pool water uniforms
    if (waterMaterial.uniforms.uTime) {
      waterMaterial.uniforms.uTime.value = st.time;
    }
    if (waterMaterial.uniforms.uWarmColor) {
      WATER_WARM_COLOR.copy(st.lightColor).lerp(ALARM_COLOR, st.alarmMix * 0.75);
      waterMaterial.uniforms.uWarmColor.value.copy(WATER_WARM_COLOR);
    }
    if (waterMaterial.uniforms.uSkyColor) {
      waterMaterial.uniforms.uSkyColor.value.copy(st.skyColor);
    }
    if (waterMaterial.uniforms.uWarmIntensity) {
      waterMaterial.uniforms.uWarmIntensity.value = st.warmIntensity;
    }
    if (waterMaterial.uniforms.uAlarmMix) {
      // Keep alarmMix <= 0.24 on the rectangular pool so corner alpha stays solid while adding red alarm shimmer
      waterMaterial.uniforms.uAlarmMix.value = st.alarmMix * 0.24;
    }

    // Toggle DIN Cabinet Teaser Proxy strictly outside DinCabinetAct presence [0.26, 0.66]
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

    // Act 6 Configurator 6 Subsystem Indicators — STRICTLY visible only when p >= 0.84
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

      if (subs.curtains && proxyCurtainMeshRef.current) {
        const sway = reducedMotion ? 1 : 0.92 + 0.08 * Math.sin(st.time * 1.4);
        proxyCurtainMeshRef.current.scale.set(1, 1, sway);
      }
      if (subs.multiroom && proxyMultiroomMeshRef.current) {
        const wave = reducedMotion ? 1 : 0.96 + 0.06 * Math.sin(st.time * 2.4);
        proxyMultiroomMeshRef.current.scale.set(wave, 1, wave);
      }
      if (subs.security && proxySecurityBeaconMatRef.current) {
        const secPulse = reducedMotion ? 1 : 0.65 + 0.35 * Math.sin(st.time * 4.5);
        TEMP_COLOR.copy(isLeak ? ALARM_COLOR : CYAN_COLOR).lerp(
          WARM_GOLD,
          isLeak ? 0 : 0.15,
        );
        proxySecurityBeaconMatRef.current.color.copy(TEMP_COLOR).multiplyScalar(secPulse);
      }
    }
  });

  return (
    <group name="villa-cutaway-act">
      {/* 1. Photorealistic Blender CAD Villa (batched <= 45 DCs, culled in Act 4 [0.60..0.68]) */}
      <group ref={villaGroupRef} name="villa-glb-root">
        {villaScene && <primitive object={villaScene} />}
      </group>

      {/* 2. Live GLSL Infinity Pool Water at Pool_Water_Plane = (-3.60, -0.05, 7.30) */}
      <mesh
        ref={waterMeshRef}
        geometry={geometries.water}
        material={waterMaterial}
        position={[POOL_WATER_POS[0], POOL_WATER_POS[1], POOL_WATER_POS[2]]}
        rotation={[-Math.PI / 2, 0, 0]}
        name="villa-pool-water"
      />

      {/* 3. DIN Cabinet Teaser Proxy (strictly hidden during Act 3 [0.26..0.66], 2 DCs) */}
      <group ref={dinTeaserGroupRef} name="din-teaser-proxy">
        <mesh geometry={geometries.dinTeaserBody} castShadow receiveShadow>
          <meshStandardMaterial color="#18202B" metalness={0.72} roughness={0.36} />
        </mesh>
        <mesh geometry={geometries.dinTeaserBus} material={dinTeaserPulseMat} />
      </group>

      {/* 4. Act 6 Configurator 6 Toggleable 3D Subsystem Indicators (STRICTLY visible >= 0.84) */}
      <group ref={act6GroupRef} visible={false} name="act6-configurator-proxies">
        <group ref={proxyLightingRef}>
          <mesh geometry={geometries.proxyLighting}>
            <meshBasicMaterial
              color={PALETTE.warm400}
              transparent
              opacity={0.52}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </group>

        <group ref={proxyClimateRef}>
          <mesh geometry={geometries.proxyClimateFloor}>
            <meshBasicMaterial
              color={PALETTE.warm500}
              transparent
              opacity={0.44}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <mesh geometry={geometries.proxyClimateHvac}>
            <meshBasicMaterial
              color={PALETTE.cyan400}
              transparent
              opacity={0.40}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </group>

        <group ref={proxyCurtainsRef}>
          <mesh ref={proxyCurtainMeshRef} geometry={geometries.proxyCurtains}>
            <meshBasicMaterial
              color="#7DD3FC"
              transparent
              opacity={0.28}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </group>

        <group ref={proxySecurityRef}>
          <mesh geometry={geometries.proxySecurity}>
            <meshBasicMaterial
              ref={proxySecurityBeaconMatRef}
              color={PALETTE.cyan400}
              transparent
              opacity={0.75}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </group>

        <group ref={proxyMultiroomRef}>
          <mesh ref={proxyMultiroomMeshRef} geometry={geometries.proxyMultiroom}>
            <meshBasicMaterial
              color="#38BDF8"
              transparent
              opacity={0.46}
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
              color={PALETTE.warm500}
              transparent
              opacity={0.68}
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

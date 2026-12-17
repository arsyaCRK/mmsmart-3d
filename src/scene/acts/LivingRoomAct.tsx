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

// Exact Blender CAD living room markers from public/models/villa.glb (#63)
const FIREPLACE_POS: readonly [number, number, number] = [-3.2, 0.56, -5.04];
const FIREPLACE_SIZE: readonly [number, number] = [1.28, 0.36];

const TV_SCREEN_POS: readonly [number, number, number] = [-3.2, 1.815, -4.779];
const TV_SCREEN_SIZE: readonly [number, number] = [1.87, 1.04];

// West panoramic curtains: Curtain_Track_West y=6.29 -> Curtain_Floor_Anchor y=0.005,
// strictly in front of mezzanine (z in [-2.40, +4.70], total span 7.10 m = 2 x 3.55 m)
const CURTAIN_X = -6.58;
const CURTAIN_Y_TOP = 6.29;
const CURTAIN_Y_BOT = 0.005;
const CURTAIN_HEIGHT = CURTAIN_Y_TOP - CURTAIN_Y_BOT; // 6.285 m
const CURTAIN_CENTER_Y = (CURTAIN_Y_TOP + CURTAIN_Y_BOT) * 0.5; // 3.1475 m
const CURTAIN_PANEL_WIDTH = 3.55;
const CURTAIN_SOUTH_Z = 2.925; // covers [+1.15, +4.70]
const CURTAIN_NORTH_Z = -0.625; // covers [-2.40, +1.15]

// Volumetric DALI-2 ceiling cones strictly in double-height atrium (in front of mezzanine Z > -2.4)
const BEAM_SPOTS: readonly { x: number; z: number; aimX: number; aimZ: number }[] = [
  { x: -4.65, z: -1.15, aimX: -4.4, aimZ: -1.45 },
  { x: -1.75, z: -1.15, aimX: -2.0, aimZ: -1.45 },
  { x: -4.65, z: 1.45, aimX: -4.35, aimZ: 0.9 },
  { x: -1.75, z: 1.45, aimX: -2.05, aimZ: 0.9 },
];

const SPEAKER_POSITIONS: readonly [number, number, number][] = [
  [-4.6, 6.08, -0.55],
  [-1.8, 6.08, -0.55],
];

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
 * Builds an aerodynamic curved laminar ribbon strip along a 3D CatmullRomCurve3
 * with uv.x in [0..1] along flow direction and uv.y in [0..1] across width.
 */
function buildAirflowRibbon(
  points: THREE.Vector3[],
  width: number,
  segments = 24,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const pt = curve.getPoint(t);
    const halfW = width * (0.48 + 0.52 * t) * 0.5;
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

export function LivingRoomAct({
  scrollProgressRef,
  textures: _textures,
  reducedMotion,
  lang,
}: LivingRoomActProps) {
  const groupRef = useRef<THREE.Group>(null);
  useActPresence(groupRef, scrollProgressRef, ACT_PRESENCE_RANGES.livingRoom);

  const fireplaceMeshRef = useRef<THREE.Mesh>(null);
  const floorHeatMeshRef = useRef<THREE.Mesh>(null);
  const hvacMeshRef = useRef<THREE.Mesh>(null);
  const beamsMeshRef = useRef<THREE.Mesh>(null);
  const audioRingsRef = useRef<THREE.InstancedMesh>(null);
  const audioRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const tvScreenMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const interiorLightRef = useRef<THREE.PointLight>(null);
  const fireplaceLightRef = useRef<THREE.PointLight>(null);

  // Redraw OLED TV CanvasTexture ONLY when tvMode or lang changes (never per frame)
  const tvMode = useWorldState((s) => SCENARIOS[s.scenario].tvMode);
  const tvScreen = useMemo(() => createTvScreenTexture(), []);

  useEffect(() => {
    tvScreen.update(tvMode, lang);
  }, [tvScreen, tvMode, lang]);

  // Custom GLSL interactive scenario materials (all disposed on unmount)
  const materials = useMemo(() => {
    const beam = createVolumetricBeamMaterial(PALETTE.warm500);
    const fireplace = createFireplaceMaterial();

    const curtainSouth = createCurtainFabricMaterial('#2D3440');
    curtainSouth.uniforms.uSide.value = -1.0;
    curtainSouth.uniforms.uHalfWidth.value = CURTAIN_PANEL_WIDTH * 0.5;

    const curtainNorth = createCurtainFabricMaterial('#2D3440');
    curtainNorth.uniforms.uSide.value = 1.0;
    curtainNorth.uniforms.uHalfWidth.value = CURTAIN_PANEL_WIDTH * 0.5;

    const floorHeat = createClimateFlowMaterial('floor');
    const hvacFlow = createClimateFlowMaterial('hvac');

    // Soft radial/rounded-edge rear Ambilight glow behind OLED TV (zero hard rectangular border!)
    const tvHalo = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color('#B86D2A') },
        uOpacity: { value: 0.14 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;

        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          vec2 d = abs(p) - vec2(0.68, 0.62);
          float dist = length(max(d, 0.0));
          float edgeFade = smoothstep(1.0, 0.72, max(abs(p.x), abs(p.y)));
          float glow = exp(-dist * 7.5) * edgeFade;
          float alpha = clamp(glow * uOpacity, 0.0, 0.18);
          if (alpha < 0.003) discard;
          gl_FragColor = vec4(uColor * (0.85 + glow * 0.35), alpha);
        }
      `,
    });

    return {
      beam,
      fireplace,
      curtainSouth,
      curtainNorth,
      floorHeat,
      hvacFlow,
      tvHalo,
    };
  }, []);

  // Pure interactive overlay geometries (zero duplicate furniture — all furniture lives in villa.glb!)
  const geometries = useMemo(() => {
    // 1. DALI-2 Volumetric Light Cones (1 DC)
    const beamParts: THREE.BufferGeometry[] = BEAM_SPOTS.map((sp) => {
      const h = 5.65;
      const cone = new THREE.CylinderGeometry(0.075, 1.02, h, 18, 1, true);
      const dx = sp.aimX - sp.x;
      const dz = sp.aimZ - sp.z;
      const tiltX = Math.atan2(dz, h);
      const tiltZ = -Math.atan2(dx, h);
      cone.translate(0, -h / 2, 0);
      cone.rotateX(tiltX);
      cone.rotateZ(tiltZ);
      cone.translate(sp.x, 6.22, sp.z);
      return cone;
    });

    // 2. Laminar HVAC Cooled Air Ribbons strictly BELOW mezzanine slab (Y <= 3.02, never piercing balustrade!)
    const hvacRibbonParts: THREE.BufferGeometry[] = [-4.45, -3.2, -1.95].map((rx) =>
      buildAirflowRibbon(
        [
          new THREE.Vector3(rx, 3.02, -2.72),
          new THREE.Vector3(rx, 2.84, -1.92),
          new THREE.Vector3(rx, 2.38, -0.92),
          new THREE.Vector3(rx, 1.72, 0.15),
        ],
        0.78,
        24,
      ),
    );

    // 3. Curtain panels spanning exact Curtain_Track_West (6.29) -> Curtain_Floor_Anchor (0.005)
    const curtainPanelGeo = new THREE.PlaneGeometry(CURTAIN_PANEL_WIDTH, CURTAIN_HEIGHT, 40, 10);

    // 4. Recessed Bio-Fireplace Flame plane strictly inside Living_Fireplace_Burner niche
    const fireplaceGeo = new THREE.PlaneGeometry(FIREPLACE_SIZE[0], FIREPLACE_SIZE[1], 1, 1);

    // 5. Hydronic underfloor heating contour plane over parquet (subtle, zero z-fight with rug)
    const floorHeatGeo = new THREE.PlaneGeometry(5.1, 4.7, 1, 1);
    floorHeatGeo.rotateX(-Math.PI / 2);

    // 6. Live OLED TV Screen + soft feathered rear Ambilight halo
    const tvScreenGeo = new THREE.PlaneGeometry(TV_SCREEN_SIZE[0], TV_SCREEN_SIZE[1]);
    const tvHaloGeo = new THREE.PlaneGeometry(2.38, 1.46);

    // 7. Multiroom ceiling speaker acoustic rings
    const audioRingGeo = new THREE.RingGeometry(0.92, 0.965, 36);
    audioRingGeo.rotateX(-Math.PI / 2);

    return {
      beams: mergeParts(beamParts),
      hvacRibbons: mergeParts(hvacRibbonParts),
      curtainPanel: curtainPanelGeo,
      fireplace: fireplaceGeo,
      floorHeat: floorHeatGeo,
      tvScreen: tvScreenGeo,
      tvHalo: tvHaloGeo,
      audioRing: audioRingGeo,
    };
  }, []);

  const audioRingCount = 6; // 3 concentric rings x 2 speakers

  // Clean GPU disposal on unmount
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

    const targetTrack = getEffectiveTrackIntensity(sc, store.dimmerLevel);
    const lightBoost = hl === 'lighting' ? 1.55 : hl !== null ? 0.65 : 1.0;
    const curtainBoost = hl === 'curtains' ? 1.65 : 1.0;
    const climateBoost = hl === 'climate' ? 1.9 : hl !== null ? 0.25 : 0.45;
    const audioBoost = hl === 'multiroom' ? 1.55 : hl !== null ? 0.45 : 1.0;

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

    // 1. DALI-2 volumetric light cones
    if (beamsMeshRef.current) {
      const showBeams = st.trackIntensity > 0.03;
      beamsMeshRef.current.visible = showBeams;
      if (showBeams) {
        materials.beam.uniforms.uColor.value.copy(st.lightColor);
        materials.beam.uniforms.uIntensity.value = st.trackIntensity * 0.85;
      }
    }

    // 2. Bio-Fireplace GLSL flame strictly inside niche
    if (fireplaceMeshRef.current) {
      const showFlame = st.fireplaceIntensity > 0.01;
      fireplaceMeshRef.current.visible = showFlame;
      if (showFlame) {
        materials.fireplace.uniforms.uTime.value = st.time;
        materials.fireplace.uniforms.uIntensity.value = st.fireplaceIntensity;
      }
    }

    // 3. Motorized west curtains (exact Curtain_Track_West -> Curtain_Floor_Anchor)
    const warmGlow = Math.min(1.5, (0.28 + st.trackIntensity * 0.42) * curtainBoost);
    for (const cMat of [materials.curtainSouth, materials.curtainNorth]) {
      cMat.uniforms.uOpen.value = st.curtainOpen;
      cMat.uniforms.uTime.value = st.time;
      cMat.uniforms.uWarmGlow.value = warmGlow;
      if (cMat.uniforms.uWarmColor) {
        cMat.uniforms.uWarmColor.value.copy(st.lightColor);
      }
    }

    // 4. Climate layer: delicate hydronic floor contour (bright on climate hover) + below-mezzanine HVAC ribbons
    const floorIntensity = hl === 'climate' ? Math.max(0.95, st.floorHeat) : st.floorHeat * 0.35;
    if (floorHeatMeshRef.current) {
      const showFloor = floorIntensity > 0.03;
      floorHeatMeshRef.current.visible = showFloor;
      if (showFloor) {
        materials.floorHeat.uniforms.uTime.value = st.time;
        materials.floorHeat.uniforms.uIntensity.value = floorIntensity;
      }
    }

    const hvacIntensity = hl === 'climate' ? Math.max(0.95, st.hvacFlow) : st.hvacFlow * 0.45;
    if (hvacMeshRef.current) {
      const showHvac = hvacIntensity > 0.03;
      hvacMeshRef.current.visible = showHvac;
      if (showHvac) {
        materials.hvacFlow.uniforms.uTime.value = st.time;
        materials.hvacFlow.uniforms.uIntensity.value = hvacIntensity;
      }
    }

    // 5. OLED TV live screen brightness & soft feathered rear Ambilight halo (max opacity <= 0.18)
    if (tvScreenMatRef.current) {
      const screenLevel = Math.max(0.06, st.tvBrightness);
      tvScreenMatRef.current.color.setScalar(screenLevel);
    }
    const haloBoost = hl === 'multiroom' ? 1.25 : 1.0;
    const haloAlpha = THREE.MathUtils.clamp(st.tvBrightness * 0.14 * haloBoost, 0, 0.18);
    materials.tvHalo.uniforms.uOpacity.value = haloAlpha;
    if (sc.tvMode === 'alert') {
      const pulse = reducedMotion ? 1.0 : 0.65 + 0.35 * Math.sin(st.time * 7.5);
      materials.tvHalo.uniforms.uColor.value.copy(ALARM_COLOR).multiplyScalar(pulse);
    } else if (sc.tvMode === 'cinema') {
      AMBIENT_TV_COLOR.set('#3A7CC2').lerp(WARM_COLOR, 0.4);
      materials.tvHalo.uniforms.uColor.value.copy(AMBIENT_TV_COLOR);
    } else {
      AMBIENT_TV_COLOR.set('#B46A28').lerp(st.lightColor, 0.25);
      materials.tvHalo.uniforms.uColor.value.copy(AMBIENT_TV_COLOR);
    }

    // 6. Multiroom acoustic wave rings (opacity <= 0.14 at rest, brighter on hover)
    if (audioRingsRef.current && audioRingMatRef.current) {
      const activeAudio = st.audioPulse > 0.03 || hl === 'multiroom';
      audioRingsRef.current.visible = activeAudio;

      if (activeAudio) {
        const isMultiroomFocus = hl === 'multiroom';
        const effectiveAudio = Math.max(st.audioPulse, isMultiroomFocus ? 0.85 : 0);
        const targetOpacity = isMultiroomFocus
          ? THREE.MathUtils.clamp(effectiveAudio * 0.42, 0, 0.56)
          : THREE.MathUtils.clamp(effectiveAudio * 0.12, 0, 0.14);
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
              : (st.time * (isLeak ? 1.1 : 0.42) + r / 3) % 1;
            const scale = 0.22 + phase * (isMultiroomFocus ? 1.25 : 1.0);
            const dropY = sy - 0.12 - phase * (isMultiroomFocus ? 1.55 : 1.25);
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

    // 7. Shadow-free interior & hearth bounce PointLights
    if (interiorLightRef.current) {
      interiorLightRef.current.color.copy(st.lightColor);
      interiorLightRef.current.intensity = 0.9 + st.trackIntensity * 3.6;
    }
    if (fireplaceLightRef.current) {
      const flicker =
        st.fireplaceIntensity > 0.02 && !reducedMotion
          ? 0.92 + 0.08 * Math.sin(st.time * 9.3) + 0.05 * Math.cos(st.time * 14.7)
          : 1.0;
      fireplaceLightRef.current.intensity = st.fireplaceIntensity * 3.8 * flicker;
    }
  });

  return (
    <group ref={groupRef} name="living-room-act">
      {/* 1. Living Bio-Fireplace GLSL Flame strictly inside Living_Fireplace_Burner niche */}
      <mesh
        ref={fireplaceMeshRef}
        geometry={geometries.fireplace}
        position={[FIREPLACE_POS[0], FIREPLACE_POS[1], FIREPLACE_POS[2]]}
        material={materials.fireplace}
        name="living-fireplace-flame"
      />

      {/* 2. Live OLED TV CanvasTexture plane 4mm in front of Living_TV_Screen */}
      <mesh
        geometry={geometries.tvScreen}
        position={[TV_SCREEN_POS[0], TV_SCREEN_POS[1], TV_SCREEN_POS[2]]}
        name="living-tv-live-screen"
      >
        <meshBasicMaterial ref={tvScreenMatRef} map={tvScreen.texture} toneMapped={false} />
      </mesh>

      {/* 3. Feathered Radial OLED TV Ambilight Glow strictly behind TV frame */}
      <mesh
        geometry={geometries.tvHalo}
        position={[TV_SCREEN_POS[0], TV_SCREEN_POS[1], -4.835]}
        material={materials.tvHalo}
      />

      {/* 4. Layer `lighting`: DALI-2 Volumetric Light Cones (1 DC) */}
      <mesh ref={beamsMeshRef} geometry={geometries.beams} material={materials.beam} />

      {/* 5. Layer `curtains`: 2 Motorized Pleated Panels (Curtain_Track_West y=6.29 -> Curtain_Floor_Anchor y=0.005) */}
      <mesh
        geometry={geometries.curtainPanel}
        position={[CURTAIN_X, CURTAIN_CENTER_Y, CURTAIN_SOUTH_Z]}
        rotation={[0, Math.PI / 2, 0]}
        material={materials.curtainSouth}
        name="living-curtain-south"
      />
      <mesh
        geometry={geometries.curtainPanel}
        position={[CURTAIN_X, CURTAIN_CENTER_Y, CURTAIN_NORTH_Z]}
        rotation={[0, Math.PI / 2, 0]}
        material={materials.curtainNorth}
        name="living-curtain-north"
      />

      {/* 6. Layer `climate`: Delicate Hydronic Floor Contour (above parquet, zero conflict with rug) */}
      <mesh
        ref={floorHeatMeshRef}
        geometry={geometries.floorHeat}
        position={[-3.15, 0.022, -0.75]}
        material={materials.floorHeat}
        renderOrder={2}
      />

      {/* 7. Layer `climate`: Laminar HVAC Cooled Air Ribbons strictly below mezzanine (Y <= 3.02) */}
      <mesh ref={hvacMeshRef} geometry={geometries.hvacRibbons} material={materials.hvacFlow} />

      {/* 8. Layer `multiroom`: Ceiling Speaker Concentric Acoustic Wave Rings */}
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

      {/* Shadow-Free Interior & Hearth Bounce Lights */}
      <pointLight
        ref={interiorLightRef}
        position={[-2.9, 3.85, -0.4]}
        color={PALETTE.warm500}
        intensity={3.6}
        distance={13}
        decay={1.8}
        castShadow={false}
      />
      <pointLight
        ref={fireplaceLightRef}
        position={[-3.2, 0.65, -4.65]}
        color="#FF7A2E"
        intensity={3.2}
        distance={6.8}
        decay={2.0}
        castShadow={false}
      />
    </group>
  );
}

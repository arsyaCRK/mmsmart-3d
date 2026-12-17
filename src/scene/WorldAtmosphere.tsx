import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { SCENARIOS } from '../data/scenarios';
import { worldStore } from '../state/worldStore';
import type { ScenarioId } from '../types/domain';
import { PALETTE } from './palette';

export interface WorldAtmosphereProps {
  reducedMotion: boolean;
  isMobile: boolean;
}

const DUST_COUNT = 100;

interface TwilightAtmospherePalette {
  readonly skyTop: string;
  readonly skyHorizon: string;
  readonly groundHaze: string;
  readonly fogColor: string;
  readonly fogDensity: number;
  readonly hemiSky: string;
  readonly hemiGround: string;
  readonly hemiIntensity: number;
  readonly keyColor: string;
  readonly keyIntensity: number;
  readonly rimIntensity: number;
  readonly envExteriorIntensity: number;
  readonly envInteriorIntensity: number;
  readonly starIntensity: number;
  readonly horizonGlow: number;
}

// Luminous European architectural twilight palettes (zero pitch-black void below horizon)
const ATMOSPHERE_PRESETS: Record<ScenarioId, TwilightAtmospherePalette> = {
  morning: {
    skyTop: '#3E628C',
    skyHorizon: '#87A9CC',
    groundHaze: '#3E5066',
    fogColor: '#5B7490',
    fogDensity: 0.0062,
    hemiSky: '#B8D4F2',
    hemiGround: '#59544C',
    hemiIntensity: 1.28,
    keyColor: '#FFF0DC',
    keyIntensity: 1.85,
    rimIntensity: 0.62,
    envExteriorIntensity: 1.12,
    envInteriorIntensity: 1.05,
    starIntensity: 0.0,
    horizonGlow: 0.24,
  },
  evening: {
    skyTop: '#1E2F49',
    skyHorizon: '#425978',
    groundHaze: '#232F40',
    fogColor: '#2B3A50',
    fogDensity: 0.0076,
    hemiSky: '#7C9CC4',
    hemiGround: '#3E3A36',
    hemiIntensity: 0.96,
    keyColor: '#CEDFF5',
    keyIntensity: 1.38,
    rimIntensity: 0.68,
    envExteriorIntensity: 0.96,
    envInteriorIntensity: 1.02,
    starIntensity: 0.34,
    horizonGlow: 0.28,
  },
  cinema: {
    skyTop: '#152135',
    skyHorizon: '#2D3E58',
    groundHaze: '#1A2331',
    fogColor: '#202B3D',
    fogDensity: 0.0086,
    hemiSky: '#587296',
    hemiGround: '#2C2A28',
    hemiIntensity: 0.64,
    keyColor: '#A9C2E3',
    keyIntensity: 0.85,
    rimIntensity: 0.50,
    envExteriorIntensity: 0.72,
    envInteriorIntensity: 0.82,
    starIntensity: 0.55,
    horizonGlow: 0.18,
  },
  night: {
    skyTop: '#111B2D',
    skyHorizon: '#24344B',
    groundHaze: '#161F2D',
    fogColor: '#1B2637',
    fogDensity: 0.0092,
    hemiSky: '#4B6488',
    hemiGround: '#23262E',
    hemiIntensity: 0.54,
    keyColor: '#98B4DC',
    keyIntensity: 0.72,
    rimIntensity: 0.40,
    envExteriorIntensity: 0.60,
    envInteriorIntensity: 0.72,
    starIntensity: 0.78,
    horizonGlow: 0.14,
  },
  leak: {
    skyTop: '#241B29',
    skyHorizon: '#4A2B36',
    groundHaze: '#251C25',
    fogColor: '#31212B',
    fogDensity: 0.0094,
    hemiSky: '#8F6A78',
    hemiGround: '#3A2A2D',
    hemiIntensity: 0.84,
    keyColor: '#F2B8B8',
    keyIntensity: 1.18,
    rimIntensity: 0.82,
    envExteriorIntensity: 0.84,
    envInteriorIntensity: 0.92,
    starIntensity: 0.20,
    horizonGlow: 0.26,
  },
};

function getBaseUrl(): string {
  const raw = typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
    ? String(import.meta.env.BASE_URL)
    : '/';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

/**
 * Lightweight European architectural twilight sky dome shader.
 * Blends zenith -> luminous blue-graphite horizon -> warm apricot glow -> soft
 * twilight slate ground haze below the horizon (eliminating pitch-black voids).
 */
function createArchitecturalTwilightSkyMaterial(): THREE.ShaderMaterial {
  const initial = ATMOSPHERE_PRESETS.evening;
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTopColor: { value: new THREE.Color(initial.skyTop) },
      uHorizonColor: { value: new THREE.Color(initial.skyHorizon) },
      uGroundColor: { value: new THREE.Color(initial.groundHaze) },
      uGlowColor: { value: new THREE.Color(PALETTE.warm500) },
      uHorizonGlow: { value: initial.horizonGlow },
      uStarIntensity: { value: initial.starIntensity },
      uAlarmMix: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGroundColor;
      uniform vec3 uGlowColor;
      uniform float uHorizonGlow;
      uniform float uStarIntensity;
      uniform float uAlarmMix;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float elev = dir.y;

        // Upper architectural twilight sky ramp
        float skyT = smoothstep(-0.04, 0.65, elev);
        vec3 col = mix(uHorizonColor, uTopColor, pow(max(skyT, 1e-4), 0.82));

        // Soft twilight slate ground haze below horizon (no black abyss)
        float groundT = smoothstep(0.03, -0.32, elev);
        col = mix(col, uGroundColor, groundT);

        // Warm European dusk band hugging the horizon
        float hDelta = (elev - 0.035) * 5.2;
        float horizonBand = exp(-(hDelta * hDelta));
        float azimuthFocus = 0.58 + 0.42 * smoothstep(-0.5, 0.9, -dir.z * 0.55 + dir.x * 0.45);
        col += uGlowColor * horizonBand * azimuthFocus * (uHorizonGlow + uAlarmMix * 0.08);

        // Subtle fast zenith stars (projected without trig)
        if (uStarIntensity > 0.02 && elev > 0.14) {
          vec2 starGrid = (dir.xz / (elev + 0.35)) * 42.0;
          vec2 cell = floor(starGrid);
          vec2 local = fract(starGrid) - 0.5;
          float rnd = hash21(cell);
          if (rnd > 0.972) {
            float d = length(local);
            float twinkle = 0.72 + 0.28 * sin(uTime * 1.2 + rnd * 80.0);
            float star = smoothstep(0.16, 0.02, d) * twinkle * smoothstep(0.14, 0.45, elev);
            col += vec3(0.86, 0.92, 1.0) * star * uStarIntensity * 0.55;
          }
        }

        // Anti-banding screen-space dither
        float dither = (hash21(gl_FragCoord.xy) - 0.5) / 220.0;
        col += vec3(dither);

        gl_FragColor = vec4(max(col, 0.0), 1.0);
      }
    `,
  });
}

export function WorldAtmosphere({ reducedMotion, isMobile }: WorldAtmosphereProps) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const invalidate = useThree((state) => state.invalidate);

  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const rimLightRef = useRef<THREE.DirectionalLight | null>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight | null>(null);
  const dustRef = useRef<THREE.Points | null>(null);

  // PMREM targets for instant RoomEnvironment fallback + dual 1K HDRIs
  const extEnvTexRef = useRef<THREE.Texture | null>(null);
  const intEnvTexRef = useRef<THREE.Texture | null>(null);
  const fallbackEnvTexRef = useRef<THREE.Texture | null>(null);

  // Reusable scratch colors to keep useFrame allocation-free
  const targetTopColor = useMemo(() => new THREE.Color(), []);
  const targetHorizonColor = useMemo(() => new THREE.Color(), []);
  const targetGroundColor = useMemo(() => new THREE.Color(), []);
  const targetFogColor = useMemo(() => new THREE.Color(), []);
  const targetGlowColor = useMemo(() => new THREE.Color(), []);
  const targetKeyColor = useMemo(() => new THREE.Color(), []);
  const targetHemiSky = useMemo(() => new THREE.Color(), []);
  const targetHemiGround = useMemo(() => new THREE.Color(), []);

  // 1. Instant RoomEnvironment fallback -> real self-hosted 1K HDRIs via RGBELoader + PMREMGenerator
  useEffect(() => {
    let cancelled = false;
    const pmremGenerator = new THREE.PMREMGenerator(gl);
    pmremGenerator.compileEquirectangularShader();

    const roomEnvironment = new RoomEnvironment();
    const roomTarget = pmremGenerator.fromScene(roomEnvironment, 0.04);
    roomEnvironment.dispose();

    fallbackEnvTexRef.current = roomTarget.texture;
    scene.environment = roomTarget.texture;
    scene.environmentIntensity = ATMOSPHERE_PRESETS.evening.envExteriorIntensity;

    let extTarget: THREE.WebGLRenderTarget | null = null;
    let intTarget: THREE.WebGLRenderTarget | null = null;

    const rgbeLoader = new RGBELoader();
    rgbeLoader.setDataType(THREE.HalfFloatType);

    const base = getBaseUrl();

    const loadHdri = async (
      path: string,
      assign: (target: THREE.WebGLRenderTarget) => void,
    ): Promise<void> => {
      try {
        const hdrTex = await rgbeLoader.loadAsync(`${base}${path}`);
        if (cancelled) {
          hdrTex.dispose();
          return;
        }
        hdrTex.mapping = THREE.EquirectangularReflectionMapping;
        const pmremTarget = pmremGenerator.fromEquirectangular(hdrTex);
        hdrTex.dispose();

        if (cancelled) {
          pmremTarget.dispose();
          return;
        }

        assign(pmremTarget);
        invalidate();
      } catch {
        // Keep RoomEnvironment fallback gracefully if HDRI fails to load
      }
    };

    void loadHdri('hdri/twilight_ext.hdr', (target) => {
      extTarget = target;
      extEnvTexRef.current = target.texture;
      const act = worldStore.getState().activeAct;
      if (act === 1 || act === 5 || act === 6 || !intEnvTexRef.current) {
        scene.environment = target.texture;
      }
    });

    void loadHdri('hdri/interior_warm.hdr', (target) => {
      intTarget = target;
      intEnvTexRef.current = target.texture;
      const act = worldStore.getState().activeAct;
      if (act === 2 || act === 3 || act === 4) {
        scene.environment = target.texture;
      }
    });

    return () => {
      cancelled = true;
      const currentEnv = scene.environment;
      if (
        currentEnv === roomTarget.texture ||
        (extTarget && currentEnv === extTarget.texture) ||
        (intTarget && currentEnv === intTarget.texture)
      ) {
        scene.environment = null;
      }
      extEnvTexRef.current = null;
      intEnvTexRef.current = null;
      fallbackEnvTexRef.current = null;

      roomTarget.dispose();
      extTarget?.dispose();
      intTarget?.dispose();
      pmremGenerator.dispose();
    };
  }, [gl, scene, invalidate]);

  // 2. Soft twilight background + subtle atmospheric fog
  const bgColor = useMemo(() => new THREE.Color(ATMOSPHERE_PRESETS.evening.groundHaze), []);
  const fog = useMemo(
    () =>
      new THREE.FogExp2(
        ATMOSPHERE_PRESETS.evening.fogColor,
        ATMOSPHERE_PRESETS.evening.fogDensity,
      ),
    [],
  );

  useEffect(() => {
    scene.background = bgColor;
    scene.fog = fog;
    return () => {
      if (scene.background === bgColor) {
        scene.background = null;
      }
      if (scene.fog === fog) {
        scene.fog = null;
      }
    };
  }, [bgColor, fog, scene]);

  // 3. Twilight Sky Dome GLSL
  const skyGeo = useMemo(() => new THREE.SphereGeometry(84, 28, 18), []);
  const skyMat = useMemo(() => createArchitecturalTwilightSkyMaterial(), []);

  useEffect(() => {
    return () => {
      skyGeo.dispose();
      skyMat.dispose();
    };
  }, [skyGeo, skyMat]);

  // 4. Sparse floating architectural dust motes (100 vertices, 1 draw call)
  const dustGeo = useMemo(() => {
    const positions = new Float32Array(DUST_COUNT * 3);
    let seed = 4219;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < DUST_COUNT; i += 1) {
      positions[i * 3] = (rand() - 0.5) * 26;
      positions[i * 3 + 1] = rand() * 11 - 2.5;
      positions[i * 3 + 2] = (rand() - 0.5) * 22 + 2;
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return geom;
  }, []);

  const dustMat = useMemo(
    () =>
      new THREE.PointsMaterial({
        color: PALETTE.warm400,
        size: isMobile ? 0.05 : 0.04,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      }),
    [isMobile],
  );

  useEffect(() => {
    return () => {
      dustGeo.dispose();
    };
  }, [dustGeo]);

  useEffect(() => {
    return () => {
      dustMat.dispose();
    };
  }, [dustMat]);

  // 5. Smooth scenario-reactive lighting, HDRI switching & twilight sky loop
  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const { scenario: scenarioId, activeAct } = worldStore.getState();
    const sc = SCENARIOS[scenarioId];
    const preset = ATMOSPHERE_PRESETS[scenarioId];
    const lambda = reducedMotion ? 100 : sc.leakActive ? 8.0 : 4.5;
    const tLerp = reducedMotion ? 1 : 1 - Math.exp(-lambda * delta);

    // Select exterior twilight HDRI vs interior warm HDRI with zero allocation
    const isInteriorAct = activeAct === 2 || activeAct === 3 || activeAct === 4;
    const desiredEnv = isInteriorAct
      ? intEnvTexRef.current ?? extEnvTexRef.current ?? fallbackEnvTexRef.current
      : extEnvTexRef.current ?? fallbackEnvTexRef.current;

    if (desiredEnv && scene.environment !== desiredEnv) {
      scene.environment = desiredEnv;
    }

    const targetEnvIntensity = isInteriorAct
      ? preset.envInteriorIntensity
      : preset.envExteriorIntensity;
    scene.environmentIntensity = THREE.MathUtils.damp(
      scene.environmentIntensity,
      targetEnvIntensity,
      lambda,
      delta,
    );

    targetTopColor.set(preset.skyTop);
    targetHorizonColor.set(preset.skyHorizon);
    targetGroundColor.set(preset.groundHaze);
    targetFogColor.set(preset.fogColor);
    targetGlowColor.set(sc.leakActive ? PALETTE.alarm500 : sc.lightHex);
    targetKeyColor.set(preset.keyColor);
    targetHemiSky.set(preset.hemiSky);
    targetHemiGround.set(preset.hemiGround);

    const skyUniforms = skyMat.uniforms;
    (skyUniforms.uTopColor.value as THREE.Color).lerp(targetTopColor, tLerp);
    (skyUniforms.uHorizonColor.value as THREE.Color).lerp(targetHorizonColor, tLerp);
    (skyUniforms.uGroundColor.value as THREE.Color).lerp(targetGroundColor, tLerp);
    (skyUniforms.uGlowColor.value as THREE.Color).lerp(targetGlowColor, tLerp);

    skyUniforms.uHorizonGlow.value = THREE.MathUtils.damp(
      skyUniforms.uHorizonGlow.value as number,
      preset.horizonGlow,
      lambda,
      delta,
    );
    skyUniforms.uStarIntensity.value = THREE.MathUtils.damp(
      skyUniforms.uStarIntensity.value as number,
      preset.starIntensity,
      lambda,
      delta,
    );
    skyUniforms.uAlarmMix.value = THREE.MathUtils.damp(
      skyUniforms.uAlarmMix.value as number,
      sc.leakActive ? 1.0 : 0.0,
      lambda,
      delta,
    );
    if (!reducedMotion) {
      skyUniforms.uTime.value = state.clock.elapsedTime;
    }

    bgColor.lerp(targetGroundColor, tLerp);
    fog.color.lerp(targetFogColor, tLerp);
    fog.density = THREE.MathUtils.damp(fog.density, preset.fogDensity, lambda, delta);

    if (keyLightRef.current) {
      keyLightRef.current.color.lerp(targetKeyColor, tLerp);
      keyLightRef.current.intensity = THREE.MathUtils.damp(
        keyLightRef.current.intensity,
        preset.keyIntensity,
        lambda,
        delta,
      );
    }

    if (rimLightRef.current) {
      rimLightRef.current.color.lerp(targetGlowColor, tLerp);
      rimLightRef.current.intensity = THREE.MathUtils.damp(
        rimLightRef.current.intensity,
        preset.rimIntensity,
        lambda,
        delta,
      );
    }

    if (hemiLightRef.current) {
      hemiLightRef.current.color.lerp(targetHemiSky, tLerp);
      hemiLightRef.current.groundColor.lerp(targetHemiGround, tLerp);
      hemiLightRef.current.intensity = THREE.MathUtils.damp(
        hemiLightRef.current.intensity,
        preset.hemiIntensity,
        lambda,
        delta,
      );
    }

    if (dustRef.current && !reducedMotion) {
      dustRef.current.rotation.y = state.clock.elapsedTime * 0.01;
      dustRef.current.position.y = Math.sin(state.clock.elapsedTime * 0.22) * 0.12;
    }
  });

  const initialPreset = ATMOSPHERE_PRESETS.evening;

  return (
    <group name="world-atmosphere">
      {/* European Architectural Twilight Sky Dome */}
      <mesh geometry={skyGeo} material={skyMat} frustumCulled={false} renderOrder={-10} />

      {/* Primary Shadow-Casting Key Light (baked once via gl.shadowMap.autoUpdate = false) */}
      <directionalLight
        ref={keyLightRef}
        position={[14, 18, 16]}
        intensity={initialPreset.keyIntensity}
        color={initialPreset.keyColor}
        castShadow={!isMobile}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-15}
        shadow-camera-right={15}
        shadow-camera-top={12}
        shadow-camera-bottom={-10}
        shadow-camera-near={2}
        shadow-camera-far={48}
      />

      {/* Warm Counter-Rim Fill Light (shadow-free) */}
      <directionalLight
        ref={rimLightRef}
        position={[-12, 8, -10]}
        intensity={initialPreset.rimIntensity}
        color={PALETTE.warm500}
        castShadow={false}
      />

      {/* Luminous Architectural Sky/Ground Hemisphere Fill */}
      <hemisphereLight
        ref={hemiLightRef}
        args={[initialPreset.hemiSky, initialPreset.hemiGround, initialPreset.hemiIntensity]}
      />

      {/* Subtle Ambient Dust Points */}
      <points ref={dustRef} geometry={dustGeo} material={dustMat} frustumCulled={false} />
    </group>
  );
}

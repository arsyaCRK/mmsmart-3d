import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SCENARIOS } from '../data/scenarios';
import { worldStore } from '../state/worldStore';
import { PALETTE } from './palette';
import { createSkyDomeMaterial } from './shaders';

export interface WorldAtmosphereProps {
  reducedMotion: boolean;
  isMobile: boolean;
}

const DUST_COUNT = 120;

export function WorldAtmosphere({ reducedMotion, isMobile }: WorldAtmosphereProps) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);

  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const rimLightRef = useRef<THREE.DirectionalLight | null>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight | null>(null);
  const dustRef = useRef<THREE.Points | null>(null);

  // Reusable scratch colors to keep useFrame allocation-free
  const targetTopColor = useMemo(() => new THREE.Color(), []);
  const targetHorizonColor = useMemo(() => new THREE.Color(), []);
  const targetGlowColor = useMemo(() => new THREE.Color(), []);
  const targetKeyColor = useMemo(() => new THREE.Color(), []);
  const targetAmbientColor = useMemo(() => new THREE.Color(), []);

  // 1. Procedural RoomEnvironment PMREM for realistic aluminum, glass & stone reflections
  useEffect(() => {
    const pmremGenerator = new THREE.PMREMGenerator(gl);
    pmremGenerator.compileEquirectangularShader();

    const roomEnvironment = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnvironment, 0.04);

    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.72;

    return () => {
      if (scene.environment === envTarget.texture) {
        scene.environment = null;
      }
      envTarget.dispose();
      roomEnvironment.dispose();
      pmremGenerator.dispose();
    };
  }, [gl, scene]);

  // 2. Exponential atmospheric twilight fog
  const fog = useMemo(() => new THREE.FogExp2('#080D16', 0.0155), []);
  useEffect(() => {
    scene.fog = fog;
    return () => {
      if (scene.fog === fog) {
        scene.fog = null;
      }
    };
  }, [fog, scene]);

  // 3. Twilight Sky Dome GLSL
  const skyGeo = useMemo(() => new THREE.SphereGeometry(72, 32, 20), []);
  const skyMat = useMemo(() => createSkyDomeMaterial(), []);

  useEffect(() => {
    return () => {
      skyGeo.dispose();
      skyMat.dispose();
    };
  }, [skyGeo, skyMat]);

  // 4. Sparse floating architectural dust motes (120 vertices, 1 draw call)
  const dustGeo = useMemo(() => {
    const positions = new Float32Array(DUST_COUNT * 3);
    let seed = 4219;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < DUST_COUNT; i++) {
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
        size: isMobile ? 0.055 : 0.045,
        transparent: true,
        opacity: 0.24,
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

  // 5. Smooth scenario-reactive lighting & atmosphere loop
  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const { scenario: scenarioId } = worldStore.getState();
    const sc = SCENARIOS[scenarioId];
    const lambda = reducedMotion ? 100 : sc.leakActive ? 8.0 : 4.2;
    const tLerp = reducedMotion ? 1 : 1 - Math.exp(-lambda * delta);

    targetTopColor.set(sc.skyTopHex);
    targetHorizonColor.set(sc.skyHorizonHex);
    targetGlowColor.set(sc.leakActive ? PALETTE.alarm500 : sc.lightHex);
    targetKeyColor.set(
      scenarioId === 'morning'
        ? '#DDEBFF'
        : sc.leakActive
          ? '#F28B8B'
          : '#A9C4E8',
    );
    targetAmbientColor.set(sc.ambientHex);

    const skyUniforms = skyMat.uniforms;
    (skyUniforms.uTopColor.value as THREE.Color).lerp(targetTopColor, tLerp);
    (skyUniforms.uHorizonColor.value as THREE.Color).lerp(targetHorizonColor, tLerp);
    (skyUniforms.uGlowColor.value as THREE.Color).lerp(targetGlowColor, tLerp);

    const targetStars = scenarioId === 'morning' ? 0.0 : scenarioId === 'night' ? 0.85 : 0.42;
    skyUniforms.uStarIntensity.value = THREE.MathUtils.damp(
      skyUniforms.uStarIntensity.value as number,
      targetStars,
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

    fog.color.lerp(targetHorizonColor, tLerp);
    fog.density = THREE.MathUtils.damp(
      fog.density,
      scenarioId === 'morning' ? 0.011 : sc.leakActive ? 0.017 : 0.015,
      lambda,
      delta,
    );

    if (keyLightRef.current) {
      keyLightRef.current.color.lerp(targetKeyColor, tLerp);
      const targetKeyIntensity =
        scenarioId === 'morning' ? 1.55 : scenarioId === 'night' ? 0.55 : 0.95;
      keyLightRef.current.intensity = THREE.MathUtils.damp(
        keyLightRef.current.intensity,
        targetKeyIntensity,
        lambda,
        delta,
      );
    }

    if (rimLightRef.current) {
      rimLightRef.current.color.lerp(targetGlowColor, tLerp);
      const targetRimIntensity = sc.leakActive ? 0.72 : 0.38 + sc.coveIntensity * 0.2;
      rimLightRef.current.intensity = THREE.MathUtils.damp(
        rimLightRef.current.intensity,
        targetRimIntensity,
        lambda,
        delta,
      );
    }

    if (hemiLightRef.current) {
      hemiLightRef.current.color.lerp(targetHorizonColor, tLerp);
      hemiLightRef.current.groundColor.lerp(targetAmbientColor, tLerp);
      const targetHemi = scenarioId === 'morning' ? 0.85 : 0.48;
      hemiLightRef.current.intensity = THREE.MathUtils.damp(
        hemiLightRef.current.intensity,
        targetHemi,
        lambda,
        delta,
      );
    }

    if (dustRef.current && !reducedMotion) {
      dustRef.current.rotation.y = state.clock.elapsedTime * 0.012;
      dustRef.current.position.y = Math.sin(state.clock.elapsedTime * 0.22) * 0.14;
    }
  });

  return (
    <group name="world-atmosphere">
      {/* Twilight Sky Dome */}
      <mesh geometry={skyGeo} material={skyMat} frustumCulled={false} renderOrder={-10} />

      {/* Primary Shadow-Casting Architectural Key Light (max 1 shadow light per GPU budget) */}
      <directionalLight
        ref={keyLightRef}
        position={[14, 18, 16]}
        intensity={0.95}
        color="#A9C4E8"
        castShadow={!isMobile}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.0005}
        shadow-normalBias={0.02}
        shadow-camera-left={-14}
        shadow-camera-right={14}
        shadow-camera-top={12}
        shadow-camera-bottom={-10}
        shadow-camera-near={2}
        shadow-camera-far={48}
      />

      {/* Warm Counter-Rim Fill Light (shadow-free) */}
      <directionalLight
        ref={rimLightRef}
        position={[-12, 7, -10]}
        intensity={0.55}
        color={PALETTE.warm500}
        castShadow={false}
      />

      {/* Architectural Sky/Ground Hemisphere Ambient */}
      <hemisphereLight
        ref={hemiLightRef}
        args={['#1B2A42', '#0D131E', 0.5]}
      />

      {/* Subtle Ambient Dust Points */}
      <points ref={dustRef} geometry={dustGeo} material={dustMat} frustumCulled={false} />
    </group>
  );
}

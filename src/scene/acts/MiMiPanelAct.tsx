import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { ACT_PRESENCE_RANGES } from '../../data/acts';
import { SCENARIO_ORDER, SCENARIOS } from '../../data/scenarios';
import { useWorldState, worldStore } from '../../state/worldStore';
import type { Lang, ScenarioId } from '../../types/domain';
import { PALETTE } from '../palette';
import {
  MIMIPANEL_HIT_ZONES,
  createMiMiPanelTexture,
  createPhoneScreenTexture,
  type SceneTexturePack,
} from '../textures';
import { useActPresence } from '../useActPresence';

export interface MiMiPanelActProps {
  scrollProgressRef: MutableRefObject<number>;
  textures: SceneTexturePack;
  reducedMotion: boolean;
  lang: Lang;
}

type HitResult =
  | { kind: 'scenario'; id: ScenarioId }
  | { kind: 'dimmer'; level: number }
  | null;

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const x = -w / 2;
  const y = -h / 2;
  const shape = new THREE.Shape();
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r);
  shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  return shape;
}

function createHaloMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(PALETTE.warm500) },
      uIntensity: { value: 0.75 },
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
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        vec2 d = abs(p) - vec2(0.76, 0.72);
        float dist = length(max(d, 0.0));
        float glow = exp(-dist * 7.2) * smoothstep(1.0, 0.82, max(abs(p.x), abs(p.y)));
        float alpha = clamp(glow * uIntensity * 0.55, 0.0, 0.72);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uColor * (0.9 + glow * 0.45), alpha);
      }
    `,
  });
}

function hitTestMiMiPanel(u: number, v: number): HitResult {
  for (const id of SCENARIO_ORDER) {
    const z = MIMIPANEL_HIT_ZONES.scenarios[id];
    if (u >= z.uMin && u <= z.uMax && v >= z.vMin && v <= z.vMax) {
      return { kind: 'scenario', id };
    }
  }
  const bar = MIMIPANEL_HIT_ZONES.dimmerBar;
  if (u >= bar.uMin && u <= bar.uMax && v >= bar.vMin && v <= bar.vMax) {
    const span = Math.max(1e-4, bar.uMax - bar.uMin);
    const t = Math.min(1, Math.max(0, (u - bar.uMin) / span));
    const level = 0.1 + t * 0.9;
    return { kind: 'dimmer', level };
  }
  return null;
}

const NO_RAYCAST = () => null;

export function MiMiPanelAct({
  scrollProgressRef,
  textures,
  reducedMotion,
  lang,
}: MiMiPanelActProps) {
  const rootRef = useRef<THREE.Group>(null);
  const phoneGroupRef = useRef<THREE.Group>(null);
  const switchRockersRef = useRef<THREE.InstancedMesh>(null);
  const switchLedsRef = useRef<THREE.InstancedMesh>(null);
  const wallLightRef = useRef<THREE.PointLight>(null);

  const scenario = useWorldState((s) => s.scenario);
  const dimmerLevel = useWorldState((s) => s.dimmerLevel);
  const [rippleUv, setRippleUv] = useState<readonly [number, number] | null>(null);
  const rippleTimerRef = useRef<number | null>(null);

  const haloColorRef = useRef(new THREE.Color(PALETTE.warm500));
  const targetHaloColor = useMemo(() => new THREE.Color(), []);
  const ledColorTmp = useMemo(() => new THREE.Color(), []);

  useActPresence(rootRef, scrollProgressRef, ACT_PRESENCE_RANGES.mimiPanel);

  // Dynamic CanvasTextures (stable across textures/isMobile swaps; redrawn ONLY on discrete UI state changes)
  const panelTex = useMemo(() => createMiMiPanelTexture(), []);
  const phoneTex = useMemo(() => createPhoneScreenTexture(), []);

  useEffect(() => {
    panelTex.update({
      scenario,
      dimmerLevel,
      lang,
      rippleUv,
    });
  }, [panelTex, scenario, dimmerLevel, lang, rippleUv]);

  useEffect(() => {
    phoneTex.update({
      scenario,
      dimmerLevel,
      lang,
    });
  }, [phoneTex, scenario, dimmerLevel, lang]);

  // Stable procedural geometries (independent of textures/isMobile)
  const geometries = useMemo(() => {
    // 1. CNC Beveled Anodized Aluminum Frame for MiMiPanel (0.62 x 0.42 x 0.022)
    const outerFrame = createRoundedRectShape(0.62, 0.42, 0.024);
    const innerHole = new THREE.Path();
    const hw = 0.568 / 2;
    const hh = 0.374 / 2;
    innerHole.moveTo(-hw, -hh);
    innerHole.lineTo(hw, -hh);
    innerHole.lineTo(hw, hh);
    innerHole.lineTo(-hw, hh);
    innerHole.closePath();
    outerFrame.holes.push(innerHole);

    const frameGeom = new THREE.ExtrudeGeometry(outerFrame, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 3,
    });
    frameGeom.translate(0, 0, -0.006);

    // 2. Phone unibody titanium frame (0.132 x 0.270 x 0.011)
    const phoneShape = createRoundedRectShape(0.132, 0.27, 0.018);
    const phoneBodyGeom = new THREE.ExtrudeGeometry(phoneShape, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.0022,
      bevelSize: 0.0022,
      bevelSegments: 3,
    });
    phoneBodyGeom.translate(0, 0, -0.004);

    // 3. Designer switch rocker & LED slit geometries
    const rockerGeom = new THREE.BoxGeometry(0.052, 0.052, 0.008);
    const ledSlitGeom = new THREE.BoxGeometry(0.026, 0.0032, 0.003);

    return {
      frameGeom,
      phoneBodyGeom,
      rockerGeom,
      ledSlitGeom,
    };
  }, []);

  // Materials bound to shared SceneTexturePack (recreated cleanly when textures swap)
  const materials = useMemo(() => {
    const wallMat = new THREE.MeshStandardMaterial({
      color: '#2B313C',
      map: textures.microcementMap,
      bumpMap: textures.microcementBump,
      bumpScale: 0.012,
      roughness: 0.86,
      metalness: 0.04,
    });
    const brassRevealMat = new THREE.MeshStandardMaterial({
      color: '#9F8660',
      metalness: 0.86,
      roughness: 0.3,
    });
    const aluminumMat = new THREE.MeshStandardMaterial({
      color: '#B5BECA',
      map: textures.aluminumMap,
      roughnessMap: textures.aluminumRoughness,
      metalness: 0.88,
      roughness: 0.25,
    });
    const coverGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#0D131D',
      transparent: true,
      opacity: 0.14,
      roughness: 0.05,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.85,
      depthWrite: false,
    });
    const switchPlateMat = new THREE.MeshStandardMaterial({
      color: '#342D26',
      map: textures.aluminumMap,
      roughnessMap: textures.aluminumRoughness,
      metalness: 0.84,
      roughness: 0.32,
    });
    const switchRockerMat = new THREE.MeshStandardMaterial({
      color: '#242933',
      metalness: 0.72,
      roughness: 0.35,
    });
    const switchLedMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      toneMapped: false,
    });
    const phoneFrameMat = new THREE.MeshStandardMaterial({
      color: '#2C3340',
      map: textures.aluminumMap,
      roughnessMap: textures.aluminumRoughness,
      metalness: 0.9,
      roughness: 0.22,
    });
    const haloMat = createHaloMaterial();

    return {
      wallMat,
      brassRevealMat,
      aluminumMat,
      coverGlassMat,
      switchPlateMat,
      switchRockerMat,
      switchLedMat,
      phoneFrameMat,
      haloMat,
    };
  }, [textures]);

  // Populate 4-gang designer switch rockers & LED slits (preserved across material swaps)
  useEffect(() => {
    const m = new THREE.Matrix4();
    const offsets: [number, number][] = [
      [-0.03, 0.03],
      [0.03, 0.03],
      [-0.03, -0.03],
      [0.03, -0.03],
    ];
    if (switchRockersRef.current) {
      offsets.forEach(([x, y], i) => {
        m.makeTranslation(x, y, 0.009);
        switchRockersRef.current!.setMatrixAt(i, m);
      });
      switchRockersRef.current.instanceMatrix.needsUpdate = true;
    }
    if (switchLedsRef.current) {
      offsets.forEach(([x, y], i) => {
        m.makeTranslation(x, y - 0.016, 0.014);
        switchLedsRef.current!.setMatrixAt(i, m);
      });
      switchLedsRef.current.instanceMatrix.needsUpdate = true;
    }
  }, []);

  // Separate GPU disposal effects matching each resource's exact lifetime
  useEffect(() => {
    return () => {
      panelTex.dispose();
      phoneTex.dispose();
    };
  }, [panelTex, phoneTex]);

  useEffect(() => {
    return () => {
      geometries.frameGeom.dispose();
      geometries.phoneBodyGeom.dispose();
      geometries.rockerGeom.dispose();
      geometries.ledSlitGeom.dispose();
    };
  }, [geometries]);

  useEffect(() => {
    return () => {
      Object.values(materials).forEach((m) => m.dispose());
    };
  }, [materials]);

  // Timer & cursor cleanup on unmount
  useEffect(() => {
    return () => {
      if (rippleTimerRef.current !== null) {
        window.clearTimeout(rippleTimerRef.current);
      }
      document.body.style.cursor = 'auto';
    };
  }, []);

  const triggerRipple = useCallback((u: number, v: number) => {
    setRippleUv([u, v]);
    if (rippleTimerRef.current !== null) {
      window.clearTimeout(rippleTimerRef.current);
    }
    rippleTimerRef.current = window.setTimeout(() => {
      setRippleUv(null);
      rippleTimerRef.current = null;
    }, 380);
  }, []);

  const handleScreenPointerMove = useCallback((e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (!e.uv) return;
    const hit = hitTestMiMiPanel(e.uv.x, e.uv.y);
    document.body.style.cursor = hit ? 'pointer' : 'auto';
  }, []);

  const handleScreenPointerOut = useCallback(() => {
    document.body.style.cursor = 'auto';
  }, []);

  const handleScreenClick = useCallback(
    (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (!e.uv) return;
      const hit = hitTestMiMiPanel(e.uv.x, e.uv.y);
      if (!hit) return;
      triggerRipple(e.uv.x, e.uv.y);
      if (hit.kind === 'scenario') {
        worldStore.setScenario(hit.id);
      } else {
        worldStore.setDimmerLevel(hit.level);
      }
    },
    [triggerRipple],
  );

  const handleSwitchClick = useCallback((e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    const cur = worldStore.getState().scenario;
    const idx = SCENARIO_ORDER.indexOf(cur);
    const next = SCENARIO_ORDER[(idx + 1) % SCENARIO_ORDER.length];
    worldStore.setScenario(next);
  }, []);

  useFrame((state, rawDelta) => {
    if (!rootRef.current || !rootRef.current.visible) return;

    const dt = Math.min(rawDelta, 0.05);
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    const storeState = worldStore.getState();
    const activeScenario = SCENARIOS[storeState.scenario];
    const isLeak = activeScenario.leakActive;

    // 1. Rear night-halo color & wall accent light smoothly track active scenario
    targetHaloColor.set(activeScenario.accentHex);
    if (reducedMotion) {
      haloColorRef.current.copy(targetHaloColor);
    } else {
      haloColorRef.current.lerp(targetHaloColor, 1 - Math.exp(-5.0 * dt));
    }
    materials.haloMat.uniforms.uColor.value.copy(haloColorRef.current);
    const alarmPulse = isLeak && !reducedMotion ? 0.8 + 0.45 * Math.sin(t * 10.0) : 1.0;
    materials.haloMat.uniforms.uIntensity.value =
      (0.55 + 0.55 * storeState.dimmerLevel) * alarmPulse;

    if (wallLightRef.current) {
      wallLightRef.current.color.copy(haloColorRef.current);
      wallLightRef.current.intensity = (0.75 + 0.65 * storeState.dimmerLevel) * alarmPulse;
    }

    // 2. Designer 4-gang switch LED indicators
    if (switchLedsRef.current) {
      const activeIdx = Math.min(3, Math.max(0, SCENARIO_ORDER.indexOf(storeState.scenario)));
      for (let i = 0; i < 4; i++) {
        if (isLeak) {
          const blink = reducedMotion ? 1 : 0.35 + 0.65 * Math.abs(Math.sin(t * 7.0));
          ledColorTmp.set(PALETTE.alarm500).multiplyScalar(blink * 1.4);
        } else if (i === activeIdx) {
          ledColorTmp.set(PALETTE.warm400).multiplyScalar(1.3);
        } else {
          ledColorTmp.set('#4E5A6C');
        }
        switchLedsRef.current.setColorAt(i, ledColorTmp);
      }
      if (switchLedsRef.current.instanceColor) {
        switchLedsRef.current.instanceColor.needsUpdate = true;
      }
    }

    // 3. Gentle levitation of the companion smartphone (frozen when reducedMotion)
    if (phoneGroupRef.current) {
      phoneGroupRef.current.position.y = reducedMotion ? -0.09 : -0.09 + Math.sin(t * 1.35) * 0.018;
      phoneGroupRef.current.rotation.y = reducedMotion ? -0.26 : -0.26 + Math.sin(t * 0.7) * 0.025;
    }
  });

  return (
    <group ref={rootRef} position={[4.05, 1.85, 0.0]} name="mimipanel-act">
      {/* 1. Microcement architectural feature wall */}
      <mesh position={[0, 0, -0.04]} material={materials.wallMat}>
        <boxGeometry args={[2.86, 2.04, 0.06]} />
      </mesh>

      {/* Subtle architectural brass reveal molding along top edge */}
      <mesh position={[0, 0.86, -0.006]} material={materials.brassRevealMat}>
        <boxGeometry args={[2.86, 0.012, 0.012]} />
      </mesh>

      {/* Soft grazing wall PointLight (shadow-free) */}
      <pointLight
        ref={wallLightRef}
        position={[0, 0.32, 0.72]}
        intensity={1.1}
        distance={3.8}
        decay={2}
        castShadow={false}
      />

      {/* 2. Wall-mounted MiMiPanel */}
      <group position={[0, 0, 0]}>
        {/* Rear ambient contour halo reacting to scenario */}
        <mesh position={[0, 0, -0.008]} material={materials.haloMat}>
          <planeGeometry args={[0.78, 0.56]} />
        </mesh>

        {/* CNC-milled beveled anodized aluminum bezel */}
        <mesh geometry={geometries.frameGeom} material={materials.aluminumMat} />

        {/* Back housing plate */}
        <mesh position={[0, 0, 0.004]}>
          <planeGeometry args={[0.58, 0.39]} />
          <meshStandardMaterial color="#0A0E15" roughness={0.6} />
        </mesh>

        {/* Live clickable 3D touchscreen (UV raycast) */}
        <mesh
          position={[0, 0, 0.013]}
          onPointerMove={handleScreenPointerMove}
          onPointerOut={handleScreenPointerOut}
          onClick={handleScreenClick}
        >
          <planeGeometry args={[0.568, 0.374]} />
          <meshBasicMaterial map={panelTex.texture} toneMapped={false} />
        </mesh>

        {/* Single-pass glossy cover glass (no transmission, passes clicks through) */}
        <mesh
          position={[0, 0, 0.017]}
          material={materials.coverGlassMat}
          raycast={NO_RAYCAST}
        >
          <planeGeometry args={[0.578, 0.384]} />
        </mesh>
      </group>

      {/* 3. Designer 4-Gang Metallic Wall Switch (left of MiMiPanel) */}
      <group
        position={[-0.57, 0, 0.002]}
        onClick={handleSwitchClick}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          document.body.style.cursor = 'auto';
        }}
      >
        <mesh material={materials.switchPlateMat}>
          <boxGeometry args={[0.145, 0.145, 0.012]} />
        </mesh>
        <instancedMesh
          ref={switchRockersRef}
          args={[geometries.rockerGeom, undefined, 4]}
          material={materials.switchRockerMat}
        />
        <instancedMesh
          ref={switchLedsRef}
          args={[geometries.ledSlitGeom, undefined, 4]}
          material={materials.switchLedMat}
        />
      </group>

      {/* 4. Floating Bezelless Smartphone running synchronized MiMiSmart App */}
      <group ref={phoneGroupRef} position={[0.57, -0.09, 0.28]} rotation={[-0.05, -0.26, 0.025]}>
        <mesh geometry={geometries.phoneBodyGeom} material={materials.phoneFrameMat} />
        <mesh position={[0, 0, 0.0072]}>
          <planeGeometry args={[0.118, 0.254]} />
          <meshBasicMaterial map={phoneTex.texture} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0, 0.0095]} material={materials.coverGlassMat} raycast={NO_RAYCAST}>
          <planeGeometry args={[0.122, 0.258]} />
        </mesh>
      </group>
    </group>
  );
}

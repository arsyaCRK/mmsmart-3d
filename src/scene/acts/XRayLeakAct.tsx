import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ACT_PRESENCE_RANGES } from '../../data/acts';
import { SCENARIOS } from '../../data/scenarios';
import { worldStore } from '../../state/worldStore';
import type { Lang } from '../../types/domain';
import { disposeObject3D, loadDracoGlb } from '../glbLoader';
import { PALETTE } from '../palette';
import {
  createCanPulseMaterial,
  createWaterMaterial,
  createXRayFresnelMaterial,
} from '../shaders';
import { useActPresence } from '../useActPresence';

export interface XRayLeakActProps {
  scrollProgressRef: MutableRefObject<number>;
  reducedMotion: boolean;
  isMobile: boolean;
  lang: Lang;
  leakBadgeRef?: MutableRefObject<HTMLDivElement | null>;
}

// Real Blender CAD room coordinates from public/models/villa.glb (#63)
const DIN_ORIGIN: readonly [number, number, number] = [4.5, -1.3, 1.8];
const WLS4_ZONE: readonly [number, number, number] = [4.2, 0.02, 3.0];

// Open right/center foreground of Act 5 camera [-6.5, 6.2, 13.8] -> [1.2, 1.4, 1.2],
// verified unobstructed on 1440px, 1024px, and 390px mobile viewports
const PODIUM_POS: readonly [number, number, number] = [-2.0, 3.6, 8.6];
const ACT5_CAM_POS = new THREE.Vector3(-6.5, 6.2, 13.8);

const STAR_TARGETS: readonly [number, number, number][] = [
  [4.05, 1.8, 0.16], // MiMiPanel_Mount
  [-3.2, 2.8, -1.2], // Living Room / DALI
  [-6.55, 5.8, 1.12], // West Panoramic Curtains
  [4.6, 2.4, -3.5], // Kitchen Island
  [4.6, 4.9, -1.2], // 2nd Floor Master Suite
];

// Local center of WLS4_Sensor atop Tile_Cutaway (y = 0.127) in wls4_podium.glb
const PUDDLE_LOCAL_POS: readonly [number, number, number] = [-0.32, 0.13, 0.04];

const EMERALD_OK = new THREE.Color('#34D399');
const ALARM_CRIMSON = new THREE.Color('#EF4444');
const CYAN_FLOW = new THREE.Color('#38BDF8');

function normalizeGeom(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const pos = g.getAttribute('position');
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  }
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  }
  return g;
}

function mergeNormalized(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged ?? new THREE.BoxGeometry(0.01, 0.01, 0.01);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function computeXRayMix(progress: number): number {
  if (progress <= 0.7 || progress >= 0.87) return 0;
  if (progress < 0.75) return smoothstep(0.7, 0.75, progress);
  if (progress <= 0.835) return 1;
  return 1 - smoothstep(0.835, 0.87, progress);
}

function computePodiumScale(progress: number): number {
  const [minP, maxP] = ACT_PRESENCE_RANGES.wls4Podium;
  if (progress <= minP || progress >= maxP) return 0;
  if (progress < minP + 0.04) return smoothstep(minP, minP + 0.04, progress);
  if (progress <= maxP - 0.03) return 1;
  return 1 - smoothstep(maxP - 0.03, maxP, progress);
}

function isStandardMat(mat: THREE.Material): mat is THREE.MeshStandardMaterial {
  return 'emissive' in mat && 'emissiveIntensity' in mat;
}

interface PodiumRigRefs {
  valveHandle: THREE.Object3D | null;
  wlsLedMat: THREE.MeshStandardMaterial | null;
  actuatorLedMat: THREE.MeshStandardMaterial | null;
  waterFlowMesh: THREE.Mesh | null;
  waterFlowMat: THREE.MeshStandardMaterial | null;
}

export function XRayLeakAct({
  scrollProgressRef,
  reducedMotion,
  isMobile,
  lang: _lang,
  leakBadgeRef,
}: XRayLeakActProps) {
  const { gl } = useThree();
  const rootRef = useRef<THREE.Group>(null);
  const starGroupRef = useRef<THREE.Group>(null);
  const leakArcMeshRef = useRef<THREE.Mesh>(null);
  const podiumRef = useRef<THREE.Group>(null);
  const puddleMeshRef = useRef<THREE.Mesh>(null);
  const nodesRef = useRef<THREE.InstancedMesh>(null);

  const [podiumScene, setPodiumScene] = useState<THREE.Group | null>(null);

  const podiumRigRef = useRef<PodiumRigRefs>({
    valveHandle: null,
    wlsLedMat: null,
    actuatorLedMat: null,
    waterFlowMesh: null,
    waterFlowMat: null,
  });

  // Damped animation state refs
  const xrayMixRef = useRef(0);
  const podiumScaleRef = useRef(0);
  const valveClosedRef = useRef(0);
  const alarmMixRef = useRef(0);

  // Cached DOM badge state so we NEVER mutate style outside Act 5 or on unchanged frames
  const badgeCacheRef = useRef<{
    visible: boolean;
    opacity: string;
    transform: string;
  }>({
    visible: false,
    opacity: '0',
    transform: '',
  });
  const lastBathNodeColorKeyRef = useRef('');

  const anchorWorld = useMemo(() => new THREE.Vector3(), []);
  const tmpColor = useMemo(() => new THREE.Color(), []);
  const tmpColor2 = useMemo(() => new THREE.Color(), []);

  useActPresence(rootRef, scrollProgressRef, ACT_PRESENCE_RANGES.xrayLeak);

  // Orient podium cleanly toward Act 5 camera with gentle elevated showcase tilt
  const podiumQuaternion = useMemo(() => {
    const dummy = new THREE.Object3D();
    dummy.position.set(PODIUM_POS[0], PODIUM_POS[1], PODIUM_POS[2]);
    const horizontalCam = new THREE.Vector3(ACT5_CAM_POS.x, PODIUM_POS[1], ACT5_CAM_POS.z);
    dummy.lookAt(horizontalCam);
    dummy.rotateX(THREE.MathUtils.degToRad(14));
    return dummy.quaternion.clone();
  }, []);

  // Load photorealistic Blender CAD wls4_podium.glb
  useEffect(() => {
    let cancelled = false;
    let loadedGroup: THREE.Group | null = null;

    loadDracoGlb('models/wls4_podium.glb')
      .then((group) => {
        if (cancelled) {
          disposeObject3D(group);
          return;
        }

        loadedGroup = group;

        const valveHandle = group.getObjectByName('Valve_Handle') ?? null;
        let wlsLedMat: THREE.MeshStandardMaterial | null = null;
        let actuatorLedMat: THREE.MeshStandardMaterial | null = null;
        let waterFlowMesh: THREE.Mesh | null = null;
        let waterFlowMat: THREE.MeshStandardMaterial | null = null;

        group.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];

          if (obj.name === 'WLS4_Led') {
            const m = mats[0];
            if (m && isStandardMat(m)) wlsLedMat = m;
          } else if (obj.name === 'Actuator_Led') {
            const m = mats[0];
            if (m && isStandardMat(m)) actuatorLedMat = m;
          } else if (obj.name === 'Water_Flow_Downstream') {
            waterFlowMesh = obj;
            const m = mats[0];
            if (m && isStandardMat(m)) {
              m.transparent = true;
              waterFlowMat = m;
            }
          }

          if (!mats.some((m) => m?.transparent)) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });

        podiumRigRef.current = {
          valveHandle,
          wlsLedMat,
          actuatorLedMat,
          waterFlowMesh,
          waterFlowMat,
        };

        setPodiumScene(group);
        gl.shadowMap.needsUpdate = true;
        window.dispatchEvent(
          new CustomEvent('mmsmart:glb-loaded', { detail: { name: 'wls4_podium.glb' } }),
        );
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('[XRayLeakAct] Failed to load models/wls4_podium.glb:', err);
        }
      });

    return () => {
      cancelled = true;
      podiumRigRef.current = {
        valveHandle: null,
        wlsLedMat: null,
        actuatorLedMat: null,
        waterFlowMesh: null,
        waterFlowMat: null,
      };
      if (loadedGroup) {
        disposeObject3D(loadedGroup);
      }
      setPodiumScene(null);
    };
  }, [gl]);

  // X-Ray Fresnel shell, real-coordinate CAN/i3 star topology, telemetry arc, and WLS4 puddle disc
  const geometries = useMemo(() => {
    // 1. Architectural X-Ray Fresnel Ghost Shell matching villa.glb envelope
    const shellParts: THREE.BufferGeometry[] = [];
    const outerBox = new THREE.BoxGeometry(14.1, 9.1, 10.6);
    outerBox.translate(0, 1.95, -0.2);
    shellParts.push(normalizeGeom(outerBox));
    outerBox.dispose();

    for (const slabY of [0.02, 3.45]) {
      const slab = new THREE.BoxGeometry(13.85, 0.08, 10.25);
      slab.translate(0, slabY, -0.2);
      shellParts.push(normalizeGeom(slab));
      slab.dispose();
    }
    const xrayShellGeom = mergeNormalized(shellParts);

    // 2. Real-coordinate CAN/i3 Star-Topology Trunks from DIN_ORIGIN = (4.50, -1.30, 1.80)
    const hubVec = new THREE.Vector3(DIN_ORIGIN[0], DIN_ORIGIN[1], DIN_ORIGIN[2]);
    const trunkParts: THREE.BufferGeometry[] = STAR_TARGETS.map(([tx, ty, tz]) => {
      const target = new THREE.Vector3(tx, ty, tz);
      const mid1 = new THREE.Vector3(
        THREE.MathUtils.lerp(hubVec.x, target.x, 0.32),
        Math.max(hubVec.y + 0.75, THREE.MathUtils.lerp(hubVec.y, target.y, 0.4)),
        THREE.MathUtils.lerp(hubVec.z, target.z, 0.32),
      );
      const mid2 = new THREE.Vector3(
        THREE.MathUtils.lerp(hubVec.x, target.x, 0.72),
        THREE.MathUtils.lerp(mid1.y, target.y, 0.72),
        THREE.MathUtils.lerp(hubVec.z, target.z, 0.72),
      );
      const curve = new THREE.CatmullRomCurve3([hubVec, mid1, mid2, target]);
      const tube = new THREE.TubeGeometry(curve, 24, 0.04, 6, false);
      const norm = normalizeGeom(tube);
      tube.dispose();
      return norm;
    });
    const starTrunksGeom = mergeNormalized(trunkParts);

    // 3. Dedicated Wet-Zone Alarm Trunk: DIN_ORIGIN -> WLS4_Zone -> Macro Podium
    const bathVec = new THREE.Vector3(WLS4_ZONE[0], WLS4_ZONE[1], WLS4_ZONE[2]);
    const podVec = new THREE.Vector3(PODIUM_POS[0], PODIUM_POS[1], PODIUM_POS[2]);
    const dinToBath = new THREE.CatmullRomCurve3([
      hubVec,
      new THREE.Vector3(4.38, -0.45, 2.35),
      new THREE.Vector3(4.26, -0.02, 2.75),
      bathVec,
    ]);
    const bathToPodium = new THREE.CatmullRomCurve3([
      bathVec,
      new THREE.Vector3(2.4, 1.9, 5.2),
      new THREE.Vector3(0.2, 3.2, 7.2),
      new THREE.Vector3(podVec.x + 0.32, podVec.y - 0.08, podVec.z - 0.12),
    ]);
    const t1 = new THREE.TubeGeometry(dinToBath, 22, 0.052, 7, false);
    const t2 = new THREE.TubeGeometry(bathToPodium, 32, 0.034, 7, false);
    const leakArcGeom = mergeNormalized([normalizeGeom(t1), normalizeGeom(t2)]);
    t1.dispose();
    t2.dispose();

    // 4. CAN Junction Nodes InstancedMesh sphere
    const nodeSphereGeom = new THREE.SphereGeometry(0.14, 12, 10);

    // 5. Thin animated GLSL water puddle / concentric ripple disc atop Tile_Cutaway around WLS4_Sensor
    const puddleGeom = new THREE.CircleGeometry(0.29, 32);
    puddleGeom.rotateX(-Math.PI / 2);

    return {
      xrayShellGeom,
      starTrunksGeom,
      leakArcGeom,
      nodeSphereGeom,
      puddleGeom,
    };
  }, []);

  // Shader materials (disposed cleanly on unmount)
  const materials = useMemo(() => {
    const xrayMat = createXRayFresnelMaterial();
    const starCanMat = createCanPulseMaterial(PALETTE.cyan400);
    const leakArcMat = createCanPulseMaterial(PALETTE.cyan400);
    const puddleMat = createWaterMaterial();
    puddleMat.uniforms.uAlarmMix.value = 1.0;

    const nodeMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      toneMapped: false,
    });

    return {
      xrayMat,
      starCanMat,
      leakArcMat,
      puddleMat,
      nodeMat,
    };
  }, []);

  // Populate 7 CAN junction nodes InstancedMesh (DIN_ORIGIN + 5 rooms + Bathroom WLS4_Zone)
  useEffect(() => {
    if (!nodesRef.current) return;
    const allNodes: readonly (readonly [number, number, number])[] = [
      DIN_ORIGIN,
      ...STAR_TARGETS,
      WLS4_ZONE,
    ];
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    allNodes.forEach(([x, y, z], i) => {
      const s = i === 0 ? 1.5 : i === allNodes.length - 1 ? 1.38 : 0.95;
      m.compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion(),
        new THREE.Vector3(s, s, s),
      );
      nodesRef.current!.setMatrixAt(i, m);
      c.set(i === 0 ? PALETTE.warm400 : PALETTE.cyan400);
      nodesRef.current!.setColorAt(i, c);
    });
    nodesRef.current.instanceMatrix.needsUpdate = true;
    if (nodesRef.current.instanceColor) {
      nodesRef.current.instanceColor.needsUpdate = true;
    }
  }, []);

  // Clean GPU & DOM badge cleanup on unmount
  useEffect(() => {
    return () => {
      Object.values(geometries).forEach((g) => g.dispose());
    };
  }, [geometries]);

  useEffect(() => {
    return () => {
      Object.values(materials).forEach((m) => m.dispose());
    };
  }, [materials]);

  useEffect(() => {
    return () => {
      if (leakBadgeRef?.current && badgeCacheRef.current.visible) {
        leakBadgeRef.current.style.opacity = '0';
        badgeCacheRef.current.visible = false;
        badgeCacheRef.current.opacity = '0';
      }
    };
  }, [leakBadgeRef]);

  useFrame((state, rawDelta) => {
    const p = scrollProgressRef.current;
    const storeState = worldStore.getState();

    // Helper: hide DOM badge strictly once (cached, zero redundant DOM writes outside Act 5!)
    const hideBadgeCached = () => {
      const badgeEl = leakBadgeRef?.current;
      if (badgeEl && badgeCacheRef.current.visible) {
        badgeEl.style.opacity = '0';
        badgeCacheRef.current.visible = false;
        badgeCacheRef.current.opacity = '0';
      }
    };

    // Strict cull outside [0.70, 0.87]
    if (!rootRef.current || !rootRef.current.visible) {
      hideBadgeCached();
      if (starGroupRef.current && starGroupRef.current.visible) starGroupRef.current.visible = false;
      if (nodesRef.current && nodesRef.current.visible) nodesRef.current.visible = false;
      if (leakArcMeshRef.current && leakArcMeshRef.current.visible) leakArcMeshRef.current.visible = false;
      if (podiumRef.current && podiumRef.current.visible) podiumRef.current.visible = false;
      return;
    }

    const dt = Math.min(rawDelta, 0.05);
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    const activeScenario = SCENARIOS[storeState.scenario];
    const leakNow = activeScenario.leakActive;

    // 1. Damped X-Ray fade, podium scale, alarm mix, and valve closure
    const targetXray = computeXRayMix(p);
    const targetPodium = computePodiumScale(p);
    const targetAlarm = leakNow ? 1 : 0;
    const targetValve = activeScenario.valveClosed;

    if (reducedMotion) {
      xrayMixRef.current = targetXray;
      podiumScaleRef.current = targetPodium;
      alarmMixRef.current = targetAlarm;
      valveClosedRef.current = targetValve;
    } else {
      xrayMixRef.current = THREE.MathUtils.damp(xrayMixRef.current, targetXray, 5.5, dt);
      podiumScaleRef.current = THREE.MathUtils.damp(podiumScaleRef.current, targetPodium, 6.5, dt);
      alarmMixRef.current = THREE.MathUtils.damp(alarmMixRef.current, targetAlarm, 8.0, dt);
      valveClosedRef.current = THREE.MathUtils.damp(valveClosedRef.current, targetValve, 8.0, dt);
    }

    const xrayFade = xrayMixRef.current;
    const podiumFade = podiumScaleRef.current;

    const showXray = xrayFade >= 0.05;
    const showPodium = podiumFade >= 0.05;

    if (starGroupRef.current) starGroupRef.current.visible = showXray;
    if (nodesRef.current) nodesRef.current.visible = showXray;
    if (leakArcMeshRef.current) leakArcMeshRef.current.visible = showPodium;

    // 2. X-Ray Fresnel Shell & Real-Coordinate Star CAN/i3 Bus uniforms
    if (showXray) {
      materials.xrayMat.uniforms.uXRayMix.value = xrayFade;
      materials.xrayMat.uniforms.uAlarmMix.value = alarmMixRef.current;
      materials.xrayMat.uniforms.uTime.value = t;

      materials.starCanMat.uniforms.uTime.value = t;
      materials.starCanMat.uniforms.uSpeed.value = activeScenario.busSpeed;
      materials.starCanMat.uniforms.uColor.value.set(activeScenario.busColorHex);
      materials.starCanMat.uniforms.uAlarmMix.value = alarmMixRef.current * 0.72;
      materials.starCanMat.uniforms.uOpacity.value = xrayFade * 0.92;

      // Update bathroom WLS4_Zone junction node color only when transitioning or pulsing in leak
      if (nodesRef.current) {
        const bathIdx = STAR_TARGETS.length + 1;
        const pulse = leakNow && !reducedMotion ? 0.65 + 0.6 * Math.abs(Math.sin(t * 9.0)) : 1.0;
        const key = `${alarmMixRef.current.toFixed(2)}_${pulse.toFixed(2)}`;
        if (key !== lastBathNodeColorKeyRef.current) {
          lastBathNodeColorKeyRef.current = key;
          tmpColor
            .set(PALETTE.cyan400)
            .lerp(tmpColor2.set(PALETTE.alarm500), alarmMixRef.current)
            .multiplyScalar(leakNow ? pulse * 1.3 : 1.0);
          nodesRef.current.setColorAt(bathIdx, tmpColor);
          if (nodesRef.current.instanceColor) {
            nodesRef.current.instanceColor.needsUpdate = true;
          }
        }
      }
    }

    // 3. Leak Telemetry Arc + Photorealistic Blender CAD wls4_podium.glb Animations
    if (showPodium) {
      materials.leakArcMat.uniforms.uTime.value = t;
      materials.leakArcMat.uniforms.uSpeed.value = activeScenario.busSpeed * 1.25;
      materials.leakArcMat.uniforms.uColor.value.set(activeScenario.busColorHex);
      materials.leakArcMat.uniforms.uAlarmMix.value = alarmMixRef.current;
      materials.leakArcMat.uniforms.uOpacity.value = podiumFade * 0.95;
    }

    if (podiumRef.current) {
      podiumRef.current.visible = showPodium;
      if (showPodium) {
        podiumRef.current.scale.setScalar(Math.max(0.001, podiumFade * 1.06));
        podiumRef.current.position.y = reducedMotion
          ? PODIUM_POS[1]
          : PODIUM_POS[1] + Math.sin(t * 1.1) * 0.03;
        podiumRef.current.updateMatrixWorld();
      }
    }

    const rig = podiumRigRef.current;

    // 3a. Motorized Valve_Handle smoothly rotates 0 -> PI/2 (90 deg) on leak
    if (rig.valveHandle) {
      rig.valveHandle.rotation.y = valveClosedRef.current * (Math.PI / 2);
    }

    // 3b. WLS4_Led & Actuator_Led (#34D399 emerald OK <-> pulsing #EF4444 red in leak)
    const alarmFlash = reducedMotion ? 1 : 0.4 + 0.6 * Math.abs(Math.sin(t * 10.5));
    tmpColor.copy(EMERALD_OK).lerp(ALARM_CRIMSON, alarmMixRef.current);

    if (rig.wlsLedMat) {
      rig.wlsLedMat.emissive.copy(tmpColor);
      rig.wlsLedMat.color.copy(tmpColor);
      rig.wlsLedMat.emissiveIntensity = leakNow ? 1.4 + 3.2 * alarmFlash : 2.0;
    }
    if (rig.actuatorLedMat) {
      rig.actuatorLedMat.emissive.copy(tmpColor);
      rig.actuatorLedMat.color.copy(tmpColor);
      rig.actuatorLedMat.emissiveIntensity = leakNow ? 1.2 + 2.8 * alarmFlash : 1.7;
    }

    // 3c. Water_Flow_Downstream (cyan flow -> smoothly fades out as valve shuts to 90 deg; brass pipe & clamps stay!)
    if (rig.waterFlowMesh && rig.waterFlowMat) {
      const openFlow = Math.max(0, 1 - valveClosedRef.current * 1.15);
      const showFlow = showPodium && openFlow > 0.02;
      rig.waterFlowMesh.visible = showFlow;
      if (showFlow) {
        const flowShimmer = reducedMotion ? 1.0 : 0.88 + 0.12 * Math.sin(t * 5.2);
        rig.waterFlowMat.emissive.copy(CYAN_FLOW);
        rig.waterFlowMat.opacity = openFlow * 0.56;
        rig.waterFlowMat.emissiveIntensity = openFlow * 2.1 * flowShimmer;
      }
    }

    // 3d. Thin animated GLSL water puddle / ripples atop Tile_Cutaway around WLS4_Sensor
    if (puddleMeshRef.current) {
      const showPuddle = showPodium && alarmMixRef.current > 0.02;
      puddleMeshRef.current.visible = showPuddle;
      if (showPuddle) {
        const puddleScale = 0.38 + 0.62 * alarmMixRef.current;
        puddleMeshRef.current.scale.set(puddleScale, 1, puddleScale);
        materials.puddleMat.uniforms.uTime.value = t;
        materials.puddleMat.uniforms.uAlarmMix.value = alarmMixRef.current;
      }
    }

    // 4. Cached zero-rerender 3D->2D DOM badge projection (desktop only, Act 5 active)
    if (leakBadgeRef?.current) {
      const showBadge =
        !isMobile &&
        !storeState.inspectMode &&
        p >= 0.71 &&
        p <= 0.85 &&
        podiumFade > 0.35;

      if (!showBadge || !podiumRef.current) {
        hideBadgeCached();
      } else {
        anchorWorld.set(0.08, 0.72, 0).applyMatrix4(podiumRef.current.matrixWorld);
        anchorWorld.project(state.camera);

        if (anchorWorld.z < -1 || anchorWorld.z > 1) {
          hideBadgeCached();
        } else {
          const px = (anchorWorld.x * 0.5 + 0.5) * state.size.width;
          const py = (-anchorWorld.y * 0.5 + 0.5) * state.size.height;
          const nextTransform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -100%)`;
          const nextOpacity = Math.min(1, podiumFade * 1.15).toFixed(2);
          const cache = badgeCacheRef.current;

          if (cache.transform !== nextTransform) {
            leakBadgeRef.current.style.transform = nextTransform;
            cache.transform = nextTransform;
          }
          if (!cache.visible || cache.opacity !== nextOpacity) {
            leakBadgeRef.current.style.opacity = nextOpacity;
            cache.opacity = nextOpacity;
            cache.visible = true;
          }
        }
      }
    }
  });

  return (
    <group ref={rootRef} name="xray-leak-act">
      {/* 1. X-Ray Shell, Real-Coordinate Star CAN/i3 Bus & 7 Junction Nodes (hidden when xrayFade < 0.05) */}
      <group ref={starGroupRef} visible={false}>
        <mesh geometry={geometries.xrayShellGeom} material={materials.xrayMat} />
        <mesh geometry={geometries.starTrunksGeom} material={materials.starCanMat} />
        <instancedMesh
          ref={nodesRef}
          args={[geometries.nodeSphereGeom, undefined, STAR_TARGETS.length + 2]}
          material={materials.nodeMat}
          visible={false}
        />
      </group>

      {/* 2. Wet-Zone CAN Trunk (DIN -> WLS4_Zone -> Macro Podium) */}
      <mesh
        ref={leakArcMeshRef}
        geometry={geometries.leakArcGeom}
        material={materials.leakArcMat}
        visible={false}
      />

      {/* 3. Photorealistic Blender CAD WLS4 + Motorized Ball Valve Macro Podium */}
      <group
        ref={podiumRef}
        position={[PODIUM_POS[0], PODIUM_POS[1], PODIUM_POS[2]]}
        quaternion={podiumQuaternion}
        visible={false}
        name="wls4-podium-root"
      >
        {podiumScene && <primitive object={podiumScene} />}

        {/* Animated GLSL water leak puddle & concentric rings atop Tile_Cutaway around WLS4_Sensor */}
        <mesh
          ref={puddleMeshRef}
          geometry={geometries.puddleGeom}
          material={materials.puddleMat}
          position={[PUDDLE_LOCAL_POS[0], PUDDLE_LOCAL_POS[1], PUDDLE_LOCAL_POS[2]]}
          visible={false}
          renderOrder={3}
        />
      </group>
    </group>
  );
}

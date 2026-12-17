import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ACT_PRESENCE_RANGES } from '../../data/acts';
import { SCENARIOS } from '../../data/scenarios';
import { worldStore } from '../../state/worldStore';
import type { Lang } from '../../types/domain';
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

const DIN_HUB: [number, number, number] = [4.4, -1.55, 1.8];
const BATHROOM_NODE: [number, number, number] = [2.8, 0.06, 3.6];
const PODIUM_POS: [number, number, number] = [-4.2, 3.7, 8.2];
const ACT5_CAM_POS = new THREE.Vector3(-7.8, 7.2, 13.4);

const STAR_TARGETS: readonly [number, number, number][] = [
  [-2.2, 5.8, 0.4], // Living room DALI track
  [-2.5, 0.15, 0.8], // Underfloor heating manifold
  [-3.8, 5.6, 4.6], // Panoramic curtain drive
  [1.0, 2.8, -1.2], // Kitchen island & HVAC
  [-1.8, 4.8, -1.5], // 2nd floor master suite
  [0.2, 6.2, -3.5], // Roof ventilation riser
  [4.05, 1.85, 0.0], // MiMiPanel east wall
];

function normalizeGeom(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const pos = g.getAttribute('position');
  if (!g.getAttribute('uv')) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  }
  if (g.getAttribute('color')) g.deleteAttribute('color');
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
  if (progress <= 0.70 || progress >= 0.90) return 0;
  if (progress < 0.77) return smoothstep(0.70, 0.77, progress);
  if (progress <= 0.85) return 1;
  return 1 - smoothstep(0.85, 0.90, progress);
}

function computePodiumScale(progress: number): number {
  const [minP, maxP] = ACT_PRESENCE_RANGES.wls4Podium;
  if (progress <= minP || progress >= maxP) return 0;
  if (progress < minP + 0.04) return smoothstep(minP, minP + 0.04, progress);
  if (progress <= maxP - 0.03) return 1;
  return 1 - smoothstep(maxP - 0.03, maxP, progress);
}

export function XRayLeakAct({
  scrollProgressRef,
  reducedMotion,
  isMobile,
  lang: _lang,
  leakBadgeRef,
}: XRayLeakActProps) {
  const rootRef = useRef<THREE.Group>(null);
  const starGroupRef = useRef<THREE.Group>(null);
  const leakArcMeshRef = useRef<THREE.Mesh>(null);
  const podiumRef = useRef<THREE.Group>(null);
  const valveHandleRef = useRef<THREE.Group>(null);
  const wlsLedMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const actuatorLedMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const podiumRingMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const puddleMeshRef = useRef<THREE.Mesh>(null);
  const downstreamFlowMeshRef = useRef<THREE.Mesh>(null);
  const nodesRef = useRef<THREE.InstancedMesh>(null);

  // Damped animation state refs
  const xrayMixRef = useRef(0);
  const podiumScaleRef = useRef(0);
  const valveClosedRef = useRef(0);
  const alarmMixRef = useRef(0);
  const anchorWorld = useMemo(() => new THREE.Vector3(), []);
  const tmpColor = useMemo(() => new THREE.Color(), []);
  const tmpColor2 = useMemo(() => new THREE.Color(), []);

  useActPresence(rootRef, scrollProgressRef, ACT_PRESENCE_RANGES.xrayLeak);

  // Compute clean podium orientation facing Act 5 camera with slight elevated architectural tilt
  const podiumQuaternion = useMemo(() => {
    const dummy = new THREE.Object3D();
    dummy.position.set(...PODIUM_POS);
    const horizontalCam = new THREE.Vector3(ACT5_CAM_POS.x, PODIUM_POS[1], ACT5_CAM_POS.z);
    dummy.lookAt(horizontalCam);
    dummy.rotateX(THREE.MathUtils.degToRad(16));
    return dummy.quaternion.clone();
  }, []);

  // Build all procedural geometries (stable across lifetime)
  const geometries = useMemo(() => {
    // 1. X-Ray Fresnel Architectural Ghost Shell (outer envelope + 2 floor level blueprint decks)
    const shellParts: THREE.BufferGeometry[] = [];
    const outerBox = new THREE.BoxGeometry(14.15, 9.75, 10.65);
    outerBox.translate(0, 1.62, -0.25);
    shellParts.push(normalizeGeom(outerBox));
    outerBox.dispose();

    for (const slabY of [0.02, 3.42]) {
      const slab = new THREE.BoxGeometry(13.9, 0.08, 10.3);
      slab.translate(0, slabY, -0.25);
      shellParts.push(normalizeGeom(slab));
      slab.dispose();
    }
    const xrayShellGeom = mergeNormalized(shellParts);

    // 2. 7 Star-Topology CAN/i3 Bus Trunks from DIN Hub (merged into 1 BufferGeometry)
    const hubVec = new THREE.Vector3(...DIN_HUB);
    const trunkParts: THREE.BufferGeometry[] = STAR_TARGETS.map(([tx, ty, tz]) => {
      const target = new THREE.Vector3(tx, ty, tz);
      const mid1 = new THREE.Vector3(
        THREE.MathUtils.lerp(hubVec.x, target.x, 0.35),
        Math.max(hubVec.y + 0.6, ty * 0.45),
        THREE.MathUtils.lerp(hubVec.z, target.z, 0.35),
      );
      const mid2 = new THREE.Vector3(
        THREE.MathUtils.lerp(hubVec.x, target.x, 0.72),
        THREE.MathUtils.lerp(mid1.y, target.y, 0.7),
        THREE.MathUtils.lerp(hubVec.z, target.z, 0.72),
      );
      const curve = new THREE.CatmullRomCurve3([hubVec, mid1, mid2, target]);
      const tube = new THREE.TubeGeometry(curve, 24, 0.042, 6, false);
      const norm = normalizeGeom(tube);
      tube.dispose();
      return norm;
    });
    const starTrunksGeom = mergeNormalized(trunkParts);

    // 3. Dedicated Wet-Zone Alarm CAN Trunk (DIN -> Bathroom WLS4 -> Holographic Podium Arc)
    const bathVec = new THREE.Vector3(...BATHROOM_NODE);
    const podVec = new THREE.Vector3(...PODIUM_POS);
    const dinToBath = new THREE.CatmullRomCurve3([
      hubVec,
      new THREE.Vector3(3.9, -0.5, 2.7),
      new THREE.Vector3(3.2, 0.05, 3.3),
      bathVec,
    ]);
    const bathToPodium = new THREE.CatmullRomCurve3([
      bathVec,
      new THREE.Vector3(1.1, 2.2, 5.4),
      new THREE.Vector3(-1.8, 3.4, 7.1),
      new THREE.Vector3(podVec.x + 0.4, podVec.y - 0.12, podVec.z - 0.1),
    ]);
    const t1 = new THREE.TubeGeometry(dinToBath, 22, 0.055, 7, false);
    const t2 = new THREE.TubeGeometry(bathToPodium, 32, 0.036, 7, false);
    const leakArcGeom = mergeNormalized([normalizeGeom(t1), normalizeGeom(t2)]);
    t1.dispose();
    t2.dispose();

    // 4. CAN Junction Nodes InstancedMesh sphere
    const nodeSphereGeom = new THREE.SphereGeometry(0.14, 12, 10);

    // 5. Podium Plinth + Outer Holographic Ring
    const plinthGeom = new THREE.CylinderGeometry(0.86, 0.92, 0.09, 36);
    const podiumRingGeom = new THREE.RingGeometry(0.84, 0.89, 48);
    podiumRingGeom.rotateX(-Math.PI / 2);

    // 6. Porcelain Tile Cutaway Slab (left half of podium)
    const tileParts: THREE.BufferGeometry[] = [];
    const subFloor = new THREE.BoxGeometry(0.76, 0.055, 0.78);
    subFloor.translate(-0.34, 0.072, 0.04);
    tileParts.push(normalizeGeom(subFloor));
    subFloor.dispose();
    const porcelainTop = new THREE.BoxGeometry(0.72, 0.032, 0.74);
    porcelainTop.translate(-0.34, 0.114, 0.04);
    tileParts.push(normalizeGeom(porcelainTop));
    porcelainTop.dispose();
    const tileCutawayGeom = mergeNormalized(tileParts);

    // 7. Flush-Mounted WLS4 Sensor Body (Ø0.28 m macro = 8x scale of Ø20 mm)
    const wlsParts: THREE.BufferGeometry[] = [];
    const outerRing = new THREE.CylinderGeometry(0.145, 0.15, 0.032, 28);
    outerRing.translate(-0.34, 0.138, 0.06);
    wlsParts.push(normalizeGeom(outerRing));
    outerRing.dispose();
    const centerCap = new THREE.CylinderGeometry(0.112, 0.12, 0.018, 24);
    centerCap.translate(-0.34, 0.154, 0.06);
    wlsParts.push(normalizeGeom(centerCap));
    centerCap.dispose();
    const wlsBodyGeom = mergeNormalized(wlsParts);

    // 8. 2 Gold-Plated Sensing Electrodes on WLS4
    const elecParts: THREE.BufferGeometry[] = [];
    for (const dx of [-0.052, 0.052]) {
      const pin = new THREE.CylinderGeometry(0.016, 0.018, 0.026, 12);
      pin.translate(-0.34 + dx, 0.168, 0.06);
      elecParts.push(normalizeGeom(pin));
      pin.dispose();
    }
    const electrodesGeom = mergeNormalized(elecParts);

    // 9. Animated Water Puddle Disc (touches WLS4 electrodes on leak)
    const puddleGeom = new THREE.CircleGeometry(0.34, 32);
    puddleGeom.rotateX(-Math.PI / 2);

    // 10. Continuous Solid Brass Pipe Manifold + Machined Ball-Valve Body (right half of podium)
    const brassParts: THREE.BufferGeometry[] = [];
    // Upstream supply pipe entering valve from left
    const pipeIn = new THREE.CylinderGeometry(0.058, 0.058, 0.34, 16);
    pipeIn.rotateZ(Math.PI / 2);
    pipeIn.translate(0.16, 0.19, -0.02);
    brassParts.push(normalizeGeom(pipeIn));
    pipeIn.dispose();
    // Machined hex ball-valve center chamber
    const valveBody = new THREE.CylinderGeometry(0.095, 0.095, 0.19, 8);
    valveBody.rotateZ(Math.PI / 2);
    valveBody.translate(0.36, 0.19, -0.02);
    brassParts.push(normalizeGeom(valveBody));
    valveBody.dispose();
    // Union hex collars left & right
    for (const nx of [0.24, 0.48]) {
      const nut = new THREE.CylinderGeometry(0.088, 0.088, 0.048, 6);
      nut.rotateZ(Math.PI / 2);
      nut.translate(nx, 0.19, -0.02);
      brassParts.push(normalizeGeom(nut));
      nut.dispose();
    }
    // Continuous solid downstream brass outlet pipe mechanically connecting valve to flangeOut
    const pipeOut = new THREE.CylinderGeometry(0.056, 0.056, 0.28, 16);
    pipeOut.rotateZ(Math.PI / 2);
    pipeOut.translate(0.62, 0.19, -0.02);
    brassParts.push(normalizeGeom(pipeOut));
    pipeOut.dispose();
    // Vertical brass actuator neck stem
    const stem = new THREE.CylinderGeometry(0.036, 0.044, 0.12, 12);
    stem.translate(0.36, 0.31, -0.02);
    brassParts.push(normalizeGeom(stem));
    stem.dispose();
    // Downstream end flange collar (mechanically joined to pipeOut)
    const flangeOut = new THREE.CylinderGeometry(0.074, 0.074, 0.042, 14);
    flangeOut.rotateZ(Math.PI / 2);
    flangeOut.translate(0.75, 0.19, -0.02);
    brassParts.push(normalizeGeom(flangeOut));
    flangeOut.dispose();
    const brassManifoldGeom = mergeNormalized(brassParts);

    // 11. Downstream Luminous Water Flow Sleeve (wraps solid brass pipe; extinguishes when valve closes 90 deg)
    const flowCurve = new THREE.LineCurve3(
      new THREE.Vector3(0.515, 0.19, -0.02),
      new THREE.Vector3(0.725, 0.19, -0.02),
    );
    const downstreamFlowGeom = new THREE.TubeGeometry(flowCurve, 12, 0.062, 14, false);

    // 12. Rotating Valve Handle / Butterfly Lever (rotates 0 -> 90 deg around Y)
    const handleParts: THREE.BufferGeometry[] = [];
    const hubCap = new THREE.CylinderGeometry(0.038, 0.038, 0.045, 14);
    handleParts.push(normalizeGeom(hubCap));
    hubCap.dispose();
    const lever = new THREE.BoxGeometry(0.28, 0.034, 0.044);
    lever.translate(0.08, 0.022, 0);
    handleParts.push(normalizeGeom(lever));
    lever.dispose();
    const valveHandleGeom = mergeNormalized(handleParts);

    return {
      xrayShellGeom,
      starTrunksGeom,
      leakArcGeom,
      nodeSphereGeom,
      plinthGeom,
      podiumRingGeom,
      tileCutawayGeom,
      wlsBodyGeom,
      electrodesGeom,
      puddleGeom,
      brassManifoldGeom,
      downstreamFlowGeom,
      valveHandleGeom,
    };
  }, []);

  // Materials (stable across lifetime, disposed cleanly on unmount)
  const materials = useMemo(() => {
    const xrayMat = createXRayFresnelMaterial();
    const starCanMat = createCanPulseMaterial(PALETTE.cyan400);
    const leakArcMat = createCanPulseMaterial(PALETTE.cyan400);
    const flowMat = createCanPulseMaterial('#38BDF8');
    const puddleMat = createWaterMaterial();
    puddleMat.uniforms.uAlarmMix.value = 1.0;

    const nodeMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      toneMapped: false,
    });
    const plinthMat = new THREE.MeshStandardMaterial({
      color: '#101722',
      metalness: 0.72,
      roughness: 0.32,
    });
    const tileMat = new THREE.MeshStandardMaterial({
      color: '#232B38',
      metalness: 0.12,
      roughness: 0.34,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#C7D1DF',
      metalness: 0.92,
      roughness: 0.2,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: '#E7BD65',
      metalness: 0.94,
      roughness: 0.18,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#C79B4B',
      metalness: 0.88,
      roughness: 0.26,
    });
    const actuatorMat = new THREE.MeshStandardMaterial({
      color: '#18202C',
      metalness: 0.55,
      roughness: 0.42,
    });
    const handleMat = new THREE.MeshStandardMaterial({
      color: '#E64646',
      metalness: 0.35,
      roughness: 0.32,
    });

    return {
      xrayMat,
      starCanMat,
      leakArcMat,
      flowMat,
      puddleMat,
      nodeMat,
      plinthMat,
      tileMat,
      steelMat,
      goldMat,
      brassMat,
      actuatorMat,
      handleMat,
    };
  }, []);

  // Populate 9 CAN junction nodes InstancedMesh (DIN Hub + 7 zones + Bathroom WLS4)
  useEffect(() => {
    if (!nodesRef.current) return;
    const allNodes: [number, number, number][] = [DIN_HUB, ...STAR_TARGETS, BATHROOM_NODE];
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    allNodes.forEach(([x, y, z], i) => {
      const s = i === 0 ? 1.55 : i === allNodes.length - 1 ? 1.35 : 0.95;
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

  // Separate GPU disposal effects by resource lifetime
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
      if (leakBadgeRef?.current) {
        leakBadgeRef.current.style.opacity = '0';
      }
    };
  }, [leakBadgeRef]);

  useFrame((state, rawDelta) => {
    const p = scrollProgressRef.current;
    const storeState = worldStore.getState();

    // Always hide floating DOM badge & X-Ray visuals when Act 5 is out of presence range
    if (!rootRef.current || !rootRef.current.visible) {
      if (leakBadgeRef?.current) {
        leakBadgeRef.current.style.opacity = '0';
      }
      if (starGroupRef.current) starGroupRef.current.visible = false;
      if (nodesRef.current) nodesRef.current.visible = false;
      if (leakArcMeshRef.current) leakArcMeshRef.current.visible = false;
      if (podiumRef.current) podiumRef.current.visible = false;
      return;
    }

    const dt = Math.min(rawDelta, 0.05);
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    const activeScenario = SCENARIOS[storeState.scenario];
    const leakNow = activeScenario.leakActive;

    // 1. Damped X-Ray mix, alarm mix, valve closure, and podium scale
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

    // Strict visibility gates so zero X-Ray spheres/beams ever bleed into Act 4 or Act 6
    const showXray = xrayFade >= 0.05;
    const showPodium = podiumFade >= 0.05;

    if (starGroupRef.current) {
      starGroupRef.current.visible = showXray;
    }
    if (nodesRef.current) {
      nodesRef.current.visible = showXray;
    }
    if (leakArcMeshRef.current) {
      leakArcMeshRef.current.visible = showPodium;
    }

    // 2. X-Ray Fresnel Shader & Star CAN/i3 Bus uniforms (when active)
    if (showXray) {
      materials.xrayMat.uniforms.uXRayMix.value = xrayFade;
      materials.xrayMat.uniforms.uAlarmMix.value = alarmMixRef.current;
      materials.xrayMat.uniforms.uTime.value = t;

      materials.starCanMat.uniforms.uTime.value = t;
      materials.starCanMat.uniforms.uSpeed.value = activeScenario.busSpeed;
      materials.starCanMat.uniforms.uColor.value.set(activeScenario.busColorHex);
      materials.starCanMat.uniforms.uAlarmMix.value = alarmMixRef.current * 0.7;
      materials.starCanMat.uniforms.uOpacity.value = xrayFade * 0.92;

      // Update bathroom CAN junction node color to strobe red on leak
      if (nodesRef.current) {
        const bathIdx = STAR_TARGETS.length + 1;
        const pulse = reducedMotion ? 1 : 0.6 + 0.65 * Math.abs(Math.sin(t * 9.0));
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

    // 3. Leak Telemetry Arc + Holographic ~8x Macro Podium animations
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
        podiumRef.current.scale.setScalar(Math.max(0.001, podiumFade * 1.08));
        podiumRef.current.position.y = reducedMotion
          ? PODIUM_POS[1]
          : PODIUM_POS[1] + Math.sin(t * 1.1) * 0.035;
        // Refresh world matrix immediately so 3D->2D DOM badge projection is never 1 frame stale
        podiumRef.current.updateMatrixWorld();
      }
    }

    // Motorized ball valve handle smoothly rotates 0 -> 90 deg on leak
    if (valveHandleRef.current) {
      valveHandleRef.current.rotation.y = valveClosedRef.current * (Math.PI / 2);
    }

    // Downstream luminous water flow indicator fades out as valve shuts to 90 deg (solid brass pipe stays intact)
    if (downstreamFlowMeshRef.current) {
      const openFlow = Math.max(0, 1 - valveClosedRef.current * 1.15);
      downstreamFlowMeshRef.current.visible = showPodium && openFlow > 0.02;
      if (openFlow > 0.02) {
        materials.flowMat.uniforms.uTime.value = t;
        materials.flowMat.uniforms.uSpeed.value = 1.6;
        materials.flowMat.uniforms.uOpacity.value = openFlow * 0.82;
      }
    }

    // WLS4 dual-color status LED & actuator LED
    const alarmFlash = reducedMotion ? 1 : 0.45 + 0.55 * Math.sin(t * 12.0);
    if (wlsLedMatRef.current) {
      tmpColor
        .set(PALETTE.emerald400)
        .lerp(tmpColor2.set(PALETTE.alarm500), alarmMixRef.current)
        .multiplyScalar(leakNow ? 0.9 + 0.9 * alarmFlash : 1.1);
      wlsLedMatRef.current.color.copy(tmpColor);
    }
    if (actuatorLedMatRef.current) {
      tmpColor
        .set(PALETTE.emerald400)
        .lerp(tmpColor2.set(PALETTE.alarm500), alarmMixRef.current);
      actuatorLedMatRef.current.color.copy(tmpColor);
    }
    if (podiumRingMatRef.current) {
      tmpColor
        .set(PALETTE.cyan400)
        .lerp(tmpColor2.set(PALETTE.alarm500), alarmMixRef.current);
      podiumRingMatRef.current.color.copy(tmpColor);
      podiumRingMatRef.current.opacity = 0.55 + 0.3 * alarmMixRef.current * alarmFlash;
    }

    // Water leak puddle rising & rippling over WLS4 gold electrodes
    if (puddleMeshRef.current) {
      puddleMeshRef.current.visible = showPodium && alarmMixRef.current > 0.02;
      if (alarmMixRef.current > 0.02) {
        const puddleScale = 0.35 + 0.65 * alarmMixRef.current;
        puddleMeshRef.current.scale.set(puddleScale, 1, puddleScale);
        materials.puddleMat.uniforms.uTime.value = t;
        materials.puddleMat.uniforms.uAlarmMix.value = alarmMixRef.current;
      }
    }

    // 4. Zero-rerender 3D->2D DOM badge projection (single unified badge, desktop only, Act 5 active)
    if (leakBadgeRef?.current) {
      const showBadge =
        !isMobile &&
        !storeState.inspectMode &&
        p >= 0.71 &&
        p <= 0.85 &&
        podiumFade > 0.35;

      if (!showBadge || !podiumRef.current) {
        leakBadgeRef.current.style.opacity = '0';
      } else {
        anchorWorld.set(0.12, 0.68, 0).applyMatrix4(podiumRef.current.matrixWorld);
        anchorWorld.project(state.camera);

        if (anchorWorld.z < -1 || anchorWorld.z > 1) {
          leakBadgeRef.current.style.opacity = '0';
        } else {
          const px = (anchorWorld.x * 0.5 + 0.5) * state.size.width;
          const py = (-anchorWorld.y * 0.5 + 0.5) * state.size.height;
          leakBadgeRef.current.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -100%)`;
          leakBadgeRef.current.style.opacity = String(Math.min(1, podiumFade * 1.15).toFixed(2));
        }
      }
    }
  });

  return (
    <group ref={rootRef} name="xray-leak-act">
      {/* 1. X-Ray Shell, Star-Topology CAN/i3 Bus & 9 Junction Nodes (strictly hidden when xrayFade < 0.05) */}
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

      {/* 2. Wet-Zone CAN Trunk + Glowing Telemetry Arc to Macro Podium (strictly hidden when podiumFade < 0.05) */}
      <mesh
        ref={leakArcMeshRef}
        geometry={geometries.leakArcGeom}
        material={materials.leakArcMat}
        visible={false}
      />

      {/* 3. Holographic ~8x Macro Cutaway Podium (WLS4 Sensor + Motorized Ball Valve) */}
      <group
        ref={podiumRef}
        position={PODIUM_POS}
        quaternion={podiumQuaternion}
        visible={false}
      >
        {/* Dark titanium circular plinth & glowing holographic rim */}
        <mesh geometry={geometries.plinthGeom} material={materials.plinthMat} />
        <mesh geometry={geometries.podiumRingGeom} position={[0, 0.05, 0]}>
          <meshBasicMaterial
            ref={podiumRingMatRef}
            color={PALETTE.cyan400}
            transparent
            opacity={0.7}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>

        {/* Porcelain floor tile cutaway slab */}
        <mesh geometry={geometries.tileCutawayGeom} material={materials.tileMat} />

        {/* Flush-mounted WLS4 stainless body (Ø20 mm at ~8x macro scale) */}
        <mesh geometry={geometries.wlsBodyGeom} material={materials.steelMat} />

        {/* Two gold-plated sensing electrodes */}
        <mesh geometry={geometries.electrodesGeom} material={materials.goldMat} />

        {/* WLS4 Central Dual-Color LED (emerald OK <-> pulsing alarm red) */}
        <mesh position={[-0.34, 0.168, 0.06]}>
          <sphereGeometry args={[0.024, 12, 10]} />
          <meshBasicMaterial ref={wlsLedMatRef} color={PALETTE.emerald400} toneMapped={false} />
        </mesh>

        {/* Animated Water Puddle & Concentric Leak Wave touching WLS4 electrodes */}
        <mesh
          ref={puddleMeshRef}
          geometry={geometries.puddleGeom}
          material={materials.puddleMat}
          position={[-0.34, 0.136, 0.06]}
          visible={false}
        />

        {/* Continuous Solid Brass Pipe Manifold + Machined Ball-Valve Body + Connected Flange */}
        <mesh geometry={geometries.brassManifoldGeom} material={materials.brassMat} />

        {/* Downstream Luminous Water Flow Indicator Sleeve (extinguishes when valve closes 90 deg) */}
        <mesh
          ref={downstreamFlowMeshRef}
          geometry={geometries.downstreamFlowGeom}
          material={materials.flowMat}
        />

        {/* Matte Graphite Motorized Servo Actuator Box */}
        <mesh position={[0.36, 0.42, -0.02]} material={materials.actuatorMat}>
          <boxGeometry args={[0.24, 0.16, 0.18]} />
        </mesh>

        {/* Actuator Status LED */}
        <mesh position={[0.36, 0.43, 0.075]}>
          <boxGeometry args={[0.06, 0.018, 0.01]} />
          <meshBasicMaterial
            ref={actuatorLedMatRef}
            color={PALETTE.emerald400}
            toneMapped={false}
          />
        </mesh>

        {/* Motorized Valve Handle (smoothly turns 0 -> 90 deg on leak) */}
        <group ref={valveHandleRef} position={[0.36, 0.515, -0.02]}>
          <mesh geometry={geometries.valveHandleGeom} material={materials.handleMat} />
        </group>
      </group>
    </group>
  );
}

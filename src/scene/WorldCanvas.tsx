import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { evaluateCamera, getActCameraPivot } from '../lib/worldCamera';
import { useWorldState, worldStore } from '../state/worldStore';
import type { Lang, ScenarioId, Vec3Tuple } from '../types/domain';
import { DinCabinetAct } from './acts/DinCabinetAct';
import { LivingRoomAct } from './acts/LivingRoomAct';
import { MiMiPanelAct } from './acts/MiMiPanelAct';
import { VillaCutawayAct } from './acts/VillaCutawayAct';
import { XRayLeakAct } from './acts/XRayLeakAct';
import { areAllGlbsLoaded, getLoadedGlbCount } from './glbLoader';
import { OrbitInspectRig } from './OrbitInspectRig';
import { SafeCanvas } from './SafeCanvas';
import { ShaderPrecompiler } from './ShaderPrecompiler';
import { createSceneTexturePack } from './textures';
import { WorldAtmosphere } from './WorldAtmosphere';

export interface WorldCanvasProps {
  scrollProgressRef: MutableRefObject<number>;
  reducedMotion: boolean;
  isMobile: boolean;
  lang: Lang;
  leakBadgeRef?: MutableRefObject<HTMLDivElement | null>;
}

interface QaCameraSnapshot {
  position: Vec3Tuple;
  fov: number;
}

interface MmSmartQaBridge {
  getDrawCalls: () => number;
  getProgress: () => number;
  getScrollProgress: () => number;
  getCamera: () => QaCameraSnapshot;
  getCameraFov: () => number;
  isReady: () => boolean;
  areGlbsLoaded: () => boolean;
  getLoadedGlbCount: () => number;
  setScenario: (id: ScenarioId) => void;
  setInspectMode: (enabled: boolean) => void;
}

declare global {
  interface Window {
    __MMSMART_QA__?: MmSmartQaBridge;
  }
}

interface CameraRigProps {
  scrollProgressRef: MutableRefObject<number>;
  reducedMotion: boolean;
  isMobile: boolean;
}

function CameraRig({ scrollProgressRef, reducedMotion, isMobile }: CameraRigProps) {
  const { camera, size, pointer } = useThree();

  const smoothedProgressRef = useRef<number>(scrollProgressRef.current);
  const currentPosRef = useRef<THREE.Vector3>(new THREE.Vector3(11.2, 4.4, 15.6));
  const currentLookRef = useRef<THREE.Vector3>(new THREE.Vector3(0.2, 1.8, 0.8));
  const parallaxXRef = useRef(0);
  const parallaxYRef = useRef(0);
  const initializedRef = useRef(false);
  const wasInspectingRef = useRef(false);

  const targetPos = useMemo(() => new THREE.Vector3(), []);
  const targetLook = useMemo(() => new THREE.Vector3(), []);
  const forwardVec = useMemo(() => new THREE.Vector3(), []);
  const rightVec = useMemo(() => new THREE.Vector3(), []);
  const upVec = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  // Priority -1 ensures camera matrices are finalized before acts project 3D->2D badges
  useFrame((_state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const { inspectMode, activeAct } = worldStore.getState();

    // While user is orbiting freely in Inspect 3D mode, hand full control to OrbitInspectRig
    // and keep both position & lookAt synced to the active Orbit target for a jump-free exit.
    if (inspectMode) {
      wasInspectingRef.current = true;
      currentPosRef.current.copy(camera.position);
      const pivot = getActCameraPivot(activeAct);
      currentLookRef.current.set(pivot[0], pivot[1], pivot[2]);
      return;
    }

    const rawProgress = scrollProgressRef.current;
    if (reducedMotion || !initializedRef.current) {
      smoothedProgressRef.current = rawProgress;
    } else {
      smoothedProgressRef.current = THREE.MathUtils.damp(
        smoothedProgressRef.current,
        rawProgress,
        13.0,
        dt,
      );
    }

    const aspect = size.width / Math.max(size.height, 1);
    const pose = evaluateCamera(smoothedProgressRef.current, aspect);

    targetPos.set(pose.position[0], pose.position[1], pose.position[2]);
    targetLook.set(pose.lookAt[0], pose.lookAt[1], pose.lookAt[2]);

    // Subtle desktop mouse parallax (disabled on mobile, reducedMotion, or inspectMode)
    const allowParallax = !isMobile && !reducedMotion;
    const desiredPx = allowParallax ? THREE.MathUtils.clamp(pointer.x, -1, 1) * 0.14 : 0;
    const desiredPy = allowParallax ? THREE.MathUtils.clamp(pointer.y, -1, 1) * 0.08 : 0;

    if (reducedMotion) {
      parallaxXRef.current = 0;
      parallaxYRef.current = 0;
    } else {
      parallaxXRef.current = THREE.MathUtils.damp(parallaxXRef.current, desiredPx, 4.5, dt);
      parallaxYRef.current = THREE.MathUtils.damp(parallaxYRef.current, desiredPy, 4.5, dt);
    }

    if (Math.abs(parallaxXRef.current) > 1e-4 || Math.abs(parallaxYRef.current) > 1e-4) {
      forwardVec.subVectors(targetLook, targetPos).normalize();
      rightVec.crossVectors(forwardVec, upVec).normalize();
      targetPos.addScaledVector(rightVec, parallaxXRef.current);
      targetPos.y += parallaxYRef.current;
    }

    if (!initializedRef.current || reducedMotion) {
      currentPosRef.current.copy(targetPos);
      currentLookRef.current.copy(targetLook);
      initializedRef.current = true;
    } else if (wasInspectingRef.current) {
      // Smooth return from OrbitControls back to scroll-driven spline (both position and orientation)
      const alpha = 1 - Math.exp(-8.5 * dt);
      currentPosRef.current.lerp(targetPos, alpha);
      currentLookRef.current.lerp(targetLook, alpha);
      if (
        currentPosRef.current.distanceTo(targetPos) < 0.04 &&
        currentLookRef.current.distanceTo(targetLook) < 0.04
      ) {
        wasInspectingRef.current = false;
      }
    } else {
      currentPosRef.current.copy(targetPos);
      currentLookRef.current.copy(targetLook);
    }

    camera.position.copy(currentPosRef.current);
    camera.lookAt(currentLookRef.current);

    if (camera instanceof THREE.PerspectiveCamera) {
      const nextFov = reducedMotion
        ? pose.fov
        : THREE.MathUtils.damp(camera.fov, pose.fov, 13.0, dt);
      if (Math.abs(camera.fov - nextFov) > 0.02) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }
    }

    // Flush camera world matrix immediately so downstream 3D->2D projections never lag by 1 frame
    camera.updateMatrixWorld();
  }, -1);

  return null;
}

/**
 * Isolated OrbitInspectRig subscription so WorldRoot and all 5 3D acts
 * NEVER re-render when crossing act boundaries during scroll.
 */
function InspectRigBridge() {
  const inspectMode = useWorldState((s) => s.inspectMode);
  const [inspectTarget, setInspectTarget] = useState<Vec3Tuple>(() =>
    getActCameraPivot(worldStore.getState().activeAct),
  );

  useEffect(() => {
    if (!inspectMode) return;
    setInspectTarget(getActCameraPivot(worldStore.getState().activeAct));
  }, [inspectMode]);

  return <OrbitInspectRig enabled={inspectMode} target={inspectTarget} />;
}

function QaBridge({ scrollProgressRef }: { scrollProgressRef: MutableRefObject<number> }) {
  const { gl, camera } = useThree();

  useEffect(() => {
    window.__MMSMART_QA__ = {
      getDrawCalls: () => gl.info.render.calls,
      getProgress: () => scrollProgressRef.current,
      getScrollProgress: () => scrollProgressRef.current,
      getCamera: () => ({
        position: [camera.position.x, camera.position.y, camera.position.z],
        fov: camera instanceof THREE.PerspectiveCamera ? camera.fov : 42,
      }),
      getCameraFov: () => (camera instanceof THREE.PerspectiveCamera ? camera.fov : 42),
      isReady: () => areAllGlbsLoaded(),
      areGlbsLoaded: () => areAllGlbsLoaded(),
      getLoadedGlbCount: () => getLoadedGlbCount(),
      setScenario: (id: ScenarioId) => worldStore.setScenario(id),
      setInspectMode: (enabled: boolean) => worldStore.setInspectMode(enabled),
    };

    return () => {
      delete window.__MMSMART_QA__;
    };
  }, [gl, camera, scrollProgressRef]);

  return null;
}

function WorldRoot({
  scrollProgressRef,
  reducedMotion,
  isMobile,
  lang,
  leakBadgeRef,
}: WorldCanvasProps) {
  // Single shared procedural PBR texture pack for the entire 6-act 3D world
  const textures = useMemo(() => createSceneTexturePack(isMobile), [isMobile]);

  useEffect(() => {
    return () => {
      textures.dispose();
    };
  }, [textures]);

  return (
    <>
      <WorldAtmosphere reducedMotion={reducedMotion} isMobile={isMobile} />
      <ShaderPrecompiler />
      <QaBridge scrollProgressRef={scrollProgressRef} />

      <CameraRig
        scrollProgressRef={scrollProgressRef}
        reducedMotion={reducedMotion}
        isMobile={isMobile}
      />
      <InspectRigBridge />

      {/* 6-Act Architectural 3D World */}
      <VillaCutawayAct
        scrollProgressRef={scrollProgressRef}
        textures={textures}
        reducedMotion={reducedMotion}
      />
      <LivingRoomAct
        scrollProgressRef={scrollProgressRef}
        textures={textures}
        reducedMotion={reducedMotion}
        lang={lang}
      />
      <DinCabinetAct
        scrollProgressRef={scrollProgressRef}
        textures={textures}
        reducedMotion={reducedMotion}
      />
      <MiMiPanelAct
        scrollProgressRef={scrollProgressRef}
        textures={textures}
        reducedMotion={reducedMotion}
        lang={lang}
      />
      <XRayLeakAct
        scrollProgressRef={scrollProgressRef}
        reducedMotion={reducedMotion}
        isMobile={isMobile}
        lang={lang}
        leakBadgeRef={leakBadgeRef}
      />
    </>
  );
}

export default function WorldCanvas(props: WorldCanvasProps) {
  return (
    <SafeCanvas
      reducedMotion={props.reducedMotion}
      isMobile={props.isMobile}
      scrollProgressRef={props.scrollProgressRef}
    >
      <WorldRoot {...props} />
    </SafeCanvas>
  );
}

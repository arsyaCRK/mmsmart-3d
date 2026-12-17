import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import { areAllGlbsLoaded } from './glbLoader';

function compileAllScenePrograms(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
): void {
  const hiddenObjects: THREE.Object3D[] = [];

  scene.traverse((obj) => {
    if (!obj.visible) {
      hiddenObjects.push(obj);
      obj.visible = true;
    }
  });

  try {
    gl.compile(scene, camera);
  } catch {
    // Ignore compilation issues in headless/minimal WebGL shims
  } finally {
    for (let i = 0; i < hiddenObjects.length; i += 1) {
      hiddenObjects[i].visible = false;
    }
  }
}

/**
 * Precompiles WebGL shader programs for ALL acts (including currently hidden
 * act groups whose `visible` is temporarily flipped to `true` for compilation
 * and immediately restored), eliminating scroll-boundary shader stalls.
 * Also runs a follow-up compile once GLB assets emit `mmsmart:glb-loaded`.
 */
export function ShaderPrecompiler() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let glbCompileTimer: number | null = null;
    let glbCompiledAfterAll = false;

    const scheduleCompile = (updateShadowMap: boolean) => {
      if (cancelled) return;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        if (cancelled) return;
        compileAllScenePrograms(gl, scene, camera);
        if (updateShadowMap) {
          gl.shadowMap.needsUpdate = true;
        }
      });
    };

    // Initial pass for procedural shaders (sky, water, fireplace, curtains, CAN pulses, X-Ray)
    scheduleCompile(false);

    const handleGlbLoaded = () => {
      if (cancelled || glbCompiledAfterAll) return;

      if (glbCompileTimer !== null) {
        window.clearTimeout(glbCompileTimer);
        glbCompileTimer = null;
      }

      // Once all 4 GLBs are mounted, compile immediately on the next frame and bake static shadows
      if (areAllGlbsLoaded()) {
        glbCompiledAfterAll = true;
        scheduleCompile(true);
        return;
      }

      // Otherwise debounce briefly so closely arriving GLBs compile together
      glbCompileTimer = window.setTimeout(() => {
        glbCompileTimer = null;
        scheduleCompile(true);
      }, 140);
    };

    window.addEventListener('mmsmart:glb-loaded', handleGlbLoaded);

    return () => {
      cancelled = true;
      window.removeEventListener('mmsmart:glb-loaded', handleGlbLoaded);
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      if (glbCompileTimer !== null) {
        window.clearTimeout(glbCompileTimer);
      }
    };
  }, [gl, scene, camera]);

  return null;
}

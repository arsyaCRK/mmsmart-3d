import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Vec3Tuple } from '../types/domain';

export interface OrbitInspectRigProps {
  enabled: boolean;
  target: Vec3Tuple;
}

/**
 * Opt-in 3D inspection rig using native Three.js OrbitControls (zero @react-three/drei).
 * Only active when `enabled === true` (inspectMode). Cleans up and disposes cleanly when
 * disabled or unmounted.
 */
export function OrbitInspectRig({ enabled, target }: OrbitInspectRigProps) {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const controlsRef = useRef<OrbitControls | null>(null);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const controls = new OrbitControls(camera, gl.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = 1.4;
    controls.maxDistance = 24;
    controls.minPolarAngle = 0.12;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.rotateSpeed = 0.72;
    controls.zoomSpeed = 0.85;
    controls.target.set(target[0], target[1], target[2]);
    controls.update();

    const handleControlChange = () => {
      invalidate();
    };
    controls.addEventListener('change', handleControlChange);
    controlsRef.current = controls;
    invalidate();

    return () => {
      controls.removeEventListener('change', handleControlChange);
      controls.dispose();
      controlsRef.current = null;
    };
    // Target updates while active are handled by the effect below so we never recreate OrbitControls mid-drag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, camera, gl, invalidate]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!enabled || !controls) {
      return;
    }
    controls.target.set(target[0], target[1], target[2]);
    controls.update();
    invalidate();
  }, [enabled, target, invalidate]);

  useFrame(() => {
    if (enabled && controlsRef.current) {
      controlsRef.current.update();
    }
  });

  return null;
}

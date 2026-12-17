import { type MutableRefObject, type RefObject, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';

/**
 * Pure range predicate for act-based visibility culling.
 * Safely returns false for non-finite scroll progress values.
 */
export function isProgressInRange(
  progress: number,
  range: readonly [number, number],
): boolean {
  if (!Number.isFinite(progress)) {
    return false;
  }
  return progress >= range[0] && progress <= range[1];
}

/**
 * Mutates `groupRef.current.visible` inside R3F's `useFrame` loop with zero React re-renders
 * so inactive acts stay culled out of the GPU draw-call budget (`<= 100 draw calls`).
 */
export function useActPresence(
  groupRef: RefObject<THREE.Object3D | null>,
  scrollProgressRef: MutableRefObject<number>,
  range: readonly [number, number],
): void {
  const [minP, maxP] = range;

  useEffect(() => {
    const obj = groupRef.current;
    if (obj) {
      obj.visible = isProgressInRange(scrollProgressRef.current, [minP, maxP]);
    }
  }, [groupRef, scrollProgressRef, minP, maxP]);

  useFrame(() => {
    const obj = groupRef.current;
    if (!obj) return;
    const shouldBeVisible = isProgressInRange(scrollProgressRef.current, [minP, maxP]);
    if (obj.visible !== shouldBeVisible) {
      obj.visible = shouldBeVisible;
    }
  });
}

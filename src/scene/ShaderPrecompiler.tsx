import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';

/**
 * Triggers a one-shot WebGL shader program compilation on the first animation frame
 * so scrolling into DIN Cabinet (Act 3) or X-Ray Leak (Act 5) has zero pipeline stalls.
 */
export function ShaderPrecompiler() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);

  useEffect(() => {
    let cancelled = false;
    const rafId = window.requestAnimationFrame(() => {
      if (cancelled) return;
      try {
        gl.compile(scene, camera);
      } catch {
        // Ignore compilation issues in headless/minimal WebGL shims
      }
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
    };
  }, [gl, scene, camera]);

  return null;
}

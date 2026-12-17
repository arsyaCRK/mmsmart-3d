import { Component, type ErrorInfo, type MutableRefObject, type ReactNode, useEffect, useRef, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { ArchitecturalFallbackSvg } from '../components/fallback/ArchitecturalFallbackSvg';
import { isWebGLSupported } from '../lib/webgl';
import { worldStore } from '../state/worldStore';

export interface SafeCanvasProps {
  reducedMotion: boolean;
  isMobile: boolean;
  scrollProgressRef: MutableRefObject<number>;
  children: ReactNode;
}

interface BoundaryProps {
  children: ReactNode;
  fallback: ReactNode;
}

interface BoundaryState {
  hasError: boolean;
}

class WebGLErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { hasError: false };

  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Handled gracefully by switching to <ArchitecturalFallbackSvg />
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

interface DemandScrollInvalidatorProps {
  reducedMotion: boolean;
  scrollProgressRef: MutableRefObject<number>;
}

function DemandScrollInvalidator({
  reducedMotion,
  scrollProgressRef,
}: DemandScrollInvalidatorProps) {
  const invalidate = useThree((state) => state.invalidate);
  const lastProgressRef = useRef<number>(scrollProgressRef.current);

  useEffect(() => {
    if (!reducedMotion) {
      return;
    }

    // Ensure initial frame paints immediately under frameloop="demand"
    invalidate();

    const unsubscribeStore = worldStore.subscribe(() => {
      invalidate();
    });

    const handleScroll = () => {
      const next = scrollProgressRef.current;
      if (Math.abs(next - lastProgressRef.current) >= 0.005) {
        lastProgressRef.current = next;
        invalidate();
      }
    };

    const handleResize = () => {
      invalidate();
    };

    const handleGlbLoaded = () => {
      invalidate();
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('mmsmart:glb-loaded', handleGlbLoaded);

    return () => {
      unsubscribeStore();
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mmsmart:glb-loaded', handleGlbLoaded);
    };
  }, [invalidate, reducedMotion, scrollProgressRef]);

  return null;
}

function isLowMemoryDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return typeof mem === 'number' && mem <= 4;
}

export function SafeCanvas({
  reducedMotion,
  isMobile,
  scrollProgressRef,
  children,
}: SafeCanvasProps) {
  const [supported] = useState<boolean>(() => isWebGLSupported());
  const [contextLost, setContextLost] = useState(false);
  const cleanupContextListenersRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      cleanupContextListenersRef.current?.();
      cleanupContextListenersRef.current = null;
    };
  }, []);

  if (!supported) {
    return <ArchitecturalFallbackSvg mode="fallback" />;
  }

  const dpr: [number, number] = isMobile || isLowMemoryDevice() ? [1, 1.25] : [1, 1.5];

  return (
    <WebGLErrorBoundary fallback={<ArchitecturalFallbackSvg mode="fallback" />}>
      <div className="fixed inset-0 z-0 h-full w-full bg-[#141E2C]">
        <Canvas
          aria-hidden="true"
          className="h-full w-full"
          shadows={!isMobile}
          dpr={dpr}
          frameloop={reducedMotion ? 'demand' : 'always'}
          camera={{ position: [11.2, 4.4, 15.6], fov: 42, near: 0.15, far: 160 }}
          gl={{
            antialias: !isMobile,
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.08,
          }}
          onCreated={({ gl, invalidate }) => {
            cleanupContextListenersRef.current?.();

            // ACES filmic tone mapping + static shadow baking (no 60fps shadow pass on scroll)
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.08;
            gl.shadowMap.autoUpdate = false;
            gl.shadowMap.needsUpdate = true;

            const domElement = gl.domElement;

            const handleContextLost = (event: Event) => {
              event.preventDefault();
              setContextLost(true);
            };
            const handleContextRestored = () => {
              setContextLost(false);
              gl.shadowMap.autoUpdate = false;
              gl.shadowMap.needsUpdate = true;
              invalidate();
            };
            const handleGlbLoaded = () => {
              gl.shadowMap.needsUpdate = true;
              invalidate();
            };

            domElement.addEventListener('webglcontextlost', handleContextLost, false);
            domElement.addEventListener('webglcontextrestored', handleContextRestored, false);
            window.addEventListener('mmsmart:glb-loaded', handleGlbLoaded);

            cleanupContextListenersRef.current = () => {
              domElement.removeEventListener('webglcontextlost', handleContextLost, false);
              domElement.removeEventListener('webglcontextrestored', handleContextRestored, false);
              window.removeEventListener('mmsmart:glb-loaded', handleGlbLoaded);
            };
          }}
        >
          <DemandScrollInvalidator
            reducedMotion={reducedMotion}
            scrollProgressRef={scrollProgressRef}
          />
          {children}
        </Canvas>
        {contextLost && <ArchitecturalFallbackSvg mode="fallback" />}
      </div>
    </WebGLErrorBoundary>
  );
}

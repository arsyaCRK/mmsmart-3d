import { Suspense, lazy, useEffect, useMemo, useRef } from 'react';
import { MotionConfig } from 'framer-motion';
import { ActSections } from './components/acts/ActSections';
import { ArchitecturalFallbackSvg } from './components/fallback/ArchitecturalFallbackSvg';
import { ChapterRail } from './components/ui/ChapterRail';
import { Footer } from './components/ui/Footer';
import { Header } from './components/ui/Header';
import { InspectOverlay } from './components/ui/InspectOverlay';
import { useIsMobile, usePrefersReducedMotion } from './hooks/useMediaQuery';
import { LanguageProvider, useLanguage } from './i18n/LanguageContext';
import {
  mapScrollYToProgress,
  measureScrollStops,
  resolveActiveAct,
} from './lib/scrollSync';
import { isWebGLSupported } from './lib/webgl';
import { useWorldState, worldStore } from './state/worldStore';

const WorldCanvas = lazy(() => import('./scene/WorldCanvas'));

function AppShell() {
  const { lang, t } = useLanguage();
  const isMobile = useIsMobile();
  const reducedMotion = usePrefersReducedMotion();

  const inspectMode = useWorldState((s) => s.inspectMode);
  const isInteractiveAct = useWorldState((s) => s.activeAct === 3 || s.activeAct === 4);
  const isLeak = useWorldState((s) => s.scenario === 'leak');

  const webglSupported = useMemo(() => isWebGLSupported(), []);

  const scrollProgressRef = useRef<number>(0);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const leakBadgeRef = useRef<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const stopsRef = useRef<number[]>([]);
  const maxScrollRef = useRef<number>(1);

  // Piecewise section scroll-sync with ResizeObserver & zero React re-renders per scroll frame
  useEffect(() => {
    const syncScroll = () => {
      const progress = mapScrollYToProgress(
        window.scrollY,
        stopsRef.current,
        maxScrollRef.current,
      );
      scrollProgressRef.current = progress;

      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${progress})`;
      }

      worldStore.syncCm9AutoReset(progress);
      worldStore.setCm9AutoOpen(progress >= 0.475 && progress <= 0.525);

      const nextAct = resolveActiveAct(progress);
      if (nextAct !== worldStore.getState().activeAct) {
        worldStore.setActiveAct(nextAct);
      }
    };

    const remeasure = () => {
      stopsRef.current = measureScrollStops();
      maxScrollRef.current = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight,
      );
      syncScroll();
    };

    remeasure();

    const rafId = requestAnimationFrame(remeasure);
    window.addEventListener('scroll', syncScroll, { passive: true });
    window.addEventListener('resize', remeasure, { passive: true });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        remeasure();
      });
      if (mainRef.current) {
        observer.observe(mainRef.current);
      }
      observer.observe(document.body);
    }

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', syncScroll);
      window.removeEventListener('resize', remeasure);
      observer?.disconnect();
    };
  }, []);

  // Inspect 3D mode: lock document.body scroll & bind Escape exit with guaranteed cleanup
  useEffect(() => {
    if (!inspectMode) {
      return undefined;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        worldStore.setInspectMode(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [inspectMode]);

  const stageInteractive = inspectMode || isInteractiveAct;

  return (
    <div className="relative min-h-screen w-full overflow-x-clip bg-[#070A0F] text-[#F4F7FB]">
      {/* Accessible skip link */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-[#F5C77A] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[#070A0F] focus:shadow-lg"
      >
        {t.a11y.skipToContent}
      </a>

      {/* Top 2px GPU-accelerated scroll progress hairline */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-40 h-[2px] bg-white/[0.06]"
      >
        <div
          ref={progressBarRef}
          className="h-full w-full origin-left bg-gradient-to-r from-[#38BDF8] via-[#F5C77A] to-[#FFB86B] will-change-transform"
          style={{ transform: 'scaleX(0)' }}
        />
      </div>

      {/* Fixed fullscreen 3D WebGL stage (or instant 2D architectural SVG fallback) */}
      <div
        className={`fixed inset-0 z-0 ${
          stageInteractive ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
        style={{ touchAction: inspectMode ? 'none' : 'pan-y' }}
      >
        {webglSupported ? (
          <Suspense fallback={<ArchitecturalFallbackSvg mode="loading" />}>
            <WorldCanvas
              scrollProgressRef={scrollProgressRef}
              reducedMotion={reducedMotion}
              isMobile={isMobile}
              lang={lang}
              leakBadgeRef={leakBadgeRef}
            />
          </Suspense>
        ) : (
          <ArchitecturalFallbackSvg mode="fallback" />
        )}
      </div>

      {/* Desktop 3D->2D projected DOM badge for Act 5 WLS4 valve podium (updated via ref in WorldCanvas) */}
      <div
        ref={leakBadgeRef}
        aria-hidden="true"
        className={`pointer-events-none fixed left-0 top-0 z-10 hidden lg:inline-flex items-center gap-2 rounded-full border bg-[rgba(10,14,22,0.88)] px-3 py-1.5 font-mono text-[11px] opacity-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_10px_28px_rgba(0,0,0,0.45)] will-change-transform ${
          isLeak ? 'border-[#EF4444]/60' : 'border-[#34D399]/40'
        }`}
      >
        <span
          className={`h-2 w-2 rounded-full shrink-0 ${
            isLeak ? 'bg-[#EF4444] animate-pulse' : 'bg-[#34D399]'
          }`}
        />
        <span className="text-[#F4F7FB]">{t.act5.localBadge}</span>
        <span className="text-white/25">·</span>
        <span className={isLeak ? 'font-semibold text-[#F87171]' : 'text-[#34D399]'}>
          {isLeak ? t.act5.valveClosed : t.act5.valveOpen}
        </span>
      </div>

      {/* Persistent Header & Mobile Scenario Bar */}
      <Header reducedMotion={reducedMotion} webglSupported={webglSupported} />

      {/* Desktop Right Chapter Rail (hidden in inspectMode) */}
      <ChapterRail reducedMotion={reducedMotion} />

      {/* Inspect 3D Mode Exit Button & Hint */}
      <InspectOverlay />

      {/* 6 Architectural Act Sections (pointer-events-none container lets empty-space clicks hit WebGL canvas) */}
      <main
        id="main-content"
        ref={mainRef}
        aria-hidden={inspectMode || undefined}
        className={`relative z-10 pointer-events-none transition-opacity duration-200 ${
          inspectMode ? 'invisible opacity-0' : 'visible opacity-100'
        }`}
      >
        <ActSections scrollProgressRef={scrollProgressRef} reducedMotion={reducedMotion} />
      </main>

      {/* Grounded Architectural Footer */}
      <div
        aria-hidden={inspectMode || undefined}
        className={`transition-opacity duration-200 ${
          inspectMode ? 'invisible pointer-events-none opacity-0' : 'visible opacity-100'
        }`}
      >
        <Footer />
      </div>
    </div>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <MotionConfig reducedMotion="user">
        <AppShell />
      </MotionConfig>
    </LanguageProvider>
  );
}

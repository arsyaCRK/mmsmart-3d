import { type KeyboardEvent, type MutableRefObject, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  Building2,
  CheckCircle2,
  Cpu,
  Droplets,
  Layers,
  Mail,
  ShieldAlert,
  Sliders,
  Sparkles,
  Thermometer,
  Touchpad,
  Wrench,
} from 'lucide-react';
import { ACTS_META } from '../../data/acts';
import { HARDWARE_MODULES } from '../../data/hardware';
import { PROJECTS } from '../../data/projects';
import { SCENARIOS, SCENARIO_ORDER } from '../../data/scenarios';
import { useLanguage } from '../../i18n/LanguageContext';
import { useWorldState, worldStore } from '../../state/worldStore';
import type { LivingRoomLayerId } from '../../types/domain';
import { ConfiguratorPanel } from './ConfiguratorPanel';

interface ActSectionsProps {
  scrollProgressRef: MutableRefObject<number>;
  reducedMotion: boolean;
}

const LIVING_ROOM_LAYERS: readonly LivingRoomLayerId[] = [
  'lighting',
  'curtains',
  'climate',
  'multiroom',
];

type Act5Tab = 'leak' | 'cases' | 'b2b';
const ACT5_TABS: readonly Act5Tab[] = ['leak', 'cases', 'b2b'];

export function ActSections({ scrollProgressRef, reducedMotion }: ActSectionsProps) {
  const { lang, t } = useLanguage();
  const scenario = useWorldState((s) => s.scenario);
  const dimmerLevel = useWorldState((s) => s.dimmerLevel);
  const highlightedLayer = useWorldState((s) => s.highlightedLayer);
  const selectedHardware = useWorldState((s) => s.selectedHardware);
  const cm9ExplodeMode = useWorldState((s) => s.cm9ExplodeMode);
  const cm9AutoOpen = useWorldState((s) => s.cm9AutoOpen);

  const [act5Tab, setAct5Tab] = useState<Act5Tab>('leak');
  const act5TabRefs = useRef<Record<Act5Tab, HTMLButtonElement | null>>({
    leak: null,
    cases: null,
    b2b: null,
  });

  const activeScenarioParams = SCENARIOS[scenario];
  const isLeak = scenario === 'leak';

  const selectedModule =
    HARDWARE_MODULES.find((m) => m.id === selectedHardware) ?? HARDWARE_MODULES[0];

  const isCm9Open =
    cm9ExplodeMode === 'open' || (cm9ExplodeMode === 'auto' && cm9AutoOpen);

  const handleAct5TabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: Act5Tab) => {
    const idx = ACT5_TABS.indexOf(current);
    let nextIdx: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIdx = (idx + 1) % ACT5_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + ACT5_TABS.length) % ACT5_TABS.length;
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = ACT5_TABS.length - 1;
    }
    if (nextIdx !== null) {
      event.preventDefault();
      const nextTab = ACT5_TABS[nextIdx];
      setAct5Tab(nextTab);
      act5TabRefs.current[nextTab]?.focus();
    }
  };

  const scrollToAct = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (!el) return;
    el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
  };

  return (
    <>
      {/* ACT 1 — Prologue / Architectural Cutaway Villa (Left) */}
      <section
        id={ACTS_META[0].sectionId}
        tabIndex={-1}
        aria-labelledby="act-1-heading"
        className={`relative flex w-full items-end lg:items-center ${ACTS_META[0].minHeightClass} pt-[44svh] pb-8 lg:pt-24 lg:pb-16 outline-none`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 hidden lg:block mm-scrim-left"
        />

        <div className="mx-auto flex w-full max-w-[1380px] justify-start px-4 sm:px-6 lg:pl-8 xl:pl-12 lg:pr-20 xl:pr-24">
          <div className="pointer-events-auto w-full lg:w-[392px] xl:w-[456px] mm-glass rounded-2xl p-4 sm:p-5 xl:p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_24px_60px_rgba(3,6,12,0.62)] space-y-5">
            <div className="space-y-2.5">
              <p className="font-mono text-xs font-medium uppercase tracking-[0.12em] text-[#F5C77A]">
                {t.act1.eyebrow}
              </p>
              <h1
                id="act-1-heading"
                className="font-display text-[clamp(2rem,3.2vw,3.25rem)] font-semibold leading-[1.08] tracking-[-0.025em] text-[#F4F7FB] max-w-[14ch]"
              >
                {t.act1.heading}
              </h1>
              <p className="text-[0.875rem] lg:text-[0.9375rem] leading-[1.55] text-[#B8C5D6]">
                {t.act1.subtitle}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 border-y border-white/10 py-3.5">
              {t.act1.metrics.map((metric) => (
                <div key={metric.label} className="space-y-0.5">
                  <div className="font-mono font-tabular text-base sm:text-lg font-semibold text-[#F4F7FB]">
                    {metric.value}
                  </div>
                  <div className="text-[11px] leading-snug text-[#8FA3BC]">{metric.label}</div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => scrollToAct('act-6')}
                className="inline-flex flex-1 sm:flex-none items-center justify-center rounded-xl bg-[#F5C77A] px-4 py-2.5 text-sm font-semibold text-[#070A0F] shadow-[0_0_24px_rgba(245,199,122,0.25)] transition-all duration-200 hover:bg-[#FFB86B] cursor-pointer whitespace-nowrap"
              >
                {t.act1.ctaPrimary}
              </button>
              <button
                type="button"
                aria-pressed={isLeak}
                onClick={() => worldStore.setScenario(isLeak ? 'evening' : 'leak')}
                className={`inline-flex flex-1 sm:flex-none items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-medium transition-all duration-200 cursor-pointer whitespace-nowrap ${
                  isLeak
                    ? 'border-[#EF4444]/70 bg-[#EF4444]/20 text-[#F4F7FB]'
                    : 'border-white/14 bg-white/[0.04] text-[#F4F7FB] hover:border-[#EF4444]/50 hover:bg-[#EF4444]/12'
                }`}
              >
                <Droplets
                  className={`h-4 w-4 shrink-0 ${isLeak ? 'text-[#F87171]' : 'text-[#38BDF8]'}`}
                  aria-hidden="true"
                />
                <span>{t.act1.ctaLeakDemo}</span>
              </button>
            </div>

            <div className="flex items-center gap-2 pt-0.5 font-mono text-[11px] text-[#8FA3BC]">
              <ArrowDown className="h-3.5 w-3.5 text-[#F5C77A]" aria-hidden="true" />
              <span>{t.act1.scrollPrompt}</span>
            </div>
          </div>
        </div>
      </section>

      {/* ACT 2 — Room Dive / Living Room Scenarios (Right) */}
      <section
        id={ACTS_META[1].sectionId}
        tabIndex={-1}
        aria-labelledby="act-2-heading"
        className={`relative flex w-full items-end lg:items-center ${ACTS_META[1].minHeightClass} pt-[44svh] pb-8 lg:pt-24 lg:pb-16 outline-none`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 hidden lg:block mm-scrim-right"
        />

        <div className="mx-auto flex w-full max-w-[1380px] justify-start lg:justify-end px-4 sm:px-6 lg:pl-8 xl:pl-12 lg:pr-20 xl:pr-24">
          <div className="pointer-events-auto w-full lg:w-[388px] xl:w-[448px] mm-glass rounded-2xl p-4 sm:p-5 xl:p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_24px_60px_rgba(3,6,12,0.62)] space-y-4">
            <div className="space-y-2">
              <p className="font-mono text-xs font-medium uppercase tracking-[0.12em] text-[#F5C77A]">
                {t.act2.eyebrow}
              </p>
              <h2
                id="act-2-heading"
                className="font-display text-[clamp(1.5rem,2.2vw,2.25rem)] font-semibold leading-[1.14] tracking-[-0.02em] text-[#F4F7FB]"
              >
                {t.act2.heading}
              </h2>
              <p className="text-[0.875rem] lg:text-[0.9375rem] leading-[1.55] text-[#B8C5D6]">
                {t.act2.description}
              </p>
            </div>

            {/* 4 interactive living room layers */}
            <div className="grid grid-cols-2 gap-2">
              {LIVING_ROOM_LAYERS.map((layerId) => {
                const isActive = highlightedLayer === layerId;
                return (
                  <button
                    key={layerId}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() =>
                      worldStore.setHighlightedLayer(isActive ? null : layerId)
                    }
                    className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition-all cursor-pointer ${
                      isActive
                        ? 'border-[#F5C77A]/60 bg-[#F5C77A]/16 text-[#F4F7FB] shadow-[0_0_18px_rgba(245,199,122,0.16)]'
                        : 'border-white/12 bg-white/[0.04] text-[#B8C5D6] hover:border-white/25 hover:text-[#F4F7FB]'
                    }`}
                  >
                    <Layers
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isActive ? 'text-[#F5C77A]' : 'text-[#38BDF8]'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{t.act2.layers[layerId]}</span>
                  </button>
                );
              })}
            </div>

            {/* Live dimmer slider */}
            <div className="rounded-xl border border-white/10 bg-[#070A0F]/65 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="act2-dimmer-slider"
                  className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-[#B8C5D6]"
                >
                  <Sliders className="h-3.5 w-3.5 text-[#F5C77A]" aria-hidden="true" />
                  <span>{t.act2.dimmerLabel}</span>
                </label>
                <span className="font-mono font-tabular text-sm font-semibold text-[#F5C77A]">
                  {Math.round(dimmerLevel * 100)}%
                </span>
              </div>
              <input
                id="act2-dimmer-slider"
                type="range"
                min={10}
                max={100}
                step={1}
                value={Math.round(dimmerLevel * 100)}
                onChange={(e) => worldStore.setDimmerLevel(Number(e.target.value) / 100)}
                className="w-full h-2 rounded-lg accent-[#F5C77A] cursor-pointer"
                style={{ colorScheme: 'dark' }}
              />
            </div>

            {/* Live telemetry */}
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
                <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8FA3BC]">
                  {t.act2.telemetryCct}
                </p>
                <p className="mt-0.5 font-mono font-tabular text-xs font-semibold text-[#F4F7FB]">
                  {activeScenarioParams.cctKelvin}K
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
                <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8FA3BC]">
                  {t.act2.telemetryCurtains}
                </p>
                <p className="mt-0.5 font-mono font-tabular text-xs font-semibold text-[#F4F7FB]">
                  {Math.round(activeScenarioParams.curtainOpen * 100)}%
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
                <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8FA3BC]">
                  {t.act2.telemetryClimate}
                </p>
                <p className="mt-0.5 font-mono font-tabular text-xs font-semibold text-[#38BDF8]">
                  {activeScenarioParams.hvacTempC.toFixed(1)}° · {activeScenarioParams.co2Ppm}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ACT 3 — Engineering Heart / DIN Cabinet & Exploded CM9 (Left) */}
      <section
        id={ACTS_META[2].sectionId}
        tabIndex={-1}
        aria-labelledby="act-3-heading"
        className={`relative flex w-full items-end lg:items-center ${ACTS_META[2].minHeightClass} pt-[44svh] pb-8 lg:pt-24 lg:pb-16 outline-none`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 hidden lg:block mm-scrim-left"
        />

        <div className="mx-auto flex w-full max-w-[1380px] justify-start px-4 sm:px-6 lg:pl-8 xl:pl-12 lg:pr-20 xl:pr-24">
          <div className="pointer-events-auto w-full lg:w-[396px] xl:w-[456px] mm-glass rounded-2xl p-4 sm:p-5 xl:p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_24px_60px_rgba(3,6,12,0.62)] space-y-4">
            <div className="space-y-2">
              <p className="font-mono text-xs font-medium uppercase tracking-[0.12em] text-[#38BDF8]">
                {t.act3.eyebrow}
              </p>
              <h2
                id="act-3-heading"
                className="font-display text-[clamp(1.5rem,2.2vw,2.25rem)] font-semibold leading-[1.14] tracking-[-0.02em] text-[#F4F7FB]"
              >
                {t.act3.heading}
              </h2>
              <p className="text-[0.875rem] lg:text-[0.9375rem] leading-[1.55] text-[#B8C5D6]">
                {t.act3.description}
              </p>
            </div>

            {/* Exploded View CM9 Toggle */}
            <button
              type="button"
              aria-pressed={isCm9Open}
              onClick={() => worldStore.toggleCm9Explode(scrollProgressRef.current)}
              className={`inline-flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-all duration-200 cursor-pointer ${
                isCm9Open
                  ? 'border-[#38BDF8]/70 bg-[#38BDF8]/20 text-[#F4F7FB] shadow-[0_0_22px_rgba(56,189,248,0.22)]'
                  : 'border-[#F5C77A]/55 bg-[#F5C77A]/16 text-[#F4F7FB] hover:bg-[#F5C77A]/24'
              }`}
            >
              <Cpu className="h-4 w-4 text-[#F5C77A]" aria-hidden="true" />
              <span>{isCm9Open ? t.act3.explodeClose : t.act3.explodeOpen}</span>
            </button>

            {/* 7 DIN Hardware Modules selector */}
            <div className="flex flex-wrap gap-1.5">
              {HARDWARE_MODULES.map((mod) => {
                const isSelected = selectedModule.id === mod.id;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => worldStore.setSelectedHardware(mod.id)}
                    className={`rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-medium transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#F5C77A]/65 bg-[#F5C77A]/18 text-[#F5C77A]'
                        : 'border-white/12 bg-white/[0.04] text-[#B8C5D6] hover:border-white/25 hover:text-[#F4F7FB]'
                    }`}
                  >
                    {mod.model}
                  </button>
                );
              })}
            </div>

            {/* Selected module spec card */}
            <div className="rounded-xl border border-white/12 bg-[#070A0F]/72 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-mono text-xs font-semibold text-[#F5C77A]">
                    {selectedModule.model}
                  </p>
                  <p className="text-sm font-medium text-[#F4F7FB]">
                    {selectedModule.title[lang]}
                  </p>
                </div>
                <span className="rounded-md border border-[#38BDF8]/35 bg-[#38BDF8]/12 px-2 py-0.5 font-mono font-tabular text-[11px] text-[#38BDF8]">
                  {selectedModule.dinUnits} {t.act3.dinUnitSuffix}
                </span>
              </div>

              <p className="text-xs leading-relaxed text-[#B8C5D6]">
                {selectedModule.summary[lang]}
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2 font-mono text-[11px]">
                <span className="text-[#8FA3BC]">{selectedModule.channels}</span>
                <span className="inline-flex items-center gap-1.5 text-[#34D399]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" aria-hidden="true" />
                  {selectedModule.ledHint[lang]}
                </span>
              </div>
            </div>

            <p className="font-mono text-[11px] leading-relaxed text-[#8FA3BC] border-t border-white/10 pt-3">
              {t.act3.factLine}
            </p>
          </div>
        </div>
      </section>

      {/* ACT 4 — Tactile Control / MiMiPanel (Right) */}
      <section
        id={ACTS_META[3].sectionId}
        tabIndex={-1}
        aria-labelledby="act-4-heading"
        className={`relative flex w-full items-end lg:items-center ${ACTS_META[3].minHeightClass} pt-[44svh] pb-8 lg:pt-24 lg:pb-16 outline-none`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 hidden lg:block mm-scrim-right"
        />

        <div className="mx-auto flex w-full max-w-[1380px] justify-start lg:justify-end px-4 sm:px-6 lg:pl-8 xl:pl-12 lg:pr-20 xl:pr-24">
          <div className="pointer-events-auto w-full lg:w-[388px] xl:w-[448px] mm-glass rounded-2xl p-4 sm:p-5 xl:p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_24px_60px_rgba(3,6,12,0.62)] space-y-4">
            <div className="space-y-2">
              <p className="font-mono text-xs font-medium uppercase tracking-[0.12em] text-[#F5C77A]">
                {t.act4.eyebrow}
              </p>
              <h2
                id="act-4-heading"
                className="font-display text-[clamp(1.5rem,2.2vw,2.25rem)] font-semibold leading-[1.14] tracking-[-0.02em] text-[#F4F7FB]"
              >
                {t.act4.heading}
              </h2>
            </div>

            {/* Interactive 3D Screen hint */}
            <div className="flex items-start gap-2.5 rounded-xl border border-[#F5C77A]/35 bg-[#F5C77A]/10 p-3">
              <Touchpad className="mt-0.5 h-4 w-4 shrink-0 text-[#F5C77A]" aria-hidden="true" />
              <p className="text-xs leading-relaxed text-[#F4F7FB]">
                {t.act4.interactiveHint}
              </p>
            </div>

            {/* CAN Bus & Live Panel Telemetry */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#070A0F]/70 px-3 py-2.5">
              <span
                className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-medium ${
                  isLeak ? 'text-[#F87171]' : 'text-[#34D399]'
                }`}
              >
                <Activity
                  className={`h-3.5 w-3.5 shrink-0 ${isLeak ? 'animate-pulse' : ''}`}
                  aria-hidden="true"
                />
                <span>{isLeak ? t.act4.panelLeakBanner : t.act4.panelBusStatus}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono font-tabular text-[11px] text-[#B8C5D6]">
                <Thermometer className="h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
                {activeScenarioParams.clockText} · {activeScenarioParams.hvacTempC.toFixed(1)}°C ·{' '}
                {activeScenarioParams.humidityPct}%
              </span>
            </div>

            {/* 4 Key Bullets */}
            <ul className="space-y-2 text-xs sm:text-[13px] leading-relaxed text-[#B8C5D6]">
              {t.act4.bullets.map((bullet) => (
                <li key={bullet} className="flex items-start gap-2">
                  <Sparkles
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F5C77A]"
                    aria-hidden="true"
                  />
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>

            {/* Mobile fallback scenario quick-buttons */}
            <div className="flex flex-wrap gap-1.5 border-t border-white/10 pt-3 lg:hidden">
              {SCENARIO_ORDER.map((id) => {
                const isActive = scenario === id;
                const params = SCENARIOS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => worldStore.setScenario(id)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'border-[#F5C77A]/60 bg-[#F5C77A]/16 text-[#F4F7FB]'
                        : 'border-white/12 bg-white/[0.04] text-[#B8C5D6]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: params.accentHex }}
                    />
                    <span>{t.scenarios[id].label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ACT 5 — X-Ray Ecosystem + WLS4 Leak + Cases & B2B (Left) */}
      <section
        id={ACTS_META[4].sectionId}
        tabIndex={-1}
        aria-labelledby="act-5-heading"
        className={`relative flex w-full items-end lg:items-center ${ACTS_META[4].minHeightClass} pt-[44svh] pb-8 lg:pt-24 lg:pb-16 outline-none`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 hidden lg:block mm-scrim-left"
        />

        <div className="mx-auto flex w-full max-w-[1380px] justify-start px-4 sm:px-6 lg:pl-8 xl:pl-12 lg:pr-20 xl:pr-24">
          <div className="pointer-events-auto w-full lg:w-[396px] xl:w-[456px] mm-glass rounded-2xl p-4 sm:p-5 xl:p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_24px_60px_rgba(3,6,12,0.62)] space-y-4">
            <div className="space-y-2">
              <p className="font-mono text-xs font-medium uppercase tracking-[0.12em] text-[#38BDF8]">
                {t.act5.eyebrow}
              </p>
              <h2
                id="act-5-heading"
                className="font-display text-[clamp(1.5rem,2.2vw,2.25rem)] font-semibold leading-[1.14] tracking-[-0.02em] text-[#F4F7FB]"
              >
                {t.act5.heading}
              </h2>
            </div>

            {/* 3 Accessible Tabs */}
            <div
              role="tablist"
              aria-label={t.act5.heading}
              className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#070A0F]/65 p-1"
            >
              {ACT5_TABS.map((tabKey) => {
                const isSelected = act5Tab === tabKey;
                return (
                  <button
                    key={tabKey}
                    ref={(el) => {
                      act5TabRefs.current[tabKey] = el;
                    }}
                    id={`act5-tab-${tabKey}`}
                    type="button"
                    role="tab"
                    tabIndex={isSelected ? 0 : -1}
                    aria-selected={isSelected}
                    aria-controls={`act5-panel-${tabKey}`}
                    onClick={() => setAct5Tab(tabKey)}
                    onKeyDown={(e) => handleAct5TabKeyDown(e, tabKey)}
                    className={`rounded-lg px-2 py-1.5 text-[11px] sm:text-xs font-medium transition-all cursor-pointer truncate ${
                      isSelected
                        ? 'bg-[#F5C77A] text-[#070A0F] font-semibold'
                        : 'text-[#B8C5D6] hover:bg-white/[0.06] hover:text-[#F4F7FB]'
                    }`}
                  >
                    {t.act5.tabs[tabKey]}
                  </button>
                );
              })}
            </div>

            {/* Tab 1: WLS4 Leak Protection */}
            {act5Tab === 'leak' && (
              <div
                id="act5-panel-leak"
                role="tabpanel"
                aria-labelledby="act5-tab-leak"
                className="space-y-3.5"
              >
                <p className="text-[0.875rem] leading-[1.55] text-[#B8C5D6]">
                  {t.act5.leakDescription}
                </p>

                <div
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 ${
                    isLeak
                      ? 'border-[#EF4444]/55 bg-[#EF4444]/15'
                      : 'border-[#34D399]/35 bg-[#34D399]/10'
                  }`}
                >
                  <span
                    className={`inline-flex items-center gap-2 font-mono text-xs font-semibold ${
                      isLeak ? 'text-[#F87171]' : 'text-[#34D399]'
                    }`}
                  >
                    {isLeak ? (
                      <AlertTriangle className="h-4 w-4 shrink-0 animate-pulse" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>{isLeak ? t.act5.valveClosed : t.act5.valveOpen}</span>
                  </span>
                  <span className="font-mono text-[11px] text-[#B8C5D6]">
                    {lang === 'ru' ? 'WLS4 · Ø20 мм' : 'WLS4 · Ø20 mm'}
                  </span>
                </div>

                <div className="inline-flex items-center gap-1.5 rounded-full border border-[#34D399]/30 bg-[#34D399]/10 px-3 py-1 font-mono text-[11px] text-[#34D399]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" aria-hidden="true" />
                  <span>{t.act5.localBadge}</span>
                </div>

                <button
                  type="button"
                  aria-pressed={isLeak}
                  onClick={() => worldStore.setScenario(isLeak ? 'evening' : 'leak')}
                  className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-200 cursor-pointer ${
                    isLeak
                      ? 'border border-white/20 bg-white/10 text-[#F4F7FB] hover:bg-white/15'
                      : 'bg-[#B91C1C] text-[#F4F7FB] shadow-[0_0_24px_rgba(185,28,28,0.35)] hover:bg-[#991B1B]'
                  }`}
                >
                  <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{isLeak ? t.act5.leakTriggerReset : t.act5.leakTriggerStart}</span>
                </button>
              </div>
            )}

            {/* Tab 2: Realized Portfolio Cases */}
            {act5Tab === 'cases' && (
              <div
                id="act5-panel-cases"
                role="tabpanel"
                aria-labelledby="act5-tab-cases"
                className="max-h-[340px] space-y-2.5 overflow-y-auto pr-1"
              >
                {PROJECTS.map((project) => (
                  <article
                    key={project.id}
                    className="rounded-xl border border-white/10 bg-[#070A0F]/70 p-3 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#F4F7FB]">
                        <Building2
                          className="h-3.5 w-3.5 shrink-0 text-[#F5C77A]"
                          aria-hidden="true"
                        />
                        <span>{project.title[lang]}</span>
                      </h3>
                      <span className="shrink-0 font-mono text-[10px] text-[#38BDF8]">
                        {project.areaLabel[lang]}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-[#8FA3BC]">
                      {project.category[lang]}
                    </p>
                    <p className="text-xs leading-relaxed text-[#B8C5D6]">
                      {project.summary[lang]}
                    </p>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {project.tags[lang].map((tag) => (
                        <span
                          key={tag}
                          className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] text-[#B8C5D6]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            )}

            {/* Tab 3: Designers & B2B */}
            {act5Tab === 'b2b' && (
              <div
                id="act5-panel-b2b"
                role="tabpanel"
                aria-labelledby="act5-tab-b2b"
                className="space-y-3"
              >
                <div className="space-y-1.5">
                  <h3 className="font-display text-base font-semibold text-[#F4F7FB]">
                    {t.act5.b2bTitle}
                  </h3>
                  <p className="text-xs sm:text-sm leading-relaxed text-[#B8C5D6]">
                    {t.act5.b2bDescription}
                  </p>
                </div>

                <ul className="space-y-2 text-xs leading-relaxed text-[#B8C5D6]">
                  {t.act5.b2bBullets.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Wrench
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#38BDF8]"
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                <a
                  href="mailto:b2b@mmsmart.ru"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#38BDF8]/45 bg-[#38BDF8]/12 px-4 py-2.5 font-mono text-xs font-medium text-[#F4F7FB] transition-colors hover:border-[#38BDF8] hover:bg-[#38BDF8]/20"
                >
                  <Mail className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
                  <span>{t.act5.b2bContactLabel}</span>
                </a>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ACT 6 — Live 3D Configurator & Estimate (Left) */}
      <section
        id={ACTS_META[5].sectionId}
        tabIndex={-1}
        aria-labelledby="act-6-heading"
        className={`relative flex w-full items-end lg:items-center ${ACTS_META[5].minHeightClass} pt-[44svh] pb-12 lg:pt-24 lg:pb-20 outline-none`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 hidden lg:block mm-scrim-left"
        />

        <div className="mx-auto flex w-full max-w-[1380px] justify-start px-4 sm:px-6 lg:pl-8 xl:pl-12 lg:pr-20 xl:pr-24">
          <div className="w-full lg:w-[440px] xl:w-[500px]">
            <ConfiguratorPanel headingId="act-6-heading" />
          </div>
        </div>
      </section>
    </>
  );
}

import { SCENARIOS, SCENARIO_ORDER } from '../../data/scenarios';
import { useLanguage } from '../../i18n/LanguageContext';
import { useWorldState, worldStore } from '../../state/worldStore';
import type { ScenarioId } from '../../types/domain';

interface ScenarioBarProps {
  variant?: 'desktop' | 'compact';
  className?: string;
}

export function ScenarioBar({ variant = 'desktop', className = '' }: ScenarioBarProps) {
  const { t } = useLanguage();
  const activeScenario = useWorldState((s) => s.scenario);

  const handleSelect = (id: ScenarioId) => {
    worldStore.setScenario(id);
  };

  const isCompact = variant === 'compact';

  return (
    <div
      role="group"
      aria-label={t.a11y.scenarioGroupLabel}
      className={
        isCompact
          ? `flex items-center gap-1.5 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`
          : `inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#0A0F17]/80 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] ${className}`
      }
    >
      {SCENARIO_ORDER.map((id) => {
        const params = SCENARIOS[id];
        const copy = t.scenarios[id];
        const isActive = activeScenario === id;
        const isLeak = id === 'leak';

        return (
          <button
            key={id}
            type="button"
            aria-pressed={isActive}
            onClick={() => handleSelect(id)}
            className={`group relative inline-flex shrink-0 items-center gap-1.5 rounded-full font-medium transition-all duration-200 cursor-pointer whitespace-nowrap ${
              isCompact
                ? 'px-2.5 py-1 text-[11px] leading-none'
                : 'px-2.5 xl:px-3 py-1.5 text-[11px] xl:text-xs leading-none'
            } ${
              isActive
                ? isLeak
                  ? 'border border-[#EF4444]/60 bg-[#EF4444]/20 text-[#F4F7FB] shadow-[0_0_16px_rgba(239,68,68,0.28)]'
                  : 'border border-[#F5C77A]/45 bg-[#F5C77A]/16 text-[#F4F7FB] shadow-[0_0_16px_rgba(245,199,122,0.18)]'
                : isLeak
                  ? 'border border-transparent bg-transparent text-[#F87171]/90 hover:border-[#EF4444]/35 hover:bg-[#EF4444]/10 hover:text-[#F4F7FB]'
                  : 'border border-transparent bg-transparent text-[#B8C5D6] hover:border-white/12 hover:bg-white/[0.06] hover:text-[#F4F7FB]'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full shrink-0 transition-transform duration-200 ${
                isActive ? 'scale-125' : 'opacity-80 group-hover:opacity-100'
              } ${isLeak && isActive ? 'animate-pulse' : ''}`}
              style={{
                backgroundColor: params.accentHex,
                boxShadow: isActive ? `0 0 8px ${params.accentHex}` : undefined,
              }}
            />
            <span>{copy.label}</span>
          </button>
        );
      })}
    </div>
  );
}

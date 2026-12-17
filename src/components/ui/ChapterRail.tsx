import { ACTS_META } from '../../data/acts';
import { useLanguage } from '../../i18n/LanguageContext';
import { useWorldState } from '../../state/worldStore';
import type { ActId } from '../../types/domain';

interface ChapterRailProps {
  reducedMotion: boolean;
}

export function ChapterRail({ reducedMotion }: ChapterRailProps) {
  const { t } = useLanguage();
  const activeAct = useWorldState((s) => s.activeAct);
  const inspectMode = useWorldState((s) => s.inspectMode);

  if (inspectMode) {
    return null;
  }

  const handleJump = (actId: ActId, sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (!el) return;
    el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
    void actId;
  };

  return (
    <nav
      aria-label={t.a11y.chapterNavLabel}
      className="fixed right-4 xl:right-6 top-1/2 z-20 hidden -translate-y-1/2 lg:flex flex-col items-end gap-2 pointer-events-auto"
    >
      <div className="mm-glass flex flex-col items-center gap-1.5 rounded-2xl px-1.5 py-2.5 shadow-[0_12px_36px_rgba(3,6,12,0.5)]">
        {ACTS_META.map((act) => {
          const isActive = activeAct === act.id;
          const label = t.actsNav[act.id];

          return (
            <button
              key={act.id}
              type="button"
              onClick={() => handleJump(act.id, act.sectionId)}
              aria-current={isActive ? 'step' : undefined}
              aria-label={`${act.numberLabel} — ${label}`}
              className={`group relative flex h-8 w-8 items-center justify-center rounded-xl font-mono text-[11px] font-medium transition-all duration-200 cursor-pointer ${
                isActive
                  ? 'bg-[#F5C77A]/20 text-[#F5C77A] ring-1 ring-[#F5C77A]/50'
                  : 'text-[#8FA3BC] hover:bg-white/[0.06] hover:text-[#F4F7FB]'
              }`}
            >
              <span>{act.numberLabel}</span>

              <span
                aria-hidden="true"
                className={`absolute -right-0.5 h-3.5 w-[2px] rounded-full transition-all duration-200 ${
                  isActive ? 'bg-[#F5C77A] opacity-100' : 'bg-white/25 opacity-0 group-hover:opacity-60'
                }`}
              />

              <span
                role="tooltip"
                className="pointer-events-none absolute right-full mr-3 whitespace-nowrap rounded-lg mm-glass-strong px-2.5 py-1.5 font-sans text-xs font-medium text-[#F4F7FB] opacity-0 translate-x-1 shadow-[0_8px_24px_rgba(3,6,12,0.65)] transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 group-focus-visible:translate-x-0"
              >
                <span className="mr-1.5 font-mono text-[10px] text-[#F5C77A]">{act.numberLabel}</span>
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

import { Move3d, X } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useWorldState, worldStore } from '../../state/worldStore';

export function InspectOverlay() {
  const { t } = useLanguage();
  const inspectMode = useWorldState((s) => s.inspectMode);

  if (!inspectMode) {
    return null;
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-40">
      {/* Prominent high-contrast top exit control */}
      <div className="flex justify-center pt-[108px] lg:pt-[80px] px-4">
        <button
          type="button"
          onClick={() => worldStore.setInspectMode(false)}
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-[#F5C77A] px-5 py-2.5 text-sm font-semibold text-[#070A0F] shadow-[0_10px_32px_rgba(0,0,0,0.6),0_0_24px_rgba(245,199,122,0.35)] ring-1 ring-white/30 transition-all duration-200 hover:bg-[#FFB86B] active:scale-[0.98] cursor-pointer"
        >
          <X className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t.header.inspectExit}</span>
        </button>
      </div>

      {/* Subtle bottom orbit/zoom gesture hint */}
      <div className="fixed inset-x-0 bottom-5 flex justify-center px-4">
        <div className="mm-glass-strong inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs text-[#B8C5D6] shadow-[0_12px_32px_rgba(3,6,12,0.65)]">
          <Move3d className="h-3.5 w-3.5 text-[#38BDF8] shrink-0" aria-hidden="true" />
          <span className="font-mono text-[11px] tracking-[0.02em] text-[#F4F7FB]">
            {t.header.inspectHint}
          </span>
        </div>
      </div>
    </div>
  );
}

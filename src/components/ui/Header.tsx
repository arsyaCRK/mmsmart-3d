import { memo } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { useWorldState, worldStore } from '../../state/worldStore';
import { BrandLogo } from './BrandLogo';
import { ScenarioBar } from './ScenarioBar';

interface HeaderProps {
  reducedMotion: boolean;
  webglSupported: boolean;
}

export const Header = memo(function Header({ reducedMotion, webglSupported }: HeaderProps) {
  const { lang, setLang, t } = useLanguage();
  const inspectMode = useWorldState((s) => s.inspectMode);

  const handleCalculateClick = () => {
    const scrollToAct6 = () => {
      const target = document.getElementById('act-6');
      if (target) {
        target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
        target.focus({ preventScroll: true });
      }
    };

    if (inspectMode) {
      worldStore.setInspectMode(false);
      requestAnimationFrame(() => {
        requestAnimationFrame(scrollToAct6);
      });
      return;
    }

    scrollToAct6();
  };

  const handleLogoClick = () => {
    const scrollTop = () => {
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
    };

    if (inspectMode) {
      worldStore.setInspectMode(false);
      requestAnimationFrame(() => {
        requestAnimationFrame(scrollTop);
      });
      return;
    }

    scrollTop();
  };

  return (
    <>
      <header className="fixed inset-x-0 top-0 z-30 h-[56px] lg:h-[64px] bg-[rgba(10,14,22,0.86)] border-b border-white/10 pointer-events-auto">
        <div className="mx-auto flex h-full w-full max-w-[1440px] items-center justify-between gap-1.5 sm:gap-2 px-3 sm:px-5 lg:px-6">
          <a
            href="#act-1"
            onClick={(e) => {
              e.preventDefault();
              handleLogoClick();
            }}
            className="inline-flex shrink-0 items-center rounded-lg py-1 transition-opacity hover:opacity-90"
            aria-label="MiMiSmart"
          >
            <BrandLogo compact showSinceBadge hideBadgeOnMobile />
          </a>

          <nav
            aria-label={t.a11y.mainNavLabel}
            className="hidden lg:flex items-center justify-center min-w-0"
          >
            <ScenarioBar variant="desktop" />
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {webglSupported && (
              <button
                type="button"
                aria-pressed={inspectMode}
                onClick={() => worldStore.toggleInspectMode()}
                title={inspectMode ? t.header.inspectExit : t.header.inspectEnter}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 sm:px-2.5 xl:px-3 py-1.5 text-[11px] xl:text-xs font-medium transition-all duration-200 cursor-pointer whitespace-nowrap ${
                  inspectMode
                    ? 'border-[#F5C77A]/70 bg-[#F5C77A]/20 text-[#F4F7FB]'
                    : 'border-white/14 bg-white/[0.04] text-[#F4F7FB] hover:border-[#F5C77A]/45 hover:bg-white/[0.08]'
                }`}
              >
                {inspectMode ? (
                  <EyeOff className="h-3.5 w-3.5 text-[#F5C77A] shrink-0" aria-hidden="true" />
                ) : (
                  <Eye className="h-3.5 w-3.5 text-[#F5C77A] shrink-0" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">
                  {inspectMode ? t.header.inspectExit : t.header.inspectEnter}
                </span>
                <span className="sr-only sm:hidden">
                  {inspectMode ? t.header.inspectExit : t.header.inspectEnter}
                </span>
              </button>
            )}

            <div
              role="group"
              aria-label={t.a11y.languageSwitchLabel}
              className="inline-flex shrink-0 items-center rounded-full border border-white/12 bg-white/[0.04] p-0.5 font-mono text-[11px]"
            >
              <button
                type="button"
                aria-pressed={lang === 'ru'}
                onClick={() => setLang('ru')}
                className={`rounded-full px-1.5 sm:px-2 py-1 leading-none transition-colors cursor-pointer ${
                  lang === 'ru'
                    ? 'bg-[#F5C77A] text-[#070A0F] font-semibold'
                    : 'text-[#B8C5D6] hover:text-[#F4F7FB]'
                }`}
              >
                RU
              </button>
              <button
                type="button"
                aria-pressed={lang === 'en'}
                onClick={() => setLang('en')}
                className={`rounded-full px-1.5 sm:px-2 py-1 leading-none transition-colors cursor-pointer ${
                  lang === 'en'
                    ? 'bg-[#F5C77A] text-[#070A0F] font-semibold'
                    : 'text-[#B8C5D6] hover:text-[#F4F7FB]'
                }`}
              >
                EN
              </button>
            </div>

            <button
              type="button"
              onClick={handleCalculateClick}
              className="inline-flex shrink-0 items-center rounded-full bg-[#F5C77A] px-2.5 sm:px-3 xl:px-3.5 py-1.5 text-xs xl:text-xs font-semibold text-[#070A0F] shadow-[0_0_20px_rgba(245,199,122,0.22)] transition-all duration-200 hover:bg-[#FFB86B] cursor-pointer whitespace-nowrap"
            >
              {t.header.ctaCalculate}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile & Tablet (< 1024px) docked Scenario Bar right under 56px header */}
      <div className="fixed inset-x-0 top-[56px] z-25 flex h-[40px] items-center bg-[rgba(10,14,22,0.86)] border-b border-white/10 px-3 lg:hidden pointer-events-auto">
        <ScenarioBar variant="compact" className="w-full" />
      </div>
    </>
  );
});

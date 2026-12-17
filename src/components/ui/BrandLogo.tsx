import { useLanguage } from '../../i18n/LanguageContext';

interface BrandLogoProps {
  compact?: boolean;
  showSinceBadge?: boolean;
  hideBadgeOnMobile?: boolean;
}

export function BrandLogo({
  compact = false,
  showSinceBadge = true,
  hideBadgeOnMobile = false,
}: BrandLogoProps) {
  const { t } = useLanguage();

  return (
    <span className="inline-flex items-center gap-2 sm:gap-2.5 select-none">
      <svg
        width={compact ? 26 : 30}
        height={compact ? 26 : 30}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="1"
          y="1"
          width="30"
          height="30"
          rx="7"
          fill="#0B111B"
          stroke="rgba(245, 199, 122, 0.42)"
          strokeWidth="1.2"
        />
        <path
          d="M7.5 22.5V9.5L13 16.5L16 12.6L19 16.5L24.5 9.5V22.5"
          stroke="#F5C77A"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="16" cy="22.2" r="1.7" fill="#38BDF8" />
      </svg>

      <span className="inline-flex items-baseline gap-2">
        <span
          className={`font-display font-semibold tracking-[-0.02em] text-[#F4F7FB] ${
            compact ? 'text-sm sm:text-base' : 'text-[15px] xl:text-base'
          }`}
        >
          MiMi<span className="text-[#F5C77A]">Smart</span>
        </span>

        {showSinceBadge && (
          <span
            className={`${
              hideBadgeOnMobile ? 'hidden sm:inline-flex' : 'inline-flex'
            } items-center rounded-full border border-white/12 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] xl:text-[11px] font-medium tracking-[0.06em] text-[#B8C5D6] whitespace-nowrap`}
          >
            {t.header.sinceBadge}
          </span>
        )}
      </span>
    </span>
  );
}

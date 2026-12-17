import { memo } from 'react';
import { Briefcase, Clock, Mail, MapPin, Phone, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { BrandLogo } from './BrandLogo';

export const Footer = memo(function Footer() {
  const { t } = useLanguage();

  return (
    <footer className="relative z-10 pointer-events-auto border-t border-white/10 bg-[#0B1018]/84">
      <div className="mx-auto w-full max-w-[1380px] px-5 py-8 sm:px-8 sm:py-9 lg:px-10 lg:py-10">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-12 lg:gap-8">
          {/* Brand & Warranty */}
          <div className="lg:col-span-5 space-y-3">
            <BrandLogo showSinceBadge />
            <p className="max-w-md text-xs sm:text-sm leading-relaxed text-[#B8C5D6]">
              {t.footer.companyLine}
            </p>
            <div className="inline-flex items-start gap-2 rounded-xl border border-[#34D399]/25 bg-[#34D399]/[0.07] px-3 py-2">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]"
                aria-hidden="true"
              />
              <span className="text-xs font-medium leading-relaxed text-[#F4F7FB]">
                {t.footer.warrantyLine}
              </span>
            </div>
          </div>

          {/* Showroom & Office */}
          <div className="lg:col-span-4 space-y-2.5">
            <h2 className="font-mono text-xs font-medium uppercase tracking-[0.12em] text-[#F5C77A]">
              {t.footer.showroomHeading}
            </h2>
            <div className="space-y-2 text-xs sm:text-sm text-[#B8C5D6]">
              <p className="flex items-start gap-2 leading-relaxed">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#8FA3BC]" aria-hidden="true" />
                <span>{t.footer.address}</span>
              </p>
              <p className="flex items-center gap-2">
                <Clock className="h-4 w-4 shrink-0 text-[#8FA3BC]" aria-hidden="true" />
                <span className="font-mono text-xs text-[#B8C5D6]">{t.footer.hours}</span>
              </p>
              <p className="flex items-start gap-2 text-xs leading-relaxed text-[#8FA3BC]">
                <Briefcase className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8FA3BC]" aria-hidden="true" />
                <span>{t.footer.suitcaseNote}</span>
              </p>
            </div>
          </div>

          {/* Direct Contacts */}
          <div className="lg:col-span-3 space-y-2.5">
            <h2 className="font-mono text-xs font-medium uppercase tracking-[0.12em] text-[#F5C77A]">
              {t.footer.contactsHeading}
            </h2>
            <ul className="space-y-2 text-sm">
              <li>
                <a
                  href="tel:+79039685911"
                  className="inline-flex items-center gap-2 font-mono text-sm text-[#F4F7FB] transition-colors hover:text-[#F5C77A]"
                >
                  <Phone className="h-4 w-4 shrink-0 text-[#F5C77A]" aria-hidden="true" />
                  <span>+7 (903) 968-59-11</span>
                </a>
              </li>
              <li>
                <a
                  href="tel:88005052053"
                  className="inline-flex items-center gap-2 font-mono text-sm text-[#F4F7FB] transition-colors hover:text-[#F5C77A]"
                >
                  <Phone className="h-4 w-4 shrink-0 text-[#8FA3BC]" aria-hidden="true" />
                  <span>8 (800) 505-20-53</span>
                </a>
              </li>
              <li className="pt-0.5">
                <a
                  href="mailto:call@mmsmart.ru"
                  className="inline-flex items-center gap-2 font-mono text-xs text-[#B8C5D6] transition-colors hover:text-[#38BDF8]"
                >
                  <Mail className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" aria-hidden="true" />
                  <span>call@mmsmart.ru</span>
                </a>
              </li>
              <li>
                <a
                  href="mailto:b2b@mmsmart.ru"
                  className="inline-flex items-center gap-2 font-mono text-xs text-[#B8C5D6] transition-colors hover:text-[#38BDF8]"
                >
                  <Mail className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" aria-hidden="true" />
                  <span>b2b@mmsmart.ru</span>
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-7 flex flex-col gap-1.5 border-t border-white/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-mono text-xs text-[#8FA3BC]">{t.footer.copyright}</p>
          <p className="font-mono text-[11px] tracking-[0.06em] text-[#8FA3BC]">
            CAN / i3 · 24V DC · ARM Cortex-M3
          </p>
        </div>
      </div>
    </footer>
  );
});

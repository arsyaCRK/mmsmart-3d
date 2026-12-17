import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  RotateCcw,
  Send,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { calculateEstimate, formatRub } from '../../lib/calculator';
import {
  generateRequestId,
  hasLeadErrors,
  validateLeadForm,
} from '../../lib/leadForm';
import { useWorldState, worldStore } from '../../state/worldStore';
import type {
  LeadFormErrors,
  LeadFormInput,
  LeadSubmission,
  PropertyType,
  SubsystemKey,
} from '../../types/domain';

interface ConfiguratorPanelProps {
  headingId: string;
}

const PROPERTY_TYPES: readonly PropertyType[] = ['apartment', 'penthouse', 'house'];
const SUBSYSTEM_KEYS: readonly SubsystemKey[] = [
  'lighting',
  'climate',
  'curtains',
  'security',
  'multiroom',
  'panel',
];

export function ConfiguratorPanel({ headingId }: ConfiguratorPanelProps) {
  const { lang, t } = useLanguage();
  const configurator = useWorldState((s) => s.configurator);

  const [minOneWarning, setMinOneWarning] = useState(false);
  const [formInput, setFormInput] = useState<LeadFormInput>({
    name: '',
    contact: '',
    comment: '',
  });
  const [errors, setErrors] = useState<LeadFormErrors>({});
  const [submission, setSubmission] = useState<LeadSubmission | null>(null);
  const [copied, setCopied] = useState(false);

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const contactInputRef = useRef<HTMLInputElement | null>(null);
  const confirmHeadingRef = useRef<HTMLHeadingElement | null>(null);

  const estimate = useMemo(() => calculateEstimate(configurator), [configurator]);

  const activeSubsystemCount = useMemo(
    () => SUBSYSTEM_KEYS.filter((k) => configurator.subsystems[k]).length,
    [configurator.subsystems],
  );

  useEffect(() => {
    if (activeSubsystemCount > 1 && minOneWarning) {
      setMinOneWarning(false);
    }
  }, [activeSubsystemCount, minOneWarning]);

  useEffect(() => {
    if (submission) {
      const frame = requestAnimationFrame(() => {
        confirmHeadingRef.current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
  }, [submission]);

  const handleToggleSubsystem = (key: SubsystemKey) => {
    const isCurrentlyOn = configurator.subsystems[key];
    if (isCurrentlyOn && activeSubsystemCount <= 1) {
      setMinOneWarning(true);
    } else {
      setMinOneWarning(false);
    }
    worldStore.toggleSubsystem(key);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateLeadForm(formInput);
    if (hasLeadErrors(validation)) {
      setErrors(validation);
      if (validation.name) {
        nameInputRef.current?.focus();
      } else if (validation.contact) {
        contactInputRef.current?.focus();
      }
      return;
    }

    setErrors({});
    const nextSubmission: LeadSubmission = {
      requestId: generateRequestId(),
      submittedAtIso: new Date().toISOString(),
      input: {
        name: formInput.name.trim(),
        contact: formInput.contact.trim(),
        comment: formInput.comment.trim(),
      },
      configurator: {
        propertyType: configurator.propertyType,
        areaSqm: configurator.areaSqm,
        subsystems: { ...configurator.subsystems },
      },
      estimate,
    };
    setSubmission(nextSubmission);
    setCopied(false);
  };

  const handleCopyId = async () => {
    if (!submission) return;
    const text = submission.requestId;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        const temp = document.createElement('textarea');
        temp.value = text;
        temp.setAttribute('readonly', 'true');
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        document.execCommand('copy');
        document.body.removeChild(temp);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      setCopied(false);
    }
  };

  const handleNewEstimate = () => {
    setSubmission(null);
    setCopied(false);
    setErrors({});
    setFormInput({ name: '', contact: '', comment: '' });
  };

  const bomChips = useMemo(() => {
    const { bom } = estimate;
    const list: Array<{ label: string; count: number; accent?: boolean }> = [
      { label: 'CM9', count: bom.cm9Count, accent: true },
      { label: 'GW5X2', count: bom.gw5x2Count },
      { label: 'RHX8-S2', count: bom.rhx8Count },
      { label: 'DMD4-S2', count: bom.dmd4Count },
      { label: 'DALI-2', count: bom.daliCount },
      { label: 'RS485', count: bom.rs485Count },
      { label: 'WLS4', count: bom.wls4Count },
      { label: 'MiMiPanel', count: bom.miMiPanelCount },
      { label: lang === 'ru' ? 'БП 24В' : 'PSU 24V', count: bom.psuUpsCount },
    ];
    return list.filter((item) => item.count > 0);
  }, [estimate, lang]);

  const nameErrorText =
    errors.name === 'required'
      ? t.act6.formErrors.nameRequired
      : errors.name === 'tooShort'
        ? t.act6.formErrors.nameTooShort
        : null;

  const contactErrorText =
    errors.contact === 'required'
      ? t.act6.formErrors.contactRequired
      : errors.contact === 'invalid'
        ? t.act6.formErrors.contactInvalid
        : null;

  return (
    <div className="pointer-events-auto mm-glass rounded-2xl p-4 sm:p-5 xl:p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_24px_60px_rgba(3,6,12,0.62)] space-y-5">
      {/* Header */}
      <div className="space-y-1.5">
        <p className="font-mono text-xs font-medium uppercase tracking-[0.12em] text-[#F5C77A]">
          {t.act6.eyebrow}
        </p>
        <h2
          id={headingId}
          className="font-display text-[clamp(1.45rem,2.1vw,2.05rem)] font-semibold leading-[1.14] tracking-[-0.02em] text-[#F4F7FB]"
        >
          {t.act6.heading}
        </h2>
      </div>

      {/* Property type segmented control */}
      <div className="space-y-2">
        <span className="block font-mono text-[11px] uppercase tracking-[0.1em] text-[#8FA3BC]">
          {t.act6.propertyLabel}
        </span>
        <div
          role="group"
          aria-label={t.act6.propertyLabel}
          className="grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#070A0F]/65 p-1"
        >
          {PROPERTY_TYPES.map((type) => {
            const isActive = configurator.propertyType === type;
            return (
              <button
                key={type}
                type="button"
                aria-pressed={isActive}
                onClick={() => worldStore.setPropertyType(type)}
                className={`rounded-lg px-2 py-2 text-xs font-medium transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[#F5C77A] text-[#070A0F] font-semibold shadow-[0_0_14px_rgba(245,199,122,0.28)]'
                    : 'text-[#B8C5D6] hover:bg-white/[0.06] hover:text-[#F4F7FB]'
                }`}
              >
                {t.act6.propertyTypes[type]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Area range slider */}
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <label
            htmlFor="cfg-area-range"
            className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#8FA3BC]"
          >
            {t.act6.areaLabel}
          </label>
          <span className="font-mono font-tabular text-lg font-semibold text-[#F4F7FB]">
            {configurator.areaSqm}{' '}
            <span className="text-xs font-normal text-[#8FA3BC]">{t.act6.areaUnit}</span>
          </span>
        </div>
        <input
          id="cfg-area-range"
          type="range"
          min={40}
          max={500}
          step={10}
          value={configurator.areaSqm}
          onChange={(e) => worldStore.setAreaSqm(Number(e.target.value))}
          className="w-full h-2 rounded-lg accent-[#F5C77A] cursor-pointer"
          style={{ colorScheme: 'dark' }}
        />
        <div className="flex justify-between font-mono text-[10px] text-[#8FA3BC] font-tabular">
          <span>40 {t.act6.areaUnit}</span>
          <span>270 {t.act6.areaUnit}</span>
          <span>500 {t.act6.areaUnit}</span>
        </div>
      </div>

      {/* 6 Subsystems 2x3 toggle grid */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#8FA3BC]">
            {t.act6.subsystemsLabel}
          </span>
          <span className="font-mono font-tabular text-[11px] text-[#B8C5D6]">
            {activeSubsystemCount}/6
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {SUBSYSTEM_KEYS.map((key) => {
            const checked = configurator.subsystems[key];
            const isLastRemaining = checked && activeSubsystemCount <= 1;

            return (
              <button
                key={key}
                type="button"
                role="checkbox"
                aria-checked={checked}
                onClick={() => handleToggleSubsystem(key)}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition-all cursor-pointer ${
                  checked
                    ? 'border-[#F5C77A]/45 bg-[#F5C77A]/12 text-[#F4F7FB]'
                    : 'border-white/10 bg-white/[0.03] text-[#B8C5D6] hover:border-white/20 hover:text-[#F4F7FB]'
                } ${isLastRemaining ? 'ring-1 ring-[#F5C77A]/30' : ''}`}
              >
                <span
                  aria-hidden="true"
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                    checked
                      ? 'border-[#F5C77A] bg-[#F5C77A] text-[#070A0F]'
                      : 'border-white/25 bg-transparent'
                  }`}
                >
                  {checked && <Check className="h-3 w-3 stroke-[2.8]" />}
                </span>
                <span className="leading-snug">{t.act6.subsystems[key]}</span>
              </button>
            );
          })}
        </div>

        {minOneWarning && (
          <p
            role="status"
            aria-live="polite"
            className="flex items-center gap-1.5 text-xs text-[#F5C77A]"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t.act6.minOneHint}</span>
          </p>
        )}
      </div>

      {/* Live Estimate & DIN BOM */}
      <div className="rounded-xl border border-[#F5C77A]/25 bg-[#070A0F]/75 p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#8FA3BC]">
            {t.act6.estimateLabel}
          </span>
          <span className="font-mono font-tabular text-xl sm:text-2xl font-bold text-[#F5C77A]">
            {formatRub(estimate.estimatedRub, lang)}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-[#B8C5D6]">
          <span className="font-mono font-tabular text-[11px] text-[#B8C5D6]">
            {t.act6.rangePrefix} {formatRub(estimate.rangeMinRub, lang)} —{' '}
            {formatRub(estimate.rangeMaxRub, lang)}
          </span>
        </div>
        <p className="text-[11px] leading-relaxed text-[#8FA3BC]">{t.act6.estimateFootnote}</p>

        {/* DIN BOM */}
        <div className="border-t border-white/10 pt-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-[#38BDF8]">
              <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
              {t.act6.bomTitle}
            </span>
            <span className="rounded-md border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-2 py-0.5 font-mono font-tabular text-[11px] font-medium text-[#F4F7FB]">
              {t.act6.cabinetLabel}: {estimate.bom.activeDin} / {estimate.bom.recommendedCabinetDin}{' '}
              {t.act6.dinSuffix}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {bomChips.map((chip) => (
              <span
                key={chip.label}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono font-tabular text-[11px] ${
                  chip.accent
                    ? 'border-[#F5C77A]/40 bg-[#F5C77A]/12 text-[#F5C77A]'
                    : 'border-white/10 bg-white/[0.04] text-[#B8C5D6]'
                }`}
              >
                <span>{chip.label}</span>
                <span className="text-[#F4F7FB]">×{chip.count}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Lead Demo Form or Confirmation */}
      <div className="border-t border-white/10 pt-4">
        {submission ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-[#34D399]/35 bg-[#34D399]/[0.08] p-4 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0 text-[#34D399]"
                aria-hidden="true"
              />
              <div className="space-y-1 min-w-0">
                <h3
                  ref={confirmHeadingRef}
                  tabIndex={-1}
                  className="font-display text-base font-semibold text-[#F4F7FB] outline-none"
                >
                  {t.act6.confirmationTitle}
                </h3>
                <p className="text-xs leading-relaxed text-[#B8C5D6]">
                  {t.act6.confirmationNote}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/12 bg-[#070A0F]/80 px-3 py-2.5">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#8FA3BC]">
                  {t.act6.confirmationBadge}
                </p>
                <p className="font-mono font-tabular text-base font-semibold text-[#F5C77A]">
                  {submission.requestId}
                </p>
              </div>

              <button
                type="button"
                onClick={handleCopyId}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 font-mono text-[11px] font-medium text-[#F4F7FB] transition-colors hover:border-[#F5C77A]/50 hover:bg-white/[0.1] cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
                    <span>{t.act6.copiedId}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-[#F5C77A]" aria-hidden="true" />
                    <span>{t.act6.copyId}</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#B8C5D6] font-tabular">
              <span>
                {t.act6.propertyTypes[submission.configurator.propertyType]} ·{' '}
                {submission.configurator.areaSqm} {t.act6.areaUnit}
              </span>
              <span className="text-[#F4F7FB]">
                {formatRub(submission.estimate.estimatedRub, lang)} ·{' '}
                {submission.estimate.bom.recommendedCabinetDin} {t.act6.dinSuffix}
              </span>
            </div>

            <button
              type="button"
              onClick={handleNewEstimate}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-medium text-[#F4F7FB] transition-colors hover:border-[#F5C77A]/45 hover:bg-white/[0.1] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.act6.newEstimate}</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="space-y-3">
            <h3 className="font-display text-sm font-semibold text-[#F4F7FB]">
              {t.act6.formTitle}
            </h3>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor="lead-name"
                  className="block font-mono text-[11px] text-[#B8C5D6]"
                >
                  {t.act6.formNameLabel} *
                </label>
                <input
                  ref={nameInputRef}
                  id="lead-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  required
                  value={formInput.name}
                  onChange={(e) => {
                    setFormInput((prev) => ({ ...prev, name: e.target.value }));
                    if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
                  }}
                  placeholder={t.act6.formNamePlaceholder}
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={nameErrorText ? 'lead-name-error' : undefined}
                  className={`w-full rounded-xl border bg-[#070A0F]/80 px-3 py-2 text-sm text-[#F4F7FB] placeholder:text-[#8FA3BC]/75 transition-colors ${
                    errors.name
                      ? 'border-[#EF4444] focus:border-[#EF4444]'
                      : 'border-white/14 focus:border-[#F5C77A]/60'
                  }`}
                />
                {nameErrorText && (
                  <p id="lead-name-error" className="text-[11px] text-[#F87171]">
                    {nameErrorText}
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="lead-contact"
                  className="block font-mono text-[11px] text-[#B8C5D6]"
                >
                  {t.act6.formContactLabel} *
                </label>
                <input
                  ref={contactInputRef}
                  id="lead-contact"
                  name="contact"
                  type="text"
                  autoComplete="tel"
                  required
                  value={formInput.contact}
                  onChange={(e) => {
                    setFormInput((prev) => ({ ...prev, contact: e.target.value }));
                    if (errors.contact) setErrors((prev) => ({ ...prev, contact: undefined }));
                  }}
                  placeholder={t.act6.formContactPlaceholder}
                  aria-invalid={Boolean(errors.contact)}
                  aria-describedby={contactErrorText ? 'lead-contact-error' : undefined}
                  className={`w-full rounded-xl border bg-[#070A0F]/80 px-3 py-2 text-sm text-[#F4F7FB] placeholder:text-[#8FA3BC]/75 transition-colors ${
                    errors.contact
                      ? 'border-[#EF4444] focus:border-[#EF4444]'
                      : 'border-white/14 focus:border-[#F5C77A]/60'
                  }`}
                />
                {contactErrorText && (
                  <p id="lead-contact-error" className="text-[11px] text-[#F87171]">
                    {contactErrorText}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="lead-comment"
                className="block font-mono text-[11px] text-[#B8C5D6]"
              >
                {t.act6.formCommentLabel}
              </label>
              <input
                id="lead-comment"
                name="comment"
                type="text"
                value={formInput.comment}
                onChange={(e) =>
                  setFormInput((prev) => ({ ...prev, comment: e.target.value }))
                }
                placeholder={t.act6.formCommentPlaceholder}
                className="w-full rounded-xl border border-white/14 bg-[#070A0F]/80 px-3 py-2 text-sm text-[#F4F7FB] placeholder:text-[#8FA3BC]/75 transition-colors focus:border-[#F5C77A]/60"
              />
            </div>

            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#F5C77A] px-4 py-2.5 text-sm font-semibold text-[#070A0F] shadow-[0_0_24px_rgba(245,199,122,0.22)] transition-all duration-200 hover:bg-[#FFB86B] active:scale-[0.99] cursor-pointer"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>{t.act6.formSubmit}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

import { SCENARIOS, getEffectiveTrackIntensity } from '../../data/scenarios';
import { useLanguage } from '../../i18n/LanguageContext';
import { PALETTE, SCENARIO_TINTS } from '../../scene/palette';
import { useWorldState } from '../../state/worldStore';

export interface ArchitecturalFallbackSvgProps {
  mode?: 'loading' | 'fallback';
}

export function ArchitecturalFallbackSvg({ mode = 'fallback' }: ArchitecturalFallbackSvgProps) {
  const scenarioId = useWorldState((s) => s.scenario);
  const dimmerLevel = useWorldState((s) => s.dimmerLevel);
  const { t } = useLanguage();

  const scenario = SCENARIOS[scenarioId];
  const tint = SCENARIO_TINTS[scenarioId];
  const trackEffective = getEffectiveTrackIntensity(scenario, dimmerLevel);
  const lightOpacity = Math.min(0.92, Math.max(0.08, trackEffective * 0.65));
  const coveOpacity = Math.min(0.95, Math.max(0.12, scenario.coveIntensity * 0.72));
  const curtainCoverage = 1 - scenario.curtainOpen; // 0 = open, 1 = closed
  const curtainWidth = Math.round(14 + curtainCoverage * 145);
  const isLeak = scenario.leakActive;
  const busColor = isLeak ? PALETTE.alarm500 : scenario.busColorHex;
  const valveColor = isLeak ? PALETTE.alarm500 : PALETTE.emerald400;

  return (
    <div
      className="fixed inset-0 z-0 overflow-hidden bg-[#070A0F] pointer-events-none select-none"
      aria-hidden={mode === 'loading' ? true : undefined}
    >
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
        role="img"
        aria-label={t.fallback.villaLabel}
      >
        <defs>
          <linearGradient id="mm-sky-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={tint.skyTop} />
            <stop offset="68%" stopColor={tint.skyHorizon} />
            <stop offset="100%" stopColor={PALETTE.bgVoid} />
          </linearGradient>

          <linearGradient id="mm-water-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={tint.skyHorizon} stopOpacity="0.95" />
            <stop offset="50%" stopColor="#09111D" stopOpacity="0.98" />
            <stop offset="100%" stopColor={PALETTE.bgVoid} />
          </linearGradient>

          <linearGradient id="mm-beam-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={scenario.lightHex} stopOpacity={lightOpacity} />
            <stop offset="100%" stopColor={scenario.lightHex} stopOpacity="0" />
          </linearGradient>

          <radialGradient id="mm-fire-grad" cx="50%" cy="80%" r="60%">
            <stop offset="0%" stopColor="#FFF0C2" stopOpacity={scenario.fireplaceIntensity} />
            <stop offset="45%" stopColor="#FF7A2E" stopOpacity={scenario.fireplaceIntensity * 0.85} />
            <stop offset="100%" stopColor="#FF4500" stopOpacity="0" />
          </radialGradient>

          <radialGradient id="mm-leak-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={PALETTE.alarm500} stopOpacity="0.7" />
            <stop offset="100%" stopColor={PALETTE.alarm500} stopOpacity="0" />
          </radialGradient>

          <filter id="mm-soft-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="8" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Twilight sky backdrop */}
        <rect width="1440" height="900" fill="url(#mm-sky-grad)" />

        {/* Subtle twilight architectural grid */}
        <g stroke="#94A3B8" strokeOpacity="0.06" strokeWidth="1">
          <line x1="0" y1="620" x2="1440" y2="620" />
          <line x1="520" y1="120" x2="520" y2="860" />
          <line x1="980" y1="120" x2="980" y2="860" />
          <line x1="1280" y1="120" x2="1280" y2="860" />
        </g>

        {/* Stars for evening/cinema/night */}
        {scenarioId !== 'morning' && (
          <g fill="#E2E8F0" fillOpacity={scenarioId === 'night' ? '0.65' : '0.35'}>
            <circle cx="190" cy="110" r="1.4" />
            <circle cx="340" cy="78" r="1.1" />
            <circle cx="510" cy="135" r="1.5" />
            <circle cx="715" cy="92" r="1.2" />
            <circle cx="940" cy="72" r="1.4" />
            <circle cx="1150" cy="118" r="1.3" />
            <circle cx="1310" cy="84" r="1.5" />
          </g>
        )}

        {/* Horizon atmospheric bloom */}
        <ellipse
          cx="910"
          cy="610"
          rx="520"
          ry="120"
          fill={isLeak ? PALETTE.alarm500 : scenario.lightHex}
          fillOpacity={isLeak ? 0.12 : lightOpacity * 0.14}
        />

        {/* === VILLA ARCHITECTURAL CUTAWAY (shifted right for left desktop HUD clearance) === */}
        <g transform="translate(490, 175)">
          {/* Main concrete outer shell & cutaway section edges */}
          <rect x="0" y="0" width="760" height="445" fill="#111722" stroke="#2D3748" strokeWidth="4" />

          {/* Second floor master suite (top right) */}
          <rect x="370" y="18" width="372" height="186" fill="#141C2A" />
          {/* 2nd floor ceiling cove LED */}
          <rect
            x="382"
            y="22"
            width="348"
            height="4"
            rx="2"
            fill={isLeak ? PALETTE.alarm500 : scenario.lightHex}
            fillOpacity={coveOpacity}
            filter="url(#mm-soft-glow)"
          />
          {/* Bed silhouette + sconces */}
          <rect x="520" y="148" width="150" height="46" rx="4" fill="#1E2838" />
          <rect x="530" y="128" width="130" height="22" rx="3" fill="#2A3446" />
          <circle
            cx="502"
            cy="132"
            r="6"
            fill={scenario.lightHex}
            fillOpacity={coveOpacity}
            filter="url(#mm-soft-glow)"
          />
          <circle
            cx="688"
            cy="132"
            r="6"
            fill={scenario.lightHex}
            fillOpacity={coveOpacity}
            filter="url(#mm-soft-glow)"
          />

          {/* Double-height living room (left wing) */}
          <rect x="18" y="18" width="340" height="408" fill="#121926" />
          {/* Chevron oak parquet hint */}
          <rect x="18" y="408" width="340" height="18" fill={PALETTE.oakDark} />
          <line x1="18" y1="408" x2="358" y2="408" stroke={PALETTE.oakMid} strokeWidth="2" />

          {/* Dark marble feature wall + TV + bio-fireplace */}
          <rect x="125" y="160" width="135" height="248" fill={PALETTE.marbleDark} stroke="#2C3442" strokeWidth="1" />
          {/* TV screen reacting to scenario */}
          <rect
            x="148"
            y="215"
            width="88"
            height="50"
            rx="2"
            fill={
              scenario.tvMode === 'off'
                ? '#070A0F'
                : scenario.tvMode === 'alert'
                  ? '#7F1D1D'
                  : scenario.tvMode === 'cinema'
                    ? '#1D3B64'
                    : '#1F2C3D'
            }
            stroke="#3B4758"
            strokeWidth="1.5"
          />
          {scenario.tvMode === 'alert' && (
            <rect x="156" y="232" width="72" height="14" rx="2" fill={PALETTE.alarm500} />
          )}

          {/* Bio-fireplace glow */}
          <rect x="158" y="346" width="68" height="26" rx="3" fill="#0B0F17" stroke="#364050" />
          {scenario.fireplaceIntensity > 0.02 && (
            <ellipse cx="192" cy="364" rx="34" ry="18" fill="url(#mm-fire-grad)" />
          )}

          {/* Volumetric DALI track light cones */}
          <g>
            <polygon points="82,28 40,395 124,395" fill="url(#mm-beam-grad)" />
            <polygon points="188,28 142,395 234,395" fill="url(#mm-beam-grad)" />
            <polygon points="292,28 248,395 336,395" fill="url(#mm-beam-grad)" />
            <rect x="64" y="22" width="246" height="5" rx="2" fill="#0B1018" />
          </g>

          {/* Motorized curtains reacting live to scenario.curtainOpen */}
          <rect x="18" y="24" width={curtainWidth} height="384" fill="#1A2231" fillOpacity="0.88" />
          <rect
            x={358 - curtainWidth}
            y="24"
            width={curtainWidth}
            height="384"
            fill="#1A2231"
            fillOpacity="0.88"
          />

          {/* Sofa & coffee table silhouette */}
          <rect x="76" y="378" width="110" height="28" rx="5" fill="#232B3A" />
          <rect x="206" y="392" width="64" height="12" rx="2" fill="#181F2C" stroke={PALETTE.warm400} strokeOpacity="0.4" />

          {/* Ground floor right: Kitchen island + MiMiPanel wall + staircase */}
          <rect x="370" y="218" width="372" height="208" fill="#141B28" />
          {/* Floor slab separator */}
          <rect x="364" y="204" width="392" height="14" fill="#242E3F" />
          {/* Kitchen island */}
          <rect x="405" y="368" width="128" height="44" fill={PALETTE.marbleDark} stroke="#364152" />
          <line
            x1="418"
            y1="274"
            x2="520"
            y2="274"
            stroke={scenario.lightHex}
            strokeWidth="3"
            strokeOpacity={lightOpacity}
            filter="url(#mm-soft-glow)"
          />
          {/* Cantilevered staircase with warm under-step LEDs */}
          {Array.from({ length: 7 }).map((_, idx) => (
            <g key={idx}>
              <rect x={558 + idx * 20} y={392 - idx * 24} width="32" height="6" fill="#2C3648" />
              <rect
                x={558 + idx * 20}
                y={398 - idx * 24}
                width="30"
                height="2"
                fill={scenario.lightHex}
                fillOpacity={coveOpacity}
              />
            </g>
          ))}

          {/* MiMiPanel mini wall icon */}
          <rect
            x="668"
            y="296"
            width="44"
            height="30"
            rx="3"
            fill="#0A101A"
            stroke={PALETTE.aluminum}
            strokeWidth="2"
          />
          <rect
            x="673"
            y="301"
            width="34"
            height="20"
            rx="1.5"
            fill={isLeak ? PALETTE.alarm500 : PALETTE.cyan400}
            fillOpacity="0.45"
          />

          {/* Panoramic glazing mullions */}
          <g stroke="#39465A" strokeWidth="2.5" strokeOpacity="0.6">
            <line x1="188" y1="18" x2="188" y2="426" />
            <line x1="364" y1="18" x2="364" y2="426" />
            <line x1="556" y1="18" x2="556" y2="204" />
          </g>

          {/* === TERRACE + WATER BASIN (left/center wing ONLY, X < retaining edge) === */}
          <rect x="-40" y="445" width="490" height="18" fill="#232B39" />
          <rect x="-20" y="463" width="450" height="135" fill="url(#mm-water-grad)" stroke="#233247" strokeWidth="1" />
          {/* Warm window reflections in terrace water */}
          <g fill={isLeak ? PALETTE.alarm500 : scenario.lightHex} fillOpacity={lightOpacity * 0.25}>
            <rect x="44" y="484" width="76" height="4" rx="2" />
            <rect x="148" y="498" width="92" height="4" rx="2" />
            <rect x="268" y="486" width="68" height="4" rx="2" />
            <rect x="82" y="520" width="110" height="3" rx="1.5" />
            <rect x="220" y="538" width="95" height="3" rx="1.5" />
          </g>

          {/* === RIGHT-WING SUNKEN BASEMENT TECHNICAL CUTAWAY + DIN CABINET === */}
          <rect x="450" y="445" width="310" height="225" fill="#0B1018" stroke="#283345" strokeWidth="3" />
          {/* Retaining wall edge separating terrace & basement cutaway */}
          <line x1="450" y1="445" x2="450" y2="670" stroke="#475569" strokeWidth="4" />

          {/* DIN Cabinet Enclosure */}
          <rect x="515" y="468" width="184" height="182" rx="5" fill="#131B28" stroke="#4A586E" strokeWidth="2.5" />
          {/* Top DIN rail & 4 modules (CM9, GW5X2, DALI-2, RS485) */}
          <rect x="528" y="490" width="158" height="6" fill="#475569" />
          <rect x="530" y="480" width="54" height="62" rx="2" fill="#1E293B" stroke={PALETTE.cyan400} strokeWidth="1.2" />
          <text x="557" y="514" textAnchor="middle" fill={PALETTE.textPrimary} fontSize="10" fontFamily="monospace">
            CM9
          </text>
          <rect x="588" y="480" width="30" height="62" rx="2" fill="#1E293B" stroke="#475569" />
          <rect x="622" y="480" width="30" height="62" rx="2" fill="#1E293B" stroke="#475569" />
          <rect x="656" y="480" width="28" height="62" rx="2" fill="#1E293B" stroke="#475569" />

          {/* Bottom DIN rail & 3 modules (RHX8-S2, DMD4-S2, UPS) */}
          <rect x="528" y="582" width="158" height="6" fill="#475569" />
          <rect x="530" y="566" width="60" height="64" rx="2" fill="#1E293B" stroke="#475569" />
          <text x="560" y="601" textAnchor="middle" fill={PALETTE.textSecondary} fontSize="9" fontFamily="monospace">
            RHX8
          </text>
          <rect x="594" y="566" width="44" height="64" rx="2" fill="#1E293B" stroke="#475569" />
          <rect x="642" y="566" width="42" height="64" rx="2" fill="#1E293B" stroke="#475569" />

          {/* DIN Status LEDs */}
          <g filter="url(#mm-soft-glow)">
            <circle cx="540" cy="492" r="3" fill={PALETTE.emerald400} />
            <circle cx="552" cy="492" r="3" fill={busColor} />
            <circle cx="598" cy="492" r="2.5" fill={PALETTE.cyan400} />
            <circle cx="632" cy="492" r="2.5" fill={PALETTE.warm500} />
            <circle cx="666" cy="492" r="2.5" fill={PALETTE.cyan400} />
            <circle cx="542" cy="578" r="3" fill={isLeak ? PALETTE.alarm500 : PALETTE.emerald400} />
            <circle cx="606" cy="578" r="2.5" fill={PALETTE.warm400} />
            <circle cx="654" cy="578" r="2.5" fill={PALETTE.emerald400} />
          </g>

          {/* Star CAN/i3 Bus Lines from DIN Cabinet */}
          <g fill="none" stroke={busColor} strokeWidth="2" strokeDasharray="6 6" strokeOpacity="0.85">
            <path d="M 557 480 L 557 426 L 192 426 L 192 380" />
            <path d="M 557 480 L 557 312 L 668 312" />
            <path d="M 557 480 L 557 180 L 520 180" />
          </g>

          {/* WLS4 Wet-Zone Sensor & Valve Status Node */}
          <g transform="translate(465, 365)">
            {isLeak && <circle cx="0" cy="0" r="28" fill="url(#mm-leak-glow)" />}
            <circle cx="0" cy="0" r="10" fill="#101824" stroke={valveColor} strokeWidth="2.5" />
            <circle cx="0" cy="0" r="3.5" fill={valveColor} />
          </g>

          {/* Technical SVG callout labels */}
          <text
            x="607"
            y="663"
            textAnchor="middle"
            fill={PALETTE.textMuted}
            fontSize="11"
            fontFamily="monospace"
            letterSpacing="1.2"
          >
            {t.fallback.dinLabel}
          </text>
        </g>
      </svg>

      {/* Subtle architectural status badge (bottom-right, never causes layout shift) */}
      <div className="fixed bottom-4 right-4 z-10 flex items-center gap-3 rounded-xl border border-white/10 bg-[#080C13]/85 px-3.5 py-2 text-xs text-[#B8C5D6] backdrop-blur-md">
        <span
          className="inline-block h-2 w-2 rounded-full"
          style={{ backgroundColor: isLeak ? PALETTE.alarm500 : PALETTE.emerald400 }}
        />
        <span className="font-mono tracking-wider uppercase text-[11px] text-[#F4F7FB]">
          {mode === 'loading' ? t.fallback.loadingTitle : t.fallback.noWebglBadge}
        </span>
        {mode === 'loading' ? (
          <span className="hidden sm:inline text-[#8FA3BC]">{t.fallback.loadingSubtitle}</span>
        ) : (
          <span className="hidden sm:inline font-mono text-[11px]" style={{ color: valveColor }}>
            {t.fallback.wls4Label}: {isLeak ? t.act5.valveClosed : t.act5.valveOpen}
          </span>
        )}
      </div>
    </div>
  );
}

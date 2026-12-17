import type {
  ConfiguratorState,
  DinBom,
  EstimateResult,
  Lang,
  PropertyType,
  SubsystemKey,
} from '../types/domain';

const BASE_CORE_RUB = 60_000;
const MIN_ESTIMATE_RUB = 150_000;

const PROPERTY_MULTIPLIER: Record<PropertyType, number> = {
  apartment: 1.0,
  penthouse: 1.2,
  house: 1.25,
};

const SUBSYSTEM_PRICING: Record<
  SubsystemKey,
  { readonly fixed: number; readonly perSqm: number }
> = {
  lighting: { fixed: 25_000, perSqm: 3_000 },
  climate: { fixed: 35_000, perSqm: 4_000 },
  curtains: { fixed: 25_000, perSqm: 2_000 },
  security: { fixed: 30_000, perSqm: 1_500 },
  multiroom: { fixed: 55_000, perSqm: 2_600 },
  panel: { fixed: 60_000, perSqm: 1_200 },
};

const SUBSYSTEM_KEYS: readonly SubsystemKey[] = [
  'lighting',
  'climate',
  'curtains',
  'security',
  'multiroom',
  'panel',
] as const;

function sanitizeArea(areaSqm: number): number {
  if (!Number.isFinite(areaSqm)) return 40;
  return Math.min(500, Math.max(40, Math.round(areaSqm)));
}

function roundToTenThousand(value: number): number {
  return Math.round(value / 10_000) * 10_000;
}

export function calculateEstimate(input: ConfiguratorState): EstimateResult {
  const area = sanitizeArea(input.areaSqm);
  const { propertyType, subsystems } = input;

  let subtotal = BASE_CORE_RUB;
  for (const key of SUBSYSTEM_KEYS) {
    if (subsystems[key]) {
      const pricing = SUBSYSTEM_PRICING[key];
      subtotal += pricing.fixed + pricing.perSqm * area;
    }
  }

  const multiplier = PROPERTY_MULTIPLIER[propertyType] ?? 1.0;
  const raw = subtotal * multiplier;

  const estimatedRub = Math.max(MIN_ESTIMATE_RUB, roundToTenThousand(raw));
  const rangeMinRub = Math.max(
    MIN_ESTIMATE_RUB,
    roundToTenThousand(estimatedRub * 0.9),
  );
  const rangeMaxRub = roundToTenThousand(estimatedRub * 1.1);

  const cm9Count = area > 300 ? 2 : 1;
  const gw5x2Count = Math.ceil(area / 180);
  const relayChannels =
    (subsystems.lighting ? Math.ceil(area / 20) : 0) +
    (subsystems.curtains ? Math.ceil(area / 35) * 2 : 0) +
    (subsystems.security ? 2 : 0);
  const rhx8Count = relayChannels > 0 ? Math.ceil(relayChannels / 8) : 0;
  const dmd4Count = subsystems.lighting ? Math.ceil(area / 45) : 0;
  const daliCount = subsystems.lighting ? (area > 240 ? 2 : 1) : 0;
  const rs485Count = subsystems.climate ? (area > 250 ? 2 : 1) : 0;
  const wls4Count = subsystems.security
    ? Math.max(2, Math.ceil(area / 45) + (propertyType === 'house' ? 2 : 0))
    : 0;
  const miMiPanelCount = subsystems.panel
    ? Math.max(1, Math.ceil(area / 90))
    : 0;
  const psuUpsCount = area > 250 || propertyType === 'house' ? 2 : 1;

  const activeDin =
    cm9Count * 4 +
    gw5x2Count * 2 +
    rhx8Count * 4 +
    dmd4Count * 3 +
    daliCount * 2 +
    rs485Count * 2 +
    psuUpsCount * 3;

  const recommendedCabinetDin = Math.max(
    24,
    Math.ceil((activeDin * 1.25) / 12) * 12,
  );

  const bom: DinBom = {
    cm9Count,
    gw5x2Count,
    rhx8Count,
    dmd4Count,
    daliCount,
    rs485Count,
    wls4Count,
    miMiPanelCount,
    psuUpsCount,
    activeDin,
    recommendedCabinetDin,
  };

  return {
    areaSqm: area,
    estimatedRub,
    rangeMinRub,
    rangeMaxRub,
    bom,
  };
}

export function formatRub(amount: number, lang: Lang): string {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  const locale = lang === 'ru' ? 'ru-RU' : 'en-US';
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  }).format(safeAmount);
  return `${formatted} ₽`;
}

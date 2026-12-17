import { ACT_STOP_PROGRESS, ACTS_META } from '../data/acts';
import type { ActId } from '../types/domain';

const DEFAULT_SECTION_IDS: readonly string[] = ACTS_META.map((a) => a.sectionId);

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function measureScrollStops(
  sectionIds: readonly string[] = DEFAULT_SECTION_IDS,
  headerOffset = 72,
): number[] {
  if (typeof document === 'undefined') {
    return sectionIds.map(() => 0);
  }

  const safeOffset = Number.isFinite(headerOffset) ? headerOffset : 72;
  const stops: number[] = [];

  for (let i = 0; i < sectionIds.length; i += 1) {
    const el = document.getElementById(sectionIds[i]);
    const rawTop = el ? Math.max(0, el.offsetTop - safeOffset) : 0;
    const prev = i > 0 ? stops[i - 1] : 0;
    stops.push(i === 0 ? rawTop : Math.max(prev, rawTop));
  }

  return stops;
}

export function mapScrollYToProgress(
  scrollY: number,
  stops: readonly number[],
  maxScroll: number,
): number {
  if (!Number.isFinite(scrollY) || scrollY <= 0) {
    return 0;
  }

  const safeMax = Number.isFinite(maxScroll) && maxScroll > 0 ? maxScroll : 0;

  // Sanitize stops into monotonically non-decreasing finite values
  const hasFullStops = stops.length === ACT_STOP_PROGRESS.length;
  if (!hasFullStops) {
    return safeMax > 0 ? clamp01(scrollY / safeMax) : 0;
  }

  const cleanStops: number[] = [];
  for (let i = 0; i < stops.length; i += 1) {
    const raw = Number.isFinite(stops[i]) ? Math.max(0, stops[i]) : 0;
    cleanStops.push(i === 0 ? raw : Math.max(cleanStops[i - 1], raw));
  }

  const firstStop = cleanStops[0];
  const lastStop = cleanStops[cleanStops.length - 1];

  // Degenerate zero-height layout fallback
  if (lastStop <= firstStop) {
    return safeMax > 0 ? clamp01(scrollY / safeMax) : 0;
  }

  const effectiveMax = Math.max(safeMax, lastStop);
  if (scrollY > effectiveMax) {
    return 1;
  }

  const y = Math.min(scrollY, effectiveMax);

  if (y <= firstStop) {
    return ACT_STOP_PROGRESS[0];
  }

  for (let i = 0; i < cleanStops.length - 1; i += 1) {
    const s0 = cleanStops[i];
    const s1 = cleanStops[i + 1];
    if (y <= s1) {
      if (s1 <= s0) {
        return ACT_STOP_PROGRESS[i + 1];
      }
      const t = (y - s0) / (s1 - s0);
      return (
        ACT_STOP_PROGRESS[i] +
        (ACT_STOP_PROGRESS[i + 1] - ACT_STOP_PROGRESS[i]) * t
      );
    }
  }

  // Tail segment: [lastStop, effectiveMax] -> [ACT_STOP_PROGRESS[5], 1.0]
  if (effectiveMax <= lastStop) {
    return 1;
  }
  const tailT = clamp01((y - lastStop) / (effectiveMax - lastStop));
  const lastProgress = ACT_STOP_PROGRESS[ACT_STOP_PROGRESS.length - 1];
  return lastProgress + (1 - lastProgress) * tailT;
}

export function resolveActiveAct(progress: number): ActId {
  const p = clamp01(progress);
  for (let i = ACTS_META.length - 1; i >= 0; i -= 1) {
    const act = ACTS_META[i];
    if (p >= act.range[0]) {
      return act.id;
    }
  }
  return 1;
}

import { describe, expect, it } from 'vitest';
import { ACT_STOP_PROGRESS } from '../data/acts';
import { mapScrollYToProgress, resolveActiveAct } from './scrollSync';

describe('scrollSync', () => {
  const sampleStops = [0, 900, 1800, 2925, 3825, 4725] as const;
  const maxScroll = 5400;

  it('maps each stop exactly to ACT_STOP_PROGRESS[i]', () => {
    sampleStops.forEach((stopY, index) => {
      expect(mapScrollYToProgress(stopY, sampleStops, maxScroll)).toBeCloseTo(
        ACT_STOP_PROGRESS[index],
        6,
      );
    });
  });

  it('is monotonically non-decreasing across the full document height', () => {
    let prev = -1;
    for (let y = 0; y <= maxScroll; y += 50) {
      const p = mapScrollYToProgress(y, sampleStops, maxScroll);
      expect(Number.isFinite(p)).toBe(true);
      expect(p).toBeGreaterThanOrEqual(prev);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
      prev = p;
    }
    expect(mapScrollYToProgress(maxScroll, sampleStops, maxScroll)).toBeCloseTo(1, 6);
  });

  it('clamps negative overscroll and past-bottom overscroll cleanly', () => {
    expect(mapScrollYToProgress(-200, sampleStops, maxScroll)).toBe(0);
    expect(mapScrollYToProgress(maxScroll + 500, sampleStops, maxScroll)).toBe(1);
    expect(mapScrollYToProgress(Number.NaN, sampleStops, maxScroll)).toBe(0);
  });

  it('handles empty, zero-height, and degenerate stops without NaN', () => {
    expect(mapScrollYToProgress(200, [], 1000)).toBeCloseTo(0.2, 6);
    expect(mapScrollYToProgress(200, [0, 0, 0, 0, 0, 0], 1000)).toBeCloseTo(0.2, 6);
    expect(mapScrollYToProgress(200, [], 0)).toBe(0);
    expect(mapScrollYToProgress(200, [0, 0, 0, 0, 0, 0], 0)).toBe(0);
    expect(Number.isNaN(mapScrollYToProgress(100, [Number.NaN], Number.NaN))).toBe(false);
  });

  it('resolves active act across [0, 1] boundaries', () => {
    expect(resolveActiveAct(0.0)).toBe(1);
    expect(resolveActiveAct(0.27)).toBe(2);
    expect(resolveActiveAct(0.46)).toBe(3);
    expect(resolveActiveAct(0.64)).toBe(4);
    expect(resolveActiveAct(0.79)).toBe(5);
    expect(resolveActiveAct(0.94)).toBe(6);
    expect(resolveActiveAct(1.0)).toBe(6);
  });
});

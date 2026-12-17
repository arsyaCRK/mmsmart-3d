import { describe, expect, it } from 'vitest';
import type { ConfiguratorState } from '../types/domain';
import { calculateEstimate, formatRub } from './calculator';

describe('calculateEstimate', () => {
  it('TC-1: base apartment 40m2 with security only hits 150 000 RUB floor and 24 DIN', () => {
    const input: ConfiguratorState = {
      propertyType: 'apartment',
      areaSqm: 40,
      subsystems: {
        lighting: false,
        climate: false,
        curtains: false,
        security: true,
        multiroom: false,
        panel: false,
      },
    };

    const result = calculateEstimate(input);

    expect(result.areaSqm).toBe(40);
    expect(result.estimatedRub).toBe(150_000);
    expect(result.rangeMinRub).toBe(150_000);
    expect(result.rangeMaxRub).toBe(170_000);
    expect(result.bom).toEqual({
      cm9Count: 1,
      gw5x2Count: 1,
      rhx8Count: 1,
      dmd4Count: 0,
      daliCount: 0,
      rs485Count: 0,
      wls4Count: 2,
      miMiPanelCount: 0,
      psuUpsCount: 1,
      activeDin: 13,
      recommendedCabinetDin: 24,
    });
  });

  it('TC-2: premium penthouse 220m2 with all 6 subsystems matches 4 120 000 RUB and 60 DIN', () => {
    const input: ConfiguratorState = {
      propertyType: 'penthouse',
      areaSqm: 220,
      subsystems: {
        lighting: true,
        climate: true,
        curtains: true,
        security: true,
        multiroom: true,
        panel: true,
      },
    };

    const result = calculateEstimate(input);

    expect(result.areaSqm).toBe(220);
    expect(result.estimatedRub).toBe(4_120_000);
    expect(result.rangeMinRub).toBe(3_710_000);
    expect(result.rangeMaxRub).toBe(4_530_000);
    expect(result.bom).toEqual({
      cm9Count: 1,
      gw5x2Count: 2,
      rhx8Count: 4,
      dmd4Count: 5,
      daliCount: 1,
      rs485Count: 1,
      wls4Count: 5,
      miMiPanelCount: 3,
      psuUpsCount: 1,
      activeDin: 46,
      recommendedCabinetDin: 60,
    });
  });

  it('TC-3: large house 420m2 without multiroom matches 6 440 000 RUB and 108 DIN', () => {
    const input: ConfiguratorState = {
      propertyType: 'house',
      areaSqm: 420,
      subsystems: {
        lighting: true,
        climate: true,
        curtains: true,
        security: true,
        multiroom: false,
        panel: true,
      },
    };

    const result = calculateEstimate(input);

    expect(result.areaSqm).toBe(420);
    expect(result.estimatedRub).toBe(6_440_000);
    expect(result.rangeMinRub).toBe(5_800_000);
    expect(result.rangeMaxRub).toBe(7_080_000);
    expect(result.bom).toEqual({
      cm9Count: 2,
      gw5x2Count: 3,
      rhx8Count: 6,
      dmd4Count: 10,
      daliCount: 2,
      rs485Count: 2,
      wls4Count: 12,
      miMiPanelCount: 5,
      psuUpsCount: 2,
      activeDin: 82,
      recommendedCabinetDin: 108,
    });
  });

  it('clamps out-of-range and sanitizes non-finite areaSqm safely', () => {
    const baseSubsystems = {
      lighting: true,
      climate: false,
      curtains: false,
      security: false,
      multiroom: false,
      panel: false,
    };

    const low = calculateEstimate({
      propertyType: 'apartment',
      areaSqm: -10,
      subsystems: baseSubsystems,
    });
    const exactLow = calculateEstimate({
      propertyType: 'apartment',
      areaSqm: 40,
      subsystems: baseSubsystems,
    });
    expect(low.areaSqm).toBe(40);
    expect(low.estimatedRub).toBe(exactLow.estimatedRub);

    const high = calculateEstimate({
      propertyType: 'apartment',
      areaSqm: 999,
      subsystems: baseSubsystems,
    });
    const exactHigh = calculateEstimate({
      propertyType: 'apartment',
      areaSqm: 500,
      subsystems: baseSubsystems,
    });
    expect(high.areaSqm).toBe(500);
    expect(high.estimatedRub).toBe(exactHigh.estimatedRub);

    for (const badArea of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const sanitized = calculateEstimate({
        propertyType: 'apartment',
        areaSqm: badArea,
        subsystems: baseSubsystems,
      });
      expect(Number.isFinite(sanitized.areaSqm)).toBe(true);
      expect(sanitized.areaSqm).toBeGreaterThanOrEqual(40);
      expect(sanitized.areaSqm).toBeLessThanOrEqual(500);
      expect(Number.isFinite(sanitized.estimatedRub)).toBe(true);
      expect(sanitized.estimatedRub).toBeGreaterThanOrEqual(150_000);
    }
  });

  it('handles all-false subsystems deterministically with 150 000 RUB floor and 9 active DIN', () => {
    const result = calculateEstimate({
      propertyType: 'apartment',
      areaSqm: 80,
      subsystems: {
        lighting: false,
        climate: false,
        curtains: false,
        security: false,
        multiroom: false,
        panel: false,
      },
    });

    expect(result.estimatedRub).toBe(150_000);
    expect(result.rangeMinRub).toBe(150_000);
    expect(result.bom).toEqual({
      cm9Count: 1,
      gw5x2Count: 1,
      rhx8Count: 0,
      dmd4Count: 0,
      daliCount: 0,
      rs485Count: 0,
      wls4Count: 0,
      miMiPanelCount: 0,
      psuUpsCount: 1,
      activeDin: 9,
      recommendedCabinetDin: 24,
    });
  });

  it('grows monotonically with area and when enabling additional subsystems', () => {
    const small = calculateEstimate({
      propertyType: 'apartment',
      areaSqm: 80,
      subsystems: {
        lighting: true,
        climate: false,
        curtains: false,
        security: true,
        multiroom: false,
        panel: false,
      },
    });
    const medium = calculateEstimate({
      propertyType: 'apartment',
      areaSqm: 160,
      subsystems: {
        lighting: true,
        climate: false,
        curtains: false,
        security: true,
        multiroom: false,
        panel: false,
      },
    });
    const expanded = calculateEstimate({
      propertyType: 'apartment',
      areaSqm: 160,
      subsystems: {
        lighting: true,
        climate: true,
        curtains: true,
        security: true,
        multiroom: false,
        panel: true,
      },
    });

    expect(medium.estimatedRub).toBeGreaterThan(small.estimatedRub);
    expect(expanded.estimatedRub).toBeGreaterThan(medium.estimatedRub);
  });

  it('formats RUB currency cleanly for RU and EN', () => {
    const ruFormatted = formatRub(4_120_000, 'ru');
    const enFormatted = formatRub(4_120_000, 'en');
    expect(ruFormatted).toContain('₽');
    expect(ruFormatted.replace(/\s/g, '')).toContain('4120000');
    expect(enFormatted).toContain('₽');
    expect(enFormatted.replace(/[,\s]/g, '')).toContain('4120000');
  });
});

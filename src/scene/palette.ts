import type { ScenarioId } from '../types/domain';

export const PALETTE = {
  bgVoid: '#070A0F',
  bgSurface: '#101620',
  textPrimary: '#F4F7FB',
  textSecondary: '#B8C5D6',
  textMuted: '#8FA3BC',
  warm500: '#FFB86B',
  warm400: '#F5C77A',
  cyan400: '#38BDF8',
  emerald400: '#34D399',
  alarm500: '#EF4444',
  alarmText: '#F87171',
  oakDark: '#4A3728',
  oakMid: '#624A36',
  marbleDark: '#1B2028',
  marbleVein: '#8F8271',
  microcement: '#262B34',
  aluminum: '#8B94A3',
  pcbGreen: '#0B3B2E',
  pcbCopper: '#D4A359',
} as const;

export interface ScenarioTint {
  skyTop: string;
  skyHorizon: string;
  ambient: string;
  light: string;
  accent: string;
}

export const SCENARIO_TINTS: Record<ScenarioId, ScenarioTint> = {
  morning: {
    skyTop: '#18263B',
    skyHorizon: '#2A3F5F',
    ambient: '#1E2E46',
    light: '#FFE7CC',
    accent: '#FFE7CC',
  },
  evening: {
    skyTop: '#080D16',
    skyHorizon: '#172235',
    ambient: '#0E1522',
    light: '#FFB86B',
    accent: '#F5C77A',
  },
  cinema: {
    skyTop: '#05070C',
    skyHorizon: '#0E1320',
    ambient: '#090D16',
    light: '#FF9E57',
    accent: '#FF9E57',
  },
  night: {
    skyTop: '#04060A',
    skyHorizon: '#0B101A',
    ambient: '#060A12',
    light: '#D98245',
    accent: '#34D399',
  },
  leak: {
    skyTop: '#12090D',
    skyHorizon: '#27121A',
    ambient: '#1A0C12',
    light: '#EF4444',
    accent: '#EF4444',
  },
};

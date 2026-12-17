import type { ActMeta } from '../types/domain';

export const ACT_STOP_PROGRESS = [0.0, 0.27, 0.46, 0.64, 0.79, 0.94] as const;

export const ACT_PRESENCE_RANGES = {
  livingRoom: [0.0, 0.46] as const,
  dinCabinet: [0.26, 0.66] as const,
  mimiPanel: [0.46, 0.82] as const,
  xrayLeak: [0.62, 0.96] as const,
  wls4Podium: [0.70, 0.86] as const,
  act6ProxyMin: 0.84,
} as const;

export const ACTS_META: readonly ActMeta[] = [
  {
    id: 1,
    sectionId: 'act-1',
    numberLabel: '01',
    stopProgress: ACT_STOP_PROGRESS[0],
    range: [0.0, 0.18],
    hudSide: 'left',
    minHeightClass: 'min-h-[100svh]',
    pivot: [0.0, 2.0, 0.2],
  },
  {
    id: 2,
    sectionId: 'act-2',
    numberLabel: '02',
    stopProgress: ACT_STOP_PROGRESS[1],
    range: [0.18, 0.36],
    hudSide: 'right',
    minHeightClass: 'min-h-[100svh]',
    pivot: [-2.3, 1.85, -0.6],
  },
  {
    id: 3,
    sectionId: 'act-3',
    numberLabel: '03',
    stopProgress: ACT_STOP_PROGRESS[2],
    range: [0.36, 0.56],
    hudSide: 'left',
    minHeightClass: 'min-h-[125svh]',
    pivot: [4.4, -1.55, 2.35],
  },
  {
    id: 4,
    sectionId: 'act-4',
    numberLabel: '04',
    stopProgress: ACT_STOP_PROGRESS[3],
    range: [0.56, 0.72],
    hudSide: 'right',
    minHeightClass: 'min-h-[100svh]',
    pivot: [4.05, 1.85, 0.0],
  },
  {
    id: 5,
    sectionId: 'act-5',
    numberLabel: '05',
    stopProgress: ACT_STOP_PROGRESS[4],
    range: [0.72, 0.86],
    hudSide: 'left',
    minHeightClass: 'min-h-[100svh]',
    pivot: [0.8, 1.0, 1.0],
  },
  {
    id: 6,
    sectionId: 'act-6',
    numberLabel: '06',
    stopProgress: ACT_STOP_PROGRESS[5],
    range: [0.86, 1.0],
    hudSide: 'left',
    minHeightClass: 'min-h-[125svh]',
    pivot: [0.0, 1.9, 0.0],
  },
] as const;

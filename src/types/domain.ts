export type Lang = 'ru' | 'en';
export type ScenarioId = 'morning' | 'evening' | 'cinema' | 'night' | 'leak';
export type TvMode = 'ambient' | 'art' | 'cinema' | 'off' | 'alert';
export type ActId = 1 | 2 | 3 | 4 | 5 | 6;
export type HudSide = 'left' | 'right';
export type PropertyType = 'apartment' | 'penthouse' | 'house';
export type SubsystemKey =
  | 'lighting'
  | 'climate'
  | 'curtains'
  | 'security'
  | 'multiroom'
  | 'panel';
export type SubsystemsSelection = Record<SubsystemKey, boolean>;
export type Cm9ExplodeMode = 'auto' | 'open' | 'closed';
export type LivingRoomLayerId = 'lighting' | 'curtains' | 'climate' | 'multiroom';
export type HardwareId = 'cm9' | 'gw5x2' | 'rhx8' | 'dmd4' | 'dali2' | 'rs485' | 'psu24';
export type Vec3Tuple = readonly [number, number, number];

export interface ScenarioParams {
  id: ScenarioId;
  cctKelvin: number;
  lightHex: string;
  trackIntensity: number;
  coveIntensity: number;
  skyTopHex: string;
  skyHorizonHex: string;
  ambientHex: string;
  curtainOpen: number;
  fireplaceIntensity: number;
  tvMode: TvMode;
  tvBrightness: number;
  hvacTempC: number;
  humidityPct: number;
  co2Ppm: number;
  floorHeat: number;
  hvacFlow: number;
  audioPulse: number;
  busSpeed: number;
  busColorHex: string;
  leakActive: boolean;
  valveClosed: number;
  defaultDimmer: number;
  clockText: string;
  accentHex: string;
}

export interface ActMeta {
  id: ActId;
  sectionId: `act-${ActId}`;
  numberLabel: `0${ActId}`;
  stopProgress: number;
  range: readonly [number, number];
  hudSide: HudSide;
  minHeightClass: string;
  pivot: Vec3Tuple;
}

export interface ConfiguratorState {
  propertyType: PropertyType;
  areaSqm: number;
  subsystems: SubsystemsSelection;
}

export interface DinBom {
  cm9Count: number;
  gw5x2Count: number;
  rhx8Count: number;
  dmd4Count: number;
  daliCount: number;
  rs485Count: number;
  wls4Count: number;
  miMiPanelCount: number;
  psuUpsCount: number;
  activeDin: number;
  recommendedCabinetDin: number;
}

export interface EstimateResult {
  areaSqm: number;
  estimatedRub: number;
  rangeMinRub: number;
  rangeMaxRub: number;
  bom: DinBom;
}

export interface WorldStoreState {
  scenario: ScenarioId;
  dimmerLevel: number;
  inspectMode: boolean;
  cm9ExplodeMode: Cm9ExplodeMode;
  cm9AutoOpen: boolean;
  activeAct: ActId;
  highlightedLayer: LivingRoomLayerId | null;
  selectedHardware: HardwareId;
  configurator: ConfiguratorState;
}

export interface ProjectCase {
  id: string;
  title: Record<Lang, string>;
  areaLabel: Record<Lang, string>;
  category: Record<Lang, string>;
  summary: Record<Lang, string>;
  tags: Record<Lang, readonly string[]>;
}

export interface HardwareSpec {
  id: HardwareId;
  model: string;
  dinUnits: number;
  rail: 'top' | 'bottom';
  title: Record<Lang, string>;
  summary: Record<Lang, string>;
  channels: string;
  ledHint: Record<Lang, string>;
}

export interface LeadFormInput {
  name: string;
  contact: string;
  comment: string;
}

export interface LeadFormErrors {
  name?: 'required' | 'tooShort';
  contact?: 'required' | 'invalid';
}

export interface LeadSubmission {
  requestId: string;
  submittedAtIso: string;
  input: LeadFormInput;
  configurator: ConfiguratorState;
  estimate: EstimateResult;
}

export interface CameraPose {
  position: Vec3Tuple;
  lookAt: Vec3Tuple;
  fov: number;
  framingOffsetX: number;
  isMobile: boolean;
  mobilePullback: number;
}

export interface TranslationSchema {
  meta: { title: string; description: string };
  a11y: {
    skipToContent: string;
    mainNavLabel: string;
    chapterNavLabel: string;
    scenarioGroupLabel: string;
    languageSwitchLabel: string;
  };
  header: {
    sinceBadge: string;
    inspectEnter: string;
    inspectExit: string;
    inspectHint: string;
    ctaCalculate: string;
  };
  scenarios: Record<ScenarioId, { label: string; shortStatus: string }>;
  actsNav: Record<ActId, string>;
  act1: {
    eyebrow: string;
    heading: string;
    subtitle: string;
    metrics: readonly [
      { value: string; label: string },
      { value: string; label: string },
      { value: string; label: string },
    ];
    ctaPrimary: string;
    ctaLeakDemo: string;
    scrollPrompt: string;
  };
  act2: {
    eyebrow: string;
    heading: string;
    description: string;
    layers: Record<LivingRoomLayerId, string>;
    dimmerLabel: string;
    telemetryCct: string;
    telemetryCurtains: string;
    telemetryClimate: string;
  };
  act3: {
    eyebrow: string;
    heading: string;
    description: string;
    explodeOpen: string;
    explodeClose: string;
    dinUnitSuffix: string;
    factLine: string;
  };
  act4: {
    eyebrow: string;
    heading: string;
    interactiveHint: string;
    bullets: readonly string[];
    panelBusStatus: string;
    panelLeakBanner: string;
  };
  act5: {
    eyebrow: string;
    heading: string;
    tabs: { leak: string; cases: string; b2b: string };
    leakDescription: string;
    leakTriggerStart: string;
    leakTriggerReset: string;
    localBadge: string;
    valveClosed: string;
    valveOpen: string;
    b2bTitle: string;
    b2bDescription: string;
    b2bBullets: readonly string[];
    b2bContactLabel: string;
  };
  act6: {
    eyebrow: string;
    heading: string;
    propertyLabel: string;
    propertyTypes: Record<PropertyType, string>;
    areaLabel: string;
    areaUnit: string;
    subsystemsLabel: string;
    subsystems: Record<SubsystemKey, string>;
    minOneHint: string;
    estimateLabel: string;
    estimateFootnote: string;
    rangePrefix: string;
    bomTitle: string;
    cabinetLabel: string;
    dinSuffix: string;
    formTitle: string;
    formNameLabel: string;
    formNamePlaceholder: string;
    formContactLabel: string;
    formContactPlaceholder: string;
    formCommentLabel: string;
    formCommentPlaceholder: string;
    formSubmit: string;
    formErrors: {
      nameRequired: string;
      nameTooShort: string;
      contactRequired: string;
      contactInvalid: string;
    };
    confirmationTitle: string;
    confirmationBadge: string;
    confirmationNote: string;
    copyId: string;
    copiedId: string;
    newEstimate: string;
  };
  fallback: {
    loadingTitle: string;
    loadingSubtitle: string;
    noWebglBadge: string;
    villaLabel: string;
    dinLabel: string;
    wls4Label: string;
  };
  footer: {
    companyLine: string;
    warrantyLine: string;
    showroomHeading: string;
    address: string;
    hours: string;
    suitcaseNote: string;
    contactsHeading: string;
    copyright: string;
  };
}

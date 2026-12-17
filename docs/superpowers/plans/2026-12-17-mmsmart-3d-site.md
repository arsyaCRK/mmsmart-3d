# MiMiSmart 3D Redesign (`mmsmart.ru`) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the interactive 6-act 3D architectural showroom website for MiMiSmart (`mmsmart.ru`, Variant A — «Architectural Twilight») with synchronized 5-scenario home/hardware simulation, native OrbitControls inspection mode, deterministic DIN cabinet configurator, RU/EN i18n, WebGL fallback, and GitHub Pages deployment to `arsyaCRK/mmsmart-3d`.

**Architecture:** Single fullscreen fixed WebGL `<Canvas>` (`WorldRoot`) driven by native vertical scrolling mapped piecewise-linearly from 6 DOM act sections (`#act-1`..`#act-6`) onto a reparameterized `CatmullRomCurve3` camera rig with an Act 3 dwell plateau and aspect-adaptive desktop/mobile framing. A zero-React-rerender synchronous store (`worldStore`) feeds both Glassmorphism HUD controls and R3F `useFrame` loops, while `three` and `@react-three/fiber` are strictly isolated inside a lazy-loaded `WorldCanvas` chunk excluded from `<link rel="modulepreload">`.

**Tech Stack:** React 18.3, TypeScript 5.7, Vite 6, Tailwind CSS 4 (`@tailwindcss/vite`), Three.js 0.170, `@react-three/fiber` 8.17 (strictly NO `@react-three/drei`), `framer-motion` 11.15, `lucide-react` 0.46, `@fontsource-variable/manrope`, `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`, Vitest 2, Headless Chrome / Playwright for visual QA.

**Spec:** `docs/superpowers/specs/2026-12-17-mmsmart-3d-design.md`

## Global Constraints

- **No `@react-three/drei`:** Excluded from `package.json`. Use `three/examples/jsm/controls/OrbitControls.js`, `three/examples/jsm/environments/RoomEnvironment.js` + `THREE.PMREMGenerator`, and DOM overlays with `vector.project(camera)`.
- **Strict `three-vendor` Isolation & Bundle Budgets (gzip):**
  - `three-vendor` (`three` + `@react-three/fiber`): **`≤ 260 KB` gz**, loaded exclusively via `React.lazy(() => import('./scene/WorldCanvas'))`, and **filtered out of `<link rel="modulepreload">` in `vite.config.ts`**. Zero `three` imports in `index.js`, `src/types/*`, `src/data/*`, `src/scene/palette.ts`, `src/components/fallback/*`, or any UI component.
  - Initial UI Shell (`index.html` + `index.css` + `index.js` + `react-vendor` + `motion-vendor`, excluding `.woff2` fonts): **`≤ 160 KB` gz**.
  - Lazy 3D World chunk (`WorldCanvas` + acts + shaders + procedural textures): **`≤ 100 KB` gz**.
- **Rendering & GPU Budget:** **`≤ 100 draw calls`** (`gl.info.render.calls`) in every frame; zero `MeshPhysicalMaterial.transmission`; max 1 shadow-casting `DirectionalLight` (`1024×1024` desktop, `512×512` or off on mobile); no `EffectComposer`; `dpr` `[1, 1.5]` desktop / `[1, 1.25]` mobile; every procedural `CanvasTexture`, `BufferGeometry`, `ShaderMaterial`, `PMREMGenerator`, and `RenderTarget` must call `.dispose()` on unmount.
- **No Scroll-Jacking:** Native vertical scroll (`0` `wheel`/`touchmove` interceptions) when `inspectMode === false`. `document.body.style.overflow = 'hidden'` is allowed **only** when the user explicitly opts into «Осмотреть 3D» (`inspectMode === true`), with a visible top «Выйти из осмотра (Esc)» button and `Escape` hotkey.
- **Subpath Deployment:** `VITE_BASE_PATH="/mmsmart-3d/"` (default `'/'`), favicon/assets via `%BASE_URL%favicon.svg`, deployed via `.github/workflows/deploy.yml` to `https://arsyacrk.github.io/mmsmart-3d/`.
- **Self-Hosted Fonts Only:** Zero external Google Fonts CDN calls; import `@fontsource-variable/manrope`, `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono` in `src/main.tsx`.
- **Real MiMiSmart Copy & Contacts (Verbatim):** ООО «СмартБрик», с 2004 года, 8 поколений, >5 000 проектов, >50 партнёров; гарантия **«5 лет гарантии на оборудование + бессрочная поддержка ПО»**; модели `CM9 / CUARM5M`, `GW5X2`, `RHX8-S2`, `DMD4-S2`, `DALI-2`, `RS485`, `WLS4` (Ø20 мм), `MiMiPanel`, `БП 24В / ИБП`; кейсы ЖК «Фестивальный» (190 м²), Riverdale Apartments (84 м²), Москва-Сити «ОКО Towers», КП «Ренессанс Парк», КП «Park Avenue»; адрес **г. Москва, Новоданиловская наб., д. 6, корп. 1, БЦ «Данилов Плаза», 9 эт., оф. 906** (пн–пт 09:00–18:00); телефоны `+7 (903) 968-59-11`, `8 (800) 505-20-53`; почта `call@mmsmart.ru`, `b2b@mmsmart.ru`; копирайт `© 2004–2026 MiMiSmart (ООО «СмартБрик»)`.
- **Accessibility & Motion:** WCAG AA contrast (`≥ 7:1` body on glass with desktop side scrim, `≥ 4.5:1` muted), `RU / EN` persisted in `localStorage('mmsmart-lang')`, `prefers-reduced-motion: reduce` (`frameloop="demand"` + `<MotionConfig reducedMotion="user">`), `overflow-x: clip`, `section[id] { scroll-margin-top: 72px; }`, skip-link, keyboard focus rings (`#F5C77A`).

## Review Focus

1. **Overscroll / degenerate viewport inputs (`scrollY < 0`, `scrollY > maxScroll`, empty/zero section heights, `aspect <= 0` or `NaN`):** `mapScrollYToProgress` and `evaluateCamera` must clamp cleanly and always return finite numbers without producing `NaN` camera matrices (pinned by `src/lib/scrollSync.test.ts` and `src/lib/worldCamera.test.ts` in Task 2).
2. **State leakage across acts & zero-subsystem guard:** manually toggling `cm9ExplodeMode` in Act 3 and scrolling outside `[0.34, 0.58]` must auto-reset to `'auto'`; unchecking the last active subsystem in Act 6 must be blocked (`≥ 1` always remains `true`); Act 6 configurator toggles must never hide Acts 1–5 showcase geometry (pinned by `src/state/worldStore.test.ts` in Task 2).
3. **Hostile / unavailable `localStorage` and non-finite calculator `areaSqm` (`NaN`, `Infinity`, `-10`, `999`):** `LanguageContext` must silently fall back to `'ru'` when `localStorage` throws or holds an unknown locale, and `calculateEstimate` must sanitize/clamp `areaSqm` to `[40, 500]` and preserve the `150 000 ₽` floor (pinned by `src/i18n/translations.test.ts` and `src/lib/calculator.test.ts` in Task 2).
4. **Malformed lead form inputs & `inspectMode` scroll-lock cleanup:** `validateLeadForm` must reject whitespace-only names and invalid contacts (`"123"`, `"@a"`) while accepting valid RU phones and `@telegram_handle`; exiting `inspectMode` via button, `Escape`, or unmount must restore `document.body.style.overflow` (pinned by `src/lib/leadForm.test.ts` in Task 2 and verified in Task 6 + Task 7 QA).
5. **WebGL unavailable / `webglcontextlost` & accidental `three-vendor` eager preload:** `isWebGLSupported()` must cache and immediately call `WEBGL_lose_context`, `SafeCanvas` must render `<ArchitecturalFallbackSvg />` on WebGL failure without crashing, and `dist/index.html` must never include `three-vendor` in `<link rel="modulepreload">` (pinned by `src/lib/webgl.test.ts` in Task 3 and verified in Task 7 build + Headless Chrome `--disable-webgl` QA).

---

## Parallel Swarm File Ownership Matrix (Zero File Overlap)

| Wave | Task / Owner | Owned Files (Exclusive) |
|---|---|---|
| Wave 1 | **Task 1** (`scaffold-dev`) | `.gitignore`, `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `public/favicon.svg`, `src/index.css`, `src/main.tsx`, `src/App.tsx` *(stub)*, `src/types/domain.ts`, `src/scene/palette.ts`, `src/data/acts.ts`, `.github/workflows/deploy.yml` |
| Wave 2 | **Task 2** (`core-data-dev`) | `src/state/worldStore.ts`, `src/state/worldStore.test.ts`, `src/data/scenarios.ts`, `src/data/projects.ts`, `src/data/hardware.ts`, `src/lib/calculator.ts`, `src/lib/calculator.test.ts`, `src/lib/leadForm.ts`, `src/lib/leadForm.test.ts`, `src/lib/scrollSync.ts`, `src/lib/scrollSync.test.ts`, `src/lib/worldCamera.ts`, `src/lib/worldCamera.test.ts`, `src/i18n/translations.ts`, `src/i18n/translations.test.ts`, `src/i18n/LanguageContext.tsx` |
| Wave 2 | **Task 3** (`webgl-infra-dev`) | `src/lib/webgl.ts`, `src/lib/webgl.test.ts`, `src/hooks/useMediaQuery.ts`, `src/scene/shaders.ts`, `src/scene/textures.ts`, `src/scene/SafeCanvas.tsx`, `src/scene/WorldAtmosphere.tsx`, `src/scene/OrbitInspectRig.tsx`, `src/scene/ShaderPrecompiler.tsx`, `src/scene/useActPresence.ts`, `src/components/fallback/ArchitecturalFallbackSvg.tsx` |
| Wave 2 | **Task 4** (`three-villa-dev`) | `src/scene/acts/VillaCutawayAct.tsx`, `src/scene/acts/LivingRoomAct.tsx` |
| Wave 2 | **Task 5** (`three-hardware-dev`) | `src/scene/acts/DinCabinetAct.tsx`, `src/scene/acts/MiMiPanelAct.tsx`, `src/scene/acts/XRayLeakAct.tsx`, `src/scene/WorldCanvas.tsx` |
| Wave 2 | **Task 6** (`ui-hud-dev`) | `src/components/ui/BrandLogo.tsx`, `src/components/ui/ScenarioBar.tsx`, `src/components/ui/Header.tsx`, `src/components/ui/ChapterRail.tsx`, `src/components/ui/InspectOverlay.tsx`, `src/components/acts/ActSections.tsx`, `src/components/acts/ConfiguratorPanel.tsx`, `src/components/ui/Footer.tsx`, `src/App.tsx` *(final integration)* |
| Wave 3 | **Task 7** (Integration & QA) | Full integration checks (`typecheck`, `test`, `build`, bundle/preload verification), Headless Chrome QA (`1440×900`, `1024×768`, `390×844`, edge modes), cross-review, merge to `main`, GitHub Pages deploy (`arsyaCRK/mmsmart-3d`) |

---

### Task 1: Project Scaffold, Contracts, Palette & CI (`scaffold-dev`)

**Files:**
- Create: `.gitignore`
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vite.config.ts`
- Create: `index.html`
- Create: `public/favicon.svg`
- Create: `src/index.css`
- Create: `src/main.tsx`
- Create: `src/App.tsx` *(minimal stub replaced in Task 6)*
- Create: `src/types/domain.ts`
- Create: `src/scene/palette.ts`
- Create: `src/data/acts.ts`
- Create: `.github/workflows/deploy.yml`

**Interfaces:**
- Consumes: none (foundation wave).
- Produces:
  - `src/types/domain.ts` (zero `three` imports): exports `Lang`, `ScenarioId`, `TvMode`, `ScenarioParams`, `ActId`, `HudSide`, `ActMeta`, `PropertyType`, `SubsystemKey`, `SubsystemsSelection`, `ConfiguratorState`, `DinBom`, `EstimateResult`, `Cm9ExplodeMode`, `LivingRoomLayerId`, `HardwareId`, `WorldStoreState`, `ProjectCase`, `HardwareSpec`, `LeadFormInput`, `LeadFormErrors`, `LeadSubmission`, `Vec3Tuple`, `CameraPose`, `TranslationSchema`.
  - `src/scene/palette.ts` (zero `three` imports): exports `PALETTE` (`bgVoid`, `bgSurface`, `textPrimary`, `textSecondary`, `textMuted`, `warm500`, `warm400`, `cyan400`, `emerald400`, `alarm500`, `alarmText`, `oakDark`, `oakMid`, `marbleDark`, `marbleVein`, `microcement`, `aluminum`, `pcbGreen`, `pcbCopper`) and `SCENARIO_TINTS`.
  - `src/data/acts.ts` (zero `three` imports): exports `ACT_STOP_PROGRESS` (`readonly [0.0, 0.27, 0.46, 0.64, 0.79, 0.94]`), `ACT_PRESENCE_RANGES` (for `LivingRoomAct`, `DinCabinetAct`, `MiMiPanelAct`, `XRayLeakAct`, `Wls4Podium`, `Act6Proxy`), `ACTS_META: readonly ActMeta[]`.

- [ ] **Step 1: Initialize Git repository, baseline commit, and feature branch**

Run:
```bash
git init -b main
git add docs/superpowers/
git commit -m "docs: add approved 3D design specification and implementation plan"
git checkout -b feat/mmsmart-3d-site
```
Expected: Clean `feat/mmsmart-3d-site` branch on top of `main`.

- [ ] **Step 2: Create `.gitignore`, `package.json`, `tsconfig.json`, `vite.config.ts`**

- `.gitignore`: ignore `node_modules/`, `dist/`, `.vite/`, `*.local`, `.DS_Store`, `coverage/`, `.qa-screenshots/`.
- `package.json`: `"type": "module"`, scripts `dev`, `build` (`vite build`), `preview`, `typecheck` (`tsc --noEmit`), `test` (`vitest run`).
  - Dependencies (exact families from spec §6.1, **NO `@react-three/drei`**):
    `react@^18.3.1`, `react-dom@^18.3.1`, `three@^0.170.0`, `@react-three/fiber@^8.17.10`, `framer-motion@^11.15.0`, `lucide-react@^0.460.0`, `@fontsource-variable/manrope`, `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`.
  - DevDependencies:
    `typescript@^5.7.2`, `vite@^6.0.0`, `@vitejs/plugin-react@^4.3.4`, `@tailwindcss/vite@^4.0.0`, `tailwindcss@^4.0.0`, `@types/react@^18.3.12`, `@types/react-dom@^18.3.1`, `@types/three@^0.170.0`, `vitest@^2.1.8`, `jsdom@^25.0.1`.
- `tsconfig.json`: `"target": "ES2022"`, `"module": "ESNext"`, `"moduleResolution": "Bundler"`, `"jsx": "react-jsx"`, `"strict": true`, `"noUnusedLocals": true`, `"noUnusedParameters": true`, `"noEmit": true`, `"types": ["vite/client", "vitest/globals"]`.
- `vite.config.ts`: exact chunk isolation and `modulePreload` filter (must prevent `three-vendor` and `WorldCanvas` from being preloaded in `index.html`):

```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? '/',
  plugins: [react(), tailwindcss()],
  build: {
    target: 'es2022',
    modulePreload: {
      resolveDependencies: (_filename, deps) =>
        deps.filter((dep) => !dep.includes('three-vendor') && !dep.includes('WorldCanvas')),
    },
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'scheduler'],
          'motion-vendor': ['framer-motion', 'lucide-react'],
          'three-vendor': ['three', '@react-three/fiber'],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
  },
});
```

- [ ] **Step 3: Create `index.html`, `public/favicon.svg`, `src/index.css`, `src/main.tsx`, stub `src/App.tsx`, and `.github/workflows/deploy.yml`**

- `index.html`: `<html lang="ru">`, `<link rel="icon" type="image/svg+xml" href="%BASE_URL%favicon.svg" />`, meta description for MiMiSmart, title `MiMiSmart — Проводной умный дом инженерного класса`, dark `#070A0F` body background, zero external Google Fonts links.
- `public/favicon.svg`: clean geometric monogram `M` in `#F5C77A` + cyan CAN accent `#38BDF8` on `#070A0F` rounded square.
- `src/index.css`: `@import "tailwindcss";`, `@theme` font families (`--font-display: 'Manrope Variable', system-ui, sans-serif`, `--font-sans: 'Inter Variable', system-ui, sans-serif`, `--font-mono: 'JetBrains Mono Variable', ui-monospace, monospace`), `:root` with all 15 `--mm-*` CSS custom properties verbatim from spec §3.1, `.mm-glass` (`background: var(--mm-glass-bg); backdrop-filter: blur(18px) saturate(140%); border: 1px solid var(--mm-glass-border)`), `.mm-glass-strong`, `.mm-scrim-left` / `.mm-scrim-right` (`linear-gradient` from `rgba(7,10,15,0.58)` to `transparent` over `46%`), `html { scroll-behavior: smooth; background: var(--mm-bg-void); color: var(--mm-text-primary); }`, `body { overflow-x: clip; }`, `section[id] { scroll-margin-top: 72px; }`, `@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }`, visible keyboard focus ring (`:focus-visible { outline: 2px solid var(--mm-warm-400); outline-offset: 2px; }`).
- `src/main.tsx`: import `@fontsource-variable/manrope`, `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`, `./index.css`, render `<StrictMode><App /></StrictMode>`.
- `src/App.tsx`: temporary placeholder returning `<main id="main-content">MiMiSmart 3D</main>` (replaced in Task 6).
- `.github/workflows/deploy.yml`: exact workflow from spec §6.6 (`push` to `main` + `workflow_dispatch`, permissions `contents: read`, `pages: write`, `id-token: write`, Node 22 + npm cache, `npm ci`, `npm run typecheck`, `npm run test`, `VITE_BASE_PATH="/mmsmart-3d/" npm run build`, `actions/upload-pages-artifact@v3`, `actions/deploy-pages@v4`).

- [ ] **Step 4: Author shared domain contracts in `src/types/domain.ts`, `src/scene/palette.ts`, and `src/data/acts.ts`**

- `src/types/domain.ts` (zero `three` imports): define and export every interface consumed across Tasks 2–6:

```ts
export type Lang = 'ru' | 'en';
export type ScenarioId = 'morning' | 'evening' | 'cinema' | 'night' | 'leak';
export type TvMode = 'ambient' | 'art' | 'cinema' | 'off' | 'alert';
export type ActId = 1 | 2 | 3 | 4 | 5 | 6;
export type HudSide = 'left' | 'right';
export type PropertyType = 'apartment' | 'penthouse' | 'house';
export type SubsystemKey = 'lighting' | 'climate' | 'curtains' | 'security' | 'multiroom' | 'panel';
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
    metrics: readonly [{ value: string; label: string }, { value: string; label: string }, { value: string; label: string }];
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
```

- `src/scene/palette.ts`: export `PALETTE` with exact hex constants from spec §3.1 and §5.3 (`#070A0F`, `#101620`, `#F4F7FB`, `#B8C5D6`, `#8FA3BC`, `#FFB86B`, `#F5C77A`, `#38BDF8`, `#34D399`, `#EF4444`, `#F87171`, `#4A3728`, `#624A36`, `#1B2028`, `#8F8271`, `#262B34`, `#8B94A3`, `#0B3B2E`, `#D4A359`). Zero `three` imports.
- `src/data/acts.ts`: export `ACT_STOP_PROGRESS = [0.0, 0.27, 0.46, 0.64, 0.79, 0.94] as const`, `ACT_PRESENCE_RANGES = { livingRoom: [0.0, 0.46], dinCabinet: [0.26, 0.66], mimiPanel: [0.46, 0.82], xrayLeak: [0.62, 0.96], wls4Podium: [0.70, 0.86], act6ProxyMin: 0.84 } as const`, and `ACTS_META` for all 6 acts with exact `stopProgress`, `range`, `hudSide` (`left`, `right`, `left`, `right`, `left`, `left`), `minHeightClass` (`min-h-[100svh]`, Act 3 & Act 6 `min-h-[125svh]`), and exact `pivot` coordinates from spec §5.2 (`[0.0, 2.0, 0.2]`, `[-2.3, 1.85, -0.6]`, `[4.4, -1.55, 2.35]`, `[4.05, 1.85, 0.0]`, `[0.8, 1.0, 1.0]`, `[0.0, 1.9, 0.0]`).

- [ ] **Step 5: Install dependencies, verify typecheck & empty build, commit**

Run:
```bash
npm install
npm run typecheck
npm run build
```
Expected: Exit code 0 for all three commands; verify `package.json` contains no `@react-three/drei`.

```bash
git add .gitignore package.json package-lock.json tsconfig.json vite.config.ts index.html public/favicon.svg src/index.css src/main.tsx src/App.tsx src/types/domain.ts src/scene/palette.ts src/data/acts.ts .github/workflows/deploy.yml
git commit -m "chore: scaffold project, Vite chunk isolation, domain contracts, and CI"
```

---

### Task 2: Core State, Domain Data, Calculator, Camera Spline, Scroll-Sync & i18n (`core-data-dev`)

**Files:**
- Create: `src/data/scenarios.ts`
- Create: `src/data/projects.ts`
- Create: `src/data/hardware.ts`
- Create: `src/state/worldStore.ts`
- Test: `src/state/worldStore.test.ts`
- Create: `src/lib/calculator.ts`
- Test: `src/lib/calculator.test.ts`
- Create: `src/lib/leadForm.ts`
- Test: `src/lib/leadForm.test.ts`
- Create: `src/lib/scrollSync.ts`
- Test: `src/lib/scrollSync.test.ts`
- Create: `src/lib/worldCamera.ts`
- Test: `src/lib/worldCamera.test.ts`
- Create: `src/i18n/translations.ts`
- Test: `src/i18n/translations.test.ts`
- Create: `src/i18n/LanguageContext.tsx`

**Interfaces:**
- Consumes: `src/types/domain.ts`, `src/data/acts.ts` (`ACT_STOP_PROGRESS`, `ACTS_META`), `src/scene/palette.ts`.
- Produces:
  - `src/data/scenarios.ts` (zero `three` imports): `SCENARIO_ORDER: readonly ScenarioId[]`, `SCENARIOS: Record<ScenarioId, ScenarioParams>`, `getEffectiveTrackIntensity(scenario: ScenarioParams, dimmerLevel: number): number`.
  - `src/data/projects.ts` (zero `three` imports): `PROJECTS: readonly ProjectCase[]` (5 real cases from spec §5.3 Act 5).
  - `src/data/hardware.ts` (zero `three` imports): `HARDWARE_MODULES: readonly HardwareSpec[]` (7 DIN modules from spec §5.3 Act 3).
  - `src/state/worldStore.ts` (zero `three` imports): `worldStore` (`getState`, `subscribe`, `setScenario`, `setDimmerLevel`, `setInspectMode`, `toggleInspectMode`, `setCm9ExplodeMode`, `toggleCm9Explode`, `syncCm9AutoReset`, `setActiveAct`, `setHighlightedLayer`, `setSelectedHardware`, `setPropertyType`, `setAreaSqm`, `toggleSubsystem`, `reset`), `useWorldState<T>(selector)`, `computeCm9ExplodeFactor(scrollProgress: number, mode: Cm9ExplodeMode): number`.
  - `src/lib/calculator.ts` (zero `three` imports): `calculateEstimate(input: ConfiguratorState): EstimateResult`, `formatRub(amount: number, lang: Lang): string`.
  - `src/lib/leadForm.ts` (zero `three` imports): `validateLeadForm(input: LeadFormInput): LeadFormErrors`, `hasLeadErrors(errors: LeadFormErrors): boolean`, `generateRequestId(rng?: () => number): string`.
  - `src/lib/scrollSync.ts` (zero `three` imports): `measureScrollStops(sectionIds?: readonly string[], headerOffset?: number): number[]`, `mapScrollYToProgress(scrollY: number, stops: readonly number[], maxScroll: number): number`, `resolveActiveAct(progress: number): ActId`.
  - `src/lib/worldCamera.ts` (uses `three` `CatmullRomCurve3`/`Vector3` — **imported ONLY by lazy 3D modules and tests**): `evaluateCamera(progress: number, aspect: number): CameraPose`, `getActCameraPivot(actId: ActId): Vec3Tuple`.
  - `src/i18n/translations.ts` (zero `three` imports): `TRANSLATIONS: Record<Lang, TranslationSchema>`.
  - `src/i18n/LanguageContext.tsx` (zero `three` imports): `LANG_STORAGE_KEY = 'mmsmart-lang'`, `readInitialLang(storage?: Pick<Storage, 'getItem'> | null): Lang`, `LanguageProvider`, `useLanguage(): { lang: Lang; setLang: (lang: Lang) => void; t: TranslationSchema }`.

- [ ] **Step 1: Write failing tests for calculator, lead form, world store, scroll-sync, camera spline, and i18n**

Create tests covering all spec assertions and Review Focus #1–#4:
- `src/lib/calculator.test.ts`:
  - `TC-1` (`apartment`, `40`, only `security: true`) → `estimatedRub: 150_000`, `rangeMinRub: 150_000`, `rangeMaxRub: 170_000`, `cm9Count: 1, gw5x2Count: 1, rhx8Count: 1, dmd4Count: 0, daliCount: 0, rs485Count: 0, wls4Count: 2, miMiPanelCount: 0, psuUpsCount: 1, activeDin: 13, recommendedCabinetDin: 24`.
  - `TC-2` (`penthouse`, `220`, all 6 `true`) → `estimatedRub: 4_120_000`, `rangeMinRub: 3_710_000`, `rangeMaxRub: 4_530_000`, `cm9Count: 1, gw5x2Count: 2, rhx8Count: 4, dmd4Count: 5, daliCount: 1, rs485Count: 1, wls4Count: 5, miMiPanelCount: 3, psuUpsCount: 1, activeDin: 46, recommendedCabinetDin: 60`.
  - `TC-3` (`house`, `420`, all except `multiroom: false`) → `estimatedRub: 6_440_000`, `rangeMinRub: 5_800_000`, `rangeMaxRub: 7_080_000`, `cm9Count: 2, gw5x2Count: 3, rhx8Count: 6, dmd4Count: 10, daliCount: 2, rs485Count: 2, wls4Count: 12, miMiPanelCount: 5, psuUpsCount: 2, activeDin: 82, recommendedCabinetDin: 108`.
  - Edge cases (Review Focus #3): `areaSqm = 10` clamps to `40`, `areaSqm = 999` clamps to `500`, `areaSqm = NaN` and `Infinity` sanitize safely to finite `[40, 500]`; all-`false` subsystems return `estimatedRub: 150_000, cm9Count: 1, gw5x2Count: 1, psuUpsCount: 1, activeDin: 9, recommendedCabinetDin: 24`; price grows monotonically with area and adding subsystems.
- `src/lib/leadForm.test.ts` (Review Focus #4):
  - Rejects empty / whitespace-only `name` (`"   "`) and 1-char name; rejects empty `contact`, `"123"`, `"@a"`.
  - Accepts `"+7 (903) 968-59-11"`, `"89039685911"`, `"@mimismart_dev"`.
  - `generateRequestId()` matches `/^MM-2026-\d{4}$/`.
- `src/state/worldStore.test.ts` (Review Focus #2):
  - Default scenario is `'evening'` with `dimmerLevel: 0.72`; `setScenario('cinema')` updates `dimmerLevel` to `0.25`; `setDimmerLevel` clamps `[0.1, 1.0]`.
  - `toggleSubsystem` prevents unchecking the last active subsystem (`>= 1` always `true`).
  - `computeCm9ExplodeFactor`: `'auto'` returns `0` at `0.46`, ramps `0 → 1` across `0.47..0.51` (`>= 0.95` at `0.51`), ramps back to `0` by `0.54`; manual `'open'` returns `1` and `'closed'` returns `0` regardless of scroll.
  - `syncCm9AutoReset`: when `cm9ExplodeMode === 'open'`, stays `'open'` at `0.48`, resets to `'auto'` at `0.30` and `0.62`.
- `src/lib/scrollSync.test.ts` (Review Focus #1):
  - `mapScrollYToProgress(stops[i], stops, maxScroll)` equals `ACT_STOP_PROGRESS[i]` for all 6 acts; monotonically non-decreasing across `0..maxScroll`; handles overscroll (`scrollY = -200 → 0`, `scrollY = maxScroll + 500 → 1`) and empty/zero `stops` without `NaN`.
- `src/lib/worldCamera.test.ts` (Review Focus #1 + spec §7.3):
  - Samples `p ∈ [0, 1]` step `0.01` at `aspect = 1.6` (`1440×900`), `1.333` (`1024×768`), `0.462` (`390×844`): zero `NaN`/`Infinity`, bounded `maxStep` between adjacent poses, no Act 3 → Act 4 slab intersection (for `p ∈ [0.51, 0.59]` where `|y| < 0.6`, camera `z >= 5.0`).
  - Act 3 dwell plateau (`p ∈ [0.44, 0.51]`): camera position drift `<= 0.25 m` from `p = 0.46`.
  - Framing signs at `ACT_STOP_PROGRESS` on `aspect = 1.6`: `[-, +, -, +, -, -]`; scaled down on `aspect = 1.333` (`|offset(1.333)| < |offset(1.6)|`); strictly `0` on `aspect = 0.462`, with mobile `fov ∈ [58, 62]` and `mobilePullback >= 1.75`.
  - Degenerate inputs: `evaluateCamera(-0.5, 0)` and `evaluateCamera(1.8, NaN)` return finite valid poses.
- `src/i18n/translations.test.ts` (Review Focus #3 + spec §7.3):
  - Recursive key parity between `TRANSLATIONS.ru` and `TRANSLATIONS.en` (zero missing/extra/empty string leaves).
  - Presence of required brand facts: `MiMiSmart`, `5 лет гарантии на оборудование + бессрочная поддержка ПО`, `+7 (903) 968-59-11`, `8 (800) 505-20-53`, `call@mmsmart.ru`, `b2b@mmsmart.ru`, `CM9`, `WLS4`, `Новоданиловская`.
  - `readInitialLang` returns `'ru'` when storage throws `SecurityError` or stores `'fr'`, and `'en'` when storage holds `'en'`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm run test`
Expected: FAIL because implementation modules do not exist yet.

- [ ] **Step 3: Implement domain data (`scenarios.ts`, `projects.ts`, `hardware.ts`) and `worldStore.ts`**

- `src/data/scenarios.ts`: populate all 5 scenarios (`morning`, `evening`, `cinema`, `night`, `leak`) with every exact value from spec §4.1 and default dimmers from §4.2 (`0.90`, `0.72`, `0.25`, `0.15`, `0.85`). Implement `getEffectiveTrackIntensity(s, d) = s.trackIntensity * (0.35 + 0.65 * clamp(d, 0.1, 1.0))`.
- `src/data/projects.ts`: 5 real MiMiSmart portfolio cases (ЖК «Фестивальный» 190 м², Riverdale Apartments 84 м², Москва-Сити «ОКО Towers», КП «Ренессанс Парк», КП «Park Avenue`) with complete RU/EN metadata.
- `src/data/hardware.ts`: 7 DIN modules (`cm9`, `gw5x2`, `dali2`, `rs485` on top rail; `rhx8`, `dmd4`, `psu24` on bottom rail) with exact DIN widths (`4, 2, 2, 2, 4, 3, 3`), model names (`CM9 / CUARM5M`, `GW5X2`, `DALI-2`, `RS485`, `RHX8-S2`, `DMD4-S2`, `БП 24В / ИБП`), channels, and RU/EN specs.
- `src/state/worldStore.ts`: lightweight module-scoped store with listener `Set`, `useSyncExternalStore` hook `useWorldState`, initial state (`scenario: 'evening'`, `dimmerLevel: 0.72`, `inspectMode: false`, `cm9ExplodeMode: 'auto'`, `activeAct: 1`, `highlightedLayer: null`, `selectedHardware: 'cm9'`, `configurator: { propertyType: 'penthouse', areaSqm: 180, subsystems: { lighting: true, climate: true, curtains: true, security: true, multiroom: false, panel: true } }`), and `computeCm9ExplodeFactor`.

- [ ] **Step 4: Implement `calculator.ts`, `leadForm.ts`, `scrollSync.ts`, `worldCamera.ts`, `translations.ts`, and `LanguageContext.tsx`**

- `src/lib/calculator.ts`: exact constants and formulas from spec §7.1 (`BASE_CORE_RUB = 60_000`, `MIN_ESTIMATE_RUB = 150_000`, `PROPERTY_MULTIPLIER`, `SUBSYSTEM_PRICING`, `DinBom` formulas, `Number.isFinite` guard defaulting to `40` before `[40, 500]` clamp).
- `src/lib/leadForm.ts`: trimmed name (`>= 2` chars), contact matches RU phone (`>= 10` digits after stripping formatting) OR Telegram handle (`/^@[a-zA-Z0-9_]{3,32}$/`), `generateRequestId` returns `MM-2026-XXXX` (zero-padded 4 digits).
- `src/lib/scrollSync.ts`: `measureScrollStops` reads `offsetTop - headerOffset` for `#act-1..#act-6` ensuring non-decreasing stops; `mapScrollYToProgress` piecewise-linearly maps `[stops[i], stops[i+1]] → [ACT_STOP_PROGRESS[i], ACT_STOP_PROGRESS[i+1]]` and `[stops[5], maxScroll] → [0.94, 1.00]`, clamping input to `[0, 1]`.
- `src/lib/worldCamera.ts`:
  - Two `CatmullRomCurve3` (`curveType = 'centripetal'`, `tension = 0.5`) built from the 6 stop poses + intermediate waypoints (`0.17`, `0.35`, `0.54` outside facade at `(4.4, 1.4, 6.6)`, `0.71`, `0.85`, plus Act 3 dwell anchor at `0.44` and `0.51` holding `(4.4, -1.40, 6.95)` → `(4.4, -1.55, 2.35)` with `<= 0.06 m` drift).
  - Piecewise monotonic `progress → curveU` knot table aligning `ACT_STOP_PROGRESS = [0.0, 0.27, 0.46, 0.64, 0.79, 0.94]` and `1.0` directly to knot indices.
  - `evaluateCamera(progress, aspect)`: sanitize `progress` to `[0, 1]` and `aspect` (`Number.isFinite(aspect) && aspect > 0.2 ? aspect : 1.6`); interpolate `baseFramingOffsetX`, `baseFov`, `mobilePullback`.
    - Desktop (`aspect >= 0.85`): `effectiveOffsetX = baseFramingOffsetX * clamp((aspect - 1.0) / 0.6, 0, 1)`; compute `forward = normalize(lookAt - pos)`, `cameraRight = normalize(cross(forward, [0, 1, 0]))`, and shift `lookAt = lookAt + cameraRight * effectiveOffsetX` (negative offset shifts 3D focus right for left HUD card; positive shifts focus left for right HUD card).
    - Mobile (`aspect < 0.85`): `effectiveOffsetX = 0`, `mobileBlend = 1 - clamp((aspect - 0.50) / 0.35, 0, 1)` (equals `1.0` for all portrait phones `aspect <= 0.50`, including `390×844` = `0.462`, and blends smoothly to `0` at `0.85`); `targetMobileFov = clamp(baseFov + 19, 58, 62)` so `fov = lerp(baseFov, targetMobileFov, mobileBlend)` (`∈ [58°, 62°]` on portrait mobile); `effectivePullback = lerp(1, mobilePullback, mobileBlend)` (`>= 1.75×` on portrait mobile), pulling `pos = lookAt + (pos - lookAt) * effectivePullback`; shift `lookAt.y -= 0.24 * visibleHeight * mobileBlend` (`visibleHeight = 2 * dist * tan(fovRad / 2)`) so the focal object fits cleanly inside top `0..44svh`.
- `src/i18n/translations.ts` & `src/i18n/LanguageContext.tsx`: full authentic RU + EN copy covering every field of `TranslationSchema`, `localStorage('mmsmart-lang')` guarded with `try/catch`, updating `document.documentElement.lang`, `document.title`, and `<meta name="description">`.

- [ ] **Step 5: Run tests & typecheck, then commit**

Run:
```bash
npm run test
npm run typecheck
```
Expected: All 6 test suites (`calculator`, `leadForm`, `worldStore`, `scrollSync`, `worldCamera`, `translations`) PASS, `tsc --noEmit` exits 0.

```bash
git add src/data/scenarios.ts src/data/projects.ts src/data/hardware.ts src/state/worldStore.ts src/state/worldStore.test.ts src/lib/calculator.ts src/lib/calculator.test.ts src/lib/leadForm.ts src/lib/leadForm.test.ts src/lib/scrollSync.ts src/lib/scrollSync.test.ts src/lib/worldCamera.ts src/lib/worldCamera.test.ts src/i18n/translations.ts src/i18n/translations.test.ts src/i18n/LanguageContext.tsx
git commit -m "feat: add world store, scenarios, calculator, camera spline, scroll sync, and RU/EN i18n"
```

---

### Task 3: WebGL Infrastructure, Procedural PBR Textures, GLSL Shaders & 2D SVG Fallback (`webgl-infra-dev`)

**Files:**
- Create: `src/lib/webgl.ts`
- Test: `src/lib/webgl.test.ts`
- Create: `src/hooks/useMediaQuery.ts`
- Create: `src/scene/shaders.ts`
- Create: `src/scene/textures.ts`
- Create: `src/scene/SafeCanvas.tsx`
- Create: `src/scene/WorldAtmosphere.tsx`
- Create: `src/scene/OrbitInspectRig.tsx`
- Create: `src/scene/ShaderPrecompiler.tsx`
- Create: `src/scene/useActPresence.ts`
- Create: `src/components/fallback/ArchitecturalFallbackSvg.tsx`

**Interfaces:**
- Consumes: `src/types/domain.ts`, `src/scene/palette.ts`, `src/data/scenarios.ts`, `src/state/worldStore.ts`, `src/i18n/LanguageContext.tsx`.
- Produces:
  - `src/lib/webgl.ts` (zero `three` imports): `isWebGLSupported(): boolean`, `resetWebGLCacheForTest(): void`.
  - `src/hooks/useMediaQuery.ts` (zero `three` imports): `useMediaQuery(query: string): boolean`, `useIsMobile(): boolean` (`(max-width: 1023px)`), `usePrefersReducedMotion(): boolean`.
  - `src/scene/shaders.ts`:
    - `createVolumetricBeamMaterial(colorHex?: string)` — uniforms: `uColor`, `uIntensity`
    - `createCanPulseMaterial(colorHex?: string)` — uniforms: `uTime`, `uSpeed`, `uRepeat`, `uColor`, `uAlarmMix`, `uAlarmColor`, `uOpacity`
    - `createWaterMaterial()` — uniforms: `uTime`, `uWarmColor`, `uSkyColor`, `uWarmIntensity`
    - `createFireplaceMaterial()` — uniforms: `uTime`, `uIntensity`
    - `createCurtainFabricMaterial(colorHex?: string)` — uniforms: `uOpen`, `uTime`, `uColor`, `uWarmGlow`, `uSide`
    - `createClimateFlowMaterial(variant: 'floor' | 'hvac')` — uniforms: `uTime`, `uIntensity`, `uColorA`, `uColorB`
    - `createXRayFresnelMaterial()` — uniforms: `uXRayMix`, `uColor`, `uAlarmMix`, `uTime`
    - `createSkyDomeMaterial()` — uniforms: `uTopColor`, `uHorizonColor`, `uGlowColor`
  - `src/scene/textures.ts`: `SceneTexturePack`, `MiMiPanelDrawParams` (`{ scenario: ScenarioId; dimmerLevel: number; lang: Lang; rippleUv?: readonly [number, number] | null }`), `createSceneTexturePack(isMobile: boolean): SceneTexturePack`, `MIMIPANEL_HIT_ZONES` (`{ scenarios: Record<ScenarioId, { uMin: number; uMax: number; vMin: number; vMax: number }>; dimmerBar: { uMin: number; uMax: number; vMin: number; vMax: number } }`), `createMiMiPanelTexture()`, `createTvScreenTexture()`, `createPhoneScreenTexture()`, `createValveBadgeTexture()`.
  - `src/scene/SafeCanvas.tsx`: `SafeCanvas` (`Props: { reducedMotion: boolean; isMobile: boolean; scrollProgressRef: MutableRefObject<number>; children: ReactNode }`) — wraps `<Canvas>` with `WebGLErrorBoundary`, `webglcontextlost`/`restored`, `dpr`, `frameloop`, `DemandScrollInvalidator`, and `<ArchitecturalFallbackSvg />` fallback.
  - `src/scene/WorldAtmosphere.tsx`: `WorldAtmosphere({ reducedMotion: boolean; isMobile: boolean })` — twilight sky dome GLSL, `RoomEnvironment` PMREM (disposed on unmount), 1 shadow-casting `DirectionalLight` + fill/rim lights, thin fog, subtle ambient dust `Points`.
  - `src/scene/OrbitInspectRig.tsx`: `OrbitInspectRig({ enabled: boolean; target: Vec3Tuple })` — wraps `three/examples/jsm/controls/OrbitControls.js` (`enableDamping`, `minDistance: 1.4`, `maxDistance: 24`, `maxPolarAngle: Math.PI * 0.49`), disposed cleanly.
  - `src/scene/ShaderPrecompiler.tsx`: `ShaderPrecompiler()` — runs one-shot `gl.compile(scene, camera)` on first rAF.
  - `src/scene/useActPresence.ts`: `isProgressInRange(progress: number, range: readonly [number, number]): boolean`, `useActPresence(groupRef, scrollProgressRef, range)`.
  - `src/components/fallback/ArchitecturalFallbackSvg.tsx` (**zero `three` imports**): `ArchitecturalFallbackSvg({ mode?: 'loading' | 'fallback' })` — crisp architectural cutaway SVG of the 2-story villa, terrace water, DIN cabinet, and WLS4 status reacting live to `worldStore` scenario & dimmer.

- [ ] **Step 1: Write failing test `src/lib/webgl.test.ts` (Review Focus #5)**

Test cases:
- When `canvas.getContext` returns a mock WebGL2 context with `getExtension('WEBGL_lose_context')`, `isWebGLSupported()` returns `true`, invokes `loseContext()`, and caches the result so a second call does not create another canvas.
- When `canvas.getContext` returns `null` for both `'webgl2'` and `'webgl'`, `isWebGLSupported()` returns `false`.
- When `canvas.getContext` throws, `isWebGLSupported()` returns `false` without rethrowing.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/webgl.test.ts`
Expected: FAIL because `src/lib/webgl.ts` does not exist.

- [ ] **Step 3: Implement `src/lib/webgl.ts`, `src/hooks/useMediaQuery.ts`, `src/components/fallback/ArchitecturalFallbackSvg.tsx`**

- `src/lib/webgl.ts`: cached module variable, tries `webgl2` then `webgl` on an offscreen `<canvas>`, immediately calls `ctx.getExtension('WEBGL_lose_context')?.loseContext()`.
- `src/hooks/useMediaQuery.ts`: SSR-safe `window.matchMedia` listener with `addEventListener`/`removeEventListener` cleanup.
- `src/components/fallback/ArchitecturalFallbackSvg.tsx`: pure React + SVG (zero `three` imports!), subscribes to `scenario` and `dimmerLevel` via `useWorldState`, visualizes the twilight villa cutaway, glowing 2700K/4200K/alarm windows, terrace reflection, right-wing sunken DIN cabinet with blinking status LEDs, and `WLS4` / valve status badge. In `'loading'` mode, shows subtle architectural loading indicator without layout shift.

- [ ] **Step 4: Implement `src/scene/shaders.ts` and `src/scene/textures.ts`**

- `src/scene/shaders.ts`: implement all 6 spec §5.3 shaders (`volumetricBeam`, `canPulse`, `water` + `fireplace`, `curtainFabric`, `climateFlow`, `xrayFresnel`) plus `skyDome`. Keep fragment math lightweight (analytic sine/noise, no loops > 4 iterations, `precision mediump float` safe).
- `src/scene/textures.ts`:
  - Procedural Canvas2D PBR generator (`< 40 ms`, `SRGBColorSpace` for albedo, `NoColorSpace` for roughness/bump, `anisotropy = isMobile ? 2 : 4`):
    1. Chevron oak parquet (`1024×512` albedo/roughness/bump, `#4A3728..#624A36`, 45° planks).
    2. Dark marble / travertine (`512×512` albedo/roughness, `#1B2028` + `#8F8271` veins).
    3. Microcement (`512×512` albedo/bump, `#262B34` trowel grain).
    4. Brushed anodized aluminum (`512×256` albedo/roughness, horizontal micro-streaks).
    5. DIN silkscreen atlas (`1024×512`, 7 labeled vertical bands for `CM9 / CUARM5M`, `GW5X2`, `DALI-2`, `RS485`, `RHX8-S2`, `DMD4-S2`, `PSU 24V / UPS` with crisp `CH1..CH8`, `CAN-H/L`, `24V DC`, `ETH`, `PWR/TX/RX`).
    6. Multilayer PCB (`512×512`, `#0B3B2E` mask, `#D4A359` copper traces, pads, `ARM CORTEX-M3`, `MiMiSmart REV.8`).
  - Dynamic CanvasTexture updaters (only call `texture.needsUpdate = true` when `update()` is invoked, never per frame):
    - `createMiMiPanelTexture()` (`1024×680`): clock, `temp / humidity / CO2`, `CAN OK · LOCAL` (or red `ТРЕВОГА WLS4` banner on `leak`), 5 tactile scenario pills aligned exactly to `MIMIPANEL_HIT_ZONES.scenarios`, and horizontal dimmer bar aligned to `MIMIPANEL_HIT_ZONES.dimmerBar` + ripple feedback ring.
    - `createTvScreenTexture()` (`512×288`), `createPhoneScreenTexture()` (`256×512`), `createValveBadgeTexture()` (`512×128`).
  - Every factory returns a `.dispose()` function releasing every created `CanvasTexture`.

- [ ] **Step 5: Implement `SafeCanvas.tsx`, `WorldAtmosphere.tsx`, `OrbitInspectRig.tsx`, `ShaderPrecompiler.tsx`, `useActPresence.ts`**

- `SafeCanvas.tsx`: checks `isWebGLSupported()`, wraps `<Canvas aria-hidden="true" shadows={!isMobile} dpr={isMobile ? [1, 1.25] : [1, 1.5]} frameloop={reducedMotion ? 'demand' : 'always'} gl={{ antialias: !isMobile, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.08 }} />` inside `WebGLErrorBoundary`; registers `webglcontextlost` (`e.preventDefault()`) and `webglcontextrestored` on `gl.domElement`; includes internal `DemandScrollInvalidator` that calls `invalidate()` when `reducedMotion` is true and `scrollProgressRef` changes by `>= 0.005` or `worldStore` emits a change.
- `WorldAtmosphere.tsx`: mounts `PMREMGenerator` + `RoomEnvironment` into `scene.environment` (disposing both `PMREMGenerator`, `RoomEnvironment`, and `RenderTarget` on cleanup); twilight sky dome `BackSide` sphere; 1 shadow-casting `DirectionalLight` (`castShadow={!isMobile}`, `shadow-mapSize={[1024, 1024]}`, bias `-0.0005`); subtle rim/fill directional + hemisphere lights; exponential fog tinted by scenario; sparse ambient dust `Points` (120 vertices, frozen when `reducedMotion`).
- `OrbitInspectRig.tsx`: instantiates `OrbitControls` from `three/examples/jsm/controls/OrbitControls.js` when `enabled === true`, attaches to `camera` and `gl.domElement`, sets `target.set(...target)`, updates in `useFrame`, and calls `controls.dispose()` when disabled or unmounted.
- `ShaderPrecompiler.tsx`: `useEffect` scheduling one `requestAnimationFrame(() => gl.compile(scene, camera))` with `cancelAnimationFrame` cleanup.
- `useActPresence.ts`: pure `isProgressInRange` + `useActPresence` mutating `groupRef.current.visible` inside `useFrame` with zero React re-renders.

- [ ] **Step 6: Run tests, commit**

Run: `npx vitest run src/lib/webgl.test.ts`
Expected: PASS.

```bash
git add src/lib/webgl.ts src/lib/webgl.test.ts src/hooks/useMediaQuery.ts src/scene/shaders.ts src/scene/textures.ts src/scene/SafeCanvas.tsx src/scene/WorldAtmosphere.tsx src/scene/OrbitInspectRig.tsx src/scene/ShaderPrecompiler.tsx src/scene/useActPresence.ts src/components/fallback/ArchitecturalFallbackSvg.tsx
git commit -m "feat: add WebGL infra, procedural PBR textures, GLSL shaders, and 2D SVG fallback"
```

---

### Task 4: Villa Cutaway & Living Room 3D Acts (`three-villa-dev`)

**Files:**
- Create: `src/scene/acts/VillaCutawayAct.tsx`
- Create: `src/scene/acts/LivingRoomAct.tsx`

**Interfaces:**
- Consumes:
  - `src/types/domain.ts`, `src/scene/palette.ts`, `src/data/acts.ts` (`ACT_PRESENCE_RANGES`), `src/data/scenarios.ts` (`SCENARIOS`, `getEffectiveTrackIntensity`), `src/state/worldStore.ts` (`worldStore`).
  - `src/scene/textures.ts` (`SceneTexturePack`, `createTvScreenTexture`).
  - `src/scene/shaders.ts` (`createWaterMaterial`, `createVolumetricBeamMaterial`, `createFireplaceMaterial`, `createCurtainFabricMaterial`, `createClimateFlowMaterial`).
  - `src/scene/useActPresence.ts` (`useActPresence`).
- Produces:
  - `VillaCutawayAct({ scrollProgressRef, textures, reducedMotion }: VillaCutawayActProps)`
  - `LivingRoomAct({ scrollProgressRef, textures, reducedMotion, lang }: LivingRoomActProps)`

- [ ] **Step 1: Implement `src/scene/acts/VillaCutawayAct.tsx`**

Exact spatial geometry & invariants (spec §5.1, §5.3 Acts 1 & 6, §6.4):
- Overall villa envelope: `X ∈ [-7.0, +7.0]`, `Y ∈ [-3.2, +6.4]`, `Z ∈ [-5.5, +5.0]`, south architectural cutaway plane at `Z = +5.0` with dark clean section edges, shadow-gap baseboards, and 3 levels (basement `[-3.2, 0.0]`, ground `[0.0, +3.4]`, second floor `[+3.4, +6.4]`).
- **Critical Sunken Technical Cutaway (`X ∈ [+1.8, +7.5]`):** terrace slab and infinite water basin (`createWaterMaterial`) MUST be strictly confined to **`X ∈ [-7.5, +1.8]`** (`Y = -0.04`, `Z ∈ [+5.0, +9.2]`, water basin `X ∈ [-6.8, +1.4]`), with a clean retaining edge at `X = +1.8`. Right basement wing (`X ∈ [+1.8, +7.5]`, `Y ∈ [-3.2, 0.0]`, `Z ∈ [+1.5, +9.2]`) stays completely open so Act 1's sightline to `(+4.4, -1.55, +2.35)` and Act 3's camera at `Z = +6.95` are unobstructed.
- Architectural details (using `InstancedMesh` to keep draw calls `<= 22` for this entire component):
  - Panoramic glazing with thin anodized mullions (`InstancedMesh`) and **single-pass physical glass** (`transparent: true, opacity: 0.20, roughness: 0.06, clearcoat: 1, envMapIntensity: 1.6`, **NO `transmission`**).
  - Cantilevered staircase (12 steps + warm under-step LED strips via `InstancedMesh`).
  - Ground-floor kitchen island with linear pendant light; 2nd-floor master suite silhouette (bed, floating sconces, cove glow).
  - Warm cove LED niches reacting smoothly (`THREE.MathUtils.damp`) to `scenario.coveIntensity` and `scenario.lightHex` (switching to warm red accent on `leak`).
  - **Lightweight DIN Cabinet Teaser Proxy** at `(+4.4, -1.55, +1.8)` (2 meshes, visible only when `scrollProgress < 0.26 || scrollProgress > 0.66` so it never Z-fights with `DinCabinetAct`).
  - **6 Lightweight Act 6 Configurator Proxy Layers** (group visible strictly when `scrollProgress >= 0.84`; each layer toggles via `worldStore.getState().configurator.subsystems[key]`, **never affecting Acts 1–5**):
    1. `lighting`: warm DALI track accents + cove + staircase boost.
    2. `climate`: subtle glowing underfloor heat grid + HVAC cyan air strips across both floors.
    3. `curtains`: illuminated cornice bars + animated proxy drapes along facade.
    4. `security`: perimeter corner beacons + `WLS4` wet-zone marker + UPS shield halo on basement proxy.
    5. `multiroom`: concentric acoustic rings over living room + TV wall aura.
    6. `panel`: warm amber beacon at `MiMiPanel` wall `(+4.05, +1.85, +0.0)` + DIN proxy highlight.
- Dispose all custom `ShaderMaterial` and manually created geometries in `useEffect` cleanup.

- [ ] **Step 2: Implement `src/scene/acts/LivingRoomAct.tsx`**

Exact spatial geometry & invariants (spec §5.1, §5.3 Act 2, §6.4):
- Presence culled via `useActPresence(groupRef, scrollProgressRef, ACT_PRESENCE_RANGES.livingRoom)` (`[0.00, 0.46]`).
- Positioned inside the double-height living room `X ∈ [-6.6, +1.8]`, `Y ∈ [0.0, +6.2]`, `Z ∈ [-4.8, +4.8]`, centered around `(-2.2, +1.8, +0.4)`.
- Elements (draw call budget `<= 18`):
  - Chevron oak parquet floor (`textures.parquetMap / parquetRoughness / parquetBump`) + dark marble feature wall (`textures.marbleMap / marbleRoughness`).
  - Modular low-profile sofa, dark stone coffee table, recessed bio-fireplace (`createFireplaceMaterial`, damped `uIntensity` from `scenario.fireplaceIntensity`).
  - Ceiling track with 6 dimmable spotlights (`InstancedMesh` housings) + 6 volumetric light cones (`createVolumetricBeamMaterial`, driven by `getEffectiveTrackIntensity` and `scenario.lightHex`, boosted when `highlightedLayer === 'lighting'`).
  - Full-height (`5.8 m`) motorized blackout curtains on concealed cornice (`createCurtainFabricMaterial`, damped `uOpen` from `scenario.curtainOpen`, boosted when `highlightedLayer === 'curtains'`).
  - Invisible climate layer: underfloor heating serpentine plane just above parquet + laminar air ribbons descending from ceiling linear diffuser (`createClimateFlowMaterial('floor' | 'hvac')`, driven by `scenario.floorHeat` / `scenario.hvacFlow`, boosted when `highlightedLayer === 'climate'`).
  - Wide-format TV (`createTvScreenTexture`, updated ONLY when `scenario.tvMode` or `lang` changes) + 2 ceiling speakers with expanding concentric additive acoustic rings (`scenario.audioPulse`, frozen when `reducedMotion`, boosted when `highlightedLayer === 'multiroom'`).
  - Max 2 shadow-free `PointLight`s (`castShadow={false}`) for warm interior fill + fireplace bounce.
- Dispose all custom geometries, `ShaderMaterial`s, and TV `CanvasTexture` on unmount.

- [ ] **Step 3: Commit**

```bash
git add src/scene/acts/VillaCutawayAct.tsx src/scene/acts/LivingRoomAct.tsx
git commit -m "feat: implement VillaCutawayAct and LivingRoomAct 3D scenes"
```

---

### Task 5: Hardware Acts (`DIN`, `MiMiPanel`, `X-Ray WLS4`) & `WorldCanvas` (`three-hardware-dev`)

**Files:**
- Create: `src/scene/acts/DinCabinetAct.tsx`
- Create: `src/scene/acts/MiMiPanelAct.tsx`
- Create: `src/scene/acts/XRayLeakAct.tsx`
- Create: `src/scene/WorldCanvas.tsx`

**Interfaces:**
- Consumes:
  - `src/types/domain.ts`, `src/scene/palette.ts`, `src/data/acts.ts` (`ACT_PRESENCE_RANGES`, `ACTS_META`), `src/data/scenarios.ts`, `src/data/hardware.ts` (`HARDWARE_MODULES`), `src/state/worldStore.ts` (`worldStore`, `computeCm9ExplodeFactor`), `src/lib/worldCamera.ts` (`evaluateCamera`, `getActCameraPivot`).
  - `src/scene/textures.ts` (`SceneTexturePack`, `createSceneTexturePack`, `MIMIPANEL_HIT_ZONES`, `createMiMiPanelTexture`, `createPhoneScreenTexture`, `createValveBadgeTexture`).
  - `src/scene/shaders.ts` (`createCanPulseMaterial`, `createXRayFresnelMaterial`, `createWaterMaterial`).
  - `src/scene/SafeCanvas.tsx`, `src/scene/WorldAtmosphere.tsx`, `src/scene/OrbitInspectRig.tsx`, `src/scene/ShaderPrecompiler.tsx`, `src/scene/useActPresence.ts`.
  - `src/scene/acts/VillaCutawayAct.tsx`, `src/scene/acts/LivingRoomAct.tsx`.
- Produces:
  - `DinCabinetAct({ scrollProgressRef, textures, reducedMotion })`, `MiMiPanelAct({ scrollProgressRef, textures, reducedMotion, lang })`, `XRayLeakAct({ scrollProgressRef, reducedMotion, isMobile, lang, leakBadgeRef })`.
  - `default export WorldCanvas` (`Props: { scrollProgressRef: MutableRefObject<number>; reducedMotion: boolean; isMobile: boolean; lang: Lang; leakBadgeRef?: MutableRefObject<HTMLDivElement | null> }`) — lazy-loaded entrypoint from `App.tsx`.
  - Read-only QA hook on `window.__MMSMART_QA__` (`getDrawCalls(): number`, `getScrollProgress(): number`, `getCameraFov(): number`, `setScenario`, `setInspectMode`).

- [ ] **Step 1: Implement `src/scene/acts/DinCabinetAct.tsx`**

Exact geometry & behaviors (spec §5.1, §5.3 Act 3, §6.4):
- Presence culled via `useActPresence(groupRef, scrollProgressRef, ACT_PRESENCE_RANGES.dinCabinet)` (`[0.26, 0.66]`).
- Positioned in sunken basement technical room at `(+4.4, -1.55, +1.8)`, front plane at `Z = +2.35`, enclosure `1.85 × 2.25 × 0.55`.
- Graphite brushed-metal enclosure + hinged door with smoked glass viewing window (single-pass glass, no `transmission`) smoothly opening `0° → 108°` across `scrollProgress ∈ [0.36, 0.41]` (damped in `useFrame`).
- 2 perforated steel DIN rails + 3 perforated wiring ducts with color-coded cable looms (`220V` brown/blue, `CAN/i3` twisted cyan/white, `24V` red/black).
- 7 real DIN modules (`CM9 / CUARM5M` 4U, `GW5X2` 2U, `DALI-2` 2U, `RS485` 2U on top rail; `RHX8-S2` 4U, `DMD4-S2` 3U, `PSU 24V / UPS` 3U on bottom rail) mapped to UV slices of `textures.dinAtlasMap`, with subtle highlight outline on `selectedHardware`.
- **Instanced hardware micro-detail (draw call budget `<= 24`):**
  - 1 `InstancedMesh` for `112` metallic terminal screws.
  - 1 `InstancedMesh` for `48` status LEDs (`PWR` emerald, `TX/RX` cyan blink, `CH1..CH8` warm/active, blinking `#EF4444` alarm on `CM9` and `RHX8-S2 CH8` when `scenario === 'leak'`, updated via `setColorAt` + `instanceColor.needsUpdate`).
- CAN/i3 `TubeGeometry` bus backbone with `createCanPulseMaterial` (speed `busSpeed`, alarm color on `leak`).
- **Scroll-driven + manual-override Exploded View of `CM9`:**
  - Every frame computes `targetExplode = computeCm9ExplodeFactor(p, state.cm9ExplodeMode)` (damped toward target; immediate when `reducedMotion`).
  - Also calls `worldStore.syncCm9AutoReset(p)` so manual override resets automatically outside `[0.34, 0.58]`.
  - Layered offsets along `+Z`: front silkscreen cover `+0.48 * e`, LED lightpipes & terminal blocks `+0.30 * e`, multilayer emerald PCB (`textures.pcbMap`) `+0.16 * e` with 3D `ARM Cortex-M3` QFP chip + legs, quartz crystal, capacitors, CAN optocouplers, and 4 mini relays; rear DIN clip stays at `0.00`.
- Dispose all created geometries/materials on unmount.

- [ ] **Step 2: Implement `src/scene/acts/MiMiPanelAct.tsx`**

Exact geometry & raycast interaction (spec §5.1, §5.3 Act 4):
- Presence culled via `useActPresence(groupRef, scrollProgressRef, ACT_PRESENCE_RANGES.mimiPanel)` (`[0.46, 0.82]`).
- Positioned on ground-floor east wall at `(+4.05, +1.85, +0.0)`, facing `+Z`: microcement wall (`2.8 × 2.0`, `textures.microcementMap / microcementBump`).
- **`MiMiPanel` (`0.62 × 0.42 × 0.022`):**
  - Beveled anodized aluminum frame (`ExtrudeGeometry` with `bevelEnabled: true`, `textures.aluminumMap / aluminumRoughness`) + warm 2700K back-halo reacting to scenario.
  - Single-pass protective cover glass (`clearcoat: 1.0, roughness: 0.06, opacity: 0.16`, no `transmission`).
  - Live clickable `1024×680` screen (`createMiMiPanelTexture`), re-drawn ONLY when `scenario`, `dimmerLevel`, `lang`, or ripple timestamp changes.
  - **Direct 3D UV Raycasting:** `onPointerMove` sets `document.body.style.cursor = 'pointer'` when `event.uv` falls inside `MIMIPANEL_HIT_ZONES.scenarios[*]` or `MIMIPANEL_HIT_ZONES.dimmerBar` (resetting to `'auto'` on `onPointerOut` and unmount); `onClick` switches `worldStore.setScenario(id)` or maps dimmer bar `u` to `[0.1, 1.0]` and triggers visual ripple on the canvas texture.
- **Designer 4-gang wall switch** at `(+3.48, +1.85, +0.01)`: matte brass/graphite frame + 4 rockers with thin warm LED slits.
- **Floating smartphone** at `(+4.62, +1.76, +0.28)`: subtle levitation `sin(t) * 0.018` (static when `reducedMotion`), live `createPhoneScreenTexture` synchronized to `scenario`, `dimmerLevel`, and `lang`.
- Dispose dynamic textures, geometries, and materials on unmount.

- [ ] **Step 3: Implement `src/scene/acts/XRayLeakAct.tsx`**

Exact geometry & 3D→2D badge projection (spec §5.1, §5.3 Act 5):
- Presence culled via `useActPresence(groupRef, scrollProgressRef, ACT_PRESENCE_RANGES.xrayLeak)` (`[0.62, 0.96]`).
- **X-Ray Fresnel Shell:** lightweight ghost wireframe/shell around villa envelope using `createXRayFresnelMaterial`, smoothly ramping `uXRayMix` `0 → 1` across `0.72..0.77` and `1 → 0` across `0.85..0.90` (shifting toward `#EF4444` accent on `leak`).
- **Star-Topology CAN/i3 Bus:** 8 `TubeGeometry` trunks (`createCanPulseMaterial`) fanning out from basement DIN cabinet `(+4.4, -1.55, +1.8)` to rooms, roof, cornices, fancoils, perimeter, and real bathroom node `(+2.8, +0.06, +3.6)`.
- **Holographic ~8× Macro Cutaway Podium (`WLS4` + Motorized Ball Valve):**
  - Appears smoothly (`scale/opacity`) for `scrollProgress ∈ [0.70, 0.86]` in the open foreground at `(-4.7, +3.8, +8.3)` oriented toward Act 5's camera, connected by a glowing CAN telemetry arc to the real bathroom node `(+2.8, +0.06, +3.6)`.
  - Inside podium: porcelain tile cutaway + flush-mounted metallic **`WLS4`** sensor (`Ø0.24 m` macro scale representing Ø20 mm) with dual-color LED (`#34D399` ↔ pulsing `#EF4444`) and expanding GLSL water ripple (`createWaterMaterial` / alarm ring) when `scenario === 'leak'`; brass/steel pipe manifold + **motorized ball valve actuator** whose handle rotates smoothly `0° → 90°` on `leak`; procedural status plate (`createValveBadgeTexture`: `КРАН ЗАКРЫТ` / `VALVE CLOSED`).
- **Zero-rerender 3D→2D DOM Badge Projection (no `@react-three/drei`):**
  - In `useFrame`, projects podium anchor world position via `anchor.project(camera)` and updates `leakBadgeRef.current` (`transform: translate3d(x, y, 0)`, `opacity`) when `!isMobile` and `scrollProgress ∈ [0.71, 0.85]` and `!inspectMode`; hides it otherwise.

- [ ] **Step 4: Implement `src/scene/WorldCanvas.tsx`**

- Default export (`React.lazy` target in `App.tsx`).
- Inside `<SafeCanvas>`, mounts `<WorldRoot>`:
  - Creates one memoized `SceneTexturePack` (`createSceneTexturePack(isMobile)`) and disposes it on unmount.
  - `<WorldAtmosphere reducedMotion={reducedMotion} isMobile={isMobile} />`, `<ShaderPrecompiler />`.
  - `<CameraRig>` in `useFrame` (priority `-1`): clamps `delta = Math.min(rawDelta, 0.05)`, damps `smoothedProgress` (`λ = 6`, or direct step when `reducedMotion`), evaluates `evaluateCamera(smoothedProgress, size.width / Math.max(size.height, 1))`, smoothly zeros `framingOffsetX` when `inspectMode === true`, and hands control to `<OrbitInspectRig enabled={inspectMode} target={getActCameraPivot(activeAct)} />` when inspecting.
  - Mounts all 5 act components: `<VillaCutawayAct />`, `<LivingRoomAct />`, `<DinCabinetAct />`, `<MiMiPanelAct />`, `<XRayLeakAct />`.
  - Registers read-only `window.__MMSMART_QA__` (`getDrawCalls: () => gl.info.render.calls`, `getScrollProgress: () => scrollProgressRef.current`, `getCameraFov: () => (camera as THREE.PerspectiveCamera).fov`, `setScenario`, `setInspectMode`) and cleans it up on unmount.

- [ ] **Step 5: Commit**

```bash
git add src/scene/acts/DinCabinetAct.tsx src/scene/acts/MiMiPanelAct.tsx src/scene/acts/XRayLeakAct.tsx src/scene/WorldCanvas.tsx
git commit -m "feat: implement DIN cabinet, MiMiPanel, X-Ray WLS4 acts and lazy WorldCanvas"
```

---

### Task 6: Glassmorphism HUD, Configurator, Footer & App Scroll-Sync Integration (`ui-hud-dev`)

**Files:**
- Create: `src/components/ui/BrandLogo.tsx`
- Create: `src/components/ui/ScenarioBar.tsx`
- Create: `src/components/ui/Header.tsx`
- Create: `src/components/ui/ChapterRail.tsx`
- Create: `src/components/ui/InspectOverlay.tsx`
- Create: `src/components/acts/ActSections.tsx`
- Create: `src/components/acts/ConfiguratorPanel.tsx`
- Create: `src/components/ui/Footer.tsx`
- Modify: `src/App.tsx` *(replace Task 1 stub with full production application)*

**Interfaces:**
- Consumes (strictly zero `three` imports in any Task 6 file!):
  - `src/types/domain.ts`, `src/data/acts.ts` (`ACTS_META`), `src/data/scenarios.ts` (`SCENARIO_ORDER`, `SCENARIOS`), `src/data/projects.ts` (`PROJECTS`), `src/data/hardware.ts` (`HARDWARE_MODULES`).
  - `src/state/worldStore.ts` (`worldStore`, `useWorldState`, `computeCm9ExplodeFactor`).
  - `src/lib/calculator.ts` (`calculateEstimate`, `formatRub`), `src/lib/leadForm.ts` (`validateLeadForm`, `hasLeadErrors`, `generateRequestId`), `src/lib/scrollSync.ts` (`measureScrollStops`, `mapScrollYToProgress`, `resolveActiveAct`), `src/lib/webgl.ts` (`isWebGLSupported`).
  - `src/i18n/LanguageContext.tsx` (`LanguageProvider`, `useLanguage`).
  - `src/hooks/useMediaQuery.ts` (`useIsMobile`, `usePrefersReducedMotion`).
  - `src/components/fallback/ArchitecturalFallbackSvg.tsx` (`ArchitecturalFallbackSvg`).
  - Lazy import ONLY: `const WorldCanvas = lazy(() => import('./scene/WorldCanvas'));`.
- Produces: Complete accessible RU/EN Glassmorphism UI shell, interactive 6-act story HUD, live 3D configurator + demo lead form, grounded architectural footer, and piecewise-linear scroll-sync host in `src/App.tsx`.

- [ ] **Step 1: Build UI chrome (`BrandLogo.tsx`, `ScenarioBar.tsx`, `Header.tsx`, `ChapterRail.tsx`, `InspectOverlay.tsx`, `Footer.tsx`)**

- `BrandLogo.tsx`: crisp inline SVG monogram + `MiMiSmart` wordmark + `с 2004` / `Est. 2004` mono badge.
- `ScenarioBar.tsx`: 5 scenario pill buttons (`SCENARIO_ORDER`) with colored status LED dot (`accentHex`), `aria-pressed`, keyboard navigable; supports `compact` horizontal scroll bar (`h-[40px]`, `overflow-x-auto`, `whitespace-nowrap`) for mobile (`< 1024px`) and centered desktop header pill bar (`>= 1024px`).
- `Header.tsx`: fixed `h-[64px]` desktop / `h-[56px]` mobile (`z-30`, `.mm-glass-strong`); left `BrandLogo`, center `ScenarioBar` (desktop only), right «Осмотреть 3D» toggle button, `RU | EN` switcher (`aria-pressed`), and «Рассчитать» CTA scrolling smoothly to `#act-6`. Plus mobile-only docked `ScenarioBar` right under header (`top-[56px]`, hidden during `inspectMode`).
- `ChapterRail.tsx`: desktop (`>= 1024px`, `z-20`, hidden in `inspectMode`) fixed right rail `01..06` with active indicator, hover/focus tooltip (`t.actsNav[act.id]`), click calls `scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' })` and moves focus to `#act-N` (`preventScroll: true`).
- `InspectOverlay.tsx`: rendered when `inspectMode === true` (`z-40`): prominent high-contrast top button **«Выйти из осмотра (Esc)»** + concise bottom gesture hint (drag to orbit, wheel/pinch to zoom).
- `Footer.tsx`: grounded architectural footer (`bg-[#070A0F]/95 border-t border-white/10 pointer-events-auto`) with verbatim MiMiSmart details from Global Constraints (ООО «СмартБрик», warranty «5 лет гарантии на оборудование + бессрочная поддержка ПО», address Новоданиловская наб., д. 6, корп. 1, БЦ «Данилов Плаза», 9 эт., оф. 906, hours пн–пт 09:00–18:00, demo suitcase note, clickable `tel:` links `+7 (903) 968-59-11` / `8 (800) 505-20-53`, `mailto:` links `call@mmsmart.ru` / `b2b@mmsmart.ru`, copyright `© 2004–2026 MiMiSmart (ООО «СмартБрик»)`).

- [ ] **Step 2: Build `src/components/acts/ActSections.tsx` and `src/components/acts/ConfiguratorPanel.tsx`**

- `ActSections.tsx`: renders semantic `<section id="act-N" tabIndex={-1} aria-labelledby="act-N-heading">` for all 6 acts with exact asymmetric layout from spec §3.3 (`left / right / left / right / left / left` on desktop; `420–460px` on `>= 1280px`, `360–400px` on `1024..1279px`; `pt-[44svh] pb-8 px-4` full-width cards on `< 1024px`), plus subtle side scrim (`.mm-scrim-left` / `.mm-scrim-right`) hidden in `inspectMode`:
  - **Act 1 (Left):** Eyebrow, H1 (`clamp(2rem, 3.2vw, 3.25rem)`, `max-w-[14ch]`), subtitle, 3 metrics (`>5 000`, `>50`, `<10 мс`), CTA «Рассчитать проект» → `#act-6` + secondary «Сценарий: Протечка» (`setScenario('leak')`).
  - **Act 2 (Right):** Eyebrow, H2, 4 interactive layer filter chips (`lighting`, `curtains`, `climate`, `multiroom` toggling `highlightedLayer`), dimmer range slider (`10%–100%`, `tabular-nums`), live scenario telemetry strip (CCT, curtain %, `°C / CO₂`).
  - **Act 3 (Left, `min-h-[125svh]`):** Eyebrow, H2, interactive selector pills for all 7 `HARDWARE_MODULES` showing model spec card (`dinUnits`, `channels`, `summary`, `ledHint`), button **«Разобрать CM9» / «Собрать CM9»** calling `worldStore.toggleCm9Explode(scrollProgressRef.current)`, and verbatim warranty/hardware fact line.
  - **Act 4 (Right):** Eyebrow, H2, interactive callout inviting direct clicks on the 3D `MiMiPanel` screen, 4 tactile/integration bullets (`<10 мс`, designer switches, hidden sensors, `Алиса / Siri / Маруся / Apple Home / Matter`).
  - **Act 5 (Left):** Eyebrow, H2, 3 accessible tabs (`role="tablist"` / `role="tab"` / `aria-selected`):
    1. **«Защита WLS4»** (default): WLS4 Ø20 mm + UPS copy, valve status indicator (`КРАН ЗАКРЫТ` / `КРАН ОТКРЫТ`), mobile-only inline local badge (`Локально · без интернета · <10 мс`), and toggle button **«Запустить тест протечки»** (toggles `leak` ↔ `evening`).
    2. **«Кейсы»:** all 5 real MiMiSmart `PROJECTS` cards.
    3. **«Дизайнерам и B2B»:** «Интерьерная свобода» copy, turnkey engineering/commissioning bullets, and `mailto:b2b@mmsmart.ru`.
  - **Act 6 (Left, `min-h-[125svh]`, `max-w-[500px]` / `lg:max-w-[440px] xl:max-w-[500px]`):** mounts `<ConfiguratorPanel />`.

- `ConfiguratorPanel.tsx`:
  - Property type segmented control (`apartment`, `penthouse`, `house`).
  - Area range slider (`40–500`, step `10`) with large `JetBrains Mono` `tabular-nums` readout.
  - `2×3` subsystem toggle grid (`lighting`, `climate`, `curtains`, `security`, `multiroom`, `panel`) with visual guard note when only 1 remains checked.
  - Live `calculateEstimate(configurator)` readout: formatted `estimatedRub`, `±10%` range, footnote «Включает проект, сборку щита на заводе и ПНР · от 150 000 ₽», and DIN BOM chips (`CM9 ×N`, `GW5X2 ×N`, `RHX8-S2 ×N`, `DMD4-S2 ×N`, `DALI-2 ×N`, `RS485 ×N`, `WLS4 ×N`, `MiMiPanel ×N`, `NN DIN`).
  - Embedded/collapsible **«Обсудить проект»** demo form: Name (required), Phone or Telegram (required), Comment/RC (optional); client-side `validateLeadForm` with inline error messages linked via `aria-describedby` and `aria-invalid`, moving focus to the first invalid input on failed submit; on success generates `MM-2026-XXXX` via `generateRequestId()`, shows confirmation card with summary + «Скопировать номер» (with `navigator.clipboard` fallback) + «Новый расчёт».

- [ ] **Step 3: Wire final `src/App.tsx`**

Exact orchestration in `src/App.tsx`:
- Wrap root in `<LanguageProvider>` and `<MotionConfig reducedMotion="user">`.
- Skip-link `<a href="#main-content" className="sr-only focus:not-sr-only ...">`.
- Top fixed 2px scroll progress hairline (`ref={progressBarRef}`, `scaleX(0)`, `transform-origin: left`, updated directly in `scroll` listener with zero React re-renders).
- Fixed background stage (`fixed inset-0 z-0`, `pointer-events-auto` when `inspectMode || activeAct === 4`, else `pointer-events-none`):
  - If `isWebGLSupported()` is `true`: `<Suspense fallback={<ArchitecturalFallbackSvg mode="loading" />}><WorldCanvas scrollProgressRef={scrollProgressRef} reducedMotion={reducedMotion} isMobile={isMobile} lang={lang} leakBadgeRef={leakBadgeRef} /></Suspense>`.
  - If `false`: renders `<ArchitecturalFallbackSvg mode="fallback" />` directly (never even downloads `WorldCanvas` or `three-vendor`!).
- Floating desktop-only projected DOM badge container (`ref={leakBadgeRef}`, `pointer-events-none fixed left-0 top-0 z-10 opacity-0`, `aria-hidden="true"`) displaying `t.act5.localBadge` (`Локально · без интернета · <10 мс`) + valve closed status when `scenario === 'leak'`.
- Piecewise section scroll-sync effect:
  - Calls `measureScrollStops()` on mount, on `window` `resize`, and via `ResizeObserver` on `document.body`.
  - Passive `scroll` listener updates `scrollProgressRef.current = mapScrollYToProgress(...)`, updates `progressBarRef.current.style.transform`, and updates `worldStore.setActiveAct(resolveActiveAct(p))` ONLY when the act index actually changes.
- `inspectMode` effect (Review Focus #4):
  - When `inspectMode === true`: saves previous `document.body.style.overflow`, sets `document.body.style.overflow = 'hidden'`, registers `keydown` listener for `Escape` → `worldStore.setInspectMode(false)`.
  - Cleanup ALWAYS restores previous `document.body.style.overflow` and removes listener.
- Renders `<Header />`, `<ChapterRail />`, `<InspectOverlay />`, `<main id="main-content" className={inspectMode ? 'pointer-events-none opacity-0 transition-opacity' : 'pointer-events-none relative z-10'}>` with `<ActSections scrollProgressRef={scrollProgressRef} />` (individual HUD cards/buttons inside `<ActSections>` set `pointer-events-auto` so empty viewport space in Act 4 passes pointer clicks straight through to the 3D `MiMiPanel` canvas), and `<Footer />` (`pointer-events-auto`).

- [ ] **Step 4: Commit**

```bash
git add src/components/ui/BrandLogo.tsx src/components/ui/ScenarioBar.tsx src/components/ui/Header.tsx src/components/ui/ChapterRail.tsx src/components/ui/InspectOverlay.tsx src/components/acts/ActSections.tsx src/components/acts/ConfiguratorPanel.tsx src/components/ui/Footer.tsx src/App.tsx
git commit -m "feat: implement HUD, 6-act cards, 3D configurator, footer, and piecewise scroll sync"
```

---

### Task 7: Integration Verification, Bundle Audit, Visual QA, Cross-Review & GitHub Pages Deploy

**Files:**
- Verify all workspace files integrated on `feat/mmsmart-3d-site` (fix any integration issues inline if found).
- Target remote: `arsyaCRK/mmsmart-3d` (`https://arsyacrk.github.io/mmsmart-3d/`).

**Interfaces:**
- Consumes: Complete codebase from Tasks 1–6.
- Produces: Green CI checks (`typecheck`, `test`, `build`), verified gzip budgets & zero `three-vendor` modulepreload, full Headless Chrome visual QA evidence across 3 viewports + edge modes, clean cross-review, merged `main`, and live GitHub Pages deployment.

- [ ] **Step 1: Run full static checks, unit tests, and production subpath build**

Run:
```bash
npm run typecheck
npm run test
VITE_BASE_PATH="/mmsmart-3d/" npm run build
```
Expected:
- `tsc --noEmit`: 0 errors.
- `vitest run`: 100% tests pass (`calculator`, `leadForm`, `worldStore`, `scrollSync`, `worldCamera`, `translations`, `webgl`).
- `vite build`: succeeds cleanly.

- [ ] **Step 2: Audit `dist/index.html` and gzip bundle budgets (Global Constraints & Review Focus #5)**

Run a quick check inspecting `dist/index.html` and gzipped asset sizes:
- Assert `dist/index.html` contains **ZERO** `<link rel="modulepreload">` referencing `three-vendor` or `WorldCanvas`.
- Assert `dist/index.html` uses `/mmsmart-3d/favicon.svg` and zero external Google Fonts URLs.
- Compute gzip sizes (`gzip -c <file> | wc -c`):
  - Initial UI Shell (`index.html` + `index.css` + `index-*.js` + `react-vendor-*.js` + `motion-vendor-*.js`, excluding `.woff2`): **`≤ 160 KB`** (`163,840` bytes).
  - `three-vendor-*.js`: **`≤ 260 KB`** (`266,240` bytes).
  - Lazy 3D world (`WorldCanvas-*.js` + lazy scene chunks): **`≤ 100 KB`** (`102,400` bytes).
- If any budget is exceeded or `three-vendor` leaks into `index.js`, trace the offending import, fix it, and re-run Step 1 & Step 2.

- [ ] **Step 3: Run scripted Headless Chrome Visual & Interactive QA against `vite preview`**

Start `VITE_BASE_PATH="/mmsmart-3d/" npx vite preview --port 4173 --strictPort` and run Headless Chrome / Playwright verification on `http://localhost:4173/mmsmart-3d/`:
1. **Desktop `1440×900`:**
   - Capture screenshots of Acts 1–6 (including Act 3 assembled at `0.46` and `CM9` Exploded View at `0.50`, Act 5 `leak` scenario with macro `WLS4` podium + closed `90°` valve, and active «Осмотреть 3D» mode).
   - Assert: `0` console errors, `0` uncaught page errors, `0` failed/404 network requests, `scrollWidth <= 1440`, `window.__MMSMART_QA__.getDrawCalls() <= 100` across all 6 acts.
   - Verify `RU → EN` toggle updates UI & persists across `page.reload()`.
   - Verify direct click on 3D `MiMiPanel` screen changes scenario; «Осмотреть 3D» hides HUD cards + locks `body.overflow === 'hidden'`, and pressing `Escape` restores both.
   - Verify Act 6 configurator updates estimate & BOM live and submits demo form returning `/^MM-2026-\d{4}$/`.
2. **Compact Desktop `1024×768`:**
   - Capture Acts 1, 3, 4, 5, 6; confirm header does not wrap/overflow, top of DIN cabinet clears 64px header, Act 3 door and Act 4 switch/phone are unclipped and not overlapped by HUD cards.
3. **Mobile `390×844`:**
   - Capture Acts 1, 3, 4, 5, 6; confirm `window.__MMSMART_QA__.getCameraFov()` is in `[58, 62]`, focal object fits inside upper `0..44svh`, WLS4 podium is legible, Scenario Bar is accessible, and `scrollWidth <= 390`.
4. **Edge Modes:**
   - `prefers-reduced-motion: reduce`: renders cleanly with `0` errors.
   - **WebGL disabled** (`--disable-webgl` or stubbing `HTMLCanvasElement.prototype.getContext = () => null`): renders `<ArchitecturalFallbackSvg />` reacting to all 5 scenarios, full calculator/form works with `0` console errors.
- Inspect every captured screenshot visually; fix any framing, contrast, clipping, or overlap defect and re-verify.

- [ ] **Step 4: Independent cross-review, merge to `main`, and deploy to GitHub Pages**

- Run an independent review of `git diff main...feat/mmsmart-3d-site` against the spec, Global Constraints, and Review Focus #1–#5.
- Address any review findings, re-run `npm run typecheck && npm run test && VITE_BASE_PATH="/mmsmart-3d/" npm run build`.
- Merge `feat/mmsmart-3d-site` into `main` (fast-forward or clean merge commit).
- Configure/verify remote `arsyaCRK/mmsmart-3d` and push `main`; confirm GitHub Actions `.github/workflows/deploy.yml` runs green and `https://arsyacrk.github.io/mmsmart-3d/` serves HTTP 200.

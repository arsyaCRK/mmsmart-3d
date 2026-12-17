import { useSyncExternalStore } from 'react';
import { SCENARIOS } from '../data/scenarios';
import type {
  ActId,
  Cm9ExplodeMode,
  ConfiguratorState,
  HardwareId,
  LivingRoomLayerId,
  PropertyType,
  ScenarioId,
  SubsystemKey,
  WorldStoreState,
} from '../types/domain';

function createInitialState(): WorldStoreState {
  return {
    scenario: 'evening',
    dimmerLevel: SCENARIOS.evening.defaultDimmer,
    inspectMode: false,
    cm9ExplodeMode: 'auto',
    cm9AutoOpen: false,
    activeAct: 1,
    highlightedLayer: null,
    selectedHardware: 'cm9',
    configurator: {
      propertyType: 'penthouse',
      areaSqm: 180,
      subsystems: {
        lighting: true,
        climate: true,
        curtains: true,
        security: true,
        multiroom: false,
        panel: true,
      },
    },
  };
}

let currentState: WorldStoreState = createInitialState();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function updateState(next: WorldStoreState): void {
  currentState = next;
  emit();
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function computeCm9ExplodeFactor(
  scrollProgress: number,
  mode: Cm9ExplodeMode,
): number {
  if (mode === 'open') return 1;
  if (mode === 'closed') return 0;
  if (!Number.isFinite(scrollProgress)) return 0;
  if (scrollProgress <= 0.47 || scrollProgress >= 0.54) return 0;
  if (scrollProgress <= 0.51) {
    return smoothstep(0.47, 0.51, scrollProgress);
  }
  return 1 - smoothstep(0.51, 0.54, scrollProgress);
}

export const worldStore = {
  getState(): WorldStoreState {
    return currentState;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  setScenario(scenario: ScenarioId): void {
    const defaultDimmer = SCENARIOS[scenario].defaultDimmer;
    if (
      currentState.scenario === scenario &&
      currentState.dimmerLevel === defaultDimmer
    ) {
      return;
    }
    updateState({
      ...currentState,
      scenario,
      dimmerLevel: defaultDimmer,
    });
  },

  setDimmerLevel(level: number): void {
    if (!Number.isFinite(level)) return;
    const clamped = Math.min(1.0, Math.max(0.1, level));
    if (Math.abs(clamped - currentState.dimmerLevel) < 1e-4) return;
    updateState({
      ...currentState,
      dimmerLevel: clamped,
    });
  },

  setInspectMode(enabled: boolean): void {
    if (currentState.inspectMode === enabled) return;
    updateState({
      ...currentState,
      inspectMode: enabled,
    });
  },

  toggleInspectMode(): void {
    updateState({
      ...currentState,
      inspectMode: !currentState.inspectMode,
    });
  },

  setCm9ExplodeMode(mode: Cm9ExplodeMode): void {
    if (currentState.cm9ExplodeMode === mode) return;
    updateState({
      ...currentState,
      cm9ExplodeMode: mode,
    });
  },

  setCm9AutoOpen(open: boolean): void {
    const normalized = Boolean(open);
    if (currentState.cm9AutoOpen === normalized) return;
    updateState({
      ...currentState,
      cm9AutoOpen: normalized,
    });
  },

  toggleCm9Explode(scrollProgress = 0.46): void {
    const isCurrentlyOpen =
      computeCm9ExplodeFactor(scrollProgress, currentState.cm9ExplodeMode) >= 0.5;
    updateState({
      ...currentState,
      cm9ExplodeMode: isCurrentlyOpen ? 'closed' : 'open',
    });
  },

  syncCm9AutoReset(scrollProgress: number): void {
    if (currentState.cm9ExplodeMode === 'auto') return;
    if (!Number.isFinite(scrollProgress)) return;
    if (scrollProgress < 0.34 || scrollProgress > 0.58) {
      updateState({
        ...currentState,
        cm9ExplodeMode: 'auto',
      });
    }
  },

  setActiveAct(activeAct: ActId): void {
    if (currentState.activeAct === activeAct) return;
    updateState({
      ...currentState,
      activeAct,
    });
  },

  setHighlightedLayer(highlightedLayer: LivingRoomLayerId | null): void {
    if (currentState.highlightedLayer === highlightedLayer) return;
    updateState({
      ...currentState,
      highlightedLayer,
    });
  },

  setSelectedHardware(selectedHardware: HardwareId): void {
    if (currentState.selectedHardware === selectedHardware) return;
    updateState({
      ...currentState,
      selectedHardware,
    });
  },

  setPropertyType(propertyType: PropertyType): void {
    if (currentState.configurator.propertyType === propertyType) return;
    const nextConfig: ConfiguratorState = {
      ...currentState.configurator,
      propertyType,
    };
    updateState({
      ...currentState,
      configurator: nextConfig,
    });
  },

  setAreaSqm(areaSqm: number): void {
    if (!Number.isFinite(areaSqm)) return;
    const clamped = Math.min(500, Math.max(40, Math.round(areaSqm)));
    if (currentState.configurator.areaSqm === clamped) return;
    updateState({
      ...currentState,
      configurator: {
        ...currentState.configurator,
        areaSqm: clamped,
      },
    });
  },

  toggleSubsystem(key: SubsystemKey): void {
    const currentSubs = currentState.configurator.subsystems;
    const isCurrentlyOn = currentSubs[key];
    if (isCurrentlyOn) {
      const activeCount = Object.values(currentSubs).filter(Boolean).length;
      if (activeCount <= 1) {
        return;
      }
    }
    updateState({
      ...currentState,
      configurator: {
        ...currentState.configurator,
        subsystems: {
          ...currentSubs,
          [key]: !isCurrentlyOn,
        },
      },
    });
  },

  reset(): void {
    updateState(createInitialState());
  },
};

export function useWorldState<T>(selector: (state: WorldStoreState) => T): T {
  return useSyncExternalStore(
    worldStore.subscribe,
    () => selector(worldStore.getState()),
    () => selector(worldStore.getState()),
  );
}

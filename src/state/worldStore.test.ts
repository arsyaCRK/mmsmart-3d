import { beforeEach, describe, expect, it } from 'vitest';
import { computeCm9ExplodeFactor, worldStore } from './worldStore';

describe('worldStore', () => {
  beforeEach(() => {
    worldStore.reset();
  });

  it('initializes with Architectural Twilight evening scenario and 0.72 dimmer', () => {
    const state = worldStore.getState();
    expect(state.scenario).toBe('evening');
    expect(state.dimmerLevel).toBe(0.72);
    expect(state.inspectMode).toBe(false);
    expect(state.cm9ExplodeMode).toBe('auto');
    expect(state.cm9AutoOpen).toBe(false);
    expect(state.activeAct).toBe(1);
    expect(state.selectedHardware).toBe('cm9');
  });

  it('updates dimmerLevel to scenario default on setScenario and clamps manual dimmer to [0.1, 1.0]', () => {
    worldStore.setScenario('cinema');
    expect(worldStore.getState().scenario).toBe('cinema');
    expect(worldStore.getState().dimmerLevel).toBe(0.25);

    worldStore.setDimmerLevel(0.01);
    expect(worldStore.getState().dimmerLevel).toBe(0.1);

    worldStore.setDimmerLevel(1.8);
    expect(worldStore.getState().dimmerLevel).toBe(1.0);

    worldStore.setDimmerLevel(Number.NaN);
    expect(worldStore.getState().dimmerLevel).toBe(1.0);
  });

  it('blocks unchecking the last active subsystem so at least one remains true', () => {
    worldStore.toggleSubsystem('lighting');
    worldStore.toggleSubsystem('climate');
    worldStore.toggleSubsystem('curtains');
    worldStore.toggleSubsystem('panel');
    // Only security should remain active now
    expect(worldStore.getState().configurator.subsystems).toEqual({
      lighting: false,
      climate: false,
      curtains: false,
      security: true,
      multiroom: false,
      panel: false,
    });

    // Attempting to uncheck the last active subsystem must be ignored
    worldStore.toggleSubsystem('security');
    expect(worldStore.getState().configurator.subsystems.security).toBe(true);

    const activeCount = Object.values(worldStore.getState().configurator.subsystems).filter(Boolean).length;
    expect(activeCount).toBeGreaterThanOrEqual(1);
  });

  it('computes CM9 explode factor across auto ramp and manual overrides', () => {
    expect(computeCm9ExplodeFactor(0.46, 'auto')).toBe(0);
    expect(computeCm9ExplodeFactor(0.47, 'auto')).toBe(0);
    const mid = computeCm9ExplodeFactor(0.49, 'auto');
    expect(mid).toBeGreaterThan(0.2);
    expect(mid).toBeLessThan(0.8);
    expect(computeCm9ExplodeFactor(0.51, 'auto')).toBeGreaterThanOrEqual(0.95);
    expect(computeCm9ExplodeFactor(0.54, 'auto')).toBe(0);
    expect(computeCm9ExplodeFactor(0.60, 'auto')).toBe(0);

    expect(computeCm9ExplodeFactor(0.10, 'open')).toBe(1);
    expect(computeCm9ExplodeFactor(0.51, 'closed')).toBe(0);
  });

  it('auto-resets cm9ExplodeMode to auto when scroll leaves [0.34, 0.58]', () => {
    worldStore.setCm9ExplodeMode('open');
    worldStore.syncCm9AutoReset(0.48);
    expect(worldStore.getState().cm9ExplodeMode).toBe('open');

    worldStore.syncCm9AutoReset(0.30);
    expect(worldStore.getState().cm9ExplodeMode).toBe('auto');

    worldStore.setCm9ExplodeMode('closed');
    worldStore.syncCm9AutoReset(0.62);
    expect(worldStore.getState().cm9ExplodeMode).toBe('auto');
  });

  it('tracks cm9AutoOpen and notifies subscribers only when the boolean value changes', () => {
    let calls = 0;
    const unsubscribe = worldStore.subscribe(() => {
      calls += 1;
    });

    worldStore.setCm9AutoOpen(false);
    expect(calls).toBe(0);
    expect(worldStore.getState().cm9AutoOpen).toBe(false);

    worldStore.setCm9AutoOpen(true);
    expect(calls).toBe(1);
    expect(worldStore.getState().cm9AutoOpen).toBe(true);

    worldStore.setCm9AutoOpen(true);
    expect(calls).toBe(1);

    worldStore.setCm9AutoOpen(false);
    expect(calls).toBe(2);
    expect(worldStore.getState().cm9AutoOpen).toBe(false);

    unsubscribe();
  });

  it('notifies subscribers on state change and supports unsubscribing', () => {
    let calls = 0;
    const unsubscribe = worldStore.subscribe(() => {
      calls += 1;
    });

    worldStore.setInspectMode(true);
    expect(calls).toBe(1);
    expect(worldStore.getState().inspectMode).toBe(true);

    unsubscribe();
    worldStore.toggleInspectMode();
    expect(calls).toBe(1);
    expect(worldStore.getState().inspectMode).toBe(false);
  });
});

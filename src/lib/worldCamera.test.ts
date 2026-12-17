import { describe, expect, it } from 'vitest';
import { ACT_STOP_PROGRESS, ACTS_META } from '../data/acts';
import type { Vec3Tuple } from '../types/domain';
import { evaluateCamera, getActCameraPivot } from './worldCamera';

function dist3(a: Vec3Tuple, b: Vec3Tuple): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Math.hypot(dx, dy, dz);
}

describe('worldCamera', () => {
  const aspects = [1.6, 1.333, 0.462] as const;

  it('produces finite, smooth poses without slab intersection across p in [0, 1] for desktop, tablet, and mobile', () => {
    for (const aspect of aspects) {
      let prevPos: Vec3Tuple | null = null;
      let maxStep = 0;

      for (let i = 0; i <= 100; i += 1) {
        const p = i / 100;
        const pose = evaluateCamera(p, aspect);

        for (const v of [...pose.position, ...pose.lookAt, pose.fov, pose.framingOffsetX, pose.mobilePullback]) {
          expect(Number.isFinite(v)).toBe(true);
        }

        if (prevPos) {
          const step = dist3(prevPos, pose.position);
          maxStep = Math.max(maxStep, step);
        }
        prevPos = pose.position;

        // No Act 3 -> Act 4 floor slab intersection inside facade (Z < 5.0 when |y| < 0.6)
        if (p >= 0.51 && p <= 0.59 && Math.abs(pose.position[1]) < 0.6) {
          expect(pose.position[2]).toBeGreaterThanOrEqual(5.0);
        }
      }

      // Bounded camera jump per 0.01 scroll step
      expect(maxStep).toBeLessThan(aspect < 0.85 ? 5.5 : 3.2);
    }
  });

  it('holds Act 3 dwell plateau across p in [0.44, 0.51] with drift <= 0.25m', () => {
    const anchor = evaluateCamera(0.46, 1.6);
    for (let i = 44; i <= 51; i += 1) {
      const p = i / 100;
      const pose = evaluateCamera(p, 1.6);
      expect(dist3(anchor.position, pose.position)).toBeLessThanOrEqual(0.25);
    }
  });

  it('applies correct framingOffsetX signs on 1440x900, scales down on 1024x768, and zeros on portrait mobile', () => {
    const expectedSigns = [-1, 1, -1, 1, -1, -1] as const;

    ACT_STOP_PROGRESS.forEach((stopP, idx) => {
      const desktop = evaluateCamera(stopP, 1.6);
      const compact = evaluateCamera(stopP, 1.333);
      const mobile = evaluateCamera(stopP, 0.462);

      expect(Math.sign(desktop.framingOffsetX)).toBe(expectedSigns[idx]);
      expect(Math.abs(compact.framingOffsetX)).toBeLessThan(Math.abs(desktop.framingOffsetX));
      expect(Math.abs(compact.framingOffsetX)).toBeGreaterThan(0);

      expect(mobile.isMobile).toBe(true);
      expect(mobile.framingOffsetX).toBe(0);
      expect(mobile.fov).toBeGreaterThanOrEqual(58);
      expect(mobile.fov).toBeLessThanOrEqual(62);
      expect(mobile.mobilePullback).toBeGreaterThanOrEqual(1.75);
    });
  });

  it('sanitizes degenerate out-of-range progress and aspect <= 0 / NaN without NaN output', () => {
    const poses = [
      evaluateCamera(-0.5, 0),
      evaluateCamera(1.8, Number.NaN),
      evaluateCamera(Number.NaN, -1.5),
      evaluateCamera(0.5, Number.POSITIVE_INFINITY),
    ];

    for (const pose of poses) {
      for (const v of [...pose.position, ...pose.lookAt, pose.fov, pose.framingOffsetX, pose.mobilePullback]) {
        expect(Number.isFinite(v)).toBe(true);
      }
      expect(pose.fov).toBeGreaterThan(20);
      expect(pose.fov).toBeLessThan(90);
    }
  });

  it('aligns calibrated act stops to real Blender villa/hardware coordinates and keeps Act 3->4 outside facade', () => {
    const expectVec3Close = (actual: Vec3Tuple, expected: Vec3Tuple, digits = 2) => {
      expect(actual[0]).toBeCloseTo(expected[0], digits);
      expect(actual[1]).toBeCloseTo(expected[1], digits);
      expect(actual[2]).toBeCloseTo(expected[2], digits);
    };

    const act1 = evaluateCamera(0.0, 1.6);
    const act2 = evaluateCamera(0.27, 1.6);
    const act3 = evaluateCamera(0.46, 1.6);
    const wp34 = evaluateCamera(0.55, 1.6);
    const act4 = evaluateCamera(0.64, 1.6);
    const act5 = evaluateCamera(0.79, 1.6);
    const act6 = evaluateCamera(0.94, 1.6);

    expectVec3Close(act1.position, [11.2, 4.4, 15.6]);
    expectVec3Close(act2.position, [-1.2, 1.95, 5.2]);
    // Act 3 aligned directly in front of DIN_ORIGIN = (4.50, -1.30, 1.80)
    expectVec3Close(act3.position, [4.5, -1.25, 5.95]);
    // Act 3 -> Act 4 waypoint clears the front facade at Z >= 6.0 before descending/entering
    expect(wp34.position[2]).toBeGreaterThanOrEqual(6.0);
    // Act 4 aligned directly in front of MiMiPanel_Mount = (4.05, 1.80, 0.16)
    expectVec3Close(act4.position, [4.05, 1.8, 3.45]);
    expect(act4.framingOffsetX).toBeGreaterThanOrEqual(0.6);
    expectVec3Close(act5.position, [-6.5, 6.2, 13.8]);
    expectVec3Close(act6.position, [-10.5, 7.6, 15.0]);
  });

  it('returns the matching act camera pivot for all 6 acts', () => {
    for (const act of ACTS_META) {
      expect(getActCameraPivot(act.id)).toEqual(act.pivot);
    }
  });
});

import { ACTS_META } from '../data/acts';
import type { ActId, CameraPose, Vec3Tuple } from '../types/domain';

interface CameraKnot {
  readonly progress: number;
  readonly pos: Vec3Tuple;
  readonly lookAt: Vec3Tuple;
  readonly baseFramingOffsetX: number;
  readonly baseFov: number;
  readonly mobilePullback: number;
}

// Piecewise-reparameterized spline knots aligned to ACT_STOP_PROGRESS:
// [0.00, 0.27, 0.46, 0.64, 0.79, 0.94] + intermediate waypoints + Act 3 dwell plateau (0.44..0.51)
const CAMERA_KNOTS: readonly CameraKnot[] = [
  {
    progress: 0.0,
    pos: [10.2, 4.6, 15.8],
    lookAt: [0.0, 2.0, 0.2],
    baseFramingOffsetX: -2.6,
    baseFov: 42,
    mobilePullback: 1.95,
  },
  {
    progress: 0.17,
    pos: [4.2, 3.1, 11.4],
    lookAt: [-1.4, 1.95, -0.2],
    baseFramingOffsetX: -0.4,
    baseFov: 43,
    mobilePullback: 1.85,
  },
  {
    progress: 0.27,
    pos: [-0.4, 2.15, 7.2],
    lookAt: [-2.3, 1.85, -0.6],
    baseFramingOffsetX: 1.45,
    baseFov: 44,
    mobilePullback: 1.75,
  },
  {
    progress: 0.35,
    pos: [2.8, 0.35, 8.2],
    lookAt: [1.8, -0.1, 1.4],
    baseFramingOffsetX: 0.2,
    baseFov: 42,
    mobilePullback: 1.85,
  },
  {
    progress: 0.44,
    pos: [4.43, -1.38, 6.99],
    lookAt: [4.4, -1.55, 2.35],
    baseFramingOffsetX: -0.82,
    baseFov: 40,
    mobilePullback: 1.9,
  },
  {
    progress: 0.46,
    pos: [4.4, -1.4, 6.95],
    lookAt: [4.4, -1.55, 2.35],
    baseFramingOffsetX: -0.82,
    baseFov: 40,
    mobilePullback: 1.9,
  },
  {
    progress: 0.51,
    pos: [4.37, -1.41, 6.92],
    lookAt: [4.4, -1.55, 2.35],
    baseFramingOffsetX: -0.82,
    baseFov: 40,
    mobilePullback: 1.9,
  },
  {
    progress: 0.54,
    pos: [4.4, 1.4, 6.6],
    lookAt: [4.2, 1.1, 1.2],
    baseFramingOffsetX: -0.15,
    baseFov: 40,
    mobilePullback: 1.85,
  },
  {
    progress: 0.64,
    pos: [4.05, 1.88, 2.45],
    lookAt: [4.05, 1.85, 0.0],
    baseFramingOffsetX: 0.46,
    baseFov: 40,
    mobilePullback: 1.8,
  },
  {
    progress: 0.71,
    pos: [-1.6, 4.9, 8.8],
    lookAt: [2.2, 1.4, 0.5],
    baseFramingOffsetX: -0.9,
    baseFov: 41,
    mobilePullback: 1.82,
  },
  {
    progress: 0.79,
    pos: [-7.8, 7.2, 13.4],
    lookAt: [0.8, 1.0, 1.0],
    baseFramingOffsetX: -2.3,
    baseFov: 42,
    mobilePullback: 1.85,
  },
  {
    progress: 0.86,
    pos: [1.6, 8.2, 14.2],
    lookAt: [0.4, 1.5, 0.4],
    baseFramingOffsetX: -2.6,
    baseFov: 42,
    mobilePullback: 1.95,
  },
  {
    progress: 0.94,
    pos: [10.6, 8.6, 12.8],
    lookAt: [0.0, 1.9, 0.0],
    baseFramingOffsetX: -2.8,
    baseFov: 42,
    mobilePullback: 2.05,
  },
  {
    progress: 1.0,
    pos: [11.1, 8.8, 12.5],
    lookAt: [0.0, 1.9, 0.0],
    baseFramingOffsetX: -2.8,
    baseFov: 42,
    mobilePullback: 2.05,
  },
] as const;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function add3(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub3(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale3(v: Vec3Tuple, s: number): Vec3Tuple {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function distSq3(a: Vec3Tuple, b: Vec3Tuple): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return dx * dx + dy * dy + dz * dz;
}

function len3(v: Vec3Tuple): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function normalize3(v: Vec3Tuple, fallback: Vec3Tuple): Vec3Tuple {
  const l = len3(v);
  if (l < 1e-6) return fallback;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function cross3(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function evalNonuniformCatmullRomAxis(
  x0: number,
  x1: number,
  x2: number,
  x3: number,
  dt0: number,
  dt1: number,
  dt2: number,
  u: number,
): number {
  let t1 = (x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1;
  let t2 = (x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2;

  t1 *= dt1;
  t2 *= dt1;

  const c0 = x1;
  const c1 = t1;
  const c2 = -3 * x1 + 3 * x2 - 2 * t1 - t2;
  const c3 = 2 * x1 - 2 * x2 + t1 + t2;

  const u2 = u * u;
  const u3 = u2 * u;
  return c0 + c1 * u + c2 * u2 + c3 * u3;
}

function sampleCentripetalSpline(
  points: readonly Vec3Tuple[],
  segmentIndex: number,
  u: number,
): Vec3Tuple {
  const lastIndex = points.length - 1;
  const i = clamp(segmentIndex, 0, lastIndex - 1);

  const p1 = points[i];
  const p2 = points[i + 1];
  const p0 = i > 0 ? points[i - 1] : sub3(scale3(p1, 2), p2);
  const p3 = i + 2 <= lastIndex ? points[i + 2] : sub3(scale3(p2, 2), p1);

  const dt0 = Math.max(1e-4, Math.pow(distSq3(p0, p1), 0.25));
  const dt1 = Math.max(1e-4, Math.pow(distSq3(p1, p2), 0.25));
  const dt2 = Math.max(1e-4, Math.pow(distSq3(p2, p3), 0.25));

  return [
    evalNonuniformCatmullRomAxis(p0[0], p1[0], p2[0], p3[0], dt0, dt1, dt2, u),
    evalNonuniformCatmullRomAxis(p0[1], p1[1], p2[1], p3[1], dt0, dt1, dt2, u),
    evalNonuniformCatmullRomAxis(p0[2], p1[2], p2[2], p3[2], dt0, dt1, dt2, u),
  ];
}

const POS_POINTS: readonly Vec3Tuple[] = CAMERA_KNOTS.map((k) => k.pos);
const LOOK_POINTS: readonly Vec3Tuple[] = CAMERA_KNOTS.map((k) => k.lookAt);

function locateSegment(p: number): { index: number; localU: number } {
  const lastIdx = CAMERA_KNOTS.length - 2;
  for (let i = 0; i <= lastIdx; i += 1) {
    const k0 = CAMERA_KNOTS[i];
    const k1 = CAMERA_KNOTS[i + 1];
    if (p <= k1.progress || i === lastIdx) {
      const span = k1.progress - k0.progress;
      const localU = span > 1e-6 ? clamp((p - k0.progress) / span, 0, 1) : 0;
      return { index: i, localU };
    }
  }
  return { index: lastIdx, localU: 1 };
}

export function evaluateCamera(progress: number, aspect: number): CameraPose {
  const p = Number.isFinite(progress) ? clamp(progress, 0, 1) : 0;
  const safeAspect = Number.isFinite(aspect) && aspect > 0.2 ? aspect : 1.6;

  const { index, localU } = locateSegment(p);
  const k0 = CAMERA_KNOTS[index];
  const k1 = CAMERA_KNOTS[index + 1];

  const basePos = sampleCentripetalSpline(POS_POINTS, index, localU);
  const baseLookAt = sampleCentripetalSpline(LOOK_POINTS, index, localU);

  const baseFramingOffsetX = lerp(k0.baseFramingOffsetX, k1.baseFramingOffsetX, localU);
  const baseFov = lerp(k0.baseFov, k1.baseFov, localU);
  const baseMobilePullback = lerp(k0.mobilePullback, k1.mobilePullback, localU);

  const isMobile = safeAspect < 0.85;

  if (!isMobile) {
    const aspectScale = clamp((safeAspect - 1.0) / 0.6, 0, 1);
    const framingOffsetX = baseFramingOffsetX * aspectScale;
    const forward = normalize3(sub3(baseLookAt, basePos), [0, 0, -1]);
    const cameraRight = normalize3(cross3(forward, [0, 1, 0]), [1, 0, 0]);
    const lookAt = add3(baseLookAt, scale3(cameraRight, framingOffsetX));

    return {
      position: basePos,
      lookAt,
      fov: baseFov,
      framingOffsetX,
      isMobile: false,
      mobilePullback: 1,
    };
  }

  const mobileBlend = 1 - clamp((safeAspect - 0.5) / 0.35, 0, 1);
  const targetMobileFov = clamp(baseFov + 19, 58, 62);
  const fov = lerp(baseFov, targetMobileFov, mobileBlend);
  const effectivePullback = lerp(1, baseMobilePullback, mobileBlend);

  const ray = sub3(basePos, baseLookAt);
  const pulledPos = add3(baseLookAt, scale3(ray, effectivePullback));

  const dist = len3(sub3(pulledPos, baseLookAt));
  const fovRad = (fov * Math.PI) / 180;
  const visibleHeight = 2 * dist * Math.tan(fovRad / 2);
  const lookAt: Vec3Tuple = [
    baseLookAt[0],
    baseLookAt[1] - 0.24 * visibleHeight * mobileBlend,
    baseLookAt[2],
  ];

  return {
    position: pulledPos,
    lookAt,
    fov,
    framingOffsetX: 0,
    isMobile: true,
    mobilePullback: effectivePullback,
  };
}

export function getActCameraPivot(actId: ActId): Vec3Tuple {
  const found = ACTS_META.find((act) => act.id === actId);
  return found ? found.pivot : ACTS_META[0].pivot;
}

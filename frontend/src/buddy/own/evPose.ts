import { EV_BODY, EV_SPOTS, type Vec3 } from './evDims';

/**
 * A pose is one number per channel. Angles are radians; hand targets are
 * torso-space positions that the arm solver reaches for, so a gesture is
 * written as "hand here" and blends as a straight move between two spots.
 * `mugHide` and `laptopHide` (0..1) put a prop away while a hand is needed,
 * `elbowF` and `elbowM` (0..1) push an elbow out to the side.
 * `F` is the free hand (viewer's right, +x), `M` the mug hand.
 */
export const EV_POSE_KEYS = [
  'lift',
  'rootY',
  'rootRx',
  'rootRz',
  'squash',
  'torsoRx',
  'torsoRy',
  'torsoRz',
  'breath',
  'headRx',
  'headRy',
  'headRz',
  'antenna',
  'antennaRz',
  'hairSway',
  'stacheY',
  'bristle',
  'bowRz',
  'handFx',
  'handFy',
  'handFz',
  'handFs',
  'handMx',
  'handMy',
  'handMz',
  'mugTilt',
  'mugHide',
  'laptopHide',
  'laptopTurn',
  'elbowF',
  'elbowM',
  'hipA',
  'kneeA',
  'footA',
  'hipB',
  'kneeB',
  'footB',
  'dim',
] as const;

export type EvPoseKey = (typeof EV_POSE_KEYS)[number];
export type EvPose = Record<EvPoseKey, number>;
export type EvPartialPose = Partial<EvPose>;

/** Standing still, arms down, no mug. */
export const EV_REST_POSE: Readonly<EvPose> = Object.freeze({
  lift: 0,
  rootY: 0,
  rootRx: 0,
  rootRz: 0,
  squash: 0,
  torsoRx: 0,
  torsoRy: 0,
  torsoRz: 0,
  breath: 0,
  headRx: 0,
  headRy: 0,
  headRz: 0,
  antenna: 0,
  antennaRz: 0,
  hairSway: 0,
  stacheY: 0,
  bristle: 0,
  bowRz: 0,
  handFx: EV_SPOTS.handRest[0],
  handFy: EV_SPOTS.handRest[1],
  handFz: EV_SPOTS.handRest[2],
  handFs: 1,
  handMx: -EV_SPOTS.handRest[0],
  handMy: EV_SPOTS.handRest[1],
  handMz: EV_SPOTS.handRest[2],
  mugTilt: 0,
  mugHide: 0,
  laptopHide: 0,
  laptopTurn: 0,
  elbowF: 0,
  elbowM: 0,
  hipA: 0,
  kneeA: 0,
  footA: 0,
  hipB: 0,
  kneeB: 0,
  footB: 0,
  dim: 0,
});

export function clonePose(pose: Readonly<EvPose>): EvPose {
  return { ...pose };
}

export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** 0 below `edge0`, 1 above `edge1`, a smooth S in between. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Ease in and out over 0..1. */
export const ease = (t: number) => smoothstep(0, 1, t);

/** `a` moved toward `b` by `t` (0..1), channel by channel, into `out`. */
export function blendPose(
  a: Readonly<EvPose>,
  b: Readonly<EvPose>,
  t: number,
  out: EvPose = clonePose(a)
): EvPose {
  for (const key of EV_POSE_KEYS) out[key] = lerp(a[key], b[key], t);
  return out;
}

/** Lay the channels a clip sets over `base` with weight `w` (0..1), in place. */
export function overlayPose(base: EvPose, partial: EvPartialPose, w: number): EvPose {
  if (w <= 0) return base;
  for (const key of Object.keys(partial) as EvPoseKey[]) {
    base[key] = lerp(base[key], partial[key] as number, w);
  }
  return base;
}

/** Weighted mean of full poses; weights need not sum to 1. */
export function mixPoses(parts: { pose: Readonly<EvPose>; weight: number }[]): EvPose {
  const out = clonePose(EV_REST_POSE);
  let total = 0;
  for (const part of parts) total += Math.max(0, part.weight);
  if (total <= 0) return out;
  for (const key of EV_POSE_KEYS) {
    let sum = 0;
    for (const part of parts) sum += part.pose[key] * Math.max(0, part.weight);
    out[key] = sum / total;
  }
  return out;
}

/** The largest change of any channel between two poses. */
export function maxPoseDelta(a: Readonly<EvPose>, b: Readonly<EvPose>): number {
  let max = 0;
  for (const key of EV_POSE_KEYS) max = Math.max(max, Math.abs(a[key] - b[key]));
  return max;
}

/**
 * A weight that rises over `fadeIn` seconds from the start and falls over
 * `fadeOut` seconds before the end of a clip `duration` long.
 */
export function envelope(t: number, duration: number, fadeIn: number, fadeOut: number): number {
  if (t <= 0 || t >= duration) return 0;
  return Math.min(smoothstep(0, fadeIn, t), 1 - smoothstep(duration - fadeOut, duration, t));
}

/** Move `value` toward `target` at most `maxStep`. */
export function approach(value: number, target: number, maxStep: number): number {
  const delta = target - value;
  return Math.abs(delta) <= maxStep ? target : value + Math.sign(delta) * maxStep;
}

/** Frame-rate independent smoothing toward `target` (`rate` per second). */
export function damp(value: number, target: number, rate: number, dt: number): number {
  return lerp(value, target, 1 - Math.exp(-rate * dt));
}

/** An angle folded into (-PI, PI]. */
export function wrapAngle(angle: number): number {
  let a = angle % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: Vec3) => Math.sqrt(dot(a, a));

export interface EvArmSolution {
  elbow: Vec3;
  wrist: Vec3;
  /** 1 = natural length; above 1 the arm is stretched to reach. */
  stretch: number;
  /** Length of each bone compared with its natural length (a cartoon arm gives). */
  upperScale: number;
  lowerScale: number;
}

/**
 * Two-bone arm: where the elbow goes for a wrist at `target`. A target out of
 * reach stretches the arm up to `EV_BODY.maxStretch`, then the wrist stops
 * short on the line to the target. `pole` is the side the elbow bends toward.
 */
export function solveArm(
  shoulder: Vec3,
  target: Vec3,
  pole: Vec3,
  upper: number = EV_BODY.upperArm,
  lower: number = EV_BODY.lowerArm,
  maxStretch: number = EV_BODY.maxStretch
): EvArmSolution {
  let to = sub(target, shoulder);
  let d = len(to);
  if (d < 1e-6) {
    to = [0, -1, 0];
    d = 1e-6;
  }
  const dir = mul(to, 1 / d);
  const natural = upper + lower;
  const stretch = clamp(d / (natural * 0.995), 1, maxStretch);
  const a = upper * stretch;
  const b = lower * stretch;
  const reach = clamp(d, Math.abs(a - b) + 1e-4, (a + b) * 0.9999);
  const along = (a * a - b * b + reach * reach) / (2 * reach);
  const out = Math.sqrt(Math.max(0, a * a - along * along));
  let perp = sub(pole, mul(dir, dot(pole, dir)));
  let perpLen = len(perp);
  if (perpLen < 1e-5) {
    perp = sub([0, 0, -1], mul(dir, -dir[2]));
    perpLen = len(perp) || 1;
  }
  perp = mul(perp, 1 / perpLen);
  return {
    elbow: add(shoulder, add(mul(dir, along), mul(perp, out))),
    wrist: add(shoulder, mul(dir, reach)),
    stretch,
    upperScale: stretch,
    lowerScale: stretch,
  };
}

/**
 * Which way the elbow bends for a hand at `target` (torso space). A hanging
 * arm bends back; a hand in front of the chest or across the body needs the
 * elbow out in front, or the forearm would pass through the chest; a hand
 * behind the head needs it well back. `out` (0..1) pushes it to the side.
 */
export function evArmPole(side: 1 | -1, target: Vec3, out = 0): Vec3 {
  const forward = Math.max(smoothstep(0.1, 0.32, target[2]), smoothstep(0.25, 0, target[0] * side));
  const behind = smoothstep(-0.2, -0.42, target[2]);
  const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [
    lerp(a[0], b[0], t),
    lerp(a[1], b[1], t),
    lerp(a[2], b[2], t),
  ];
  let pole: Vec3 = [side * 0.55, -0.75, -0.35];
  pole = mix(pole, [side * 0.95, -0.5, 0.6], forward * (1 - behind));
  pole = mix(pole, [side * 1.0, -0.45, -1.2], behind);
  return [pole[0] + side * 0.9 * out, pole[1] + 0.85 * out * (1 - behind), pole[2]];
}

/**
 * One of his arms solved for a hand target, with the elbow where it belongs.
 * His shoulders sit under the overhang of the case and behind the front of
 * his chest, so two kinds of reach cannot be a plain two-bone bend: a hand
 * across his chest (the elbow goes to the front corner of the torso first)
 * and a hand up at his screen (the elbow goes out in front of the case, then
 * the forearm rises). There the bones stretch to fit, as a cartoon arm does.
 */
export function solveSideArm(side: 1 | -1, target: Vec3, out = 0): EvArmSolution {
  const shoulder: Vec3 = [side * EV_BODY.shoulderX, EV_BODY.shoulderY, 0];
  const base = solveArm(shoulder, target, evArmPole(side, target, out));
  const high = smoothstep(0.72, 0.9, target[1]) * smoothstep(0.3, 0.45, target[2]);
  const across =
    smoothstep(0.36, 0.1, target[0] * side) * smoothstep(0.04, 0.2, target[2]) * (1 - high);
  if (high <= 0 && across <= 0) return base;
  const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [
    lerp(a[0], b[0], t),
    lerp(a[1], b[1], t),
    lerp(a[2], b[2], t),
  ];
  const roundChest: Vec3 = [side * 0.47, 0.27, 0.25];
  const roundCase: Vec3 = [
    lerp(shoulder[0], target[0], 0.35) + side * 0.06,
    0.6,
    Math.max(0.56, target[2] - 0.04),
  ];
  const elbow = mix(mix(base.elbow, roundChest, across), roundCase, high);
  const wrist = mix(base.wrist, target, Math.max(high, across));
  const upperScale = len(sub(elbow, shoulder)) / EV_BODY.upperArm;
  const lowerScale = len(sub(wrist, elbow)) / EV_BODY.lowerArm;
  return { elbow, wrist, stretch: Math.max(upperScale, lowerScale), upperScale, lowerScale };
}

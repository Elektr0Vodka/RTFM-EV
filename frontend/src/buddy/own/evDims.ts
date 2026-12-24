/**
 * ElektroVodka's measurements and the camera, as plain numbers. The model, the
 * clips and the walk planner all read these, so a hand target in a clip, the
 * mesh it has to reach and the spot on the page his knuckle lands on agree.
 *
 * Units: 1 = roughly one head height. Root space: feet at y = 0, +y up, +z
 * toward the viewer, +x to the viewer's right. Torso space: the same axes with
 * the origin at the hips.
 */

export type Vec3 = [number, number, number];

export const EV_BODY = {
  /** Height of the hips above the floor; the torso group's origin. */
  hipY: 0.62,
  /** Top of the case above the floor: the character's nominal height. */
  height: 2.46,
  legX: 0.17,
  hipDrop: 0.1,
  thigh: 0.22,
  shin: 0.22,
  /** Torso space from here on. */
  shoulderX: 0.41,
  shoulderY: 0.54,
  upperArm: 0.3,
  lowerArm: 0.28,
  /** How far a cartoon arm may stretch to reach its target. */
  maxStretch: 1.4,
  neckTopY: 0.8,
  /** Head space (origin at the neck top). */
  caseW: 1.42,
  caseH: 1.04,
  caseD: 0.8,
  caseCentreY: 0.52,
  screenW: 0.92,
  screenH: 0.56,
  screenCentreY: 0.535,
} as const;

/** Spots the clips aim hands at, in torso space, for the +x (free) side. */
export const EV_SPOTS = {
  handRest: [0.52, 0.0, 0.04] as Vec3,
  mugCarry: [-0.5, 0.2, 0.3] as Vec3,
  /** The free hand under an open laptop. */
  laptopCarry: [0.66, 0.08, 0.3] as Vec3,
  bowTie: [0.06, 0.68, 0.34] as Vec3,
  /** Just under the moustache, in front of the chin of the case. */
  sip: [-0.14, 0.62, 0.49] as Vec3,
  screenCentre: [0, EV_BODY.neckTopY + EV_BODY.screenCentreY, EV_BODY.caseD / 2 + 0.07] as Vec3,
} as const;

/**
 * The knock on the glass. On his free side the hand simply comes forward; for
 * something on his other side he turns his shoulders and reaches across, so he
 * can stand beside what he knocks at instead of in front of it. `hand` is in
 * torso space, `twist` is the torso turn that goes with it.
 */
export type EvSide = 1 | -1;
export const EV_TAPS: Record<EvSide, { hand: Vec3; twist: number; headTurn: number }> = {
  [1]: { hand: [0.5, 0.56, 0.86], twist: 0, headTurn: 0 },
  [-1]: { hand: [0.12, 0.58, 0.74], twist: -0.6, headTurn: 0.5 },
};

/** Where the knuckle meets the glass, in root space. */
export function evTapSpot(side: EvSide): Vec3 {
  const { hand, twist } = EV_TAPS[side];
  const s = Math.sin(twist);
  const c = Math.cos(twist);
  return [hand[0] * c + hand[2] * s, hand[1] + EV_BODY.hipY, -hand[0] * s + hand[2] * c];
}

/** The picture frame around him, in units of his nominal height in pixels. */
export const EV_FRAME = {
  widthPerHeight: 1.3,
  heightPerHeight: 1.5,
  /** World height the frame shows at his own depth. */
  viewHeight: 3.55,
  targetY: 1.5,
  fovDeg: 24,
  pitchDeg: 7,
} as const;

const RAD = Math.PI / 180;

export interface EvFrameSize {
  width: number;
  height: number;
}

/** Canvas size (CSS px) for a character that stands `heightPx` tall. */
export function evFrameSize(heightPx: number): EvFrameSize {
  return {
    width: Math.round(heightPx * EV_FRAME.widthPerHeight),
    height: Math.round(heightPx * EV_FRAME.heightPerHeight),
  };
}

/** Camera position and aim in root space. */
export function evCamera(): { position: Vec3; target: Vec3; fovDeg: number; distance: number } {
  const distance = EV_FRAME.viewHeight / 2 / Math.tan((EV_FRAME.fovDeg / 2) * RAD);
  const pitch = EV_FRAME.pitchDeg * RAD;
  return {
    position: [0, EV_FRAME.targetY + distance * Math.sin(pitch), distance * Math.cos(pitch)],
    target: [0, EV_FRAME.targetY, 0],
    fovDeg: EV_FRAME.fovDeg,
    distance,
  };
}

/**
 * Where a root-space point lands in a frame of the given size (px from its top
 * left). The same projection as the three.js camera built from `evCamera()`.
 */
export function evProject(point: Vec3, frame: EvFrameSize): { x: number; y: number } {
  const cam = evCamera();
  const pitch = EV_FRAME.pitchDeg * RAD;
  const s = Math.sin(pitch);
  const c = Math.cos(pitch);
  const vx = point[0] - cam.position[0];
  const vy = point[1] - cam.position[1];
  const vz = point[2] - cam.position[2];
  const up = vy * c - vz * s;
  const depth = -vy * s - vz * c;
  const tan = Math.tan((EV_FRAME.fovDeg / 2) * RAD);
  const aspect = frame.width / frame.height;
  return {
    x: (0.5 + (vx / (depth * tan * aspect)) * 0.5) * frame.width,
    y: (0.5 - (up / (depth * tan)) * 0.5) * frame.height,
  };
}

/** The point between his feet in the frame: the host puts this on his page position. */
export function evFeetPoint(heightPx: number): { x: number; y: number } {
  return evProject([0, 0, 0], evFrameSize(heightPx));
}

/**
 * Where his knuckle touches the glass, relative to the point between his feet
 * (px, +y down), when he stands facing the viewer.
 */
export function evTapOffset(heightPx: number, side: EvSide = 1): { x: number; y: number } {
  const frame = evFrameSize(heightPx);
  const feet = evProject([0, 0, 0], frame);
  const tap = evProject(evTapSpot(side), frame);
  return { x: tap.x - feet.x, y: tap.y - feet.y };
}

/** Pixels per world unit at his own depth. */
export function evPixelsPerUnit(heightPx: number): number {
  return evFrameSize(heightPx).height / EV_FRAME.viewHeight;
}

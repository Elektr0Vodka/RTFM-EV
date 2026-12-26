import { EV_BODY, EV_SPOTS, EV_TAPS, type EvSide } from './evDims';
import type { EvFaceState } from './evFace';
import type { EvProps } from './evOptions';
import { clonePose, EV_REST_POSE, smoothstep, type EvPartialPose, type EvPose } from './evPose';

/**
 * The family's movements, written as functions of time. Nothing is baked: a
 * base state returns a whole pose, an action returns only the channels it
 * drives and the animator fades those in and out over whatever he was doing.
 */

const TAU = Math.PI * 2;

/** A short bump around `at`, 1 at its peak. */
const pulse = (t: number, at: number, width: number) => Math.exp(-(((t - at) / width) ** 2));

/** A span that is 1 between `from` and `to`, with soft edges of `edge` seconds. */
const span = (t: number, from: number, to: number, edge = 0.15) =>
  smoothstep(from, from + edge, t) * (1 - smoothstep(to - edge, to, t));

function easeOutBack(x: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const k = Math.max(0, Math.min(1, x)) - 1;
  return 1 + c3 * k * k * k + c1 * k * k;
}

/** What he carries: it decides where his hands are when he just stands. */
export type EvCarry = Pick<EvProps, 'mug' | 'item'>;

function standing(carry: EvCarry): EvPose {
  const pose = clonePose(EV_REST_POSE);
  if (carry.mug) {
    [pose.handMx, pose.handMy, pose.handMz] = EV_SPOTS.mugCarry;
  }
  if (carry.item) {
    [pose.handFx, pose.handFy, pose.handFz] = EV_SPOTS.laptopCarry;
  }
  return pose;
}

/** Standing: breathing and a slow sway, both scaled by `live` (0 = stock-still). */
export function idlePose(t: number, carry: EvCarry, live: number): EvPose {
  const pose = standing(carry);
  const breath = Math.sin((t * TAU) / 3.8) * live;
  pose.breath = breath;
  pose.torsoRz = 0.012 * Math.sin((t * TAU) / 7.3) * live;
  pose.headRz = -0.014 * Math.sin((t * TAU) / 7.3 + 0.6) * live;
  pose.headRx = 0.012 * breath;
  pose.handFy += 0.008 * breath;
  pose.handMy += 0.006 * breath;
  pose.hairSway = 0.05 * Math.sin((t * TAU) / 5.1) * live;
  return pose;
}

/**
 * One walk cycle at `phase` (radians, two steps per turn). `hurry` (0..1)
 * lengthens the stride and leans him forward when he covers more ground than
 * his legs honestly could.
 */
export function walkPose(phase: number, carry: EvCarry, hurry = 0): EvPose {
  const pose = standing(carry);
  const { mug } = carry;
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  const stride = 0.58 + 0.22 * hurry;
  pose.hipA = stride * s;
  pose.hipB = -stride * s;
  pose.kneeA = 0.85 * Math.max(0, c);
  pose.kneeB = 0.85 * Math.max(0, -c);
  pose.footA = 0.28 * Math.max(0, s);
  pose.footB = 0.28 * Math.max(0, -s);
  pose.rootY = 0.035 * (Math.abs(c) - 0.6) * (1 + hurry);
  pose.rootRx = 0.06 + 0.1 * hurry;
  pose.rootRz = 0.028 * c;
  pose.torsoRy = -0.12 * s;
  pose.headRy = 0.07 * s;
  pose.headRx = -0.03;
  pose.headRz = -0.02 * c;
  const swing = 0.2 + 0.1 * hurry;
  if (carry.item) {
    pose.handFy += 0.014 * Math.abs(c);
    pose.handFz -= 0.02 * s;
  } else {
    pose.handFz -= swing * s;
    pose.handFy += 0.06 * Math.abs(s);
  }
  if (mug) {
    // The mug is carried level: a small bob, no swing.
    pose.handMy += 0.014 * Math.abs(c);
    pose.handMz += 0.025 * s;
  } else {
    pose.handMz += swing * s;
    pose.handMy += 0.06 * Math.abs(s);
  }
  pose.hairSway = 0.35 * s;
  pose.antennaRz = 0.09 * c;
  pose.stacheY = 0.012 * Math.abs(c);
  return pose;
}

/** Asleep on his feet: head down, slow deep breaths (scaled by `live`). */
export function sleepPose(t: number, carry: EvCarry, live: number): EvPose {
  const pose = standing(carry);
  const { mug } = carry;
  const breath = Math.sin((t * TAU) / 5.6) * live;
  pose.breath = 1.5 * breath;
  pose.headRx = 0.4 + 0.025 * breath;
  pose.headRz = -0.1;
  pose.torsoRx = 0.1;
  pose.rootY = -0.03;
  pose.antennaRz = -0.22;
  pose.hairSway = -0.2;
  pose.handFy -= 0.03;
  if (mug) {
    pose.handMy -= 0.12;
    pose.handMz -= 0.08;
    pose.mugTilt = 0.22;
  }
  pose.dim = 0.5;
  return pose;
}

/**
 * Sitting in a seat: thighs forward, shins down, hands on the armrests or the
 * mug in his lap. For a host that puts him on a chair (the Cockpit); nothing in
 * the animator uses it, so a buddy on the page never sits. What he carries on
 * his free hand is put away while he sits.
 */
export function seatedPose(t: number, carry: EvCarry, live: number): EvPose {
  const pose = standing(carry);
  const breath = Math.sin((t * TAU) / 4.2) * live;
  pose.breath = breath;
  pose.hipA = 1.46;
  pose.hipB = 1.46;
  pose.kneeA = 1.42;
  pose.kneeB = 1.42;
  // Settled into the cushion, leaning back a little.
  pose.rootY = -0.07;
  pose.rootRx = -0.05;
  pose.torsoRx = -0.02 + 0.006 * breath;
  pose.torsoRz = 0.008 * Math.sin((t * TAU) / 8.1) * live;
  pose.headRz = -0.012 * Math.sin((t * TAU) / 8.1 + 0.6) * live;
  pose.headRx = 0.01 * breath;
  pose.hairSway = 0.05 * Math.sin((t * TAU) / 5.1) * live;
  pose.laptopHide = 1;
  pose.handFx = 0.57;
  pose.handFy = 0.13 + 0.006 * breath;
  pose.handFz = 0.24;
  if (carry.mug) {
    pose.handMx = -0.34;
    pose.handMy = 0.16 + 0.005 * breath;
    pose.handMz = 0.34;
  } else {
    pose.handMx = -0.57;
    pose.handMy = 0.13 + 0.006 * breath;
    pose.handMz = 0.24;
  }
  return pose;
}

/** Nodded off in the seat: head forward and to one side, slow deep breaths. */
export function seatedSleepPose(t: number, carry: EvCarry, live: number): EvPose {
  const pose = seatedPose(0, carry, 0);
  const breath = Math.sin((t * TAU) / 5.6) * live;
  pose.breath = 1.5 * breath;
  pose.headRx = 0.34 + 0.03 * breath;
  pose.headRz = -0.2 - 0.01 * breath;
  pose.headRy = 0.06;
  pose.torsoRx = 0.06;
  pose.torsoRz = -0.03;
  pose.antennaRz = -0.26;
  pose.hairSway = -0.2;
  if (carry.mug) pose.mugTilt = 0.18;
  pose.dim = 0.5;
  return pose;
}

export interface EvClipParams {
  mug: boolean;
  /** Something is carried on the free hand. */
  item: boolean;
  /** `point`: direction on the page, x to the right, y up, length 1. */
  dirX?: number;
  dirY?: number;
  /** `tap`: which side of him the glass is knocked on (1 = his free side). */
  side?: EvSide;
  /** `antenna`, `type`, `fistPump`: what the screen says meanwhile. */
  text?: string;
}

export interface EvClip {
  duration: number;
  fadeIn: number;
  fadeOut: number;
  /** Without this prop the action is not available. */
  needs?: keyof EvProps;
  sample(t: number, params: EvClipParams): EvPartialPose;
  /** What his screen shows during the action; null leaves the face alone. */
  face?(t: number, params: EvClipParams): EvFaceState | null;
  /** Moments (seconds) his knuckle meets the glass. */
  knocks?: readonly number[];
}

const TAP_KNOCKS = [0.66, 0.98, 1.3] as const;

export const EV_ACTIONS = {
  /** Knock on the inside of the viewer's screen with one knuckle. */
  tap: {
    duration: 2.0,
    fadeIn: 0.34,
    fadeOut: 0.42,
    knocks: TAP_KNOCKS,
    sample(t, params) {
      const hit = Math.max(...TAP_KNOCKS.map((at) => pulse(t, at, 0.06)));
      const { hand, twist, headTurn } = EV_TAPS[params.side ?? 1];
      const [x, y, z] = hand;
      return {
        torsoRy: twist,
        headRy: headTurn,
        handFx: x,
        handFy: y - 0.05 * hit,
        handFz: z - 0.3 * (1 - hit),
        handFs: 1.28 + 0.1 * hit,
        laptopHide: 1,
        torsoRx: 0.1 + 0.02 * hit,
        rootRx: 0.04,
        headRz: 0.09,
        headRx: 0.05,
        hairSway: 0.1 * hit,
      };
    },
  },
  /** Point at something on the page. */
  point: {
    duration: 2.1,
    fadeIn: 0.36,
    fadeOut: 0.42,
    sample(t, params) {
      const dx = params.dirX ?? 1;
      const dy = params.dirY ?? 0;
      const across = dx < -0.25;
      const jab = 0.03 * pulse(t, 0.55, 0.1);
      return {
        // Upward the hand goes out past the side of the case, not into it.
        handFx: EV_BODY.shoulderX + dx * (0.64 + jab) + 0.45 * Math.max(0, dy),
        handFy: EV_BODY.shoulderY + dy * (0.64 + jab),
        handFz: across ? 0.44 : 0.26,
        handFs: 1.1,
        laptopHide: 1,
        headRy: dx * 0.34,
        headRx: -dy * 0.2,
        torsoRy: dx * 0.14,
      };
    },
  },
  /** A sip from the mug. */
  sip: {
    duration: 2.7,
    fadeIn: 0.55,
    fadeOut: 0.6,
    needs: 'mug',
    sample(t) {
      const drink = span(t, 0.55, 1.95, 0.3);
      const [x, y, z] = EV_SPOTS.sip;
      return {
        handMx: x,
        handMy: y,
        handMz: z,
        mugTilt: 0.8 * drink,
        headRx: -0.13 * drink,
        stacheY: 0.03 * drink,
      };
    },
    face(t) {
      return t > 0.7 && t < 1.95 ? { expr: 'idle', blink: true } : null;
    },
  },
  /** Straighten the bow tie. */
  bowtie: {
    duration: 2.1,
    fadeIn: 0.42,
    fadeOut: 0.45,
    needs: 'bowTie',
    sample(t) {
      const fuss = span(t, 0.55, 1.5, 0.12);
      const wiggle = Math.sin((t - 0.55) * TAU * 3.2) * fuss;
      const [x, y, z] = EV_SPOTS.bowTie;
      return {
        handFx: x + 0.025 * wiggle,
        handFy: y,
        handFz: z,
        bowRz: 0.32 * wiggle,
        laptopHide: 1,
        headRx: -0.13,
        headRz: 0.04 * wiggle,
      };
    },
  },
  /** Wipe the screen with a sleeve. */
  wipe: {
    duration: 2.5,
    fadeIn: 0.4,
    fadeOut: 0.45,
    sample(t) {
      const u = Math.max(0, Math.min(1, (t - 0.4) / 1.6));
      const x = 0.34 * Math.cos(u * TAU * 1.5);
      const [, cy, cz] = EV_SPOTS.screenCentre;
      return {
        handFx: x,
        handFy: cy - 0.1 + 0.08 * Math.sin(u * TAU * 3),
        handFz: cz + 0.16,
        handFs: 1.05,
        laptopHide: 1,
        torsoRy: -0.12 * x,
        headRx: 0.04,
      };
    },
    face(t) {
      return t > 0.3 && t < 2.15 ? { expr: 'squint', text: '' } : null;
    },
  },
  /** Pull the antenna out and tilt the head: a new node was heard. */
  antenna: {
    duration: 2.8,
    fadeIn: 0.25,
    fadeOut: 0.35,
    sample(t) {
      const out = easeOutBack((t - 0.15) / 0.45) * (t > 0.15 ? 1 : 0);
      const back = 1 - smoothstep(2.1, 2.55, t);
      const ring = Math.exp(-Math.max(0, t - 0.5) * 3) * Math.sin((t - 0.5) * TAU * 4.5);
      return {
        antenna: out * back,
        antennaRz: 0.16 * (t > 0.5 ? ring : 0),
        headRz: 0.15 * span(t, 0.2, 2.4, 0.3),
        headRy: 0.1,
        headRx: -0.05,
      };
    },
    face(t, params) {
      return t > 0.25 && t < 2.45
        ? { expr: 'listen', lookX: 1, lookY: -1, text: params.text }
        : null;
    },
  },
  /** A small startled hop. */
  hop: {
    duration: 0.95,
    fadeIn: 0.06,
    fadeOut: 0.28,
    sample(t, params) {
      const air = Math.max(0, Math.min(1, (t - 0.12) / 0.36));
      const up = 4 * air * (1 - air);
      const crouch = pulse(t, 0.07, 0.05);
      const land = pulse(t, 0.53, 0.07);
      const pose: EvPartialPose = {
        lift: 0.3 * up,
        rootY: -0.05 * crouch - 0.04 * land,
        squash: 0.12 * crouch + 0.14 * land - 0.06 * up,
        kneeA: 0.5 * up,
        kneeB: 0.5 * up,
        hipA: 0.25 * up,
        hipB: 0.25 * up,
        hairSway: -0.5 * up + 0.4 * land,
        antennaRz: 0.2 * land - 0.1 * up,
        headRx: -0.08 * up,
      };
      // A hand that carries something keeps it level; an empty one flies up.
      if (!params.item) {
        pose.handFy = EV_SPOTS.handRest[1] + 0.34 * up;
        pose.handFx = EV_SPOTS.handRest[0] + 0.14 * up;
      }
      if (!params.mug) {
        pose.handMy = EV_SPOTS.handRest[1] + 0.34 * up;
        pose.handMx = -EV_SPOTS.handRest[0] - 0.14 * up;
      }
      return pose;
    },
    face() {
      return { expr: 'startled' };
    },
  },
  /** Coming out of sleep: head up, two blinks. */
  wake: {
    duration: 1.2,
    fadeIn: 0.15,
    fadeOut: 0.45,
    sample(t) {
      return {
        headRx: -0.1 * pulse(t, 0.25, 0.16),
        headRy: 0.09 * Math.sin(t * TAU * 2.2) * span(t, 0.35, 1.0, 0.1),
        rootY: 0.02 * pulse(t, 0.22, 0.1),
      };
    },
    face(t) {
      const shut = (t > 0.3 && t < 0.45) || (t > 0.62 && t < 0.77);
      return { expr: 'idle', blink: shut, cursorOn: true };
    },
  },
  /** The antenna twitches and he looks up: something came in. */
  perk: {
    duration: 0.8,
    fadeIn: 0.1,
    fadeOut: 0.3,
    sample(t) {
      return {
        antenna: 0.45 * span(t, 0.05, 0.7, 0.12),
        headRx: -0.07,
        rootY: 0.025 * pulse(t, 0.14, 0.08),
      };
    },
  },
  /** Arms crossed. Whatever he carried is put away for the moment. */
  crossArms: {
    duration: 3.0,
    fadeIn: 0.45,
    fadeOut: 0.5,
    sample(t) {
      const settle = 0.02 * pulse(t, 0.5, 0.12);
      // On the way in and out the hands swing round the front of the chest
      // instead of cutting its corner.
      const swing = 1 - span(t, 0, 3.0, 0.5);
      return {
        handFx: -0.17 + 0.3 * swing,
        handFy: 0.46 + settle,
        handFz: 0.36 + 0.3 * swing,
        handMx: 0.17 - 0.3 * swing,
        handMy: 0.4 + settle,
        handMz: 0.41 + 0.3 * swing,
        elbowF: 0.35,
        elbowM: 0.35,
        mugHide: 1,
        laptopHide: 1,
        bristle: 0.6 * span(t, 0.3, 2.6, 0.2),
        torsoRx: -0.04,
        headRz: 0.05,
        headRx: 0.03,
      };
    },
    face(t) {
      return t > 0.3 && t < 2.6 ? { expr: 'unimpressed' } : null;
    },
  },
  /** A hand on the chin and a question mark on the screen. */
  chin: {
    duration: 2.8,
    fadeIn: 0.42,
    fadeOut: 0.45,
    sample(t) {
      const ponder = 0.03 * Math.sin(t * TAU * 0.9);
      return {
        handFx: 0.17,
        handFy: EV_BODY.neckTopY + 0.07,
        handFz: 0.64,
        laptopHide: 1,
        headRz: 0.09 + ponder,
        headRy: -0.08,
        headRx: -0.04,
      };
    },
    face(t) {
      return t > 0.35 && t < 2.45 ? { expr: 'question', lookX: -1, lookY: -1 } : null;
    },
  },
  /** Hands on his hips, one foot tapping: annoyed. */
  hips: {
    duration: 3.0,
    fadeIn: 0.4,
    fadeOut: 0.45,
    sample(t) {
      const tap = Math.max(0, Math.sin((t - 0.6) * TAU * 2.4)) * span(t, 0.6, 2.5, 0.1);
      return {
        handFx: 0.4,
        handFy: 0.08,
        handFz: 0.03,
        handMx: -0.4,
        handMy: 0.08,
        handMz: 0.03,
        elbowF: 1,
        elbowM: 1,
        mugHide: 1,
        laptopHide: 1,
        bristle: span(t, 0.3, 2.6, 0.2),
        torsoRx: 0.07,
        headRx: 0.06,
        headRz: -0.04,
        footA: 0.3 * tap,
      };
    },
    face(t) {
      return t > 0.3 && t < 2.6 ? { expr: 'rtfm', text: '' } : null;
    },
  },
  /** A shrug with one open palm. */
  shrug: {
    duration: 2.3,
    fadeIn: 0.34,
    fadeOut: 0.42,
    sample(t) {
      const up = span(t, 0.2, 1.8, 0.25);
      return {
        handFx: 0.74,
        handFy: 0.46 + 0.06 * up,
        handFz: 0.2,
        handFs: 1.12,
        handMx: -0.6,
        handMy: 0.1 + 0.05 * up,
        handMz: 0.1,
        laptopHide: 1,
        rootY: 0.025 * up,
        headRz: -0.13 * up,
        headRx: -0.03,
      };
    },
    face(t) {
      return t > 0.25 && t < 1.95 ? { expr: 'unimpressed' } : null;
    },
  },
  /** A hand over the screen. */
  facepalm: {
    duration: 2.6,
    fadeIn: 0.4,
    fadeOut: 0.5,
    sample(t) {
      const sag = span(t, 0.35, 2.1, 0.3);
      const [, cy, cz] = EV_SPOTS.screenCentre;
      return {
        handFx: 0.04,
        handFy: cy - 0.12,
        handFz: cz + 0.2,
        handFs: 1.4,
        laptopHide: 1,
        headRx: 0.24 * sag,
        torsoRx: 0.06 * sag,
        headRy: 0.05,
      };
    },
    face(t) {
      return t > 0.3 && t < 2.2 ? { expr: 'squint', text: '' } : null;
    },
  },
  /** Leaning back with his hands behind his head; notes drift over the screen. */
  leanBack: {
    duration: 4.4,
    fadeIn: 0.6,
    fadeOut: 0.6,
    sample(t) {
      const sway = Math.sin(t * TAU * 0.9);
      return {
        // Behind the lower corners of the case, so both elbows stick out past it.
        handFx: 0.62,
        handFy: 0.98,
        handFz: -0.58,
        handMx: -0.62,
        handMy: 0.98,
        handMz: -0.58,
        elbowF: 1,
        elbowM: 1,
        mugHide: 1,
        laptopHide: 1,
        rootRx: -0.11,
        torsoRx: -0.07,
        headRx: -0.08,
        headRz: 0.05 * sway,
        hipA: 0.16,
        footA: 0.25 + 0.12 * sway,
      };
    },
    face(t) {
      return t > 0.5 && t < 3.9 ? { expr: 'music', zPhase: Math.floor(t / 0.5) % 3 } : null;
    },
  },
  /** A slow look over the page, then a small nod (or a wince). */
  judge: {
    duration: 3.6,
    fadeIn: 0.4,
    fadeOut: 0.5,
    sample(t) {
      const sweep = Math.sin(((t - 0.3) / 2.2) * Math.PI * 2) * span(t, 0.3, 2.5, 0.3);
      const nod = pulse(t, 2.85, 0.14);
      return {
        headRy: 0.36 * sweep,
        headRx: 0.05 + 0.1 * nod,
        torsoRy: 0.1 * sweep,
      };
    },
    face(t) {
      if (t < 0.3) return null;
      if (t < 2.6) {
        const side = Math.sin(((t - 0.3) / 2.2) * Math.PI * 2);
        return { expr: 'idle', cursorOn: true, lookX: side > 0.3 ? 1 : side < -0.3 ? -1 : 0 };
      }
      return t < 3.3 ? { expr: 'pleased' } : null;
    },
  },
  /** The same look over the page, ending in a wince. */
  wince: {
    duration: 3.4,
    fadeIn: 0.4,
    fadeOut: 0.5,
    sample(t) {
      const sweep = Math.sin(((t - 0.3) / 2.2) * Math.PI * 2) * span(t, 0.3, 2.5, 0.3);
      const flinch = pulse(t, 2.75, 0.12);
      return {
        headRy: 0.36 * sweep,
        headRx: 0.05 - 0.08 * flinch,
        headRz: 0.08 * flinch,
        rootY: -0.02 * flinch,
        torsoRy: 0.1 * sweep,
      };
    },
    face(t) {
      if (t < 0.3) return null;
      if (t < 2.6) {
        const side = Math.sin(((t - 0.3) / 2.2) * Math.PI * 2);
        return { expr: 'idle', cursorOn: true, lookX: side > 0.3 ? 1 : side < -0.3 ? -1 : 0 };
      }
      return t < 3.2 ? { expr: 'squint', text: '' } : null;
    },
  },
  /** Typing on the laptop he holds. */
  type: {
    duration: 3.6,
    fadeIn: 0.45,
    fadeOut: 0.5,
    needs: 'laptop',
    sample(t) {
      const keys = span(t, 0.55, 3.0, 0.1);
      return {
        handFx: 0.3,
        handFy: 0.4,
        handFz: 0.56,
        handMx: 0.2 + 0.07 * Math.sin(t * TAU * 1.7) * keys,
        handMy: 0.6 + 0.022 * Math.sin(t * TAU * 9) * keys,
        handMz: 0.56,
        mugHide: 1,
        laptopTurn: 1,
        headRx: 0.17,
        headRy: 0.1,
        torsoRy: 0.06,
      };
    },
    face(t, params) {
      if (t < 0.5 || t > 3.2) return null;
      const text = params.text ?? '$ grep -c spam';
      return {
        expr: 'talk',
        text: text.slice(0, Math.floor((t - 0.5) * 9)),
        cursorOn: true,
        lookY: 1,
      };
    },
  },
  /** A fist pump: found something. */
  fistPump: {
    duration: 1.7,
    fadeIn: 0.14,
    fadeOut: 0.4,
    sample(t) {
      const pump = Math.max(pulse(t, 0.3, 0.11), pulse(t, 0.72, 0.11));
      return {
        handFx: 0.88,
        handFy: 0.62 + 0.36 * pump,
        handFz: 0.16,
        handFs: 1.2,
        elbowF: 0.5,
        laptopHide: 1,
        lift: 0.07 * pulse(t, 0.3, 0.12),
        torsoRz: -0.05 * pump,
        headRz: -0.07 * pump,
      };
    },
    face(t, params) {
      return t < 1.4 ? { expr: 'pleased', text: params.text } : null;
    },
  },
  /** A wink. */
  wink: {
    duration: 1.3,
    fadeIn: 0.15,
    fadeOut: 0.3,
    sample(t) {
      return { headRz: 0.08 * span(t, 0.1, 1.1, 0.2), headRy: 0.06 };
    },
    face(t) {
      return t > 0.2 && t < 1.05 ? { expr: 'wink' } : null;
    },
  },
  /** Holding the manual up for the viewer to see. */
  showManual: {
    duration: 2.8,
    fadeIn: 0.4,
    fadeOut: 0.5,
    needs: 'manual',
    sample(t) {
      const shake = 0.02 * Math.sin(t * TAU * 3) * span(t, 0.6, 2.0, 0.15);
      return {
        handFx: 0.5,
        handFy: 0.5 + shake,
        handFz: 0.78,
        handFs: 1.25,
        torsoRx: 0.07,
        headRz: -0.07,
        headRx: 0.04,
      };
    },
    face(t) {
      return t > 0.35 && t < 2.4 ? { expr: 'rtfm' } : null;
    },
  },
  /** The handheld radio up beside the case: listening to the band. */
  radioCall: {
    duration: 3.0,
    fadeIn: 0.4,
    fadeOut: 0.5,
    needs: 'radio',
    sample(t) {
      return {
        handFx: 0.92,
        handFy: 0.86,
        handFz: 0.16,
        elbowF: 0.4,
        headRz: 0.1,
        headRy: 0.12,
        antenna: 0.5 * span(t, 0.4, 2.5, 0.2),
      };
    },
    face(t, params) {
      return t > 0.4 && t < 2.6 ? { expr: 'listen', lookX: 1, text: params.text } : null;
    },
  },
} satisfies Record<string, EvClip>;

export type EvActionName = keyof typeof EV_ACTIONS;
export const EV_ACTION_NAMES = Object.keys(EV_ACTIONS) as EvActionName[];

/**
 * Movements for a seated character. Kept apart from `EV_ACTIONS`: habits,
 * presets and the buddy player pick from that list, and none of these may
 * ever play for a buddy that stands on the page.
 */
export const EV_SEATED_ACTIONS = {
  /** Brace: both hands clamp the lower corners of his case and he ducks. */
  brace: {
    duration: 2.8,
    fadeIn: 0.16,
    fadeOut: 0.6,
    sample(t) {
      const grip = span(t, 0.04, 2.3, 0.14);
      const settle = 0.03 * pulse(t, 0.28, 0.12);
      return {
        handFx: 0.82,
        handFy: 0.94 + settle,
        handFz: 0.04,
        handFs: 1.12,
        handMx: -0.82,
        handMy: 0.94 + settle,
        handMz: 0.04,
        elbowF: 0.75,
        elbowM: 0.75,
        mugHide: 1,
        laptopHide: 1,
        headRx: 0.17 * grip,
        torsoRx: -0.09 * grip,
        rootY: -0.07 - 0.035 * grip,
        squash: 0.05 * grip,
        antennaRz: 0.3 * grip,
        hairSway: -0.35 * grip,
        bristle: 0.8 * grip,
      };
    },
    face(t) {
      return t < 2.3 ? { expr: 'startled' } : null;
    },
  },
} satisfies Record<string, EvClip>;

export type EvSeatedActionName = keyof typeof EV_SEATED_ACTIONS;

import type { EvFrame } from '../../buddy/own/evAnimator';
import {
  EV_ACTIONS,
  EV_SEATED_ACTIONS,
  seatedPose,
  seatedSleepPose,
  type EvCarry,
  type EvClip,
  type EvClipParams,
} from '../../buddy/own/evClips';
import type { EvFaceState } from '../../buddy/own/evFace';
import {
  approach,
  blendPose,
  damp,
  envelope,
  overlayPose,
  smoothstep,
  wrapAngle,
  type EvPose,
} from '../../buddy/own/evPose';

/**
 * The buddy as a pilot: what an own 3D buddy does while he sits in the seat.
 * He faces forward (his back to the viewer), looks at an instrument that
 * changed, swivels round with his seat when a mention or a direct message
 * comes in, braces on an alert and nods off when the mesh is quiet.
 *
 * It gives the same frames as the buddy's own animator, for the same rig, but
 * knows nothing of walking or of the page. Time is stepped by hand.
 */

/** Where an instrument is, seen from the seat. */
export type PilotGlance = 'left' | 'right' | 'centre' | 'up' | 'far-left' | 'far-right';

/** Facing forward, his back to the viewer. */
export const PILOT_FORWARD_YAW = Math.PI;

const GLANCES: Record<PilotGlance, { yaw: number; pitch: number }> = {
  // Facing away from the viewer, a positive head turn goes to the viewer's left.
  left: { yaw: 0.62, pitch: 0.02 },
  right: { yaw: -0.62, pitch: 0.02 },
  centre: { yaw: 0, pitch: -0.1 },
  up: { yaw: 0, pitch: -0.34 },
  'far-left': { yaw: 0.98, pitch: 0 },
  'far-right': { yaw: -0.98, pitch: 0 },
};

const CURSOR_HALF = 0.53;
const BLINK_LENGTH = 0.13;
/** The seat turns at most this fast (radians a second). */
const SWIVEL_RATE = 2.4;

interface Running {
  clip: EvClip;
  params: EvClipParams;
  t: number;
}

export interface CockpitPilotOptions {
  carry: EvCarry;
  /** Heading (0 = toward the viewer) he swivels to when he turns round. */
  turnYaw?: number;
  calm?: boolean;
  seed?: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class CockpitPilot {
  private readonly random: () => number;
  private carry: EvCarry;
  private turnYaw: number;
  private calm: boolean;

  private clock = 0;
  private yaw = PILOT_FORWARD_YAW;
  private asleep = false;
  private sleepWeight = 0;
  private live = 1;

  private glanceTarget: PilotGlance | null = null;
  private glanceLeft = 0;
  private headYaw = 0;
  private headPitch = 0;

  private turned: { face: EvFaceState; left: number } | null = null;
  private actions: Running[] = [];
  private habits = true;
  private nextHabit: number;
  private nextBlink: number;
  private blinkLeft = 0;

  constructor(options: CockpitPilotOptions) {
    this.random = mulberry32(options.seed ?? 0x50494c4f);
    this.carry = options.carry;
    this.turnYaw = options.turnYaw ?? 0.3;
    this.calm = options.calm ?? false;
    this.nextHabit = 9 + this.random() * 10;
    this.nextBlink = 2 + this.random() * 3;
  }

  setCarry(carry: EvCarry): void {
    this.carry = carry;
  }

  /** Reduced motion: he sits still and only his face changes. */
  setCalm(calm: boolean): void {
    this.calm = calm;
    if (calm) this.actions = [];
  }

  /** Small things he does unasked: a look around, a sip, a look over his shoulder. */
  setHabits(on: boolean): void {
    this.habits = on;
  }

  get isAsleep(): boolean {
    return this.asleep;
  }

  /** True while he has turned round to the viewer (or is on his way there or back). */
  get isTurned(): boolean {
    return this.turned !== null || Math.abs(wrapAngle(this.yaw - PILOT_FORWARD_YAW)) > 0.05;
  }

  /** Look at an instrument for a while. */
  glance(target: PilotGlance, seconds = 2.8): void {
    if (this.asleep || this.turned) return;
    this.glanceTarget = target;
    this.glanceLeft = seconds;
  }

  /** Swivel round to the viewer with this on his screen, then back to flying. */
  turnRound(face: EvFaceState, seconds = 5): void {
    this.wake();
    this.glanceTarget = null;
    this.glanceLeft = 0;
    this.turned = { face, left: seconds };
  }

  /** Brace: hands on his case, head down. */
  brace(): void {
    this.wake();
    if (this.calm) return;
    this.actions = this.actions.filter((a) => a.clip !== EV_SEATED_ACTIONS.brace);
    this.actions.push({
      clip: EV_SEATED_ACTIONS.brace,
      params: { mug: this.carry.mug, item: this.carry.item },
      t: 0,
    });
  }

  get isBracing(): boolean {
    return this.actions.some((a) => a.clip === EV_SEATED_ACTIONS.brace);
  }

  setAsleep(asleep: boolean): void {
    if (asleep) {
      if (this.turned || this.isBracing) return;
      this.asleep = true;
      this.glanceTarget = null;
    } else {
      this.wake();
    }
  }

  private wake(): void {
    if (!this.asleep) return;
    this.asleep = false;
    if (!this.calm) this.play(EV_ACTIONS.wake);
  }

  private play(clip: EvClip): void {
    if (clip.needs === 'mug' && !this.carry.mug) return;
    this.actions.push({ clip, params: { mug: this.carry.mug, item: this.carry.item }, t: 0 });
  }

  private runHabits(dt: number): void {
    if (!this.habits || this.calm || this.asleep || this.turned || this.actions.length > 0) {
      return;
    }
    this.nextHabit -= dt;
    if (this.nextHabit > 0) return;
    this.nextHabit = 16 + this.random() * 22;
    const roll = this.random();
    if (roll < 0.4) {
      const spots: PilotGlance[] = ['left', 'right', 'up', 'far-left', 'far-right', 'centre'];
      this.glance(spots[Math.floor(this.random() * spots.length)], 2 + this.random() * 1.5);
    } else if (roll < 0.7 && this.carry.mug) {
      this.play(EV_ACTIONS.sip);
    } else if (roll < 0.85) {
      this.play(EV_ACTIONS.perk);
    } else {
      // A look back over his shoulder at whoever is watching.
      this.glance(this.random() < 0.5 ? 'far-left' : 'far-right', 1.6);
    }
  }

  tick(dt: number): EvFrame {
    const step = Math.max(0, Math.min(0.25, dt));
    this.clock += step;
    this.runHabits(step);

    // The swivel: round to the viewer while there is something to show.
    if (this.turned) {
      this.turned.left -= step;
      if (this.turned.left <= 0) this.turned = null;
    }
    const yawTarget = this.turned ? this.turnYaw : PILOT_FORWARD_YAW;
    if (this.calm) {
      this.yaw = yawTarget;
    } else {
      // Always round by the same side, so he does not spin through the dashboard.
      const delta = yawTarget - this.yaw;
      const rate = SWIVEL_RATE * (0.35 + 0.65 * smoothstep(0, 0.5, Math.abs(delta)));
      this.yaw = approach(this.yaw, yawTarget, rate * step);
    }

    // Base: awake in the seat, or nodded off.
    this.live = this.calm ? 0 : approach(this.live, 1, step / 1.5);
    const sleepTarget = this.asleep ? 1 : 0;
    this.sleepWeight = this.calm
      ? sleepTarget
      : approach(this.sleepWeight, sleepTarget, step / (sleepTarget ? 1.6 : 0.5));
    const awake = seatedPose(this.calm ? 0 : this.clock, this.carry, this.live);
    const pose: EvPose =
      this.sleepWeight > 0
        ? blendPose(
            awake,
            seatedSleepPose(this.calm ? 0 : this.clock, this.carry, this.live),
            smoothstep(0, 1, this.sleepWeight)
          )
        : awake;

    for (const running of this.actions) {
      running.t += step;
      const { clip } = running;
      const weight = envelope(running.t, clip.duration, clip.fadeIn, clip.fadeOut);
      overlayPose(pose, clip.sample(running.t, running.params), weight);
    }
    this.actions = this.actions.filter((running) => running.t < running.clip.duration);

    // The head: to the instrument he looks at, or the rest of the way to the viewer.
    if (this.glanceLeft > 0) {
      this.glanceLeft -= step;
      if (this.glanceLeft <= 0) this.glanceTarget = null;
    }
    let wantYaw = 0;
    let wantPitch = 0;
    if (this.turned) {
      wantYaw = Math.max(-0.5, Math.min(0.5, wrapAngle(-this.yaw) * 0.6));
    } else if (this.glanceTarget && !this.asleep) {
      wantYaw = GLANCES[this.glanceTarget].yaw;
      wantPitch = GLANCES[this.glanceTarget].pitch;
    }
    if (this.calm) {
      this.headYaw = wantYaw;
      this.headPitch = wantPitch;
    } else {
      this.headYaw = damp(this.headYaw, wantYaw, 6, step);
      this.headPitch = damp(this.headPitch, wantPitch, 6, step);
    }
    const awakeShare = 1 - smoothstep(0, 1, this.sleepWeight);
    pose.headRy += this.headYaw * awakeShare;
    pose.headRx += this.headPitch * awakeShare;
    // The shoulders follow a far look a little.
    pose.torsoRy += this.headYaw * 0.22 * awakeShare;

    return {
      pose,
      x: 0,
      y: 0,
      yaw: this.yaw,
      face: this.face(step),
      rings: [],
      tapSide: 1,
      led: this.asleep ? 0.3 : 1,
      activity: this.calm ? 'rest' : 'active',
      events: [],
    };
  }

  private face(dt: number): EvFaceState {
    if (this.blinkLeft > 0) this.blinkLeft -= dt;
    else {
      this.nextBlink -= dt;
      if (this.nextBlink <= 0) {
        this.blinkLeft = BLINK_LENGTH;
        this.nextBlink = 2.6 + this.random() * 4;
      }
    }
    if (this.asleep) return { expr: 'asleep', zPhase: Math.floor(this.clock / 0.9) % 3 };
    for (let i = this.actions.length - 1; i >= 0; i--) {
      const running = this.actions[i];
      const face = running.clip.face?.(running.t, running.params);
      if (face) return face;
    }
    if (this.turned) return this.turned.face;
    const cursorOn = this.clock % (CURSOR_HALF * 2) < CURSOR_HALF;
    const lookX = (this.headYaw > 0.25 ? 1 : this.headYaw < -0.25 ? -1 : 0) as -1 | 0 | 1;
    return { expr: 'idle', cursorOn, blink: this.blinkLeft > 0 && !this.calm, lookX };
  }
}

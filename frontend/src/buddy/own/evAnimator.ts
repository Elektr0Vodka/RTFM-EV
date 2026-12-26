import {
  EV_ACTIONS,
  idlePose,
  sleepPose,
  walkPose,
  type EvActionName,
  type EvClip,
  type EvClipParams,
} from './evClips';
import type { EvHabit } from './evCharacters';
import { evPixelsPerUnit, evTapOffset, type EvSide } from './evDims';
import type { EvArrow, EvExpression, EvFaceState } from './evFace';
import type { EvProps } from './evOptions';
import {
  approach,
  clamp,
  damp,
  envelope,
  mixPoses,
  overlayPose,
  smoothstep,
  wrapAngle,
  type EvPose,
} from './evPose';

/**
 * A character's behaviour without a single pixel: given time steps it says
 * where he stands on the page, which way he faces, what pose he is in and what
 * his screen shows. It never reads a clock or the DOM, so the same code runs in
 * a browser frame loop, in a screenshot script that steps time by hand and in
 * unit tests.
 */

export interface EvPoint {
  x: number;
  y: number;
}

export type EvStep =
  | { do: 'wait'; seconds: number }
  /** Show a face until `seconds` are up; without `seconds` until the script ends. */
  | { do: 'face'; face: EvFaceState | null; seconds?: number }
  | { do: 'walk'; to: EvPoint; pace?: EvPace }
  | { do: 'turn'; yaw: number }
  | { do: 'act'; name: EvActionName; params?: Partial<EvClipParams> }
  | { do: 'say'; text: string }
  | { do: 'sleep' }
  | { do: 'wake' }
  /** Turn to the page and look at a spot on it for a while. */
  | { do: 'look'; at: EvPoint; seconds: number }
  | { do: 'call'; fn: () => void };

/** `wandered`: he has drifted off. `returned`: he is back from it (time for an excuse). */
export type EvEvent = 'knock' | 'arrived' | 'script-end' | 'wandered' | 'returned';

/** How fast he covers ground: an idle stroll, his usual walk, or in a hurry. */
export type EvPace = 'stroll' | 'normal' | 'hurry';

/**
 * Wandering off: with nothing to do for a while he gets distracted and walks
 * off the side of the stage; anything that needs him brings him back.
 */
export interface EvWander {
  /** The area he lives on, in the same pixels as his position. */
  stage: { width: number; height: number };
  /** Where he comes back to. */
  home: EvPoint;
  /** He leaves after this long without anything happening, picked at random in between. */
  minSeconds?: number;
  maxSeconds?: number;
}

/** How much is going on, for the loop that draws him. */
export type EvActivity = 'active' | 'ambient' | 'rest';

export interface EvFrame {
  pose: EvPose;
  /** Page position (px) of the point between his feet. */
  x: number;
  y: number;
  /** 0 = facing the viewer, positive = turned to the viewer's right. */
  yaw: number;
  face: EvFaceState;
  /** Age (0..1) of each ring a knock on the glass left behind. */
  rings: number[];
  /** The side the last knock was on: where the rings go. */
  tapSide: EvSide;
  /** Status light brightness, 0..1. */
  led: number;
  activity: EvActivity;
  events: EvEvent[];
}

export interface EvNotice {
  count?: number;
  label?: string;
  /** Page point his knuckle should land on; without one he stays where he is. */
  target?: EvPoint | null;
  /** Where to walk back to afterwards. */
  home?: EvPoint | null;
}

export interface EvAnimatorOptions {
  seed?: number;
  heightPx?: number;
  /** What he carries and wears; decides his standing pose and which actions can play. */
  props?: Partial<EvProps>;
  /** Seconds of nothing happening before breathing stops and he is at rest. */
  restAfter?: number;
  /** Small things he does unasked (a sip, the bow tie) every so often. */
  fidgets?: boolean;
  /** Which small things, and how often compared with each other. */
  habits?: readonly EvHabit[];
}

interface Running {
  name: EvActionName;
  clip: EvClip;
  params: EvClipParams;
  t: number;
  /** Seconds since it was cut short by another action, or -1. */
  cut: number;
  knocked: number;
}

const DEFAULT_HABITS: readonly EvHabit[] = [
  { action: 'sip', weight: 4 },
  { action: 'bowtie', weight: 2 },
  { action: 'wipe', weight: 1 },
];
const CUT_FADE = 0.2;
const RING_LIFE = 0.55;
const CURSOR_HALF = 0.53;
const BLINK_LENGTH = 0.13;
const TALK_CPS = 17;
const TALK_HOLD = 1.3;
const TURN_RATE = 7.5;
/** Turning to look at something, or back to the viewer: unhurried. */
const LOOK_TURN_RATE = 3.4;
/** His head and eyes go first; the body follows this much later. */
const HEAD_LEAD = 0.4;
/** How far the head turns on the neck, toward a target and back over the shoulder. */
const NECK_TURN = 1.0;
const NECK_GLANCE = 1.25;
const GLANCE_LENGTH = 1.3;
/** One walk cycle (two steps) in world units, matched to the leg swing. */
const CYCLE_UNITS = 0.92;
/** Steps faster than this blur; beyond it he covers ground with a longer slide. */
const MAX_CADENCE = 2.0;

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

export class EvAnimator {
  private random: () => number;
  private heightPx: number;
  private props: EvProps;
  private habits: readonly EvHabit[];
  private calm = false;
  private restAfter: number;
  private fidgets: boolean;

  private pos: EvPoint = { x: 0, y: 0 };
  private yaw = 0;
  private yawTarget = 0;
  private walk: { to: EvPoint; cruise: number } | null = null;
  private speed = 0;
  private phase = 0;
  private hurry = 0;

  private weights = { idle: 1, walk: 0, sleep: 0 };
  private asleep = false;
  private actions: Running[] = [];
  private rings: number[] = [];
  private wander: EvWander | null = null;
  private presence: 'here' | 'leaving' | 'away' | 'returning' = 'here';
  private wanderIn = Infinity;
  private stayPut = false;
  private tapSide: EvSide = 1;

  private clock = 0;
  private quiet = 0;
  private live = 1;
  private nextBlink: number;
  private blinkLeft = 0;
  private nextFidget: number;

  private look: EvPoint | null = null;
  private attention: EvPoint | null = null;
  private scriptLook: EvPoint | null = null;
  /** How long he has had something to look at. */
  private gazeTime = 0;
  private gazeYaw = 0;
  /** His body is turned toward the page (not toward the viewer) to look. */
  private facingPage = false;
  private nextGlance = 4;
  private glanceLeft = 0;
  private headWant = { yaw: 0, pitch: 0 };
  private headYaw = 0;
  /** After looking at the page he comes round to the viewer again without hurry. */
  private slowTurn = false;
  private headPitch = 0;

  private talk: { text: string; t: number } | null = null;
  private mouth = 0;

  private expression: EvFaceState | null = null;
  private held: { face: EvFaceState; left: number } | null = null;
  private script: EvStep[] = [];
  private stepStarted = false;
  private stepTime = 0;
  private events: EvEvent[] = [];

  constructor(options: EvAnimatorOptions = {}) {
    this.random = mulberry32(options.seed ?? 0x45563031);
    this.heightPx = options.heightPx ?? 160;
    this.props = {
      mug: true,
      item: false,
      laptop: false,
      manual: false,
      radio: false,
      bowTie: true,
      ...options.props,
    };
    this.habits = options.habits ?? DEFAULT_HABITS;
    this.restAfter = options.restAfter ?? 30;
    this.fidgets = options.fidgets ?? true;
    this.nextBlink = 2 + this.random() * 3;
    this.nextFidget = this.fidgetGap();
  }

  // ---- settings ----------------------------------------------------------

  setHeight(px: number): void {
    this.heightPx = px;
  }

  setProps(props: Partial<EvProps>): void {
    this.props = { ...this.props, ...props };
    this.touch();
  }

  setHabits(habits: readonly EvHabit[]): void {
    this.habits = habits;
  }

  /** True when he has what the action needs. */
  canPlay(name: EvActionName): boolean {
    const clip: EvClip = EV_ACTIONS[name];
    return !clip.needs || this.props[clip.needs];
  }

  /** Reduced motion: he stands still and only his face changes. */
  setCalm(calm: boolean): void {
    if (calm === this.calm) return;
    this.calm = calm;
    if (calm) {
      this.walk = null;
      this.speed = 0;
      this.yaw = 0;
      this.yawTarget = 0;
      this.actions = [];
      this.rings = [];
      this.weights = { idle: 1, walk: 0, sleep: 0 };
      this.headYaw = 0;
      this.headPitch = 0;
      this.mouth = 0;
    }
    this.touch();
  }

  get isCalm(): boolean {
    return this.calm;
  }

  setFidgets(on: boolean): void {
    this.fidgets = on;
  }

  // ---- where he is -------------------------------------------------------

  get position(): EvPoint {
    return { ...this.pos };
  }

  /** Put him somewhere without walking. */
  place(point: EvPoint): void {
    this.pos = { ...point };
    this.walk = null;
    this.speed = 0;
  }

  get isWalking(): boolean {
    return this.walk !== null;
  }

  get isAsleep(): boolean {
    return this.asleep;
  }

  get isBusy(): boolean {
    return this.script.length > 0 || this.walk !== null || this.actions.length > 0 || !!this.talk;
  }

  /**
   * Which hand side to knock with: something to his left is knocked across the
   * body, so he ends up standing beside it, not on top of it.
   */
  sideFor(target: EvPoint): EvSide {
    return target.x < this.pos.x ? -1 : 1;
  }

  /** The page position to stand on so that his knuckle lands on `target`. */
  standFor(target: EvPoint, side: EvSide = this.sideFor(target)): EvPoint {
    const offset = evTapOffset(this.heightPx, side);
    return { x: target.x - offset.x, y: target.y - offset.y };
  }

  // ---- commands ----------------------------------------------------------

  /** Walk to a page position. Calm mode: he stays put. */
  walkTo(point: EvPoint, pace: EvPace = 'normal'): void {
    this.attend();
    this.beginWalk(point, pace);
  }

  private beginWalk(point: EvPoint, pace: EvPace): void {
    this.touch();
    this.slowTurn = false;
    if (this.calm) return;
    if (this.asleep) this.wake();
    const dist = Math.hypot(point.x - this.pos.x, point.y - this.pos.y);
    const h = this.heightPx;
    const cruise =
      pace === 'stroll'
        ? 0.85 * h
        : pace === 'hurry'
          ? clamp(dist / 1.3, 2 * h, 6 * h)
          : clamp(dist / 2.2, 1.0 * h, 5.5 * h);
    this.walk = { to: { ...point }, cruise };
  }

  // ---- wandering off -----------------------------------------------------

  /** Switch wandering on (with the stage and his home) or off (null). */
  setWander(wander: EvWander | null): void {
    // Told again where his stage and home are, he does not start counting anew:
    // the app tells him on every animation it plays.
    const fresh = !this.wander || !wander;
    this.wander = wander;
    if (fresh) this.wanderIn = this.wanderGap();
    if (!wander && this.presence !== 'here') this.presence = 'returning';
  }

  /** While true he does not set off on a wander (something of his is open). */
  setStayPut(stay: boolean): void {
    this.stayPut = stay;
  }

  /** Make the next wander start in `seconds` (a preview button, a test). */
  wanderSoon(seconds = 0): void {
    this.wanderIn = seconds;
  }

  /** Put him back at `point` at once, without a walk and without a `returned` event. */
  recall(point: EvPoint): void {
    this.presence = 'here';
    this.script = [];
    this.stepStarted = false;
    this.held = null;
    this.yaw = this.yawTarget = 0;
    this.wanderIn = this.wanderGap();
    this.place(point);
    this.touch();
  }

  /** True while he is on his way out or gone. */
  get isAway(): boolean {
    return this.presence === 'leaving' || this.presence === 'away';
  }

  /** True while frames are needed although he may be out of sight. */
  get wantsFrames(): boolean {
    return this.isBusy || this.presence === 'returning';
  }

  /**
   * The user is back, or something needs him: he returns to his home. True
   * when he was away; a `returned` event follows once he is back.
   */
  comeBack(): boolean {
    if (!this.isAway) return false;
    this.attend();
    return true;
  }

  /** Whatever he is asked to do ends a wander: he is needed. */
  private attend(): void {
    if (!this.isAway) return;
    this.presence = 'returning';
    this.script = [];
    this.stepStarted = false;
    this.walk = null;
    this.held = null;
  }

  private wanderGap(): number {
    const min = this.wander?.minSeconds ?? 75;
    const max = Math.max(min, this.wander?.maxSeconds ?? 180);
    return min + this.random() * (max - min);
  }

  private runWander(dt: number): void {
    const wander = this.wander;
    if (!wander) {
      if (this.presence === 'returning') this.presence = 'here';
      return;
    }
    const h = this.heightPx;
    if (this.presence === 'returning') {
      if (this.walk || this.script.length > 0) return;
      // Wherever the errand ended, coming back means back to his own spot.
      const inside = this.pos.x > 0 && this.pos.x < wander.stage.width;
      const atHome = Math.hypot(this.pos.x - wander.home.x, this.pos.y - wander.home.y) <= 1.5;
      if (!this.calm && !atHome) {
        this.beginWalk(wander.home, inside ? 'normal' : 'hurry');
        return;
      }
      this.presence = 'here';
      this.wanderIn = this.wanderGap();
      this.touch();
      this.events.push('returned');
      return;
    }
    // Stopped on his way out (his script was taken away): he turns back
    // instead of standing there for ever, neither here nor gone.
    if (this.presence === 'leaving' && this.script.length === 0 && !this.walk) {
      this.presence = 'returning';
      return;
    }
    if (this.presence !== 'here' || this.asleep) return;
    // Not while busy, and not while he is looking at something with the user.
    if (this.stayPut || this.isBusy || this.expression || this.attention) {
      this.wanderIn = Math.max(this.wanderIn, 8);
      return;
    }
    this.wanderIn -= dt;
    if (this.wanderIn > 0) return;
    const side = this.pos.x < wander.stage.width / 2 ? -1 : 1;
    if (this.calm) {
      // Reduced motion: he does not walk off, he only looks elsewhere.
      this.presence = 'away';
      this.held = {
        face: { expr: 'idle', lookX: side, cursorOn: false, text: '...' },
        left: Infinity,
      };
      this.events.push('wandered');
      return;
    }
    this.presence = 'leaving';
    const exit = { x: side < 0 ? -1.3 * h : wander.stage.width + 1.3 * h, y: this.pos.y };
    this.script = [
      { do: 'face', face: { expr: 'listen', lookX: side }, seconds: 1.1 },
      { do: 'walk', to: exit, pace: 'stroll' },
      {
        do: 'call',
        fn: () => {
          this.presence = 'away';
          this.events.push('wandered');
        },
      },
    ];
    this.stepStarted = false;
  }

  /** Turn to a heading without moving (0 = toward the viewer). */
  turnTo(yaw: number): void {
    this.touch();
    if (!this.calm) this.yawTarget = wrapAngle(yaw);
  }

  /**
   * Start an action; whatever he was doing fades out under it. False when it
   * cannot play: he lacks what it needs (a mug for a sip), or calm mode (then
   * only its face shows).
   */
  play(name: EvActionName, params: Partial<EvClipParams> = {}): boolean {
    this.attend();
    const clip: EvClip = EV_ACTIONS[name];
    this.touch();
    if (!this.canPlay(name)) return false;
    if (this.asleep && name !== 'wake') this.wake();
    const full: EvClipParams = { mug: this.props.mug, item: this.props.item, ...params };
    if (name === 'tap') this.tapSide = full.side ?? 1;
    if (this.calm) {
      const face = clip.face?.(clip.duration / 2, full);
      if (face) this.held = { face, left: Math.min(clip.duration, 1.4) };
      return false;
    }
    for (const running of this.actions) if (running.cut < 0) running.cut = 0;
    this.actions.push({ name, clip, params: full, t: 0, cut: -1, knocked: 0 });
    return true;
  }

  /** Say something: the words appear on his screen and the moustache bobs. */
  say(text: string): void {
    this.attend();
    this.touch();
    if (this.asleep) this.wake();
    this.talk = { text, t: 0 };
  }

  /** A fixed expression until `null` puts the automatic face back. */
  setExpression(face: EvFaceState | EvExpression | null): void {
    this.touch();
    this.expression = typeof face === 'string' ? { expr: face } : face;
  }

  /**
   * What the user is attending to, as a page position (null: nothing). He
   * looks at it with them: eyes and head first, then he turns his body to face
   * into the page, with his back to the viewer when it is straight ahead. Now
   * and then he glances back over his shoulder, and he turns back when he has
   * something to say. Feed it sparingly (see `EvBuddy.lookWith`): this is
   * not pointer tracking.
   */
  setAttention(point: EvPoint | null): void {
    const same =
      point && this.attention
        ? Math.hypot(point.x - this.attention.x, point.y - this.attention.y) < 1
        : point === this.attention;
    if (same) return;
    this.attention = point ? { ...point } : null;
    this.touch();
  }

  /** Turn and look at a spot on the page for a while, then back to the viewer. */
  watch(point: EvPoint, seconds = 3): void {
    this.run([{ do: 'look', at: point, seconds }]);
  }

  /** True while his body is turned toward the page to look at something. */
  get isFacingPage(): boolean {
    return this.facingPage;
  }

  /** What he looks at right now: a script's spot goes before the user's attention. */
  private gazeTarget(): EvPoint | null {
    if (this.asleep || this.presence !== 'here') return null;
    return this.scriptLook ?? this.attention;
  }

  /** He has something to say or show: that is done facing the viewer. */
  private needsFace(): boolean {
    return (
      this.talk !== null ||
      this.actions.some((running) => running.cut < 0) ||
      (this.held !== null && Number.isFinite(this.held.left))
    );
  }

  /** The heading that faces `target`: into the page, toward the side it is on. */
  private headingTo(target: EvPoint): number {
    return Math.atan2(target.x - this.pos.x, -this.heightPx * 1.4);
  }

  /** Turning to look, and turning back: run once per step, when he is not walking. */
  private runGaze(dt: number): void {
    const target = this.gazeTarget();
    if (!target) {
      this.gazeTime = 0;
      this.glanceLeft = 0;
      if (this.facingPage) {
        this.facingPage = false;
        this.slowTurn = true;
        this.yawTarget = 0;
        // Reduced motion: back to the viewer in one step as well.
        if (this.calm) this.yaw = 0;
      }
      return;
    }
    this.gazeTime += dt;
    this.gazeYaw = this.headingTo(target);
    if (this.calm) {
      // Reduced motion: he faces it in one step, one of three ways, or the viewer.
      const facing = this.needsFace()
        ? 0
        : Math.abs(target.x - this.pos.x) < this.heightPx * 0.8
          ? Math.PI
          : target.x > this.pos.x
            ? 2.3
            : -2.3;
      this.facingPage = facing !== 0;
      this.yaw = this.yawTarget = facing;
      return;
    }
    if (this.walk) return;
    if (this.needsFace()) {
      if (this.facingPage) {
        this.facingPage = false;
        this.slowTurn = true;
        this.yawTarget = 0;
      }
      this.glanceLeft = 0;
      return;
    }
    if (this.gazeTime >= HEAD_LEAD) {
      this.facingPage = true;
      this.yawTarget = this.gazeYaw;
    }
    // Once he is looking at it: a glance back over his shoulder now and then.
    if (this.glanceLeft > 0) {
      this.glanceLeft -= dt;
    } else if (this.facingPage && Math.abs(wrapAngle(this.gazeYaw - this.yaw)) < 0.3) {
      this.nextGlance -= dt;
      if (this.nextGlance <= 0) {
        this.glanceLeft = GLANCE_LENGTH;
        this.nextGlance = 4 + this.random() * 3.5;
      }
    }
  }

  lookAt(point: EvPoint | null): void {
    if (point && this.look && point.x === this.look.x && point.y === this.look.y) return;
    this.look = point ? { ...point } : null;
    this.touch();
  }

  sleep(): void {
    if (this.asleep) return;
    this.asleep = true;
    this.walk = null;
    this.talk = null;
    this.touch();
  }

  wake(): void {
    if (!this.asleep) return;
    this.asleep = false;
    this.touch();
    if (!this.calm) this.play('wake');
  }

  /** Run a list of steps, replacing any script that was running. */
  run(steps: EvStep[]): void {
    this.attend();
    this.touch();
    this.script = [...steps];
    this.stepStarted = false;
    this.held = null;
  }

  /** Drop the script, the walk and the speech; a running action fades out. */
  stop(): void {
    this.script = [];
    this.stepStarted = false;
    this.walk = null;
    this.talk = null;
    this.held = null;
    this.scriptLook = null;
    for (const running of this.actions) if (running.cut < 0) running.cut = 0;
  }

  /**
   * The owner's headline sequence: the count shows on his face, he walks over
   * to where it is on the page and knocks on the glass there. Calm mode: the
   * count and an arrow toward the spot, no walking.
   */
  notify(notice: EvNotice): void {
    const face: EvFaceState = { expr: 'message', count: notice.count, label: notice.label };
    const target = notice.target ?? null;
    if (this.calm) {
      const arrow = target ? this.arrowTo(target) : undefined;
      this.run([{ do: 'face', face: { ...face, arrow }, seconds: 4.5 }]);
      return;
    }
    const steps: EvStep[] = [];
    if (this.asleep) steps.push({ do: 'wake' }, { do: 'wait', seconds: 0.9 });
    steps.push({ do: 'face', face }, { do: 'act', name: 'perk' }, { do: 'wait', seconds: 0.35 });
    const side = target ? this.sideFor(target) : 1;
    if (target) steps.push({ do: 'walk', to: this.standFor(target, side) });
    steps.push({ do: 'act', name: 'tap', params: { side } });
    // He looks at what he knocked on, then back at the viewer.
    if (target) steps.push({ do: 'look', at: target, seconds: 1.7 });
    steps.push({ do: 'face', face: { expr: 'unimpressed' }, seconds: 1.6 });
    if (notice.home) steps.push({ do: 'face', face: null }, { do: 'walk', to: notice.home });
    this.run(steps);
  }

  // ---- time --------------------------------------------------------------

  /** Seconds until something changes on its own while he is at rest. */
  secondsToNextChange(): number {
    const cursor = CURSOR_HALF - (this.clock % CURSOR_HALF);
    let next = this.asleep ? 0.9 - (this.clock % 0.9) : cursor;
    if (!this.asleep && !this.calm) next = Math.min(next, Math.max(0.02, this.nextBlink));
    if (this.blinkLeft > 0) next = Math.min(next, this.blinkLeft);
    if (this.held && Number.isFinite(this.held.left)) next = Math.min(next, this.held.left);
    if (this.fidgets && !this.calm && !this.asleep) next = Math.min(next, this.nextFidget);
    if (this.facingPage && !this.calm) next = Math.min(next, Math.max(0.02, this.nextGlance));
    return Math.max(0.02, next);
  }

  /** Advance by `dt` seconds and return what to draw. */
  tick(dt: number): EvFrame {
    const step = clamp(dt, 0, 0.25);
    this.clock += step;
    this.events = [];
    this.runScript(step);
    this.runFidgets(step);
    this.runWander(step);
    this.move(step);
    const pose = this.pose(step);
    const face = this.face(step);
    const activity = this.activity();
    return {
      pose,
      x: this.pos.x,
      y: this.pos.y,
      yaw: this.yaw,
      face,
      rings: this.rings.map((age) => age / RING_LIFE),
      tapSide: this.tapSide,
      led: this.led(),
      activity,
      events: this.events,
    };
  }

  // ---- internals ---------------------------------------------------------

  /** Something happened: breathe again and restart the rest countdown. */
  private touch(): void {
    this.quiet = 0;
  }

  private fidgetGap(): number {
    return 14 + this.random() * 18;
  }

  private arrowTo(target: EvPoint): EvArrow {
    const dx = target.x - this.pos.x;
    const dy = target.y - (this.pos.y - this.heightPx * 0.6);
    if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
    return dy >= 0 ? 'down' : 'up';
  }

  private runScript(dt: number): void {
    for (let guard = 0; guard < 32 && this.script.length > 0; guard++) {
      const step = this.script[0];
      if (!this.stepStarted) {
        this.stepStarted = true;
        this.stepTime = 0;
        this.startStep(step);
      } else {
        this.stepTime += dt;
      }
      if (!this.stepDone(step)) return;
      if (step.do === 'look') this.scriptLook = null;
      this.script.shift();
      this.stepStarted = false;
      dt = 0;
      if (this.script.length === 0) {
        if (this.held && !Number.isFinite(this.held.left)) this.held = null;
        this.events.push('script-end');
      }
    }
  }

  private startStep(step: EvStep): void {
    this.touch();
    switch (step.do) {
      case 'face':
        this.held = step.face ? { face: step.face, left: step.seconds ?? Infinity } : null;
        break;
      case 'walk':
        this.beginWalk(step.to, step.pace ?? 'normal');
        break;
      case 'turn':
        this.turnTo(step.yaw);
        break;
      case 'act':
        this.play(step.name, step.params);
        break;
      case 'say':
        this.say(step.text);
        break;
      case 'sleep':
        this.sleep();
        break;
      case 'wake':
        this.wake();
        break;
      case 'look':
        this.scriptLook = { ...step.at };
        this.gazeTime = 0;
        break;
      case 'call':
        step.fn();
        break;
      case 'wait':
        break;
    }
  }

  private stepDone(step: EvStep): boolean {
    switch (step.do) {
      case 'wait':
      case 'look':
        return this.stepTime >= step.seconds;
      case 'face':
        return step.seconds === undefined || this.stepTime >= step.seconds;
      case 'walk':
        return this.walk === null && Math.abs(wrapAngle(this.yawTarget - this.yaw)) < 0.05;
      case 'turn':
        return Math.abs(wrapAngle(this.yawTarget - this.yaw)) < 0.05;
      case 'act':
        return this.calm
          ? this.stepTime >= 1.2
          : !this.actions.some((running) => running.name === step.name && running.cut < 0);
      case 'say':
        return this.talk === null;
      default:
        return true;
    }
  }

  private runFidgets(dt: number): void {
    if (!this.fidgets || this.calm || this.asleep || this.presence !== 'here') return;
    if (this.isBusy || this.expression) {
      this.nextFidget = Math.max(this.nextFidget, 6);
      return;
    }
    this.nextFidget -= dt;
    if (this.nextFidget > 0) return;
    this.nextFidget = this.fidgetGap();
    const quiet = this.quiet;
    const possible = this.habits.filter((habit) => this.canPlay(habit.action));
    const total = possible.reduce((sum, habit) => sum + habit.weight, 0);
    let pick = this.random() * total;
    for (const habit of possible) {
      pick -= habit.weight;
      if (pick <= 0) {
        this.play(habit.action);
        break;
      }
    }
    // A fidget is not news: it does not postpone coming to rest.
    this.quiet = quiet;
  }

  private move(dt: number): void {
    this.runGaze(dt);
    if (this.calm) return;
    const h = this.heightPx;
    let stepping = 0;
    if (this.walk) {
      const dx = this.walk.to.x - this.pos.x;
      const dy = this.walk.to.y - this.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= 1) {
        this.pos = { ...this.walk.to };
        this.walk = null;
        this.speed = 0;
        this.yawTarget = 0;
        this.events.push('arrived');
      } else {
        const want = Math.atan2(dx, dy);
        this.yawTarget = want;
        const err = wrapAngle(want - this.yaw);
        const align = Math.max(0, Math.cos(err)) ** 2;
        const accel = 7 * h;
        const brake = Math.sqrt(2 * accel * dist) + 0.25 * h;
        this.speed = approach(this.speed, Math.min(this.walk.cruise, brake) * align, accel * dt);
        const travel = Math.min(dist, this.speed * dt);
        this.pos = { x: this.pos.x + (dx / dist) * travel, y: this.pos.y + (dy / dist) * travel };
        const cyclePx = CYCLE_UNITS * evPixelsPerUnit(h);
        const natural = cyclePx * MAX_CADENCE;
        this.hurry = damp(this.hurry, clamp((this.speed / natural - 1) / 2, 0, 1), 6, dt);
        stepping = Math.min(travel / cyclePx, MAX_CADENCE * dt);
      }
    }
    const err = wrapAngle(this.yawTarget - this.yaw);
    if (Math.abs(err) > 1e-4) {
      // Walking he turns briskly; to look at something, or back to us, he takes his time.
      const rate = !this.walk && (this.facingPage || this.slowTurn) ? LOOK_TURN_RATE : TURN_RATE;
      this.yaw = wrapAngle(this.yaw + clamp(err, -rate * dt, rate * dt));
      // Turning on the spot takes small steps.
      if (stepping === 0 && Math.abs(err) > 0.05) stepping = 2.2 * dt;
    } else {
      this.slowTurn = false;
    }
    if (!this.walk) this.hurry = damp(this.hurry, 0, 6, dt);
    this.phase += stepping * Math.PI * 2;
    const moving = stepping > 0;
    this.weights.walk = approach(this.weights.walk, moving ? 1 : 0, dt / 0.2);
    if (!moving && this.weights.walk === 0) {
      // Start the next walk from a neutral leg position.
      this.phase = 0;
    }
  }

  private pose(dt: number): EvPose {
    this.quiet += dt;
    const awake = this.quiet < this.restAfter ? 1 : 0;
    this.live = this.calm ? 0 : approach(this.live, awake, dt / 1.5);
    const sleepTarget = this.asleep && !this.calm ? 1 : 0;
    this.weights.sleep = approach(this.weights.sleep, sleepTarget, dt / (sleepTarget ? 1.3 : 0.45));
    if (this.calm) return idlePose(0, this.props, 0);

    const walkW = smoothstep(0, 1, this.weights.walk);
    const sleepW = smoothstep(0, 1, this.weights.sleep) * (1 - walkW);
    const pose = mixPoses([
      { pose: idlePose(this.clock, this.props, this.live), weight: 1 - walkW - sleepW },
      { pose: walkPose(this.phase, this.props, this.hurry), weight: walkW },
      { pose: sleepPose(this.clock, this.props, this.live), weight: sleepW },
    ]);

    for (const running of this.actions) {
      const before = running.t;
      running.t += dt;
      if (running.cut >= 0) running.cut += dt;
      const fade = running.cut >= 0 ? 1 - smoothstep(0, CUT_FADE, running.cut) : 1;
      const { clip } = running;
      const weight = envelope(running.t, clip.duration, clip.fadeIn, clip.fadeOut) * fade;
      overlayPose(pose, clip.sample(running.t, running.params), weight);
      if (clip.knocks && running.cut < 0) {
        for (const at of clip.knocks) {
          if (before < at && running.t >= at) {
            this.rings.push(0);
            this.events.push('knock');
          }
        }
      }
    }
    this.actions = this.actions.filter(
      (running) => running.t < running.clip.duration && running.cut < CUT_FADE
    );
    this.rings = this.rings.map((age) => age + dt).filter((age) => age < RING_LIFE);

    // Head toward what he looks at, on top of everything else.
    let wantYaw = 0;
    let wantPitch = 0;
    const target = this.gazeTarget();
    if (target) {
      if (this.glanceLeft > 0 || this.needsFace()) {
        // Over the shoulder: as far toward the viewer as the neck allows.
        wantYaw = clamp(wrapAngle(-this.yaw), -NECK_GLANCE, NECK_GLANCE);
      } else {
        wantYaw = clamp(wrapAngle(this.gazeYaw - this.yaw), -NECK_TURN, NECK_TURN);
        const dy = target.y - (this.pos.y - this.heightPx * 0.75);
        wantPitch = clamp(dy / (this.heightPx * 2.5), -1, 1) * 0.26;
      }
    } else if (!this.walk && !this.asleep && Math.abs(this.yaw) > 0.3 && this.yawTarget === 0) {
      // Turning back to the viewer: the head gets there first.
      wantYaw = clamp(wrapAngle(-this.yaw), -NECK_GLANCE, NECK_GLANCE);
    } else if (this.look && !this.asleep && Math.abs(this.yaw) < 0.5) {
      const span = this.heightPx * 2.5;
      wantYaw = clamp((this.look.x - this.pos.x) / span, -1, 1) * 0.5;
      wantPitch = clamp((this.look.y - (this.pos.y - this.heightPx * 0.75)) / span, -1, 1) * 0.26;
    }
    this.headWant = { yaw: wantYaw, pitch: wantPitch };
    this.headYaw = damp(this.headYaw, wantYaw, 9, dt);
    this.headPitch = damp(this.headPitch, wantPitch, 9, dt);
    if (Math.abs(this.headYaw - wantYaw) < 1e-3) this.headYaw = wantYaw;
    if (Math.abs(this.headPitch - wantPitch) < 1e-3) this.headPitch = wantPitch;
    pose.headRy += this.headYaw;
    pose.headRx += this.headPitch;

    // Talking: the moustache bobs while letters appear.
    let speaking = 0;
    if (this.talk) {
      this.talk.t += dt;
      const shown = Math.floor(this.talk.t * TALK_CPS);
      const letter = this.talk.text[Math.min(shown, this.talk.text.length - 1)] ?? ' ';
      speaking = shown < this.talk.text.length && letter !== ' ' ? 1 : 0;
      if (this.talk.t > this.talk.text.length / TALK_CPS + TALK_HOLD) this.talk = null;
    }
    this.mouth = damp(this.mouth, speaking, 14, dt);
    if (this.mouth < 1e-3 && !speaking) this.mouth = 0;
    pose.stacheY -= 0.04 * this.mouth * (0.5 + 0.5 * Math.sin(this.clock * Math.PI * 2 * 5.5));
    pose.headRx += 0.02 * this.mouth * Math.sin(this.clock * Math.PI * 2 * 1.3);
    return pose;
  }

  private face(dt: number): EvFaceState {
    // Blinks run on their own clock.
    if (this.blinkLeft > 0) this.blinkLeft -= dt;
    else {
      this.nextBlink -= dt;
      if (this.nextBlink <= 0) {
        this.blinkLeft = BLINK_LENGTH;
        this.nextBlink = 2.6 + this.random() * 4;
      }
    }
    if (this.held) {
      this.held.left -= dt;
      if (this.held.left <= 0) this.held = null;
    }
    const cursorOn = this.clock % (CURSOR_HALF * 2) < CURSOR_HALF;
    const blink = this.blinkLeft > 0 && !this.calm;

    if (this.asleep) {
      return { expr: 'asleep', zPhase: Math.floor(this.clock / 0.9) % 3 };
    }
    for (let i = this.actions.length - 1; i >= 0; i--) {
      const running = this.actions[i];
      if (running.cut >= 0) continue;
      const face = running.clip.face?.(running.t, running.params);
      if (face) return face;
    }
    if (this.held) return this.held.face;
    if (this.talk) {
      const shown = Math.floor(this.talk.t * TALK_CPS);
      const typing = shown < this.talk.text.length;
      return {
        expr: 'talk',
        text: this.talk.text.slice(0, shown),
        cursorOn: typing ? true : cursorOn,
        blink,
      };
    }
    if (this.expression) return this.expression;
    const lookX = Math.round(clamp(this.headYaw / 0.3, -1, 1)) as -1 | 0 | 1;
    const lookY = Math.round(clamp(this.headPitch / 0.18, -1, 1)) as -1 | 0 | 1;
    return { expr: 'idle', cursorOn, blink, lookX, lookY };
  }

  private led(): number {
    if (this.asleep) return 0.3;
    if (this.held?.face.expr === 'message') return this.clock % 0.5 < 0.25 ? 1 : 0.25;
    return 1;
  }

  private activity(): EvActivity {
    if (this.calm || this.presence === 'away') return 'rest';
    const settling =
      this.weights.walk > 0 ||
      (this.weights.sleep > 0 && this.weights.sleep < 1) ||
      this.mouth > 0 ||
      this.rings.length > 0 ||
      Math.abs(wrapAngle(this.yawTarget - this.yaw)) > 1e-4;
    const lookSettled =
      this.asleep ||
      (this.headYaw === this.headWant.yaw && this.headPitch === this.headWant.pitch) ||
      this.headStill();
    if (this.walk || this.actions.length > 0 || this.talk || settling || !lookSettled) {
      return 'active';
    }
    return this.live > 0 ? 'ambient' : 'rest';
  }

  private lastHead = { yaw: 0, pitch: 0 };
  private headStill(): boolean {
    const still =
      Math.abs(this.lastHead.yaw - this.headYaw) < 1e-5 &&
      Math.abs(this.lastHead.pitch - this.headPitch) < 1e-5;
    this.lastHead = { yaw: this.headYaw, pitch: this.headPitch };
    return still;
  }
}

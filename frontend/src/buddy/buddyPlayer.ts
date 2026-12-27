import {
  motionKeyframes,
  type BodyMotion,
  type BuddyActing,
  type BuddyCue,
  type BuddyScene,
  type BuddySide,
} from './buddyActing';
import { makeDraggable } from './buddyDrag';
import type { BuddyFigure, BuddyNotice, BuddyTrip } from './buddyFigure';
import { isBuddyCalm, type BuddyMotion } from './buddyLook';

/** Time an animation gets for its exit frames before it is cut. */
export const EXIT_GRACE_MS = 1500;
/** Longest wait for an idle animation to make way for one that means something. */
export const IDLE_HANDOVER_MS = 1200;
/** Idle animations run up to 42 s (Rover); this only ends one that hangs. */
const IDLE_MAX_MS = 45 * 1000;
const TRICK_MAX_MS = 10 * 1000;
const SHOW_MAX_MS = 6000;
const HIDE_MAX_MS = 4000;
/** A figure that goes to what a line is about gets this long, then the line moves on. */
const ATTEND_MAX_MS = 25 * 1000;
/** A trip takes longer the further it is, between these. */
const TRAVEL_MIN_MS = 350;
const TRAVEL_MAX_MS = 1100;
const TRAVEL_MS_PER_PX = 0.7;
/** Stand still for this long between two idle animations. */
export const IDLE_PAUSE_MIN_MS = 5 * 1000;
export const IDLE_PAUSE_MAX_MS = 20 * 1000;
/** How often such a pause ends in just a blink, for characters that have one. */
const BLINK_CHANCE = 0.6;
const BLINK: BuddyScene = { animation: 'Blink' };
/** The buddy stays this far from the screen edge. */
export const SCREEN_EDGE_PX = 5;

export type BuddyDragPhase = 'start' | 'drop';

/** The buddy on the page: where it stands, its balloon and what it looks like. */
export interface BuddyBody {
  /** Fixed-position element, moved with `left` and `top`. */
  el: HTMLElement;
  balloon: {
    el: HTMLElement;
    /** Say a text; `done` once the last word is out. */
    speak(text: string, done: () => void): void;
    hide(): void;
  };
  figure: BuddyFigure;
  /** How much it may move; without it, what the system asks for. */
  motion?: BuddyMotion;
  /** The buddy's own voice, when it has one: picks its versions of the lines (see buddyVoice.ts). */
  voice?: string;
  /**
   * A buddy that wanders off by itself tells the host when it is back, so the
   * host can have it say why it was gone. Returns a function that stops that.
   */
  onBack?(handler: () => void): () => void;
  /**
   * The window changed: stand at (x, y) from now on, or with `onlyInside` this
   * is just where it is now. For a figure that walks, which has a home and
   * errands of its own to move along.
   */
  settleAt?(x: number, y: number, onlyInside: boolean): void;
  /** What this kind of buddy does around a drag; the drag itself is the player's. */
  drag?: { start?(): void; move?(): void; end?(): void };
  /** A buddy that wanders off by itself does not set off while `held`. */
  holdStill?(held: boolean): void;
  /** What the character does for a mood, a direction or a trip. */
  acting: BuddyActing;
  /** Bring the buddy and its balloon back on screen. */
  reposition(): void;
  dispose(): void;
}

export interface PlayOptions {
  /** After this long the animation is told to wrap up. */
  maxMs: number;
  /** Keep a held last pose until `maxMs` instead of leaving it right away. */
  hold?: boolean;
  /** Called exactly once, also when there is nothing to play. */
  onEnd?: () => void;
}

interface Act {
  animation: string | null;
  motion: BodyMotion | null;
  mirror: boolean;
  /** Parts (animation, movement) that are still on. */
  open: number;
  /** Idle animations and tricks: they make way for anything else. */
  soft: boolean;
  hold: boolean;
  maxMs: number;
  timer: number;
  onEnd: (() => void) | null;
}

function pick<T>(items: readonly T[]): T | undefined {
  return items[Math.floor(Math.random() * items.length)];
}

/**
 * Decides what the buddy does and when. Every animation ends: by itself, or
 * after its time limit plus a short grace, so a line, a trick or "hide" never
 * waits for one that hangs. In a hidden tab nothing moves and no timer runs.
 */
export class BuddyPlayer {
  readonly el: HTMLElement;
  readonly balloonEl: HTMLElement;
  private readonly figure: BuddyFigure;
  private readonly acting: BuddyActing;
  private current: Act | null = null;
  /** Waits for the idle animation that is on to make way. */
  private waiting: Act | null = null;
  private idleTimer = 0;
  /** The movement of the whole figure that is on. */
  private motion: { timer: number; animation?: Animation } | null = null;
  private lastIdle: BuddyScene | null = null;
  /** On screen, so it idles; false before `show()` and once it leaves. */
  private present = false;
  private gone = false;
  private steps: ((done: () => void) => void)[] = [];
  private stepping = false;
  /** It moves its mouth for the line that is being said, and does not idle. */
  private talking = false;

  constructor(private readonly body: BuddyBody) {
    this.el = body.el;
    this.balloonEl = body.balloon.el;
    this.figure = body.figure;
    this.acting = body.acting;
    // Movements of the whole figure turn and stretch from the feet.
    this.el.style.transformOrigin = '50% 100%';
    document.addEventListener('visibilitychange', this.onVisibility);
    // Added first, so it can keep a drag's click and a long press from the rest.
    this.undrag = makeDraggable(this.el, {
      press: () => this.still(),
      start: () => {
        body.drag?.start?.();
        this.tellDrag('start');
      },
      move: () => body.drag?.move?.(),
      drop: () => this.tellDrag('drop'),
      end: () => body.drag?.end?.(),
    });
  }

  private readonly undrag: () => void;
  private readonly dragListeners = new Set<(phase: BuddyDragPhase) => void>();

  /** Be told when a drag starts, and when one leaves the buddy on a new spot. */
  onDrag(listener: (phase: BuddyDragPhase) => void): () => void {
    this.dragListeners.add(listener);
    return () => this.dragListeners.delete(listener);
  }

  private tellDrag(phase: BuddyDragPhase): void {
    for (const listener of this.dragListeners) listener(phase);
  }

  /** Little motion: no walking, hopping or idling, and the mouth stays shut. */
  private get calm(): boolean {
    return isBuddyCalm(this.body.motion ?? 'system');
  }

  /** Its own voice for the lines, or null. */
  get voice(): string | null {
    return this.body.voice ?? null;
  }

  /** Be told when a buddy that wandered off is back; a buddy that never does calls nothing. */
  onBack(handler: () => void): () => void {
    return this.body.onBack?.(handler) ?? (() => {});
  }

  /** Keep a buddy that wanders off by itself where it is, or let it go again. */
  holdStill(held: boolean): void {
    this.body.holdStill?.(held);
  }

  get size(): { width: number; height: number } {
    return this.figure.size;
  }

  has(name: string): boolean {
    return this.figure.has(name);
  }

  /** Top-left corner on screen (viewport px), or null before it has one. */
  spot(): { x: number; y: number } | null {
    const x = parseFloat(this.el.style.left);
    const y = parseFloat(this.el.style.top);
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  }

  /**
   * Stand at this spot, or as near to it as the window allows. Null: it has no
   * new spot and is only brought inside the window.
   */
  settleAt(spot: { x: number; y: number } | null): void {
    const at = spot ?? this.spot();
    if (!at) return;
    const { x, y } = at;
    const { width, height } = this.size;
    const left = Math.max(SCREEN_EDGE_PX, Math.min(x, window.innerWidth - width - SCREEN_EDGE_PX));
    const top = Math.max(SCREEN_EDGE_PX, Math.min(y, window.innerHeight - height - SCREEN_EDGE_PX));
    if (this.body.settleAt) {
      this.body.settleAt(left, top, spot === null);
      return;
    }
    this.el.style.transition = '';
    this.el.style.left = `${left}px`;
    this.el.style.top = `${top}px`;
    this.body.reposition();
  }

  show(): void {
    this.present = true;
    this.el.style.display = 'block';
    if (!this.figure.visible) this.figure.stand();
    this.body.reposition();
    // Idles at once if it has no such animation; otherwise after it.
    this.idleSoon(0);
    this.play('Show', { maxMs: SHOW_MAX_MS });
  }

  /** Leave the screen. `onGone` always comes, whatever the buddy is doing. */
  hide(onGone: () => void): void {
    if (!this.present) return;
    this.present = false;
    this.clearSteps();
    this.hideBalloon();
    window.clearTimeout(this.idleTimer);
    this.waiting = null;
    this.drop();
    this.play('Hide', {
      maxMs: HIDE_MAX_MS,
      onEnd: () => {
        this.el.style.display = 'none';
        onGone();
      },
    });
  }

  /**
   * Play an animation or a scene. An idle animation or trick that is on gets a moment to
   * wrap up first; anything else is replaced. An animation that holds its last
   * pose leaves it right away, or with `hold` when `maxMs` is up. Returns a
   * function that ends it early without calling `onEnd`.
   */
  play(what: string | BuddyScene | null, { maxMs, hold = false, onEnd }: PlayOptions): () => void {
    const parts = this.partsOf(typeof what === 'string' ? { animation: what } : what);
    if (!parts || this.gone || document.hidden) {
      onEnd?.();
      return () => {};
    }
    const act: Act = { ...parts, soft: false, hold, maxMs, timer: 0, onEnd: onEnd ?? null };
    window.clearTimeout(this.idleTimer);
    const skipped = this.waiting;
    this.waiting = null;
    if (this.current?.soft) {
      this.waiting = act;
      this.wrapUp(this.current, IDLE_HANDOVER_MS);
      skipped?.onEnd?.();
    } else {
      const replaced = this.drop();
      this.start(act);
      skipped?.onEnd?.();
      replaced?.onEnd?.();
    }
    return () => {
      act.onEnd = null;
      if (this.waiting === act) this.waiting = null;
      else if (this.current === act) this.wrapUp(act, EXIT_GRACE_MS);
    };
  }

  /** Act out a mood; nothing for null. */
  act(mood: BuddyCue | null, options: PlayOptions): () => void {
    return this.play(mood && this.acting.scene(mood), options);
  }

  /** Point toward a spot on screen (viewport px); nothing for null. */
  pointAt(spot: { x: number; y: number } | null, options: PlayOptions): () => void {
    return this.act(spot && `point${this.directionTo(spot.x, spot.y)}`, options);
  }

  /**
   * End a movement of the whole figure at once. Dragging starts from where the
   * element is drawn, so that has to be its real place.
   */
  still(): void {
    this.motion?.animation?.cancel();
  }

  /**
   * A small act out of nowhere. It makes way for a line. A character without
   * one (Checkmate, Gourdy) plays an idle animation instead.
   */
  trick(): void {
    // Not in the middle of a sentence.
    if (this.talking) return;
    if (!this.present || document.hidden || (this.current && !this.current.soft) || this.waiting)
      return;
    const { tricks, idles } = this.acting;
    const act = this.softAct(pick(tricks.length > 0 ? tricks : idles), TRICK_MAX_MS);
    if (!act) return;
    window.clearTimeout(this.idleTimer);
    if (this.current) {
      this.waiting = act;
      this.wrapUp(this.current, IDLE_HANDOVER_MS);
    } else {
      this.start(act);
    }
  }

  /** What it does when it is double-clicked. */
  poke(): void {
    if (this.figure.has('ClickedOn')) this.play('ClickedOn', { maxMs: TRICK_MAX_MS });
    else this.trick();
  }

  /** Do things one after another. A step must call `done`. */
  enqueue(step: (done: () => void) => void): void {
    this.steps.push(step);
    this.nextStep();
  }

  /** Forget the steps that have not started. The one that is on finishes. */
  clearSteps(): void {
    this.steps = [];
  }

  /**
   * Say a line; `done` once the last word is out. A figure with mouths moves
   * them meanwhile, and stands still for that: an idle animation that is on
   * makes way, and none starts before the line is over.
   */
  say(text: string, done: () => void): void {
    this.startTalking();
    this.body.balloon.speak(text, () => {
      this.stopTalking();
      done();
    });
  }

  hideBalloon(): void {
    this.stopTalking();
    this.body.balloon.hide();
  }

  /**
   * The side a spot is on, in the character's words: its left is the right of
   * the screen, as in the `Gesture...` and `Move...` animations.
   */
  directionTo(x: number, y: number): BuddySide {
    const rect = this.el.getBoundingClientRect();
    const dx = x - (rect.left + this.size.width / 2);
    const dy = y - (rect.top + this.size.height / 2);
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'Left' : 'Right';
    return dy > 0 ? 'Down' : 'Up';
  }

  /** A fitting time for a trip to (x, y); a jump when the system asks for less motion. */
  travelMs({ x, y }: { x: number; y: number }): number {
    if (this.calm) return 0;
    const from = this.spot();
    const distance = from ? Math.hypot(x - from.x, y - from.y) : 0;
    return Math.round(
      Math.min(TRAVEL_MAX_MS, Math.max(TRAVEL_MIN_MS, distance * TRAVEL_MS_PER_PX))
    );
  }

  /**
   * Move so the top-left corner is at (x, y), kept on screen, over `ms` (0
   * jumps). A figure that has its own way of travelling does so; the others
   * glide with their Move animation if they have one. `done` is called once it
   * has arrived. Returns a function that stops the bookkeeping, not the buddy:
   * a later trip just takes over.
   */
  goTo({ x, y, ms, target }: BuddyTrip, done: () => void = () => {}): () => void {
    const { width, height } = this.size;
    const left = Math.max(SCREEN_EDGE_PX, Math.min(x, window.innerWidth - width - SCREEN_EDGE_PX));
    const top = Math.max(SCREEN_EDGE_PX, Math.min(y, window.innerHeight - height - SCREEN_EDGE_PX));
    const { style } = this.el;
    const from = this.spot();
    if (ms <= 0 || !from || (Math.abs(from.x - left) < 1 && Math.abs(from.y - top) < 1)) {
      style.transition = '';
      style.left = `${left}px`;
      style.top = `${top}px`;
      done();
      return () => {};
    }
    if (this.figure.goTo) return this.figure.goTo({ x: left, y: top, ms, target }, done);
    const move = `move${this.directionTo(left + width / 2, top + height / 2)}` as const;
    style.transition = `left ${ms}ms ease-in-out, top ${ms}ms ease-in-out`;
    style.left = `${left}px`;
    style.top = `${top}px`;
    const stopMove = this.act(move, { maxMs: ms, hold: true });
    let over = false;
    const timer = window.setTimeout(() => {
      over = true;
      // It may still be waiting for an idle animation to make way.
      stopMove();
      style.transition = '';
      done();
    }, ms);
    return () => {
      if (over) return;
      over = true;
      window.clearTimeout(timer);
      stopMove();
      style.transition = '';
    };
  }

  /** Whether the figure can go to what a line is about (see `attend`). */
  get canAttend(): boolean {
    return typeof this.figure.attend === 'function';
  }

  /**
   * Have the figure go to what a line is about and point it out, if it can.
   * `done` is called exactly once: when it is over, at once when the figure
   * cannot or nothing may move, or after a time limit.
   */
  attend(notice: BuddyNotice, done: () => void): void {
    if (!this.figure.attend || this.gone || document.hidden) {
      done();
      return;
    }
    let over = false;
    const finish = () => {
      if (over) return;
      over = true;
      window.clearTimeout(timer);
      done();
    };
    const cancel = this.figure.attend(notice, finish);
    const timer = window.setTimeout(() => {
      cancel();
      finish();
    }, ATTEND_MAX_MS);
  }

  dispose(): void {
    this.gone = true;
    this.present = false;
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.undrag();
    window.clearTimeout(this.idleTimer);
    this.clearSteps();
    this.waiting = null;
    this.stopTalking();
    this.drop();
    this.figure.stop();
    this.body.dispose();
  }

  private readonly onVisibility = (): void => {
    if (!document.hidden) {
      this.idleSoon(0);
      return;
    }
    window.clearTimeout(this.idleTimer);
    const { waiting } = this;
    this.waiting = null;
    this.stopTalking();
    const dropped = this.drop();
    if (this.present) this.figure.stand();
    dropped?.onEnd?.();
    waiting?.onEnd?.();
  };

  private startTalking(): void {
    if (!this.figure.talk || !this.present || document.hidden || this.calm) return;
    this.talking = true;
    window.clearTimeout(this.idleTimer);
    this.figure.talk(true);
    if (!this.current) this.figure.stand();
    else if (this.current.soft && !this.waiting) this.wrapUp(this.current, IDLE_HANDOVER_MS);
  }

  private stopTalking(): void {
    if (!this.talking) return;
    this.talking = false;
    this.figure.talk?.(false);
    if (!this.present || this.current) return;
    this.figure.stand();
    this.idleSoon(0);
  }

  private nextStep(): void {
    if (this.stepping || this.gone) return;
    const step = this.steps.shift();
    if (!step) return;
    this.stepping = true;
    let done = false;
    step(() => {
      if (done) return;
      done = true;
      this.stepping = false;
      this.nextStep();
    });
  }

  private start(act: Act): void {
    this.current = act;
    act.timer = window.setTimeout(() => this.wrapUp(act, EXIT_GRACE_MS), act.maxMs);
    this.el.style.scale = act.mirror ? '-1 1' : '';
    if (act.animation) this.animate(act, act.animation);
    else this.figure.stand();
    if (act.motion) this.move(act, act.motion);
  }

  private animate(act: Act, name: string): void {
    this.figure.play(name, {
      onHold: () => {
        if (!act.hold) this.figure.exit();
      },
      onEnd: () => {
        const back = this.acting.returnOf(name);
        if (!back) {
          this.partDone(act);
          return;
        }
        // Out of the pose it ended in; unless something waits, it has time for that.
        if (!this.waiting) {
          window.clearTimeout(act.timer);
          act.timer = window.setTimeout(() => this.finish(act), EXIT_GRACE_MS);
        }
        this.animate(act, back);
      },
    });
  }

  private move(act: Act, motion: BodyMotion): void {
    const { keyframes, duration, iterations } = motionKeyframes(motion, act.maxMs);
    this.motion = {
      // Timed here: a movement that is cancelled still counts as over.
      timer: window.setTimeout(() => {
        this.motion = null;
        this.partDone(act);
      }, duration * iterations),
      // Not in every browser this may run in, nor in jsdom.
      animation: this.el.animate?.(keyframes, { duration, iterations, easing: 'ease-in-out' }),
    };
  }

  private partDone(act: Act): void {
    act.open -= 1;
    if (act.open <= 0) this.finish(act);
  }

  /** What there is to do for a scene, or null for nothing. */
  private partsOf(
    scene: BuddyScene | null | undefined
  ): Pick<Act, 'animation' | 'motion' | 'mirror' | 'open'> | null {
    const animation = scene?.animation && this.figure.has(scene.animation) ? scene.animation : null;
    const motion = (!this.calm && scene?.motion) || null;
    if (!animation && !motion) return null;
    return {
      animation,
      motion,
      mirror: scene?.mirror === true,
      open: Number(!!animation) + Number(!!motion),
    };
  }

  private softAct(scene: BuddyScene | undefined, maxMs: number): Act | null {
    const parts = this.partsOf(scene);
    return parts && { ...parts, soft: true, hold: false, maxMs, timer: 0, onEnd: null };
  }

  /** Ask for the exit frames; what is still on after `graceMs` is cut. */
  private wrapUp(act: Act, graceMs: number): void {
    window.clearTimeout(act.timer);
    act.timer = window.setTimeout(() => this.finish(act), graceMs);
    this.figure.exit();
  }

  /** Take the running animation off without calling its `onEnd`. */
  private drop(): Act | null {
    const act = this.current;
    if (!act) return null;
    window.clearTimeout(act.timer);
    this.current = null;
    this.figure.stop();
    window.clearTimeout(this.motion?.timer);
    this.motion?.animation?.cancel();
    this.motion = null;
    this.el.style.scale = '';
    return act;
  }

  private finish(act: Act): void {
    if (this.current !== act) return;
    this.drop();
    // Some animations end out of sight.
    if (this.present && !this.figure.visible) this.figure.stand();
    const { waiting } = this;
    this.waiting = null;
    if (waiting) this.start(waiting);
    act.onEnd?.();
    if (!this.current && !this.waiting) this.idleSoon(act.soft ? null : 0);
  }

  /** Idle after `ms`, or (null) after a pause. */
  private idleSoon(ms: number | null): void {
    window.clearTimeout(this.idleTimer);
    if (!this.present || document.hidden || this.current) return;
    if (this.talking) {
      this.figure.stand();
      return;
    }
    // With reduced motion there is one idle animation after something was done,
    // and then it stands still.
    if (ms === null && this.calm) return;
    const pause = ms ?? IDLE_PAUSE_MIN_MS + Math.random() * (IDLE_PAUSE_MAX_MS - IDLE_PAUSE_MIN_MS);
    this.idleTimer = window.setTimeout(() => this.idle(ms === null), pause);
  }

  private idle(mayBlink: boolean): void {
    const { idles } = this.acting;
    const others = idles.filter((idle) => idle !== this.lastIdle);
    let next = pick(others.length > 0 ? others : idles);
    if (mayBlink && this.figure.moves('Blink') && Math.random() < BLINK_CHANCE) next = BLINK;
    const act = this.softAct(next, IDLE_MAX_MS);
    if (!act || !next) return;
    this.lastIdle = next;
    this.start(act);
  }
}

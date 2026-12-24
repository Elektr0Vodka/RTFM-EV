import { prefersReducedMotion } from '../utils/a11y';
import type { BuddyFigure, BuddyNotice, BuddyTrip } from './buddyFigure';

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
/** Stand still for this long between two idle animations. */
export const IDLE_PAUSE_MIN_MS = 5 * 1000;
export const IDLE_PAUSE_MAX_MS = 20 * 1000;
/** How often such a pause ends in just a blink, for characters that have one. */
const BLINK_CHANCE = 0.6;
/** The buddy stays this far from the screen edge. */
const SCREEN_EDGE_PX = 5;

/**
 * Animations that are fine out of nowhere. Left out are the ones that say
 * something happened (`Alert`, `SendMail`, `EmptyTrash`), that leave the screen
 * (`Hide`, `GoodBye`), and halves of a longer movement (`...Return`).
 */
const TRICKS =
  /^(Acknowledge|Wave|Wink|Clap|Dance|danse|gratte|interrogate|DoMagic\d?|Majik|Hover|Color|Get(Artsy|Techy|Wizardy)|Think(ing)?|Read(ing)?|Writ(e|ing)|Process(ing)?|Search(ing)?|Suggest|Pleased|Sports|Cooking|Shopping|Books|Money|Celebrity|Pat|PlayCraps|Reward|4DEV_(MuscleFlex\d|headstand|Pushups|Scout|Somersault|Kick))$/;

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
  /** The buddy's own voice, when it has one: picks its versions of the lines (see buddyVoice.ts). */
  voice?: string;
  /**
   * A buddy that wanders off by itself tells the host when it is back, so the
   * host can have it say why it was gone. Returns a function that stops that.
   */
  onBack?(handler: () => void): () => void;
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
  name: string;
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
  private act: Act | null = null;
  /** Waits for the idle animation that is on to make way. */
  private waiting: Act | null = null;
  private idleTimer = 0;
  private lastIdle: string | null = null;
  /** On screen, so it idles; false before `show()` and once it leaves. */
  private present = false;
  private gone = false;
  private steps: ((done: () => void) => void)[] = [];
  private stepping = false;

  constructor(private readonly body: BuddyBody) {
    this.el = body.el;
    this.balloonEl = body.balloon.el;
    this.figure = body.figure;
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  /** Its own voice for the lines, or null. */
  get voice(): string | null {
    return this.body.voice ?? null;
  }

  /** Be told when a buddy that wandered off is back; a buddy that never does calls nothing. */
  onBack(handler: () => void): () => void {
    return this.body.onBack?.(handler) ?? (() => {});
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
    this.body.balloon.hide();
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
   * Play one animation. An idle animation or trick that is on gets a moment to
   * wrap up first; anything else is replaced. An animation that holds its last
   * pose leaves it right away, or with `hold` when `maxMs` is up. Returns a
   * function that ends it early without calling `onEnd`.
   */
  play(name: string | null, { maxMs, hold = false, onEnd }: PlayOptions): () => void {
    if (!name || this.gone || document.hidden || !this.figure.has(name)) {
      onEnd?.();
      return () => {};
    }
    const act: Act = { name, soft: false, hold, maxMs, timer: 0, onEnd: onEnd ?? null };
    window.clearTimeout(this.idleTimer);
    const skipped = this.waiting;
    this.waiting = null;
    if (this.act?.soft) {
      this.waiting = act;
      this.wrapUp(this.act, IDLE_HANDOVER_MS);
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
      else if (this.act === act) this.wrapUp(act, EXIT_GRACE_MS);
    };
  }

  /**
   * A small act out of nowhere. It makes way for a line. A character without
   * one (Checkmate, Gourdy) plays an idle animation instead.
   */
  trick(): void {
    if (!this.present || document.hidden || (this.act && !this.act.soft) || this.waiting) return;
    const moving = this.figure.names().filter((n) => this.figure.moves(n));
    const name =
      pick(moving.filter((n) => TRICKS.test(n))) ??
      pick(moving.filter((n) => n.startsWith('Idle')));
    if (!name) return;
    const act = this.softAct(name, TRICK_MAX_MS);
    window.clearTimeout(this.idleTimer);
    if (this.act) {
      this.waiting = act;
      this.wrapUp(this.act, IDLE_HANDOVER_MS);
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

  say(text: string, done: () => void): void {
    this.body.balloon.speak(text, done);
  }

  hideBalloon(): void {
    this.body.balloon.hide();
  }

  /**
   * The side a spot is on, in the character's words: its left is the right of
   * the screen, as in the `Gesture...` and `Move...` animations.
   */
  directionTo(x: number, y: number): 'Left' | 'Right' | 'Up' | 'Down' {
    const rect = this.el.getBoundingClientRect();
    const dx = x - (rect.left + this.size.width / 2);
    const dy = y - (rect.top + this.size.height / 2);
    if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'Left' : 'Right';
    return dy > 0 ? 'Down' : 'Up';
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
    const move = `Move${this.directionTo(left + width / 2, top + height / 2)}`;
    style.transition = `left ${ms}ms ease-in-out, top ${ms}ms ease-in-out`;
    style.left = `${left}px`;
    style.top = `${top}px`;
    const stopMove = this.play(move, { maxMs: ms, hold: true });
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
    window.clearTimeout(this.idleTimer);
    this.clearSteps();
    this.waiting = null;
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
    const dropped = this.drop();
    if (this.present) this.figure.stand();
    dropped?.onEnd?.();
    waiting?.onEnd?.();
  };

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
    this.act = act;
    act.timer = window.setTimeout(() => this.wrapUp(act, EXIT_GRACE_MS), act.maxMs);
    this.figure.play(act.name, {
      onHold: () => {
        if (!act.hold) this.figure.exit();
      },
      onEnd: () => this.finish(act),
    });
  }

  private softAct(name: string, maxMs: number): Act {
    return { name, soft: true, hold: false, maxMs, timer: 0, onEnd: null };
  }

  /** Ask for the exit frames; what is still on after `graceMs` is cut. */
  private wrapUp(act: Act, graceMs: number): void {
    window.clearTimeout(act.timer);
    act.timer = window.setTimeout(() => this.finish(act), graceMs);
    this.figure.exit();
  }

  /** Take the running animation off without calling its `onEnd`. */
  private drop(): Act | null {
    const act = this.act;
    if (!act) return null;
    window.clearTimeout(act.timer);
    this.act = null;
    this.figure.stop();
    return act;
  }

  private finish(act: Act): void {
    if (this.act !== act) return;
    this.drop();
    // Some animations end out of sight.
    if (this.present && !this.figure.visible) this.figure.stand();
    const { waiting } = this;
    this.waiting = null;
    if (waiting) this.start(waiting);
    act.onEnd?.();
    if (!this.act && !this.waiting) this.idleSoon(act.soft ? null : 0);
  }

  /** Idle after `ms`, or (null) after a pause. */
  private idleSoon(ms: number | null): void {
    window.clearTimeout(this.idleTimer);
    if (!this.present || document.hidden || this.act) return;
    // With reduced motion there is one idle animation after something was done,
    // and then it stands still.
    if (ms === null && prefersReducedMotion()) return;
    const pause = ms ?? IDLE_PAUSE_MIN_MS + Math.random() * (IDLE_PAUSE_MAX_MS - IDLE_PAUSE_MIN_MS);
    this.idleTimer = window.setTimeout(() => this.idle(ms === null), pause);
  }

  private idle(mayBlink: boolean): void {
    const names = this.figure.names().filter((name) => name.startsWith('Idle'));
    const others = names.filter((name) => name !== this.lastIdle);
    let name = pick(others.length > 0 ? others : names);
    if (mayBlink && this.figure.has('Blink') && Math.random() < BLINK_CHANCE) name = 'Blink';
    if (!name) return;
    this.lastIdle = name;
    this.start(this.softAct(name, IDLE_MAX_MS));
  }
}

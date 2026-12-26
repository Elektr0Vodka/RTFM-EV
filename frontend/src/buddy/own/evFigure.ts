import type {
  BuddyFigure,
  BuddyNotice,
  BuddyPicture,
  BuddyTrip,
  FigureCallbacks,
} from '../buddyFigure';
import { actingFor } from '../buddyActing';
import { BUDDY_SCALE, DEFAULT_BUDDY_LOOK, type BuddyLook } from '../buddyLook';
import { BuddyPlayer, type BuddyBody } from '../buddyPlayer';
import { THEME_CHANGE_EVENT } from '../../utils/theme';
import type { EvFrame, EvStep } from './evAnimator';
import { EvBuddy } from './evBuddy';
import { EV_CHARACTERS, type EvCharacter, type EvCharacterId } from './evCharacters';
import type { EvActionName, EvClipParams } from './evClips';
import { evFrameSize } from './evDims';
import type { EvFaceState } from './evFace';
import { resolveEvColours, type EvBalloon } from './evOptions';
import { cssColour } from './evPalette';

/**
 * One of RTFM-EV's own buddies as a figure the buddy player can direct, with a
 * body of its own on the page (the sprite characters get theirs from clippyjs:
 * element, balloon, dragging). The player speaks Microsoft Agent's animation
 * names; `MOVES` says what each one is for this family.
 */

/** His height on the page (feet to the top of the case) at the normal size, CSS pixels. */
export const EV_BUDDY_HEIGHT = 150;
/** The balloon stays this long after the last word. */
const BALLOON_LINGER_MS = 6000;
/** Reading time: this long per character, within bounds. */
const READ_MS_PER_CHAR = 55;
const SCREEN_EDGE_PX = 5;

type Move =
  { action: EvActionName; params?: Partial<EvClipParams> } | { face: EvFaceState; seconds: number };

/**
 * The player's vocabulary. A character's left is the right of the screen, as
 * in Microsoft Agent's `Gesture...` animations.
 */
const MOVES: Record<string, Move> = {
  Show: { action: 'perk' },
  Acknowledge: { action: 'perk' },
  GetAttention: { action: 'tap' },
  Wave: { action: 'tap' },
  Alert: { action: 'hop' },
  Surprised: { action: 'hop' },
  Congratulate: { action: 'fistPump' },
  Pleased: { face: { expr: 'pleased' }, seconds: 1.6 },
  Announce: { action: 'antenna' },
  Explain: { action: 'point', params: { dirX: 0.35, dirY: 0.94 } },
  Thinking: { action: 'chin' },
  GestureLeft: { action: 'point', params: { dirX: 1, dirY: 0.15 } },
  GestureRight: { action: 'point', params: { dirX: -1, dirY: 0.1 } },
  GestureUp: { action: 'point', params: { dirX: 0.35, dirY: 0.94 } },
  GestureDown: { action: 'point', params: { dirX: 0.5, dirY: -0.85 } },
  ClickedOn: { action: 'hop' },
  Wink: { action: 'wink' },
  Reading: { action: 'showManual' },
  Writing: { action: 'type' },
  Searching: { action: 'judge' },
};

/** Every animation name of the player that the family has a movement for. */
export const EV_MOVE_NAMES: readonly string[] = Object.keys(MOVES);

const IDLE_PREFIX = 'Idle';

class EvFigure implements BuddyFigure {
  readonly size: { width: number; height: number };
  private readonly moves_: Record<string, Move>;
  private token = 0;
  /** Ends the animation that is on (calls its `onEnd`), unless another took over. */
  private ending: (() => void) | null = null;
  private shown = false;
  /** A walk the player asked for: the element follows him until he arrives. */
  private trip: { x: number; y: number; done: () => void; until: 'arrived' | 'script-end' } | null =
    null;

  constructor(
    private readonly buddy: EvBuddy,
    private readonly el: HTMLElement,
    character: EvCharacter,
    private readonly moved: () => void
  ) {
    this.size = evFrameSize(buddy.height);
    // What he does unasked is his own: one idle animation per habit.
    const idles = Object.fromEntries(
      character.habits.map((habit, i): [string, Move] => [
        `${IDLE_PREFIX}${i + 1}`,
        { action: habit.action },
      ])
    );
    const own = Object.fromEntries(
      Object.entries(character.moves ?? {}).map(([name, action]): [string, Move] => [
        name,
        { action },
      ])
    );
    this.moves_ = { ...MOVES, ...own, ...idles };
  }

  names(): string[] {
    return Object.keys(this.moves_).filter((name) => this.has(name));
  }

  has(name: string): boolean {
    const move = this.moves_[name];
    if (!move) return false;
    return 'face' in move || this.buddy.animator.canPlay(move.action);
  }

  moves(name: string): boolean {
    return this.has(name);
  }

  get visible(): boolean {
    return this.shown;
  }

  stand(): void {
    this.shown = true;
    // The player asks this after every animation, also the ones he skipped
    // because he is away: it must not take his walk from him.
    if (!this.trip && !this.away) this.buddy.stopActing();
  }

  picture(): BuddyPicture | null {
    if (!this.shown) return null;
    return { image: this.buddy.picture, ...this.size, layers: [[0, 0]] };
  }

  play(name: string, callbacks: FigureCallbacks): void {
    this.shown = true;
    const token = ++this.token;
    this.settle();
    const move = this.moves_[name];
    const end = () => {
      if (token === this.token) callbacks.onEnd();
    };
    this.ending = end;
    // On his way somewhere he finishes that first: the player's idle animations
    // and tricks would otherwise take his errand away from him.
    // Gone for a walk, he is not called back for an idle animation either:
    // only something that is about the user brings him home.
    if (!move || this.trip || (this.away && name.startsWith(IDLE_PREFIX))) {
      window.setTimeout(end, 0);
      return;
    }
    const steps: EvStep[] =
      'face' in move
        ? [{ do: 'face', face: move.face, seconds: move.seconds }]
        : [{ do: 'act', name: move.action, params: move.params }];
    // The script's last step runs on a later frame, so `onEnd` never comes
    // while `play` is still running.
    this.buddy.run([...steps, { do: 'call', fn: end }]);
  }

  exit(): void {
    const end = this.ending;
    this.ending = null;
    if (!this.trip && !this.away) this.buddy.stopActing();
    // Nothing of his holds a pose: asked to wrap up, he is done.
    if (end) window.setTimeout(end, 0);
  }

  stop(): void {
    this.token += 1;
    this.ending = null;
    // A trip ends through the function `goTo` or `attend` returned, not here.
    if (!this.trip && !this.away) this.buddy.stopActing();
  }

  /** Wandered off, or on his way out or back. */
  private get away(): boolean {
    return this.roaming || this.buddy.animator.isAway;
  }

  /** The element's top-left corner as the point between his feet, and back. */
  private feetAt(left: number, top: number): { x: number; y: number } {
    const feet = this.buddy.feet;
    return { x: left + feet.x, y: top + feet.y };
  }

  /** The element's top-left corner: where the player put it, else where it is drawn. */
  private corner(): { left: number; top: number } {
    const left = parseFloat(this.el.style.left);
    const top = parseFloat(this.el.style.top);
    if (Number.isFinite(left) && Number.isFinite(top)) return { left, top };
    const rect = this.el.getBoundingClientRect();
    return { left: rect.left, top: rect.top };
  }

  private standHere(): void {
    const { left, top } = this.corner();
    this.buddy.place(this.feetAt(left, top));
  }

  goTo(trip: BuddyTrip, done: () => void): () => void {
    if (this.buddy.animator.isCalm) {
      // Reduced motion: no walk, he is simply there.
      this.el.style.left = `${trip.x}px`;
      this.el.style.top = `${trip.y}px`;
      this.moved();
      done();
      return () => {};
    }
    this.token += 1;
    this.standHere();
    const mine = { x: trip.x, y: trip.y, done, until: 'arrived' as const };
    this.trip = mine;
    this.buddy.walkTo(this.feetAt(trip.x, trip.y));
    return () => {
      if (this.trip === mine) this.trip = null;
    };
  }

  attend(notice: BuddyNotice, done: () => void): () => void {
    this.token += 1;
    this.standHere();
    const rect = this.corner();
    const mine = { x: rect.left, y: rect.top, done, until: 'script-end' as const };
    this.trip = mine;
    this.buddy.notify({
      count: notice.count,
      label: notice.label,
      target: notice.point,
      home: this.feetAt(rect.left, rect.top),
    });
    return () => {
      if (this.trip !== mine) return;
      // Cut short: he is put back where he came from.
      this.trip = null;
      this.buddy.stopActing();
      this.el.style.left = `${mine.x}px`;
      this.el.style.top = `${mine.y}px`;
      this.moved();
    };
  }

  /** Told when he is back from wandering off. */
  onBack: (() => void) | null = null;
  /** He left by himself and has not come back yet: his element goes with him. */
  private roaming = false;

  /** His spot when he last stood still; he walks back to it from a wander. */
  private home: { left: number; top: number } | null = null;

  /**
   * The window changed size: he, the spot he is walking to and the one he
   * returns to are brought inside it.
   */
  resized(): void {
    const maxLeft = window.innerWidth - this.size.width - SCREEN_EDGE_PX;
    const maxTop = window.innerHeight - this.size.height - SCREEN_EDGE_PX;
    const inside = (left: number, top: number) => ({
      left: Math.max(SCREEN_EDGE_PX, Math.min(left, maxLeft)),
      top: Math.max(SCREEN_EDGE_PX, Math.min(top, maxTop)),
    });
    if (this.trip) {
      const to = inside(this.trip.x, this.trip.y);
      this.trip.x = to.left;
      this.trip.y = to.top;
    } else if (this.roaming || this.buddy.animator.isAway) {
      // Gone for a walk in a window that is not there any more: back he comes.
      if (this.home) this.wanderFrom(inside(this.home.left, this.home.top));
      this.buddy.comeBack();
    } else {
      const { left, top } = this.corner();
      const spot = inside(left, top);
      this.el.style.left = `${spot.left}px`;
      this.el.style.top = `${spot.top}px`;
      this.standHere();
      if (this.shown) this.wanderFrom(spot);
    }
    this.moved();
  }

  private wanderFrom(home: { left: number; top: number }): void {
    this.home = home;
    this.buddy.setWander({
      stage: { width: window.innerWidth, height: window.innerHeight },
      home: this.feetAt(home.left, home.top),
    });
  }

  /**
   * Let him wander off when nothing happens: tell him where he stands now and
   * how big the window is. Called when he is shown, dragged or the window
   * changes; not while he is on an errand or away.
   */
  settle(): void {
    if (this.trip || this.roaming || this.buddy.animator.isBusy) return;
    this.standHere();
    this.wanderFrom(this.corner());
  }

  /** Called for every frame he draws: while he travels, his element goes with him. */
  onFrame(frame: EvFrame): void {
    if (!this.trip && (this.roaming || this.buddy.animator.isAway)) {
      this.roaming = true;
      const feet = this.buddy.feet;
      this.el.style.transition = '';
      this.el.style.left = `${frame.x - feet.x}px`;
      this.el.style.top = `${frame.y - feet.y}px`;
      this.moved();
      if (frame.events.includes('returned')) {
        this.roaming = false;
        this.onBack?.();
      }
      return;
    }
    const trip = this.trip;
    if (!trip) return;
    const feet = this.buddy.feet;
    const { style } = this.el;
    style.transition = '';
    if (frame.events.includes(trip.until)) {
      this.trip = null;
      style.left = `${trip.x}px`;
      style.top = `${trip.y}px`;
      this.moved();
      trip.done();
      return;
    }
    style.left = `${frame.x - feet.x}px`;
    style.top = `${frame.y - feet.y}px`;
    this.moved();
  }
}

/** What every balloon has, and what each style adds. All colours are theme tokens. */
const BALLOON_BASE = 'fixed hidden max-w-64 cursor-pointer px-3 py-2 text-compact shadow-md';
const BALLOON_STYLES: Record<EvBalloon, string> = {
  bubble: 'rounded-2xl border border-border bg-popover text-popover-foreground',
  terminal: 'rounded-none border border-border bg-background font-mono',
  comic: 'rounded-3xl border-2 border-foreground bg-card font-semibold text-card-foreground',
  note: 'rounded-sm border border-warning/40 bg-warning/15 text-foreground -rotate-1',
};

/**
 * A speech balloon above him. The terminal style is written in his own screen
 * colour behind his prompt, like a line he typed.
 */
function makeBalloon(anchor: HTMLElement, buddy: EvBuddy) {
  const el = document.createElement('div');
  el.setAttribute('role', 'status');
  document.body.append(el);
  let timer = 0;
  let style: EvBalloon = 'bubble';
  let hidden = true;
  const dress = () => {
    const options = buddy.getOptions();
    style = options.balloon;
    el.className = `${BALLOON_BASE} ${BALLOON_STYLES[style]}`;
    el.classList.toggle('hidden', hidden);
    el.style.color = style === 'terminal' ? cssColour(resolveEvColours(options).screen) : '';
  };
  dress();
  const place = () => {
    if (hidden) return;
    const box = anchor.getBoundingClientRect();
    const own = el.getBoundingClientRect();
    const left = Math.max(
      SCREEN_EDGE_PX,
      Math.min(
        box.left + box.width / 2 - own.width / 2,
        window.innerWidth - own.width - SCREEN_EDGE_PX
      )
    );
    // Above him when there is room, else below.
    const above = box.top + box.height * 0.1 - own.height;
    const wanted = above >= SCREEN_EDGE_PX ? above : box.bottom;
    const top = Math.max(
      SCREEN_EDGE_PX,
      Math.min(wanted, window.innerHeight - own.height - SCREEN_EDGE_PX)
    );
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  };
  return {
    el,
    place,
    /** Take the style (and screen colour) from his options again. */
    dress,
    speak(text: string, done: () => void) {
      window.clearTimeout(timer);
      dress();
      el.textContent = style === 'terminal' ? `${buddy.character.voice.prompt} ${text}` : text;
      hidden = false;
      el.classList.remove('hidden');
      place();
      // The words also run over his screen, and his moustache moves.
      buddy.say(text);
      const reading = Math.max(1500, Math.min(9000, text.length * READ_MS_PER_CHAR));
      timer = window.setTimeout(() => {
        done();
        timer = window.setTimeout(() => {
          hidden = true;
          el.classList.add('hidden');
        }, BALLOON_LINGER_MS);
      }, reading);
    },
    hide() {
      window.clearTimeout(timer);
      hidden = true;
      el.classList.add('hidden');
    },
    dispose() {
      window.clearTimeout(timer);
      el.remove();
    },
  };
}

/** Dark pages get the light contour and the other way round. */
function outlineForPage(): 'dark' | 'light' {
  return document.documentElement.dataset.tone === 'light' ? 'dark' : 'light';
}

/** Let the user drag him about; the element stays inside the window. */
function makeDraggable(el: HTMLElement, moved: () => void): () => void {
  const onDown = (down: MouseEvent) => {
    if (down.button !== 0) return;
    const start = el.getBoundingClientRect();
    const onMove = (move: MouseEvent) => {
      const left = start.left + move.clientX - down.clientX;
      const top = start.top + move.clientY - down.clientY;
      el.style.transition = '';
      el.style.left = `${Math.max(SCREEN_EDGE_PX, Math.min(left, window.innerWidth - start.width - SCREEN_EDGE_PX))}px`;
      el.style.top = `${Math.max(SCREEN_EDGE_PX, Math.min(top, window.innerHeight - start.height - SCREEN_EDGE_PX))}px`;
      moved();
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', () => window.removeEventListener('mousemove', onMove), {
      once: true,
    });
  };
  el.addEventListener('mousedown', onDown);
  return () => el.removeEventListener('mousedown', onDown);
}

/**
 * One of the family, or a buddy made in the editor, as a player the host can
 * use like any other buddy: hidden, appended to the page, ready for `show()`.
 */
export function createOwnPlayer(
  character: EvCharacterId | EvCharacter,
  look: BuddyLook = DEFAULT_BUDDY_LOOK
): BuddyPlayer {
  const who = typeof character === 'string' ? EV_CHARACTERS[character] : character;
  const el = document.createElement('div');
  el.className = 'fixed hidden cursor-grab select-none';
  const canvas = document.createElement('canvas');
  canvas.className = 'block';
  el.append(canvas);
  document.body.append(el);

  // The figure is made after the buddy, which already draws its first frame.
  const late: { figure: EvFigure | null } = { figure: null };
  const heightPx = Math.round(EV_BUDDY_HEIGHT * BUDDY_SCALE[look.size]);
  const buddy = new EvBuddy({
    canvas,
    heightPx,
    calm: look.motion === 'system' ? 'auto' : look.motion === 'calm',
    character: who,
    options: { outline: outlineForPage() },
    onFrame: (frame) => late.figure?.onFrame(frame),
  });
  const balloon = makeBalloon(el, buddy);
  const figure = new EvFigure(buddy, el, who, balloon.place);
  late.figure = figure;
  const size = evFrameSize(heightPx);
  el.style.width = `${size.width}px`;
  el.style.height = `${size.height}px`;

  const stopDragging = makeDraggable(el, balloon.place);
  // Where he stands is his home; it moves with a drag and with the window.
  const settle = () => window.setTimeout(() => figure.settle(), 0);
  el.addEventListener('mouseup', settle);
  const resized = () => window.setTimeout(() => figure.resized(), 0);
  window.addEventListener('resize', resized);
  const onTheme = () => buddy.setOptions({ outline: outlineForPage() });
  window.addEventListener(THEME_CHANGE_EVENT, onTheme);
  // He looks with the user: what is focused or clicked, or where the pointer rests.
  buddy.lookWith({ map: (x, y) => ({ x, y }) });

  const body: BuddyBody = {
    el,
    // A made buddy speaks with the voice of the one it started from.
    voice: who.id,
    // The general rules fit: his moves carry the names the moods and directions ask
    // for (`MOVES`, and a preset's own `moves`), and he walks instead of sliding.
    acting: actingFor(who.id, figure),
    onBack(handler) {
      figure.onBack = handler;
      return () => {
        if (figure.onBack === handler) figure.onBack = null;
      };
    },
    balloon: { el: balloon.el, speak: balloon.speak, hide: balloon.hide },
    figure,
    motion: look.motion,
    holdStill: (held) => buddy.animator.setStayPut(held),
    reposition() {
      // From where the host put him (his style), not from a layout box.
      const x = parseFloat(el.style.left);
      const y = parseFloat(el.style.top);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        const left = Math.max(
          SCREEN_EDGE_PX,
          Math.min(x, window.innerWidth - size.width - SCREEN_EDGE_PX)
        );
        const top = Math.max(
          SCREEN_EDGE_PX,
          Math.min(y, window.innerHeight - size.height - SCREEN_EDGE_PX)
        );
        el.style.left = `${left}px`;
        el.style.top = `${top}px`;
      }
      balloon.place();
    },
    dispose() {
      window.removeEventListener(THEME_CHANGE_EVENT, onTheme);
      window.removeEventListener('resize', resized);
      stopDragging();
      balloon.dispose();
      buddy.dispose();
      el.remove();
    },
  };
  return new BuddyPlayer(body);
}

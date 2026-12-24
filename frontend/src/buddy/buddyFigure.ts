/**
 * What a buddy looks like: it performs named animations and says when they are
 * over. When to play what is up to `BuddyPlayer`, which only knows this
 * interface. The sprite sheet characters are one kind (`SpriteFigure`); another
 * kind (a drawn or 3D character) implements the same members.
 */

/** Part of an image to show, layers from bottom to top (px in the image). */
export interface BuddyPicture {
  image: string | CanvasImageSource;
  width: number;
  height: number;
  layers: readonly (readonly [x: number, y: number])[];
}

export interface FigureCallbacks {
  /** The animation holds its last pose until `exit()` is called. Called at most once. */
  onHold: () => void;
  /** It is over. Called once, never while `play()` is still running. */
  onEnd: () => void;
}

/** A trip to a spot on screen, next to the thing it is about. */
export interface BuddyTrip {
  /** Where the top-left corner of the buddy goes (viewport px, already kept on screen). */
  x: number;
  y: number;
  /** Time for the trip; 0 is a jump. */
  ms: number;
  /** What it is going to, or null (viewport px). */
  target: { left: number; top: number; width: number; height: number } | null;
}

/** Something a line is about: how many, and where it is on screen (viewport px). */
export interface BuddyNotice {
  count: number;
  /** A short name for it, when the figure can show one. */
  label?: string;
  point: { x: number; y: number };
}

export interface BuddyFigure {
  readonly size: { width: number; height: number };
  /** Animation names, in the vocabulary of Microsoft Agent (`Show`, `Idle...`, `GestureLeft`). */
  names(): string[];
  has(name: string): boolean;
  /** Whether the animation shows more than one picture. */
  moves(name: string): boolean;
  /** Start an animation; one that is on is dropped without its callbacks. */
  play(name: string, callbacks: FigureCallbacks): void;
  /** Ask the running animation to wrap up. */
  exit(): void;
  /** Drop the running animation; the picture stays. No timer may be left. */
  stop(): void;
  /** Whether there is a picture now. */
  readonly visible: boolean;
  /** Show the pose it stands in while nothing happens. */
  stand(): void;
  /** The current picture, for whoever draws the buddy in another way. */
  picture(): BuddyPicture | null;
  /**
   * Travel in its own way (walking over, say) and leave the element at the
   * trip's `x` and `y`. Without this the player glides it there. Returns a
   * function that ends the trip without calling `done`.
   */
  goTo?(trip: BuddyTrip, done: () => void): () => void;
  /**
   * Go to what a line is about and point it out in its own way (walk over and
   * knock on the glass, say), then come back. Without this the player plays a
   * gesture toward it. `done` is called once it is over. Returns a function
   * that ends the bookkeeping without calling `done`.
   */
  attend?(notice: BuddyNotice, done: () => void): () => void;
}

export interface SpriteFrame {
  /** Milliseconds. */
  duration: number;
  images?: readonly (readonly number[])[];
  /** Frame to go to when the animation is asked to wrap up. */
  exitBranch?: number;
  branching?: { branches: readonly { frameIndex: number; weight: number }[] };
}

/** The animation data clippyjs reads (`agent.json`). */
export interface SpriteData {
  framesize: readonly number[];
  animations: Record<string, { frames: readonly SpriteFrame[]; useExitBranching?: boolean }>;
}

interface Run {
  frames: readonly SpriteFrame[];
  /** Holds its last pose until asked to exit. */
  holds: boolean;
  /** Last frame that was entered; -1 before the first. */
  index: number;
  exiting: boolean;
  /** Frames entered while exiting, so a ring of exit frames ends too. */
  exited: Set<number>;
  held: boolean;
  callbacks: FigureCallbacks;
}

/** Frames of 0 ms that do have a picture stay for this long. */
const MIN_FRAME_MS = 10;
/** Empty 0 ms frames passed in one go before the browser gets a turn. */
const MAX_HOPS = 100;

/**
 * A frame without a picture that lasts 0 ms is there to branch from, or marks
 * the end. Microsoft Agent never shows it; drawing it makes the buddy vanish.
 */
function isBranchOnly(frame: SpriteFrame): boolean {
  return !frame.duration && !frame.images?.length;
}

/** The pose a character stands in while nothing happens. */
export function restLayers({ animations }: SpriteData): BuddyPicture['layers'] {
  const shown = (name: string) =>
    (animations[name]?.frames ?? []).filter((frame) => frame.images?.length);
  const idle = Object.keys(animations).find(
    (name) => name.startsWith('Idle') && shown(name).length > 0
  );
  return layersOf(shown('Show').pop() ?? (idle ? shown(idle)[0] : undefined));
}

function layersOf(frame: SpriteFrame | undefined): BuddyPicture['layers'] {
  return (frame?.images ?? []).map(([x, y]) => [x, y] as const);
}

/** Plays Microsoft Agent animations from a sprite sheet. */
export class SpriteFigure implements BuddyFigure {
  readonly size: { width: number; height: number };
  private readonly frame: { width: number; height: number };
  private run: Run | null = null;
  private timer = 0;
  private layers: BuddyPicture['layers'] = [];
  /** The next picture does not follow from the one before it. */
  private cut = true;

  /**
   * `paint` gets the layers of every new picture; none means nothing to see.
   * With `cut` it is a jump: another animation, or its exit. `size` is how
   * large a frame is on screen, when that is not its own size.
   */
  constructor(
    private readonly data: SpriteData,
    private readonly image: BuddyPicture['image'],
    private readonly paint: (layers: BuddyPicture['layers'], cut: boolean) => void,
    size?: { width: number; height: number }
  ) {
    const [width = 124, height = 93] = data.framesize;
    this.frame = { width, height };
    this.size = size ?? this.frame;
  }

  names(): string[] {
    return Object.keys(this.data.animations);
  }

  has(name: string): boolean {
    return (this.data.animations[name]?.frames.length ?? 0) > 0;
  }

  moves(name: string): boolean {
    const pictures = new Set<string>();
    for (const { images } of this.data.animations[name]?.frames ?? []) {
      if (images?.length) pictures.add(JSON.stringify(images));
    }
    return pictures.size > 1;
  }

  get visible(): boolean {
    return this.layers.length > 0;
  }

  picture(): BuddyPicture | null {
    return this.visible ? { image: this.image, ...this.frame, layers: this.layers } : null;
  }

  stand(): void {
    const rest = restLayers(this.data);
    this.cut = true;
    if (rest.length > 0) this.draw(rest);
  }

  play(name: string, callbacks: FigureCallbacks): void {
    this.stop();
    const animation = this.data.animations[name];
    const run: Run = {
      frames: animation?.frames ?? [],
      holds: animation?.useExitBranching === true,
      index: -1,
      exiting: false,
      exited: new Set(),
      held: false,
      callbacks,
    };
    this.run = run;
    this.cut = true;
    if (run.frames.length > 0) this.enter(run, 0);
    else this.later(run, 0, () => this.end(run));
  }

  exit(): void {
    const run = this.run;
    if (!run || run.exiting) return;
    run.exiting = true;
    // A held pose has no timer of its own any more.
    if (!this.timer) this.later(run, 0, () => this.advance(run));
  }

  stop(): void {
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.run = null;
  }

  private later(run: Run, ms: number, step: () => void): void {
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      if (this.run === run) step();
    }, ms);
  }

  private end(run: Run): void {
    this.stop();
    run.callbacks.onEnd();
  }

  private draw(layers: BuddyPicture['layers']): void {
    this.layers = layers;
    this.paint(layers, this.cut);
    this.cut = false;
  }

  /** The frame after the current one, or null at the end. */
  private next(run: Run): number | null {
    const last = run.frames.length - 1;
    if (run.index >= last) return null;
    const frame = run.frames[run.index];
    if (run.exiting && frame.exitBranch !== undefined && !run.exited.has(frame.exitBranch)) {
      this.cut ||= frame.exitBranch !== run.index + 1;
      return Math.min(frame.exitBranch, last);
    }
    let roll = Math.random() * 100;
    for (const { frameIndex, weight } of frame.branching?.branches ?? []) {
      if (roll <= weight) {
        // Wrapping up only goes forward, or a loop without an exit goes on for ever.
        return run.exiting && frameIndex <= run.index ? run.index + 1 : Math.min(frameIndex, last);
      }
      roll -= weight;
    }
    return run.index + 1;
  }

  private advance(run: Run): void {
    const next = this.next(run);
    if (next === null) this.end(run);
    else this.enter(run, next);
  }

  private enter(run: Run, first: number): void {
    const last = run.frames.length - 1;
    let index = first;
    for (let hops = 0; ; hops += 1) {
      // The last frame of a holding animation is only shown on the way out.
      if (index === last && run.holds && !run.exiting && run.index >= 0) {
        this.hold(run);
        return;
      }
      run.index = index;
      if (run.exiting) run.exited.add(index);
      if (!isBranchOnly(run.frames[index])) break;
      const next = this.next(run);
      if (next === null || hops >= MAX_HOPS) {
        this.later(run, 0, () => this.advance(run));
        return;
      }
      index = next;
    }
    const frame = run.frames[index];
    this.draw(layersOf(frame));
    const single = last === 0 && run.holds && !run.exiting;
    if (single) this.hold(run);
    else this.later(run, Math.max(frame.duration, MIN_FRAME_MS), () => this.advance(run));
  }

  private hold(run: Run): void {
    const frame = run.frames[run.index];
    // Some poses keep moving while they are held; the others need no timer.
    if (frame.branching) {
      this.later(run, Math.max(frame.duration, MIN_FRAME_MS), () => this.advance(run));
    }
    if (run.held) return;
    run.held = true;
    run.callbacks.onHold();
  }
}

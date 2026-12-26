import {
  EvAnimator,
  type EvFrame,
  type EvNotice,
  type EvPace,
  type EvPoint,
  type EvStep,
  type EvWander,
} from './evAnimator';
import { evCellsFromPixels, evPlaceFace, type EvCellFrame } from './evCells';
import { EV_CHARACTERS, evFaceStyleOf, type EvCharacter, type EvCharacterId } from './evCharacters';
import type { EvActionName, EvClipParams } from './evClips';
import { evFeetPoint, evFrameSize } from './evDims';
import type { EvExpression, EvFaceState } from './evFace';
import { evPropsOf, normaliseEvOptions, resolveEvColours, type EvOptions } from './evOptions';
import { EvRenderer } from './evRenderer';

/**
 * One of the family on a page: the animator, the renderer and the loop that joins
 * them. The picture is copied onto a plain 2D canvas the host owns, so the
 * host can treat him like any other picture and he keeps his last frame when
 * the WebGL context is away.
 *
 * The loop draws only when something moves: every frame while he acts, a few
 * frames a second while he merely breathes, and one frame per change (the
 * cursor blink) once he is at rest. It stops while the tab is in the
 * background or the canvas is off screen, and gives the WebGL context back
 * then.
 */

export type EvCalmMode = boolean | 'auto';

/** How the controller learns what the user is attending to (see `EvBuddy.lookWith`). */
export interface EvLookWith {
  /**
   * A position in the window (client pixels) as his page position, in the
   * pixels his own position uses; null when it is not on his page.
   */
  map(clientX: number, clientY: number): EvPoint | null;
  /** Only what happens inside this element counts; the whole document when left out. */
  root?: HTMLElement;
}

/** A focused or clicked element holds his attention this long, a resting pointer this long. */
const FOCUS_HOLD_MS = 7000;
const REST_HOLD_MS = 9000;
/** The pointer has to lie still this long before he looks at it: no chasing the mouse. */
const POINTER_REST_MS = 900;

export interface EvBuddyConfig {
  /** The canvas he is drawn on. Its size is set here. */
  canvas: HTMLCanvasElement;
  /** His height in CSS pixels (feet to the top of the case). */
  heightPx?: number;
  /** Which of the family; ElektroVodka when left out. */
  character?: EvCharacterId | EvCharacter;
  /** Changes on top of the character's own look. */
  options?: Partial<EvOptions>;
  /** `auto` follows the system's reduced-motion setting. */
  calm?: EvCalmMode;
  seed?: number;
  fidgets?: boolean;
  restAfter?: number;
  /** Called after every drawn frame: the host moves the canvas to `frame.x/y`. */
  onFrame?: (frame: EvFrame) => void;
  /** False: no loop, the caller drives time with `step()` (tests, screenshots). */
  autoRun?: boolean;
}

const AMBIENT_FRAME_MS = 1000 / 15;
/** Background or off screen this long: the WebGL context is given back. */
const RELEASE_AFTER_MS = 4000;

export class EvBuddy {
  readonly animator: EvAnimator;
  readonly renderer: EvRenderer;
  /** Counters for the cost report. */
  readonly stats = { frames: 0, lastDrawMs: 0, totalDrawMs: 0 };

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private who: EvCharacter;
  private options: EvOptions;
  private heightPx: number;
  private calm: EvCalmMode;
  private onFrame?: (frame: EvFrame) => void;
  private autoRun: boolean;
  private frame: EvFrame;

  private raf = 0;
  private timer = 0;
  private releaseTimer = 0;
  private lastTime = 0;
  private visible = true;
  private onScreen = true;
  private disposed = false;
  private listening = false;
  private lookConfig: EvLookWith | null = null;
  private focusSpot: { point: EvPoint; until: number } | null = null;
  private restSpot: { point: EvPoint; until: number } | null = null;
  private restTimer = 0;
  private attentionTimer = 0;
  private viewYaw = 0;
  private motionQuery: MediaQueryList | null = null;
  private observer: IntersectionObserver | null = null;

  constructor(config: EvBuddyConfig) {
    this.canvas = config.canvas;
    this.ctx = this.canvas.getContext('2d');
    const chosen = config.character ?? 'elektrovodka';
    this.who = typeof chosen === 'string' ? EV_CHARACTERS[chosen] : chosen;
    this.options = normaliseEvOptions({ ...this.who.options, ...config.options }, this.who.options);
    this.heightPx = config.heightPx ?? 160;
    this.calm = config.calm ?? 'auto';
    this.onFrame = config.onFrame;
    this.autoRun = config.autoRun ?? true;
    this.animator = new EvAnimator({
      seed: config.seed,
      heightPx: this.heightPx,
      props: evPropsOf(this.options),
      habits: this.who.habits,
      fidgets: config.fidgets,
      restAfter: config.restAfter,
    });
    this.renderer = new EvRenderer();
    this.renderer.setOptions(this.options, evFaceStyleOf(this.who, this.options));
    this.resize();

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.motionQuery.addEventListener('change', this.onMotionChange);
    }
    this.applyCalm();
    if (typeof document !== 'undefined') {
      this.visible = !document.hidden;
      document.addEventListener('visibilitychange', this.onVisibility);
    }
    if (typeof IntersectionObserver !== 'undefined') {
      this.observer = new IntersectionObserver((entries) => {
        this.onScreen = entries[entries.length - 1]?.isIntersecting ?? true;
        this.onShownChange();
      });
      this.observer.observe(this.canvas);
    }
    this.frame = this.animator.tick(0);
    this.draw();
    this.kick();
  }

  // ---- look --------------------------------------------------------------

  getOptions(): EvOptions {
    return { ...this.options };
  }

  setOptions(patch: Partial<EvOptions>): void {
    this.options = normaliseEvOptions({ ...this.options, ...patch }, this.who.options);
    this.renderer.setOptions(this.options, evFaceStyleOf(this.who, this.options));
    this.animator.setProps(evPropsOf(this.options));
    this.redraw();
  }

  get character(): EvCharacter {
    return this.who;
  }

  /**
   * Become another of the family, or a buddy made in the editor (see
   * `evCharacterOf`): his own look, voice and habits. The outline
   * stays, since it follows the page and not the character.
   */
  setCharacter(id: EvCharacterId | EvCharacter, patch: Partial<EvOptions> = {}): void {
    this.who = typeof id === 'string' ? EV_CHARACTERS[id] : id;
    this.animator.setHabits(this.who.habits);
    this.animator.stop();
    this.setOptions({ ...this.who.options, outline: this.options.outline, ...patch });
  }

  get height(): number {
    return this.heightPx;
  }

  setHeight(px: number): void {
    this.heightPx = px;
    this.animator.setHeight(px);
    this.resize();
    this.redraw();
  }

  setCalm(mode: EvCalmMode): void {
    this.calm = mode;
    this.applyCalm();
    this.redraw();
  }

  /** Turn the whole figure for a look from another side (a preview turntable). */
  setViewYaw(yaw: number): void {
    this.viewYaw = yaw;
    this.redraw();
  }

  /** The canvas point (CSS px) that belongs on his page position. */
  get feet(): EvPoint {
    return evFeetPoint(this.heightPx);
  }

  /** His current picture: the canvas itself. */
  get picture(): HTMLCanvasElement {
    return this.canvas;
  }

  get lastFrame(): EvFrame {
    return this.frame;
  }

  // ---- behaviour ---------------------------------------------------------

  play(name: EvActionName, params?: Partial<EvClipParams>): boolean {
    const played = this.animator.play(name, params);
    this.kick();
    return played;
  }

  say(text: string): void {
    this.animator.say(text);
    this.kick();
  }

  setExpression(face: EvFaceState | EvExpression | null): void {
    this.animator.setExpression(face);
    this.kick();
  }

  lookAt(point: EvPoint | null): void {
    this.animator.lookAt(point);
    this.kick();
  }

  place(point: EvPoint): void {
    this.animator.place(point);
    this.redraw();
  }

  recall(point: EvPoint): void {
    this.animator.recall(point);
    this.redraw();
  }

  walkTo(point: EvPoint, pace?: EvPace): void {
    this.animator.walkTo(point, pace);
    this.kick();
  }

  /**
   * Let him wander off when nothing happens (null: never). With
   * `returnOnInput` any sign of the user (pointer, key, the tab coming back)
   * calls him back; a `returned` event in `onFrame` is the moment for an excuse.
   */
  setWander(wander: EvWander | null, returnOnInput = true): void {
    this.animator.setWander(wander);
    const listen = wander !== null && returnOnInput;
    if (listen !== this.listening && typeof window !== 'undefined') {
      this.listening = listen;
      for (const type of ['pointermove', 'pointerdown', 'keydown'] as const) {
        if (listen) window.addEventListener(type, this.onInput, { passive: true });
        else window.removeEventListener(type, this.onInput);
      }
    }
    this.kick();
  }

  /** What the user is attending to, as a page position; null for nothing. */
  setAttention(point: EvPoint | null): void {
    this.animator.setAttention(point);
    this.kick();
  }

  /** Turn and look at a spot on the page for a while, then back to the viewer. */
  watch(point: EvPoint, seconds?: number): void {
    this.animator.watch(point, seconds);
    this.kick();
  }

  /**
   * "Look with me": he follows the user's attention by himself (null: off).
   * In order of priority: what a notification points at (that is part of
   * `notify`), then the focused or just clicked or tapped element, then the
   * mouse pointer once it has rested for a moment. A touch screen has no
   * resting pointer, so there he goes by focus and the last tap. A pointer
   * that merely moves does nothing.
   */
  lookWith(config: EvLookWith | null): void {
    const before = this.lookConfig?.root ?? (typeof document !== 'undefined' ? document : null);
    before?.removeEventListener('focusin', this.onFocusIn as EventListener);
    before?.removeEventListener('pointerdown', this.onPointerDown as EventListener);
    before?.removeEventListener('pointermove', this.onPointerRest as EventListener);
    window.clearTimeout(this.restTimer);
    window.clearTimeout(this.attentionTimer);
    this.focusSpot = null;
    this.restSpot = null;
    this.lookConfig = config;
    if (!config) {
      this.setAttention(null);
      return;
    }
    const root = config.root ?? document;
    root.addEventListener('focusin', this.onFocusIn as EventListener);
    root.addEventListener('pointerdown', this.onPointerDown as EventListener, { passive: true });
    root.addEventListener('pointermove', this.onPointerRest as EventListener, { passive: true });
  }

  /** Call him back from a wander. True when he was away. */
  comeBack(): boolean {
    const was = this.animator.comeBack();
    if (was) this.kick();
    return was;
  }

  /** "Go to this anchor": walk so that his knuckle can reach `target`. */
  goTo(target: EvPoint): void {
    this.walkTo(this.animator.standFor(target));
  }

  notify(notice: EvNotice): void {
    this.animator.notify(notice);
    this.kick();
  }

  run(steps: EvStep[]): void {
    this.animator.run(steps);
    this.kick();
  }

  sleep(): void {
    this.animator.sleep();
    this.kick();
  }

  wake(): void {
    this.animator.wake();
    this.kick();
  }

  stopActing(): void {
    this.animator.stop();
    this.kick();
  }

  // ---- drawing -----------------------------------------------------------

  /** Advance time by hand and draw. For `autoRun: false`. */
  step(dt: number): EvFrame {
    this.frame = this.animator.tick(dt);
    this.draw();
    return this.frame;
  }

  /**
   * The current pose as character cells: `cols` x `rows` half blocks, with the
   * face laid over his screen as text when the screen faces the viewer.
   */
  renderCells(cols: number, rows: number): EvCellFrame | null {
    const pixels = this.renderer.renderCells(this.viewed(), cols, rows);
    if (!pixels) return null;
    const cells = evCellsFromPixels(pixels.rgba, cols, rows, {
      flipY: true,
      premultiplied: true,
      linear: true,
      accent: this.options.neckwear === 'none' ? null : resolveEvColours(this.options).neckwear,
    });
    const { screen } = pixels;
    if (screen.facing > 0.8) {
      const col = Math.round(screen.x * cols);
      const row = Math.round(screen.y * rows);
      evPlaceFace(
        cells,
        {
          col,
          row,
          cols: Math.round((screen.x + screen.width) * cols) - col,
          rows: Math.round((screen.y + screen.height) * rows) - row,
        },
        this.frame.face,
        evFaceStyleOf(this.who, this.options)
      );
    }
    return cells;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.halt();
    window.clearTimeout(this.releaseTimer);
    this.motionQuery?.removeEventListener('change', this.onMotionChange);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibility);
    }
    this.observer?.disconnect();
    if (this.listening) this.setWander(null);
    if (this.lookConfig) this.lookWith(null);
    this.renderer.dispose();
  }

  // ---- internals ---------------------------------------------------------

  private viewed(): EvFrame {
    return this.viewYaw ? { ...this.frame, yaw: this.frame.yaw + this.viewYaw } : this.frame;
  }

  private get shown(): boolean {
    // Walking off the page or back onto it, he is out of sight but still moving.
    return this.visible && !this.disposed && (this.onScreen || this.animator.wantsFrames);
  }

  private onFocusIn = (event: FocusEvent) => {
    const el = event.target;
    if (!(el instanceof Element) || el === this.canvas) return;
    const box = el.getBoundingClientRect();
    this.noteSpot('focus', box.left + box.width / 2, box.top + box.height / 2);
  };

  private onPointerDown = (event: PointerEvent) => {
    if (event.target !== this.canvas) this.noteSpot('focus', event.clientX, event.clientY);
  };

  private onPointerRest = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    const { clientX, clientY } = event;
    window.clearTimeout(this.restTimer);
    this.restTimer = window.setTimeout(
      () => this.noteSpot('rest', clientX, clientY),
      POINTER_REST_MS
    );
  };

  private noteSpot(kind: 'focus' | 'rest', clientX: number, clientY: number): void {
    const point = this.lookConfig?.map(clientX, clientY);
    if (!point) return;
    const now = performance.now();
    if (kind === 'focus') this.focusSpot = { point, until: now + FOCUS_HOLD_MS };
    else this.restSpot = { point, until: now + REST_HOLD_MS };
    this.applyAttention();
  }

  /** The spot that counts now: focus or a click before a resting pointer; old ones lapse. */
  private applyAttention = () => {
    const now = performance.now();
    if (this.focusSpot && this.focusSpot.until <= now) this.focusSpot = null;
    if (this.restSpot && this.restSpot.until <= now) this.restSpot = null;
    const spot = this.focusSpot ?? this.restSpot;
    this.setAttention(spot ? spot.point : null);
    window.clearTimeout(this.attentionTimer);
    if (spot) {
      this.attentionTimer = window.setTimeout(this.applyAttention, Math.max(50, spot.until - now));
    }
  };

  private onInput = () => {
    if (this.animator.isAway) this.comeBack();
  };

  private resize(): void {
    const size = evFrameSize(this.heightPx);
    const dpr = this.dpr();
    this.canvas.width = Math.round(size.width * dpr);
    this.canvas.height = Math.round(size.height * dpr);
    this.canvas.style.width = `${size.width}px`;
    this.canvas.style.height = `${size.height}px`;
  }

  private dpr(): number {
    const ratio = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return Math.min(2, Math.max(1, ratio));
  }

  private applyCalm(): void {
    const calm = this.calm === 'auto' ? (this.motionQuery?.matches ?? false) : this.calm;
    this.animator.setCalm(calm);
  }

  private onMotionChange = () => {
    this.applyCalm();
    this.redraw();
  };

  private onVisibility = () => {
    this.visible = !document.hidden;
    if (this.visible && this.listening) this.animator.comeBack();
    this.onShownChange();
  };

  private onShownChange(): void {
    window.clearTimeout(this.releaseTimer);
    if (this.shown) {
      this.lastTime = 0;
      this.kick();
    } else {
      this.halt();
      this.releaseTimer = window.setTimeout(() => this.renderer.release(), RELEASE_AFTER_MS);
    }
  }

  private halt(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    window.clearTimeout(this.timer);
    this.raf = 0;
    this.timer = 0;
  }

  /** Something changed: draw on the next frame, whatever the loop was waiting for. */
  private kick(): void {
    if (!this.autoRun || !this.shown) return;
    window.clearTimeout(this.timer);
    this.timer = 0;
    if (!this.raf) this.raf = requestAnimationFrame(this.loop);
  }

  private redraw(): void {
    if (this.autoRun) this.kick();
    else this.step(0);
  }

  private loop = (now: number) => {
    this.raf = 0;
    if (!this.shown) {
      // Out of sight with nothing to do (wandered off): stop, and give the context back.
      this.onShownChange();
      return;
    }
    // A wait between frames (ambient, rest) is real time and is played in
    // steps the animator accepts; a gap longer than a few seconds is dropped.
    let dt = this.lastTime ? Math.min(3, (now - this.lastTime) / 1000) : 0;
    this.lastTime = now;
    // Events of the in-between steps belong to this frame too.
    const earlier: EvFrame['events'] = [];
    for (; dt > 0.2; dt -= 0.2) earlier.push(...this.animator.tick(0.2).events);
    this.frame = this.animator.tick(dt);
    if (earlier.length > 0) this.frame.events = [...earlier, ...this.frame.events];
    this.draw();
    const wait =
      this.frame.activity === 'active'
        ? 0
        : this.frame.activity === 'ambient'
          ? AMBIENT_FRAME_MS
          : this.animator.secondsToNextChange() * 1000;
    if (wait === 0) {
      this.raf = requestAnimationFrame(this.loop);
    } else {
      this.timer = window.setTimeout(() => {
        this.timer = 0;
        // Time spent waiting counts; a tab that slept does not replay it.
        this.loop(performance.now());
      }, wait);
    }
  };

  private draw(): void {
    const started = performance.now();
    const size = evFrameSize(this.heightPx);
    const source = this.renderer.render(this.viewed(), size.width, size.height, this.dpr());
    if (source && this.ctx) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      this.ctx.drawImage(source, 0, 0, this.canvas.width, this.canvas.height);
    }
    this.stats.frames++;
    this.stats.lastDrawMs = performance.now() - started;
    this.stats.totalDrawMs += this.stats.lastDrawMs;
    this.onFrame?.(this.frame);
  }
}

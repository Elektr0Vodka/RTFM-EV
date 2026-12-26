/**
 * The idle clock of the app-level screensaver, without a timer or the DOM: the
 * host feeds it input and asks whether the idle time has passed. The rules are
 * the map screensaver's: a pointer move under four pixels is not activity, and
 * the clock only runs while the tab is visible.
 */

export const IDLE_MOVE_THRESHOLD_PX = 4;

export interface IdleTrackerOptions {
  idleMs: number;
  now: number;
  moveThresholdPx?: number;
}

export class IdleTracker {
  private idleMs: number;
  private readonly threshold: number;
  private lastActivity: number;
  private anchor: { x: number; y: number } | null = null;
  private visible = true;

  constructor({ idleMs, now, moveThresholdPx = IDLE_MOVE_THRESHOLD_PX }: IdleTrackerOptions) {
    this.idleMs = idleMs;
    this.threshold = moveThresholdPx;
    this.lastActivity = now;
  }

  setIdleMs(idleMs: number): void {
    this.idleMs = idleMs;
  }

  /** A key, a click, a touch or the wheel. */
  activity(now: number): void {
    this.lastActivity = now;
  }

  /** The next pointer position is where moves are measured from. */
  forgetPointer(): void {
    this.anchor = null;
  }

  /**
   * A pointer position. True when it counts as activity: it is at least the
   * threshold away from where the pointer last counted, so a slow drag of
   * one-pixel steps adds up and a jittery or synthetic move does not.
   * `anchorOnly` takes the position as the new starting point and nothing else.
   */
  pointerMove(x: number, y: number, now: number, { anchorOnly = false } = {}): boolean {
    const anchor = this.anchor;
    if (anchorOnly && !anchor) {
      this.anchor = { x, y };
      return false;
    }
    if (
      anchor &&
      Math.abs(x - anchor.x) < this.threshold &&
      Math.abs(y - anchor.y) < this.threshold
    ) {
      return false;
    }
    this.anchor = { x, y };
    this.lastActivity = now;
    return true;
  }

  /** The tab was hidden or shown; coming back starts the clock again. */
  visibility(visible: boolean, now: number): void {
    this.visible = visible;
    if (visible) this.lastActivity = now;
  }

  isIdle(now: number): boolean {
    return this.visible && now - this.lastActivity >= this.idleMs;
  }
}

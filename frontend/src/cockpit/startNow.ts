/**
 * Start the cockpit screensaver now, by hand: from the Cockpit page, from the
 * settings and from the command list. It is a one-time start of the same layer
 * the idle clock starts. It changes no setting, so it also works while the
 * screensaver choice is Off or Map camera.
 *
 * The host (`CockpitHost`, always mounted in the app) does the starting; this
 * file is the light half that the buttons import.
 */

/** Why a start by hand did not happen. */
export type StartRefusal = 'no-webgl' | 'full-screen' | 'map-screensaver' | 'distress' | 'no-host';
export type StartResult = 'started' | StartRefusal;

export interface CockpitStarter {
  start: () => StartResult;
  /** End a run at once, without a waking input (the user left full screen). */
  end: () => void;
}
let starter: CockpitStarter | null = null;

/** The host says how to start and end. Returns the way to take that back. */
export function registerCockpitStarter(host: CockpitStarter): () => void {
  starter = host;
  return () => {
    if (starter === host) starter = null;
  };
}

/** The key of the locale files that says why, for the user. */
export const START_REFUSAL_KEYS: Record<StartRefusal, string> = {
  'no-webgl': 'cockpit_no_webgl',
  'full-screen': 'cockpit_start_refused_full_screen',
  'map-screensaver': 'cockpit_start_refused_map',
  distress: 'cockpit_start_refused_distress',
  'no-host': 'cockpit_start_refused_unavailable',
};

/**
 * Full screen asked for by a start: `asked` from the request until it is over,
 * `entered` once the browser has shown it. `running` is the run it belongs to.
 */
const full = { asked: false, entered: false, running: false, listening: false };

const isFull = () => document.fullscreenElement === document.documentElement;
const leave = () => {
  if (isFull()) void Promise.resolve(document.exitFullscreen?.()).catch(() => {});
};

function onFullScreenChange(): void {
  if (!full.asked) return;
  if (isFull()) {
    full.entered = true;
    if (!full.running) {
      // The run ended before the browser got there (an alarm, a lost scene): leave it again.
      full.asked = full.entered = false;
      leave();
    }
    return;
  }
  if (!full.entered) return;
  // Left by the user. A browser keeps Escape for itself, so no key reaches the
  // page: this event is all there is, and it ends the screensaver.
  full.asked = full.entered = false;
  if (full.running) starter?.end();
}

/**
 * Whether this browser can show the window full screen at all. An iPhone
 * cannot: the button for it is left out there.
 */
export function canStartFullScreen(): boolean {
  return (
    typeof document.documentElement.requestFullscreen === 'function' &&
    document.fullscreenEnabled !== false
  );
}

/**
 * Start it. With `fullScreen` the browser is also asked to show the window
 * full screen; that must be asked from the click itself, so call this straight
 * from the handler. Where the browser says no, the screensaver starts in the
 * window as it is.
 */
export function startCockpitScreensaver({ fullScreen = false } = {}): StartResult {
  const result = starter ? starter.start() : 'no-host';
  if (result !== 'started') return result;
  full.running = true;
  if (!fullScreen || document.fullscreenElement || !canStartFullScreen()) return result;
  if (!full.listening) {
    full.listening = true;
    document.addEventListener('fullscreenchange', onFullScreenChange);
  }
  full.asked = true;
  full.entered = false;
  try {
    void Promise.resolve(document.documentElement.requestFullscreen()).catch(() => {
      if (!full.entered) full.asked = false;
    });
  } catch {
    full.asked = false;
  }
  return result;
}

/** The screensaver ended: leave the full screen this start asked for, and no other. */
export function cockpitScreensaverEnded(): void {
  full.running = false;
  if (!full.asked) return;
  if (full.entered || isFull()) {
    full.asked = full.entered = false;
    leave();
  }
  // Not there yet: `onFullScreenChange` leaves it when it arrives.
}

/** For tests. */
export function resetCockpitStartForTests(): void {
  starter = null;
  full.asked = full.entered = full.running = false;
}

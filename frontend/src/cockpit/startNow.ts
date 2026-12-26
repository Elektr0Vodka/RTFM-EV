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

type Starter = () => StartResult;
let starter: Starter | null = null;
/** This start asked the browser for full screen: it is left again when the screensaver ends. */
let weAskedFullScreen = false;

/** The host says how to start. Returns the way to take that back. */
export function registerCockpitStarter(start: Starter): () => void {
  starter = start;
  return () => {
    if (starter === start) starter = null;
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
 * Start it. With `fullScreen` the browser is also asked to show the window
 * full screen; that must be asked from the click itself, so call this straight
 * from the handler. Where the browser says no (an iPhone, a frame that may
 * not), the screensaver starts in the window as it is.
 */
export function startCockpitScreensaver({ fullScreen = false } = {}): StartResult {
  const result = starter ? starter() : 'no-host';
  if (result !== 'started' || !fullScreen) return result;
  const root = document.documentElement;
  if (document.fullscreenElement || typeof root.requestFullscreen !== 'function') return result;
  try {
    const asked = root.requestFullscreen();
    weAskedFullScreen = true;
    void Promise.resolve(asked).catch(() => {
      weAskedFullScreen = false;
    });
  } catch {
    weAskedFullScreen = false;
  }
  return result;
}

/** The screensaver ended: leave the full screen this start asked for, and no other. */
export function cockpitScreensaverEnded(): void {
  if (!weAskedFullScreen) return;
  weAskedFullScreen = false;
  if (document.fullscreenElement === document.documentElement) {
    void Promise.resolve(document.exitFullscreen?.()).catch(() => {});
  }
}

/** For tests. */
export function resetCockpitStartForTests(): void {
  starter = null;
  weAskedFullScreen = false;
}

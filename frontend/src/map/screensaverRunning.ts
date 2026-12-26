/**
 * Whether the map's camera screensaver is running right now (an idle run, or
 * one started by hand from a node). Kept here, apart from the hook, so the
 * app-level screensaver can ask without loading the map.
 */
let running = false;

export function setMapScreensaverRunning(on: boolean): void {
  running = on;
}

export function isMapScreensaverRunning(): boolean {
  return running;
}

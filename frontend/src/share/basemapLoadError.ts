// Apart from basemapCapture.ts, which imports the map engine (maplibre): the
// share dialog only needs the class for an instanceof check, and the dialog is
// part of the app's first download.

/** The base map did not render in time (offline, blocked tiles, lost WebGL). */
export class BasemapLoadError extends Error {
  constructor(message = 'basemap did not load') {
    super(message);
    this.name = 'BasemapLoadError';
  }
}

import data from './presets.json';

/**
 * A few cockpits to start from, and colour sets to start own colours from.
 * They are data (`presets.json`): each cockpit is a cockpit file without its
 * name, read through `checkCockpit` like any other before it is used, and a
 * test reads every one. The names are locale keys.
 */
export interface CockpitPreset {
  id: string;
  nameKey: string;
  /** A cockpit file without its name. */
  cockpit: Record<string, unknown>;
}

export interface ColourPreset {
  id: string;
  nameKey: string;
  /** Colours of a cockpit file, by name. */
  colours: Record<string, string>;
}

export const COCKPIT_PRESETS: readonly CockpitPreset[] = data.cockpits;
export const COLOUR_PRESETS: readonly ColourPreset[] = data.colours;

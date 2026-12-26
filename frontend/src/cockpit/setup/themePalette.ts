import { getSavedCvdMode } from '../../utils/accessibility';
import { getDataColors } from '../../utils/cvd/palettes';
import {
  buildCockpitPalette,
  parseColours,
  readThemeTokens,
  type CockpitPalette,
} from '../scene/cockpitPalette';

/** The cockpit's colours as the active theme and the colourblind mode give them. */
export function readThemePalette(): CockpitPalette {
  const mode = getSavedCvdMode();
  // A colourblind palette replaces the streak colours; space is dark, so its dark set.
  const streaks = mode === 'off' ? undefined : parseColours(getDataColors(mode, 'dark').series);
  return buildCockpitPalette(readThemeTokens(), streaks);
}

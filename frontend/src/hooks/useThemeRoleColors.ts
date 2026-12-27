import { themeRoleColors, type NodeRoleColors } from '../map/layers/nodeRoleColors';
import { getEffectiveTheme } from '../utils/theme';
import { usePaintedColors } from './usePaintedColors';

const read = () => themeRoleColors(getEffectiveTheme());

/** The stock role colours of the theme on screen, re-read on theme changes.
 *  "Follow OS" only resolves to themes with the app's own set. */
export const useThemeRoleColors = (): NodeRoleColors => usePaintedColors(read);

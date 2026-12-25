import { useEffect, useState } from 'react';

import { themeRoleColors, type NodeRoleColors } from '../map/layers/nodeRoleColors';
import { getEffectiveTheme, THEME_CHANGE_EVENT } from '../utils/theme';

/** The stock role colours of the theme on screen, re-read on theme changes.
 *  "Follow OS" only resolves to themes with the app's own set. */
export function useThemeRoleColors(): NodeRoleColors {
  const [colors, setColors] = useState(() => themeRoleColors(getEffectiveTheme()));
  useEffect(() => {
    const update = () => setColors(themeRoleColors(getEffectiveTheme()));
    update();
    window.addEventListener(THEME_CHANGE_EVENT, update);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, update);
  }, []);
  return colors;
}

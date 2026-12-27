/**
 * The role colours as `--role-*` custom properties on <html>, for marks drawn
 * with CSS (the MCEU avatar rings). Set under the MCEU themes and a made theme
 * with role colours, from the same source as the map: a picked colour, else the
 * colourblind palette, else the theme's. Reads the theme that is painted, so a
 * chat popup with its own skin gets its own.
 */
import {
  DEFAULT_NODE_ROLE_COLORS,
  effectiveRoleColors,
  getSavedNodeRoleColors,
  NODE_ROLE_COLORS_STORAGE_KEY,
  ROLE_COLORS_CHANGE_EVENT,
  themeRoleColors,
} from '../map/layers/nodeRoleColors';
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
} from '../types';
import { getSavedCvdMode, surfaceTone, watchAccessibility } from './accessibility';

/** Role name per contact type, as in the token names and `data-role`. */
export const ROLE_NAMES: Readonly<Record<number, string>> = {
  0: 'unknown',
  [CONTACT_TYPE_CLIENT]: 'client',
  [CONTACT_TYPE_REPEATER]: 'repeater',
  [CONTACT_TYPE_ROOM]: 'room',
  [CONTACT_TYPE_SENSOR]: 'sensor',
};

export function refreshRoleTokens(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const stock = themeRoleColors(root.dataset.theme ?? 'original');
  const colors =
    stock === DEFAULT_NODE_ROLE_COLORS
      ? null
      : effectiveRoleColors(getSavedNodeRoleColors(), getSavedCvdMode(), surfaceTone(), stock);
  for (const [type, name] of Object.entries(ROLE_NAMES)) {
    // Only the MCEU sets have a colour for an unknown node.
    const color = colors?.[Number(type)];
    if (color) root.style.setProperty(`--role-${name}`, color);
    else root.style.removeProperty(`--role-${name}`);
  }
}

/**
 * Keeps the tokens current: a theme or colourblind change (both arrive as the
 * accessibility event), a colour picked here, or one picked in another tab.
 * Returns a function that stops it.
 */
export function followRoleTokens(): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === NODE_ROLE_COLORS_STORAGE_KEY) refreshRoleTokens();
  };
  const stop = watchAccessibility(refreshRoleTokens);
  window.addEventListener(ROLE_COLORS_CHANGE_EVENT, refreshRoleTokens);
  window.addEventListener('storage', onStorage);
  refreshRoleTokens();
  return () => {
    stop();
    window.removeEventListener(ROLE_COLORS_CHANGE_EVENT, refreshRoleTokens);
    window.removeEventListener('storage', onStorage);
  };
}

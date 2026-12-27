import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
} from '../../types';
import { themeDataColor } from '../../lib/themes/paintTheme';
import type { CvdMode, Tone } from '../../utils/accessibility';
import { getDataColors } from '../../utils/cvd/palettes';
import { NODE_TYPE_STROKE } from './nodesLayer';

// Per-role node stroke colour (the type encoding). Fill stays recency-based and
// the node-size slider is unchanged; only the stroke/role colour is user-editable.
export type NodeRoleColors = Record<number, string>;

/** Contact roles shown in the colour picker + legend, in display order. */
export const NODE_ROLE_TYPES: readonly number[] = [
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
];

export const DEFAULT_NODE_ROLE_COLORS: NodeRoleColors = { ...NODE_TYPE_STROKE };

/** Contact type of a node whose role is not known. */
export const UNKNOWN_TYPE = 0;

/** The EU MeshCore Analyzer's role colours (its `--r-*` tokens), for the MCEU
 *  themes. Every value reaches 3:1 on its theme's ground and cards; none is
 *  used as text. */
export const MCEU_ROLE_COLORS: Readonly<Record<Tone, NodeRoleColors>> = {
  light: {
    [UNKNOWN_TYPE]: '#6b7080',
    [CONTACT_TYPE_CLIENT]: '#338e62',
    [CONTACT_TYPE_REPEATER]: '#4d71de',
    [CONTACT_TYPE_ROOM]: '#7a4e8f',
    [CONTACT_TYPE_SENSOR]: '#966c13',
  },
  dark: {
    [UNKNOWN_TYPE]: '#8e93a0',
    [CONTACT_TYPE_CLIENT]: '#68c091',
    [CONTACT_TYPE_REPEATER]: '#6087f6',
    [CONTACT_TYPE_ROOM]: '#ce9fe5',
    [CONTACT_TYPE_SENSOR]: '#b58a3a',
  },
};

/** What a role is called in a made theme (lib/themes/themeSchema.json). */
export const ROLE_TOKENS: Readonly<Record<number, string>> = {
  [CONTACT_TYPE_CLIENT]: 'node-companion',
  [CONTACT_TYPE_REPEATER]: 'node-repeater',
  [CONTACT_TYPE_ROOM]: 'node-room',
  [CONTACT_TYPE_SENSOR]: 'node-sensor',
};
/** The radio the app is connected to, where a page draws it in a colour of its own. */
export const OWN_RADIO_COLOR = '#3b82f6';
/** `OWN_RADIO_COLOR` unless the theme on the page names another one; for a map or a canvas. */
export const ownRadioColor = (): string => themeDataColor('node-self') ?? OWN_RADIO_COLOR;

/** The role colours of a built-in theme: the MCEU themes have their own, every
 *  other theme draws the app's. The one place role colour asks for the theme. */
export function builtInRoleColors(themeId: string): NodeRoleColors {
  if (themeId === 'mceu-light') return MCEU_ROLE_COLORS.light;
  if (themeId === 'mceu-dark') return MCEU_ROLE_COLORS.dark;
  return DEFAULT_NODE_ROLE_COLORS;
}

/** The stock role colours on the page: those of the built-in theme `themeId`, with
 *  what the made theme over it names. */
export function themeRoleColors(themeId: string): NodeRoleColors {
  const stock = builtInRoleColors(themeId);
  const made = Object.entries(ROLE_TOKENS).flatMap(([type, token]) => {
    const color = themeDataColor(token);
    return color ? [[type, color] as const] : [];
  });
  return made.length > 0 ? { ...stock, ...Object.fromEntries(made) } : stock;
}

/** The colour of one node. A set without an unknown colour (every theme but
 *  MCEU) shows such a node as a companion. */
export function roleColorFor(colors: NodeRoleColors, type: number): string {
  return colors[type] ?? colors[UNKNOWN_TYPE] ?? colors[CONTACT_TYPE_CLIENT];
}

export const NODE_ROLE_COLORS_STORAGE_KEY = 'remoteterm-node-role-colors';

/** Fired on `window` after the picked colours are saved. */
export const ROLE_COLORS_CHANGE_EVENT = 'remoteterm-role-colors-change';

const HEX6 = /^#[0-9a-fA-F]{6}$/;

/** Merge a persisted (possibly partial/invalid) colour map over the defaults,
 *  keeping only the four known roles and valid 6-digit hex values. */
export function normalizeRoleColors(saved: unknown): NodeRoleColors {
  const out: NodeRoleColors = { ...DEFAULT_NODE_ROLE_COLORS };
  if (saved && typeof saved === 'object') {
    const rec = saved as Record<string, unknown>;
    for (const type of NODE_ROLE_TYPES) {
      const v = rec[String(type)];
      if (typeof v === 'string' && HEX6.test(v)) out[type] = v;
    }
  }
  return out;
}

export function getSavedNodeRoleColors(): NodeRoleColors {
  try {
    const raw = localStorage.getItem(NODE_ROLE_COLORS_STORAGE_KEY);
    if (raw) return normalizeRoleColors(JSON.parse(raw));
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_NODE_ROLE_COLORS };
}

/** Store only the roles that differ from the defaults (none: no key), so a
 *  stock colour stays "not customised" and the colourblind mode can swap it. */
export function saveNodeRoleColors(colors: NodeRoleColors): void {
  const changed: NodeRoleColors = {};
  for (const type of NODE_ROLE_TYPES) {
    const c = colors[type];
    if (c && c.toLowerCase() !== DEFAULT_NODE_ROLE_COLORS[type].toLowerCase()) changed[type] = c;
  }
  try {
    if (Object.keys(changed).length === 0) {
      localStorage.removeItem(NODE_ROLE_COLORS_STORAGE_KEY);
    } else {
      localStorage.setItem(NODE_ROLE_COLORS_STORAGE_KEY, JSON.stringify(changed));
    }
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(ROLE_COLORS_CHANGE_EVENT));
}

/**
 * Role colours to draw. A role still on its stock colour takes the colourblind
 * mode's palette colour, else the theme's (`stock`, see themeRoleColors); a
 * colour the user picked is kept. A saved value equal to the app's default
 * counts as not customised.
 */
export function effectiveRoleColors(
  saved: NodeRoleColors,
  mode: CvdMode,
  tone: Tone,
  stock: NodeRoleColors = DEFAULT_NODE_ROLE_COLORS
): NodeRoleColors {
  if (mode === 'off' && stock === DEFAULT_NODE_ROLE_COLORS) return saved;
  const palette = mode === 'off' ? stock : getDataColors(mode, tone).roles;
  // `stock` first: it may hold a colour for unknown roles, which nobody picks.
  const out: NodeRoleColors = { ...stock, ...saved };
  for (const type of NODE_ROLE_TYPES) {
    const c = saved[type];
    if (!c || c.toLowerCase() === DEFAULT_NODE_ROLE_COLORS[type].toLowerCase()) {
      out[type] = palette[type];
    }
  }
  return out;
}

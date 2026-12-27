// The colours of the graph, all from the sources the rest of the app has: the tokens of
// the page, the role colours of the Node Map and the packet colours of the charts. Read
// here as `#rrggbb`, whatever form they were written in, so nothing the canvas gets can
// be a colour it does not know.
import {
  builtInRoleColors,
  effectiveRoleColors,
  getSavedNodeRoleColors,
  OWN_RADIO_COLOR,
  ownRadioColor,
  roleColorFor,
  themeRoleColors,
} from '../../map/layers/nodeRoleColors';
import { usePaintedColors } from '../../hooks/usePaintedColors';
import { toHex } from '../../lib/themes/pageColors';
import { getSavedCvdMode, type Tone } from '../../utils/accessibility';
import { contrastRatio, hexToHsl, hexToRgb } from '../../utils/cvd/colorMath';
import { readPacketMarkColors, seenOn, type PacketMarkColors } from '../../utils/packetMarkColors';
import { getEffectiveTheme } from '../../utils/theme';
import { NODE_ROLES, ROLE_CONTACT_TYPE, type NodeRole } from './nodeRoles';

/** Every colour is `#rrggbb`. */
export interface SceneColors {
  background: string;
  /** Names, and the lines of a stored period. */
  text: string;
  /** The lines of Live, the rings, and the names of guessed nodes. */
  muted: string;
  /** Around the node pointed at or tapped, its links, and links lit by a packet. */
  active: string;
  nodes: Record<NodeRole, string>;
  packets: PacketMarkColors;
}

export function readSceneColors(): SceneColors {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string, otherwise: string) =>
    toHex(style.getPropertyValue(name)) ?? otherwise;
  const background = token('--background', '#000000');
  const tone: Tone = hexToHsl(background)[2] < 50 ? 'dark' : 'light';
  const text = token('--foreground', tone === 'dark' ? '#ffffff' : '#000000');
  const seen = (...colors: string[]) =>
    seenOn(
      background,
      colors.map((color) => toHex(color) ?? text)
    );

  const theme = getEffectiveTheme();
  const mode = getSavedCvdMode();
  const stock = builtInRoleColors(theme);
  const roles = effectiveRoleColors(getSavedNodeRoleColors(), mode, tone, themeRoleColors(theme));
  const nodes = Object.fromEntries(
    NODE_ROLES.map((role) => [
      role,
      role === 'self'
        ? seen(ownRadioColor(), OWN_RADIO_COLOR)
        : seen(
            roleColorFor(roles, ROLE_CONTACT_TYPE[role]),
            roleColorFor(stock, ROLE_CONTACT_TYPE[role])
          ),
    ])
  ) as Record<NodeRole, string>;

  return {
    background,
    text,
    muted: token('--muted-foreground', text),
    active: seen(token('--primary', text), text),
    nodes,
    packets: readPacketMarkColors(background, tone),
  };
}

/** The same object until a colour changes: a theme, light or dark, a colourblind mode, or
 *  a role colour somebody picked. */
export const useSceneColors = (): SceneColors => usePaintedColors(readSceneColors);

/** Red, green and blue from 0 to 1, as on the page. */
export type Rgb = [number, number, number];
export const toRgb = (hex: string): Rgb => hexToRgb(hex).map((c) => c / 255) as Rgb;

/** `share` of `color` over `ground`, mixed as CSS and the eye do. */
export const blend = (color: Rgb, ground: Rgb, share: number): Rgb =>
  color.map((c, i) => c * share + ground[i] * (1 - share)) as Rgb;

/** Black or white, whichever can be read better on `color`. */
export const inkOn = (color: string): string =>
  contrastRatio('#ffffff', color) >= contrastRatio('#000000', color) ? '#ffffff' : '#000000';

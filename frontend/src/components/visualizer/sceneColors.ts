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
import { readableOn } from '../../lib/themes/safeColors';
import { getSavedCvdMode, type Tone } from '../../utils/accessibility';
import { contrastRatio, hexToHsl, hexToRgb, hslTripletToHex } from '../../utils/cvd/colorMath';
import { getDataColors } from '../../utils/cvd/palettes';
import { PACKET_TYPE_COLORS, paintedPacketColor } from '../../utils/dataPalette';
import { getEffectiveTheme } from '../../utils/theme';
import type { PacketLabel } from '../../utils/visualizerUtils';
import { NODE_ROLES, ROLE_CONTACT_TYPE, type NodeRole } from './nodeRoles';

/** The packets with a line in the legend, by the name of their colour. No traces: they do
 *  not prove a link, so none is drawn. */
const PACKET_TYPES = {
  AD: 'advert',
  GT: 'group-text',
  DM: 'text-message',
  ACK: 'ack',
  RQ: 'request',
  RS: 'response',
  '?': 'unknown',
} as const satisfies Partial<Record<PacketLabel, string>>;
type DrawnLabel = keyof typeof PACKET_TYPES;
export const PACKET_LABELS = Object.keys(PACKET_TYPES) as DrawnLabel[];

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
  packets: Record<DrawnLabel, string>;
}

/** What a mark needs to be seen on its ground (WCAG 1.4.11). */
const MIN_CONTRAST = 3;

/**
 * The first of `colors` that can be seen on `ground`. When none can, the first one in
 * another shade: as light as it was dark or the other way round, so that two that differ
 * go on doing so, and else the nearest that can be seen.
 */
export function seenOn(ground: string, colors: readonly string[]): string {
  const seen = (color: string) => contrastRatio(color, ground) >= MIN_CONTRAST;
  const [wanted] = colors;
  const [h, s, l] = hexToHsl(wanted);
  const turned = hslTripletToHex(`${h} ${s}% ${100 - l}%`);
  return (
    [...colors, turned].find(seen) ??
    readableOn([{ color: ground, min: MIN_CONTRAST }], wanted) ??
    wanted
  );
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

  // The usual packet colours are too close together for colourblind eyes. Of the palettes
  // for them the one of the hops is the only one with a colour for every kind here.
  const { hops } = getDataColors(mode, tone);
  const packets = Object.fromEntries(
    PACKET_LABELS.map((label, i) => {
      const type = PACKET_TYPES[label];
      const own = PACKET_TYPE_COLORS[type];
      return [label, mode === 'off' ? seen(paintedPacketColor(type, own), own) : seen(hops[i])];
    })
  ) as Record<DrawnLabel, string>;

  return {
    background,
    text,
    muted: token('--muted-foreground', text),
    active: seen(token('--primary', text), text),
    nodes,
    packets,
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

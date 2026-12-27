/**
 * The data palette: the colours that tell things apart in charts and lists. Series
 * of a chart, packet types, and (in map/layers/nodeRoleColors.ts) node roles.
 *
 * Every mark has a colour of its own, the same under every built-in theme. A made
 * theme (lib/themes/) can name another one for `chart-<n>`, `packet-<type>` and
 * `node-<role>`. Such a property is only on the page while a made theme that names
 * it is, and never while a colourblind mode is on: that palette goes first.
 *
 * Two ways to read it:
 *  - in the page (SVG, styles): `chartColor`, `packetColor`. A CSS value with the
 *    own colour behind it, so an open chart follows a theme without a new render;
 *  - on a canvas or a map, which cannot read CSS: `paintedPacketColor` here,
 *    `themeRoleColors` for nodes, `themeDataColor` (lib/themes/paintTheme.ts) for
 *    anything else. Call them when painting, never at import.
 */
import { themeDataColor } from '../lib/themes/paintTheme';

/**
 * What series 1, 2, ... of a chart are unless a theme says otherwise: `cat-<hue>`.
 * Charts with another order of their own keep it, as the second argument of
 * `chartColor`.
 */
export const CHART_SLOT_HUES = [
  'sky',
  'emerald',
  'amber',
  'rose',
  'violet',
  'pink',
  'teal',
  'lime',
] as const;

/** Colour of series `index` (from 0), `own` unless the theme names that series. */
export function chartColor(index: number, own: string): string {
  return index < CHART_SLOT_HUES.length ? `var(--chart-${index + 1}, ${own})` : own;
}

const UNKNOWN_COLOR = 'hsl(220, 9%, 55%)';

/** By the name of the type, as in `packet-<name>`: about 28 degrees of hue apart. */
export const PACKET_TYPE_COLORS: Readonly<Record<string, string>> = {
  request: 'hsl(4, 70%, 54%)', // red
  response: 'hsl(28, 82%, 54%)', // orange
  'text-message': 'hsl(48, 85%, 46%)', // amber
  ack: 'hsl(135, 60%, 44%)', // green
  advert: 'hsl(192, 78%, 46%)', // cyan
  'group-text': 'hsl(255, 65%, 60%)', // violet
  'group-data': 'hsl(310, 62%, 56%)', // magenta
  'anon-request': 'hsl(336, 70%, 56%)', // rose
  path: 'hsl(158, 62%, 42%)', // teal-green
  trace: 'hsl(22, 80%, 52%)', // burnt orange
  multipart: 'hsl(222, 68%, 58%)', // indigo-blue
  control: 'hsl(282, 58%, 54%)', // purple
  'raw-custom': 'hsl(82, 58%, 44%)', // lime
  fuota: 'hsl(100, 55%, 40%)', // green (meshcore_fuota firmware updates, type 0x0E)
  unknown: UNKNOWN_COLOR,
};

// The names the app uses for one type: ADVERT and Advert, GROUP_TEXT and GroupText.
const bare = (type: string) => type.toLowerCase().replace(/[^a-z0-9]/g, '');
const NAME_OF = new Map(Object.keys(PACKET_TYPE_COLORS).map((name) => [bare(name), name]));

/** The name of a packet type in a theme, `packet-advert`; undefined for one that has none. */
export function packetToken(type: string): string | undefined {
  const name = NAME_OF.get(bare(type));
  return name && `packet-${name}`;
}

// For a type that is not in the table: 8 evenly spaced hues.
const OTHER_COLORS = [
  'hsl(0, 65%, 52%)',
  'hsl(45, 78%, 48%)',
  'hsl(90, 55%, 44%)',
  'hsl(135, 58%, 44%)',
  'hsl(180, 68%, 42%)',
  'hsl(225, 65%, 56%)',
  'hsl(270, 60%, 56%)',
  'hsl(315, 62%, 54%)',
];

/** How the names above are looked up: as the packet lists spell them, longest known part first. */
const OWN_NAMES = Object.entries(PACKET_TYPE_COLORS)
  .filter(([name]) => name !== 'unknown')
  .map(([name, color]): [string, string] => [name.toUpperCase().replace(/-/g, '_'), color]);
const ALIASES: Readonly<Record<string, string>> = {
  GROUPTEXT: PACKET_TYPE_COLORS['group-text'],
  TEXTMESSAGE: PACKET_TYPE_COLORS['text-message'],
};

/** The colour of a packet type without a theme. */
export function ownPacketColor(type: string): string {
  const upper = type.toUpperCase().replace(/[^A-Z0-9]/g, '_');
  const names = [...OWN_NAMES, ...Object.entries(ALIASES)];
  const found =
    names.find(([name]) => name === upper) ??
    // A name with something before or after it.
    names.find(([name]) => upper.includes(name) || name.includes(upper));
  if (found) return found[1];
  let hash = 0;
  for (let i = 0; i < type.length; i++) hash = (hash * 31 + type.charCodeAt(i)) >>> 0;
  return OTHER_COLORS[hash % OTHER_COLORS.length];
}

/** Colour of a packet type in the page, `own` unless the theme names that type. */
export function packetColor(type: string, own: string = ownPacketColor(type)): string {
  const token = packetToken(type);
  return token ? `var(--${token}, ${own})` : own;
}

/** The same for a canvas, as the theme on the page has it now. */
export function paintedPacketColor(type: string, own: string = ownPacketColor(type)): string {
  const token = packetToken(type);
  return (token && themeDataColor(token)) ?? own;
}

const NO_NAME = packetColor('unknown', UNKNOWN_COLOR);
// Own colours, not theme tokens: several themes give --info and --primary the
// same blue. They were picked to go with the packet types.
const ROUTE_COLORS: Readonly<Record<string, string>> = {
  Flood: chartColor(0, 'hsl(192, 78%, 46%)'),
  TransportFlood: chartColor(1, 'hsl(336, 70%, 56%)'),
  Direct: chartColor(2, 'hsl(135, 60%, 44%)'),
  TransportDirect: chartColor(3, 'hsl(40, 85%, 50%)'),
};
const HASH_COLORS: Readonly<Record<string, string>> = {
  '1': chartColor(0, 'hsl(222, 68%, 58%)'),
  '2': chartColor(1, 'hsl(28, 82%, 54%)'),
  '3': chartColor(2, 'hsl(282, 58%, 54%)'),
};

/** Colour of a packet route (`Flood`, `Direct`, ...); grey for an unknown one. */
export const routeColor = (route: string): string => ROUTE_COLORS[route] ?? NO_NAME;
/** Colour of a path hash size in bytes; grey for an unknown one. */
export const hashSizeColor = (bytes: string): string => HASH_COLORS[bytes] ?? NO_NAME;

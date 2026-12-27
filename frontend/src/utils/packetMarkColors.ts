// The colours of packets that move: the dots of the Mesh Visualizer and of the Node Map,
// and their legends. The packet colours of the charts (dataPalette.ts), made visible on
// what is under them, as plain `#rrggbb`, for a canvas cannot read CSS.
import { usePaintedColors } from '../hooks/usePaintedColors';
import { toHex } from '../lib/themes/pageColors';
import { readableOn } from '../lib/themes/safeColors';
import { getSavedCvdMode, type Tone } from './accessibility';
import { contrastRatio, hexToHsl, hslTripletToHex } from './cvd/colorMath';
import { getDataColors } from './cvd/palettes';
import { PACKET_TYPE_COLORS, paintedPacketColor } from './dataPalette';
import type { PacketLabel } from './visualizerUtils';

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

/** What the legends call them. */
export const PACKET_LEGEND_KEYS: Readonly<Record<DrawnLabel, string>> = {
  AD: 'visualizer_legend_packet_advertisement',
  GT: 'visualizer_legend_packet_group_text',
  DM: 'visualizer_legend_packet_direct_message',
  ACK: 'visualizer_legend_packet_acknowledgment',
  RQ: 'visualizer_legend_packet_request',
  RS: 'visualizer_legend_packet_response',
  '?': 'visualizer_legend_packet_other',
};

/** Every colour is `#rrggbb`. */
export type PacketMarkColors = Record<DrawnLabel, string>;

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

/** The packet colours on `ground` (`#rrggbb`), which is dark or light. */
export function readPacketMarkColors(ground: string, tone: Tone): PacketMarkColors {
  const mode = getSavedCvdMode();
  // The usual packet colours are too close together for colourblind eyes. Of the palettes
  // for them the one of the hops is the only one with a colour for every kind here.
  const { hops } = getDataColors(mode, tone);
  return Object.fromEntries(
    PACKET_LABELS.map((label, i) => {
      const type = PACKET_TYPES[label];
      const own = PACKET_TYPE_COLORS[type];
      const colors = mode === 'off' ? [paintedPacketColor(type, own), own] : [hops[i]];
      return [
        label,
        seenOn(
          ground,
          colors.map((color) => toHex(color) ?? toHex(own)!)
        ),
      ];
    })
  ) as PacketMarkColors;
}

/** Land on a light and on a dark basemap: tiles have no single colour. */
export const BASEMAP_GROUND: Readonly<Record<Tone, string>> = {
  light: '#f2efe9',
  dark: '#1b1b1d',
};

const readOnMaps = (): Record<Tone, PacketMarkColors> => ({
  light: readPacketMarkColors(BASEMAP_GROUND.light, 'light'),
  dark: readPacketMarkColors(BASEMAP_GROUND.dark, 'dark'),
});

/** On a map: the same object until a theme, the colourblind mode or the basemap's tone changes. */
export const useMapPacketColors = (tone: Tone): PacketMarkColors =>
  usePaintedColors(readOnMaps)[tone];

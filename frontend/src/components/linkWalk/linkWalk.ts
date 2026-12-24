// Link walk without React: the walked trail, the ring layout and how a link is
// drawn (colour by SNR, line style by evidence kind).
import type { LinkEvidenceKind, LinkWalkLink } from '../../types';

/** Neighbours drawn around the centre; the list shows every link. */
export const MAX_DRAWN = 12;
export const MAX_DRAWN_NARROW = 6;
/** Graph width (px) below which the narrow limits apply. */
export const NARROW_WIDTH = 480;

/**
 * The trail after `node` became the centre. A node that is already on it cuts
 * the trail back to there, so Back, a breadcrumb and the browser's own back
 * button all shorten it; any other node is added at the end.
 */
export function nextTrail(trail: readonly string[], node: string): string[] {
  const at = trail.lastIndexOf(node);
  return at >= 0 ? trail.slice(0, at + 1) : [...trail, node];
}

export type SnrTier = 'strong' | 'good' | 'fair' | 'weak' | 'none';

/** Lower bound (dB) of each tier; anything below `fair` is weak. */
export const SNR_STRONG = 5;
export const SNR_GOOD = 0;
export const SNR_FAIR = -7;

export function snrTier(snr: number | null): SnrTier {
  if (snr === null) return 'none';
  if (snr >= SNR_STRONG) return 'strong';
  if (snr >= SNR_GOOD) return 'good';
  return snr >= SNR_FAIR ? 'fair' : 'weak';
}

/** Theme tokens, so themes and colourblind mode carry over. */
export const TIER_COLOR: Record<SnrTier, string> = {
  strong: 'hsl(var(--success))',
  good: 'color-mix(in srgb, hsl(var(--success)) 55%, hsl(var(--warning)))',
  fair: 'hsl(var(--warning))',
  weak: 'hsl(var(--destructive))',
  none: 'hsl(var(--muted-foreground))',
};

export type LineStyle = 'measured' | 'trace' | 'relay' | 'route';

export const LINE_DASH: Record<LineStyle, string | undefined> = {
  measured: undefined,
  trace: '12 4 2 4',
  relay: '7 5',
  route: '2 5',
};

const KIND_STYLE: Record<LinkEvidenceKind, LineStyle> = {
  signal: 'measured',
  trace: 'trace',
  neighbours: 'measured',
  relay: 'relay',
  route: 'route',
};

const STYLE_ORDER: LineStyle[] = ['measured', 'trace', 'relay', 'route'];

/** The most direct evidence decides: the first of STYLE_ORDER the link has. */
export function lineStyle(link: LinkWalkLink): LineStyle {
  const styles = link.evidence.map((e) => KIND_STYLE[e.kind]);
  return STYLE_ORDER.find((style) => styles.includes(style)) ?? 'route';
}

/** `+8.5` / `-3.0`, without the unit. */
export function snrText(snr: number): string {
  const text = snr.toFixed(1);
  return snr >= 0 ? `+${text}` : text;
}

/** Packets behind a link: how a link without SNR is ranked and shown. */
export function packetCount(link: LinkWalkLink): number {
  return link.evidence
    .filter((e) => e.kind === 'relay' || e.kind === 'signal')
    .reduce((sum, e) => sum + e.count, 0);
}

export interface RingPoint {
  x: number;
  y: number;
}

/** `count` points on an ellipse in the box, the first at the top, clockwise. */
export function ringPoints(count: number, width: number, height: number): RingPoint[] {
  const cx = width / 2;
  const cy = height / 2;
  const rx = cx - (width < NARROW_WIDTH ? 52 : 90);
  const ry = cy - 42;
  return Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / count;
    return { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
  });
}

/** Cut a name to what fits, so it stays inside the drawing. */
export function shortLabel(name: string, max: number): string {
  const chars = Array.from(name);
  return chars.length <= max ? name : `${chars.slice(0, max - 1).join('')}…`;
}

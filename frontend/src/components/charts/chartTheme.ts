/**
 * One source for the chart chrome that Recharts charts and the hand-written
 * SVG charts share: theme colours (CSS variables, so every theme applies),
 * the tooltip box, axis ticks and the grid.
 */

import { CHART_SLOT_HUES, chartColor } from '../../utils/dataPalette';

/** Theme colours as SVG/CSS colour strings. */
export const CHART_COLORS = {
  /** Grid lines, axis lines, tooltip border. */
  grid: 'hsl(var(--border))',
  /** Axis tick labels and other secondary text. */
  axisText: 'hsl(var(--muted-foreground))',
  /** Tooltip background. */
  tooltipBg: 'hsl(var(--popover))',
  /** Tooltip text. */
  tooltipText: 'hsl(var(--popover-foreground))',
  /** Default single-series colour. */
  primary: 'hsl(var(--primary))',
} as const;

/**
 * Categorical colours (`--cat-*` in index.css): one colour per kind of thing,
 * with a value per surface tone, so a series keeps its hue on every page and
 * every theme. For a status (ok, warning, error) use the status tokens instead.
 */
export const CAT = {
  red: 'var(--cat-red)',
  orange: 'var(--cat-orange)',
  amber: 'var(--cat-amber)',
  yellow: 'var(--cat-yellow)',
  lime: 'var(--cat-lime)',
  green: 'var(--cat-green)',
  emerald: 'var(--cat-emerald)',
  teal: 'var(--cat-teal)',
  cyan: 'var(--cat-cyan)',
  sky: 'var(--cat-sky)',
  blue: 'var(--cat-blue)',
  indigo: 'var(--cat-indigo)',
  violet: 'var(--cat-violet)',
  purple: 'var(--cat-purple)',
  fuchsia: 'var(--cat-fuchsia)',
  pink: 'var(--cat-pink)',
  rose: 'var(--cat-rose)',
  slate: 'var(--cat-slate)',
} as const;

/**
 * The same hues for a chart with one colour, as a made theme can change them: the
 * series of that hue in utils/dataPalette.ts, so `CHART.sky` is series 1. Two such
 * charts beside each other keep different colours.
 */
export const CHART = Object.fromEntries(
  CHART_SLOT_HUES.map((hue, i) => [hue, chartColor(i, CAT[hue])])
) as Record<(typeof CHART_SLOT_HUES)[number], string>;

/*
 * Series orders that several charts share. A made theme and colourblind mode swap
 * them for their own colours through useSeriesColor() (hooks/useCvdColors).
 * scripts/colour_tokens.py points a chart's own copy of one of these lists here.
 */
/** The default order: the same five hues as the colourblind-off chart series. */
export const CHART_SERIES: readonly string[] = [
  CAT.sky,
  CAT.emerald,
  CAT.amber,
  CAT.rose,
  CAT.violet,
];
/** Sensor telemetry (Cayenne LPP) charts. */
export const CHART_SERIES_TELEMETRY: readonly string[] = [
  CAT.green,
  CAT.violet,
  CAT.sky,
  CAT.red,
  CAT.amber,
  CAT.pink,
];
/** Packet types on the link and relay detail charts. */
export const CHART_SERIES_TYPES: readonly string[] = [
  CAT.blue,
  CAT.amber,
  CAT.emerald,
  CAT.red,
  CAT.violet,
  CAT.cyan,
  CAT.lime,
];

/** The tooltip box: Recharts `contentStyle`, or the style of a custom tooltip. */
export const CHART_TOOLTIP_CONTENT_STYLE = {
  backgroundColor: CHART_COLORS.tooltipBg,
  border: `1px solid ${CHART_COLORS.grid}`,
  borderRadius: '6px',
  fontSize: '11px',
  color: CHART_COLORS.tooltipText,
} as const;

/** Spread onto a Recharts `<Tooltip>`: box, item and label text colours. */
export const CHART_TOOLTIP_STYLE = {
  contentStyle: CHART_TOOLTIP_CONTENT_STYLE,
  itemStyle: { color: CHART_COLORS.tooltipText },
  labelStyle: { color: CHART_COLORS.axisText },
} as const;

/** Recharts axis `tick` (10 px labels in the secondary text colour). */
export const CHART_AXIS_TICK = { fontSize: 10, fill: CHART_COLORS.axisText } as const;

/** Recharts `<CartesianGrid>` props: dashed horizontal lines. */
export const CHART_GRID_PROPS = {
  strokeDasharray: '3 3',
  stroke: CHART_COLORS.grid,
  vertical: false,
} as const;

/** A stretch of time marked behind the lines. Clipped when zoomed in. */
export const CHART_SHADE_PROPS = {
  ifOverflow: 'hidden',
  fill: 'hsl(var(--muted-foreground))',
  fillOpacity: 0.15,
  stroke: 'none',
} as const;

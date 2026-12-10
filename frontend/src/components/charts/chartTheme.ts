/**
 * One source for the chart chrome that Recharts charts and the hand-written
 * SVG charts share: theme colours (CSS variables, so every theme applies),
 * the tooltip box, axis ticks and the grid.
 */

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

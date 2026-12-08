// ChartHoverTooltip is the hover box for the custom SVG charts on Mesh Health.
// Those charts draw in a fixed viewBox that is stretched to the column width, so
// a tooltip drawn inside the SVG grows with the page. This one is plain HTML laid
// over the chart (the parent must be `relative`), so its text stays the size of
// the chart's legend chips at every width.
//
// Position is given as fractions of the chart box (viewBox x / W, y / H). The box
// sits to the right of the anchor on the left half and to the left of it on the
// right half, so it never runs off the chart without being measured.

export interface ChartTooltipRow {
  key: string;
  text: string;
  color?: string;
}

interface ChartHoverTooltipProps {
  /** Anchor x as a fraction (0..1) of the chart width. */
  xFrac: number;
  /** Anchor y as a fraction (0..1) of the chart height. */
  yFrac: number;
  /** Centre the box vertically on the anchor (point charts) instead of hanging it below. */
  centerY?: boolean;
  title?: string;
  subtitle?: string;
  rows?: ChartTooltipRow[];
  testId?: string;
}

export function ChartHoverTooltip({
  xFrac,
  yFrac,
  centerY = false,
  title,
  subtitle,
  rows = [],
  testId,
}: ChartHoverTooltipProps) {
  const onRight = xFrac <= 0.5;
  const tx = onRight ? '8px' : 'calc(-100% - 8px)';
  const ty = centerY ? '-50%' : '0';
  return (
    <div
      data-testid={testId}
      className="pointer-events-none absolute z-10 whitespace-nowrap rounded border border-border bg-popover px-2 py-1 text-[10px] leading-snug text-popover-foreground shadow-md"
      style={{
        left: `${xFrac * 100}%`,
        top: `${yFrac * 100}%`,
        transform: `translate(${tx}, ${ty})`,
      }}
    >
      {title ? <div className="font-semibold">{title}</div> : null}
      {subtitle ? <div>{subtitle}</div> : null}
      {rows.map((row) => (
        <div key={row.key} style={row.color ? { color: row.color } : undefined}>
          {row.text}
        </div>
      ))}
    </div>
  );
}

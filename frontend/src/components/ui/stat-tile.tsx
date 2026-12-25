/**
 * A figure with a caption: an uppercase label, the value, and an optional
 * line under it. The look of the Mesh Health and SNMP tiles.
 */
export function StatTile({
  label,
  value,
  sub,
}: {
  label: string;
  value: string | number;
  sub?: string;
}) {
  return (
    <div data-slot="stat-tile" className="rounded border border-border bg-background p-2">
      <div
        data-slot="stat-tile-label"
        className="text-micro font-medium uppercase tracking-wide text-muted-foreground"
      >
        {label}
      </div>
      <div
        data-slot="stat-tile-value"
        className="mt-0.5 text-lg font-semibold tabular-nums text-foreground"
      >
        {value}
      </div>
      {sub && <div className="text-micro text-muted-foreground">{sub}</div>}
    </div>
  );
}

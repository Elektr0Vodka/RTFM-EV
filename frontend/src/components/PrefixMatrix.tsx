import type { CSSProperties } from 'react';

import { useT } from '../i18n';

export const byteHex = (b: number) => b.toString(16).padStart(2, '0');

const HEX = '0123456789ABCDEF';

// Cell colour by severity (worst collision count within the first-byte cell):
// 0 = available, 1 = one node, 2 = possible conflict, 3+ = collision.
function cellStyle(sev: number): CSSProperties {
  if (sev >= 3)
    return {
      backgroundColor: 'hsl(var(--destructive) / 0.85)',
      color: 'hsl(var(--destructive-foreground))',
    };
  if (sev === 2)
    return { backgroundColor: 'hsl(var(--warning) / 0.85)', color: 'hsl(var(--background))' };
  if (sev === 1)
    return { backgroundColor: 'hsl(var(--success) / 0.35)', color: 'hsl(var(--foreground))' };
  return { backgroundColor: 'hsl(var(--muted))', color: 'hsl(var(--muted-foreground) / 0.6)' };
}

/** Whether nodes that share a prefix are near enough to each other to matter. */
export function AssessmentPill({
  group,
}: {
  group: { assessment: 'local' | 'regional' | 'unknown'; max_distance_km: number | null };
}) {
  const t = useT();
  if (group.assessment === 'unknown' || group.max_distance_km === null) return null;
  const local = group.assessment === 'local';
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-micro font-medium ${
        local ? 'bg-warning/20 text-warning' : 'bg-muted text-muted-foreground'
      }`}
      title={t('mesh_health_pc_distance_km', { km: group.max_distance_km })}
    >
      {local ? t('mesh_health_pc_assess_local') : t('mesh_health_pc_assess_regional')} ·{' '}
      {t('mesh_health_pc_distance_km', { km: group.max_distance_km })}
    </span>
  );
}

function LegendSwatch({ sev, label }: { sev: number; label: string }) {
  return (
    <span className="flex items-center gap-1 text-micro text-muted-foreground">
      <span
        className="inline-block h-2.5 w-2.5 rounded-sm border border-border"
        style={cellStyle(sev)}
      />
      {label}
    </span>
  );
}

/** The 256 first bytes of a key, coloured by the worst collision within each. */
export function PrefixMatrix({
  matrix,
  selected,
  onSelect,
}: {
  matrix: number[];
  selected: number | null;
  onSelect: (byte: number | null) => void;
}) {
  const t = useT();
  return (
    <div className="rounded-lg border border-border bg-card p-2.5">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-micro font-medium uppercase tracking-wide text-muted-foreground">
          {t('mesh_health_pc_matrix_heading')}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <LegendSwatch sev={0} label={t('mesh_health_pc_legend_available')} />
          <LegendSwatch sev={1} label={t('mesh_health_pc_legend_one')} />
          <LegendSwatch sev={2} label={t('mesh_health_pc_legend_possible')} />
          <LegendSwatch sev={3} label={t('mesh_health_pc_legend_collision')} />
        </div>
      </div>
      <p className="mb-2 text-micro text-muted-foreground">{t('mesh_health_pc_matrix_note')}</p>
      <div className="grid gap-0.5" style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}>
        {matrix.map((sev, b) => {
          const isSelected = selected === b;
          return (
            <button
              key={b}
              onClick={() => onSelect(isSelected ? null : b)}
              title={`${byteHex(b).toUpperCase()}: ${sev} ${t('mesh_health_pc_col_nodes')}`}
              aria-label={`${byteHex(b).toUpperCase()}: ${sev}`}
              className={`flex aspect-square items-center justify-center rounded-[2px] font-mono text-[8px] leading-none transition-shadow ${
                isSelected ? 'ring-2 ring-primary ring-offset-1 ring-offset-card' : ''
              }`}
              style={cellStyle(sev)}
            >
              {HEX[Math.floor(b / 16)]}
              {HEX[b % 16]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

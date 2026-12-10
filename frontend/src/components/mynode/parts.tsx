/**
 * Small building blocks of the My Node sections: tiles, key/value rows, bar
 * breakdowns and the formatting helpers they share.
 */
import type { ReactNode } from 'react';
import type { TFn } from '../../i18n';

// MeshCore node types (contact.type): translation key per mesh vocabulary label.
const NODE_TYPE_KEYS: Record<number, string> = {
  1: 'node_type_companion',
  2: 'common_repeater',
  3: 'common_room_server',
  4: 'common_sensor',
};

export function nodeTypeLabel(type: number | null | undefined, t: TFn): string {
  const key = type != null ? NODE_TYPE_KEYS[type] : undefined;
  return key ? t(key) : t('common_unknown');
}

export function relTime(unixSec: number | null | undefined, t: TFn): string {
  if (unixSec == null) return t('node_time_never');
  const d = Date.now() - unixSec * 1000;
  if (d < 0) return t('channel_registry_just_now');
  const s = Math.floor(d / 1000);
  if (s < 60) return t('node_time_seconds_ago', { count: s });
  const m = Math.floor(s / 60);
  if (m < 60) return t('channel_registry_minutes_ago', { count: m });
  const h = Math.floor(m / 60);
  if (h < 24) return t('channel_registry_hours_ago', { count: h });
  return t('channel_registry_days_ago', { count: Math.floor(h / 24) });
}

export function fmtPct(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}
export function fmtRssi(v: number | null, t: TFn): string {
  return v == null ? '-' : t('node_value_dbm', { value: Math.round(v) });
}

export function fmtBytes(bytes: number, t: TFn): string {
  if (bytes < 1024) return t('node_value_bytes_compact', { value: bytes });
  if (bytes < 1024 * 1024) return t('node_value_kb_compact', { value: (bytes / 1024).toFixed(1) });
  return t('node_value_mb_compact', { value: (bytes / (1024 * 1024)).toFixed(2) });
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-muted ${className}`} />;
}

export function ChartCard({
  title,
  stat,
  badge,
  children,
}: {
  title: string;
  stat?: string;
  /** Shown after the title, e.g. a chart's own time range. */
  badge?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-card overflow-hidden">
      <div className="flex items-baseline justify-between px-2.5 pt-2 pb-0">
        <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
          {title}
          {badge && (
            <span className="ml-1.5 rounded border border-border px-1 py-px text-[0.625rem] font-medium normal-case tracking-normal">
              {badge}
            </span>
          )}
        </span>
        {stat && <span className="text-[10px] tabular-nums text-foreground">{stat}</span>}
      </div>
      <div className="px-1 pb-1.5">{children}</div>
    </div>
  );
}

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
    <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-card px-3 py-2.5">
      <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
        {label}
      </span>
      <span className="text-lg font-semibold tabular-nums text-foreground">{value}</span>
      {sub && <span className="text-[10px] text-muted-foreground">{sub}</span>}
    </div>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="mb-2 text-xs font-semibold text-foreground">{children}</h3>;
}

export function KV({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border py-1 last:border-0">
      <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
      <span className={`break-all text-right text-xs text-foreground ${mono ? 'font-mono' : ''}`}>
        {value}
      </span>
    </div>
  );
}

/** Horizontal bar breakdown - used for route mix, hop profile, signal dist */
export function HBarSection({
  title,
  items,
  colorFn,
}: {
  title: string;
  items: { label: string; count: number; share: number }[];
  colorFn?: (label: string) => string;
}) {
  const nonZero = items.filter((i) => i.count > 0);
  if (nonZero.length === 0) return null;
  const max = Math.max(...nonZero.map((i) => i.count), 1);

  return (
    <div>
      <SectionTitle>{title}</SectionTitle>
      <div className="space-y-1.5">
        {nonZero.map((item) => (
          <div key={item.label}>
            <div className="mb-0.5 flex items-center justify-between gap-2 text-xs">
              <span className="truncate text-foreground">{item.label}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {item.count.toLocaleString()} · {fmtPct(item.share)}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${(item.count / max) * 100}%`,
                  background: colorFn ? colorFn(item.label) : 'hsl(var(--primary))',
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

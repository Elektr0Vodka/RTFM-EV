import { useId } from 'react';
import { useT } from '../../../../i18n';
import { OpenEventBadges, statusLines } from '../../../nodeWatch/nodeWatchShared';
import type { CardRenderProps, CardSettingsProps } from '../../cardTypes';
import { useSharedQuery } from '../../data/sharedQuery';
import { NODE_WATCHES_KEY, fetchNodeWatches } from './appData';
import { CardEmpty, CardError, CardLoading } from './CardState';
import { Checkbox } from '../../../ui/checkbox';

export interface NodeWatchConfig {
  only_alerts: boolean;
}

export function parseNodeWatchConfig(v: unknown): NodeWatchConfig {
  const raw = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { only_alerts: raw.only_alerts === true };
}

const NODE_WATCH_REFRESH_MS = 60_000;

/** Watched nodes and their open alerts. Read-only: watches are set on contact pages. */
export function NodeWatchCard({ card }: CardRenderProps<NodeWatchConfig>) {
  const t = useT();
  const config = parseNodeWatchConfig(card.config);
  const { data, error, loading } = useSharedQuery(NODE_WATCHES_KEY, fetchNodeWatches, {
    refreshMs: NODE_WATCH_REFRESH_MS,
  });
  if (loading) return <CardLoading />;
  if (error && !data) return <CardError />;
  if (!data || data.length === 0) return <CardEmpty text={t('dashboards_app_watch_none')} />;
  const label = (w: (typeof data)[number]) => w.name || w.public_key.slice(0, 12);
  const rows = data
    .filter((w) => !config.only_alerts || w.open_events.length > 0)
    .sort(
      (a, b) =>
        Number(b.open_events.length > 0) - Number(a.open_events.length > 0) ||
        label(a).localeCompare(label(b))
    );
  if (rows.length === 0) return <CardEmpty text={t('dashboards_app_watch_all_ok')} />;
  return (
    <ul className="space-y-1.5 text-sm">
      {rows.map((w) => (
        <li
          key={w.public_key}
          data-testid="dashboard-node-watch-row"
          className="rounded-md border border-border/70 px-2 py-1.5"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span data-testid="node-watch-name" className="truncate font-medium">
              {label(w)}
            </span>
            <OpenEventBadges watch={w} t={t} />
          </div>
          <div className="text-xs text-muted-foreground">{statusLines(w, t)[0]}</div>
        </li>
      ))}
    </ul>
  );
}

export function NodeWatchCardSettings({ config, onChange }: CardSettingsProps<NodeWatchConfig>) {
  const t = useT();
  const id = useId();
  const c = parseNodeWatchConfig(config);
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-sm">
      <Checkbox
        size="sm"
        id={id}
        checked={c.only_alerts}
        onChange={(e) => onChange({ only_alerts: e.target.checked })}
      />
      {t('dashboards_app_watch_only_alerts')}
    </label>
  );
}

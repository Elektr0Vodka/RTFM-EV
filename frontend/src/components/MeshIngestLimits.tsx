import { useEffect, useState } from 'react';

import { api } from '../api';
import { useT } from '../i18n';
import type { IngestLimits } from '../types';
import { formatDateTime } from '../utils/dateTimeFormat';
import { setVisibleInterval } from '../utils/visibleInterval';
import { StatTile } from './ui/stat-tile';

const REFRESH_MS = 30_000;

/**
 * Counters of the limits on received adverts (Mesh Health, Adverts tab): new
 * contacts made in the last hour against the hourly limit, and what was left
 * out since the app started. Read-only.
 */
export function MeshIngestLimits() {
  const t = useT();
  const [limits, setLimits] = useState<IngestLimits | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = () => {
      api
        .getIngestLimits(controller.signal)
        .then(setLimits)
        .catch(() => {
          // The counters are a side note: the panel shows nothing without them.
        });
    };
    load();
    const stop = setVisibleInterval(load, REFRESH_MS);
    return () => {
      stop();
      controller.abort();
    };
  }, []);

  if (!limits) return null;

  const since = formatDateTime(new Date(limits.counting_since * 1000), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div
      className="rounded border border-border bg-background p-2.5"
      data-testid="mesh-ingest-limits"
    >
      <div className="mb-2 text-micro font-medium uppercase tracking-wide text-muted-foreground">
        {t('mesh_health_ingest_heading')}{' '}
        <span className="normal-case">({t('mesh_health_ingest_since', { time: since })})</span>
      </div>
      <div data-slot="stat-strip" className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <StatTile
          label={t('mesh_health_ingest_new_contacts')}
          value={limits.new_contacts_last_hour}
          sub={
            limits.new_contacts_per_hour_limit > 0
              ? t('mesh_health_ingest_limit_sub', { limit: limits.new_contacts_per_hour_limit })
              : t('mesh_health_ingest_no_limit_sub')
          }
        />
        <StatTile
          label={t('mesh_health_ingest_skipped')}
          value={limits.new_contacts_skipped}
          sub={t('mesh_health_ingest_skipped_sub', {
            count: limits.new_contacts_skipped_last_hour,
          })}
        />
        <StatTile
          label={t('mesh_health_ingest_adverts')}
          value={limits.older_adverts_ignored + limits.repeated_adverts_ignored}
          sub={t('mesh_health_ingest_adverts_sub', {
            older: limits.older_adverts_ignored,
            repeated: limits.repeated_adverts_ignored,
          })}
        />
        <StatTile
          label={t('mesh_health_ingest_routes')}
          value={limits.route_updates_ignored}
          sub={t('mesh_health_ingest_routes_sub')}
        />
        <StatTile
          label={t('mesh_health_ingest_scan')}
          value={t('mesh_health_ingest_scan_value', { count: limits.auto_scan_waiting })}
          sub={
            limits.auto_scan_paused_now
              ? t('mesh_health_ingest_scan_paused_sub')
              : t('mesh_health_ingest_scan_runs_sub', { count: limits.auto_scans_run })
          }
        />
      </div>
    </div>
  );
}

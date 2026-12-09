import { cn } from '@/lib/utils';
import { useT } from '../../../../i18n';
import type { CardRenderProps } from '../../cardTypes';
import { EntityCardBody } from './EntityCardBody';
import { parseEntityConfig, type EntityStatusConfig } from './entityConfig';
import { formatMetricValue } from './metrics';
import { entityStatus, formatAge } from './series';
import { useNowSec } from './useEntityData';

const DOT: Record<'ok' | 'warn' | 'stale', string> = {
  ok: 'bg-success',
  warn: 'bg-warning',
  stale: 'bg-muted-foreground',
};

/** OK, warning (outside the thresholds) or stale (newest reading too old). */
export function EntityStatusCard({ card }: CardRenderProps<Record<string, unknown>>) {
  const t = useT();
  const now = useNowSec();
  const config = parseEntityConfig(card.config, 'status') as unknown as EntityStatusConfig;
  return (
    <EntityCardBody config={config} win="latest">
      {({ latest }) => {
        const metric = config.metric!;
        const lastHeard = metric.source === 'contact' && metric.key === 'last_heard';
        // Thresholds compare readings; last heard is only judged by its age.
        const thresholds = lastHeard ? { warn_below: null, warn_above: null } : config;
        const status = entityStatus(latest, thresholds, config.stale_after_minutes * 60, now);
        const state = status === 'no_data' ? 'stale' : status;
        const age = formatAge(now - latest.ts, t);
        return (
          <div className="flex h-full flex-col justify-center gap-1">
            <div className="flex items-center gap-2">
              <span className={cn('h-3 w-3 shrink-0 rounded-full', DOT[state])} aria-hidden />
              <span className="text-lg font-semibold">
                {t(`dashboards_entity_status_${state}`)}
              </span>
            </div>
            <div className="text-xs text-muted-foreground tabular-nums">
              {lastHeard ? age : `${formatMetricValue(metric, latest.value)} · ${age}`}
            </div>
          </div>
        );
      }}
    </EntityCardBody>
  );
}

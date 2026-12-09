import { useT } from '../../../../i18n';
import type { CardRenderProps } from '../../cardTypes';
import { EntityCardBody } from './EntityCardBody';
import { parseEntityConfig } from './entityConfig';
import { formatMetricValue } from './metrics';
import { formatAge } from './series';
import { useNowSec } from './useEntityData';

/** The newest stored reading of one metric, with its age. Read-only. */
export function EntityValueCard({ card }: CardRenderProps<Record<string, unknown>>) {
  const t = useT();
  const now = useNowSec();
  const config = parseEntityConfig(card.config, 'value');
  return (
    <EntityCardBody config={config} win="latest">
      {({ latest }) => {
        const metric = config.metric!;
        const age = formatAge(now - latest.ts, t);
        const lastHeard = metric.source === 'contact' && metric.key === 'last_heard';
        return (
          <div className="flex h-full flex-col justify-center">
            <div className="text-2xl font-semibold tabular-nums">
              {lastHeard ? age : formatMetricValue(metric, latest.value)}
            </div>
            {!lastHeard && <div className="text-xs text-muted-foreground">{age}</div>}
          </div>
        );
      }}
    </EntityCardBody>
  );
}

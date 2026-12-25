import { useT } from '../../i18n';
import { useViewpoint } from '../../stores/viewpointStore';
import { formatTime } from '../../utils/messageParser';
import type { ViewpointNode } from '../../utils/viewpointMesh';
import { LanColorDot } from '../lanObservers/LanObserverTitle';

/** Who heard this node: our own radio, and what each observer reported of it. */
export function ViewpointReports({ node }: { node: ViewpointNode }) {
  const t = useT();
  const { observers } = useViewpoint();
  return (
    <ul className="space-y-0.5 text-xs text-muted-foreground" aria-label={t('viewpoint_heard_by')}>
      {node.own && <li>{t('viewpoint_own')}</li>}
      {node.reports.map((report) => {
        const observer = observers.find(({ public_key }) => public_key === report.observer);
        const facts = [
          report.hops === null
            ? t('viewpoint_itself')
            : report.hops === 0
              ? t('viewpoint_direct')
              : t('viewpoint_relays', { count: report.hops }),
          report.snr !== null && t('viewpoint_snr', { value: report.snr.toFixed(1) }),
          formatTime(report.last_seen),
        ];
        return (
          <li key={report.observer} className="flex min-w-0 flex-wrap items-center gap-x-1.5">
            <LanColorDot color={observer?.color ?? null} />
            <span className="min-w-0 break-words text-foreground">
              {observer?.name ?? report.observer.slice(0, 12)}
            </span>
            <span>{facts.filter(Boolean).join(' · ')}</span>
          </li>
        );
      })}
    </ul>
  );
}

import { useT } from '../../i18n';
import { formatDateTime } from '../../utils/dateTimeFormat';
import type { ViewpointTraffic } from '../../utils/viewpointTraffic';

const whole = new Intl.NumberFormat();

/** What the numbers of a viewpoint do not cover: shown above its graph, when it applies. */
export function ViewpointTrafficNotes({ traffic }: { traffic: ViewpointTraffic }) {
  const t = useT();
  const { filling, counted_from: countedFrom, unknown, known_from: knownFrom } = traffic;
  const time = (seconds: number) =>
    formatDateTime(seconds * 1000, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  const notes = [
    filling && t('viewpoint_filling'),
    countedFrom !== null &&
      countedFrom > traffic.start_ts &&
      t('viewpoint_counted_from', { time: time(countedFrom) }),
    knownFrom !== null &&
      t('viewpoint_unknown', { count: whole.format(unknown), time: time(knownFrom) }),
  ].filter((note) => note !== false);
  return notes.map((note) => (
    <p key={note} className="text-xs text-muted-foreground" role="status">
      {note}
    </p>
  ));
}

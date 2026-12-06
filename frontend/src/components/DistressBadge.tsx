import { useT } from '../i18n';
import { useDistressForMessage } from '../stores/distressStore';
import { cn } from '../lib/utils';
import { distressHeadline, distressSource } from '../utils/distressLabels';

/**
 * Red badge on a chat row whose message the server recognised as a distress
 * call: "MAYDAY M01", "SOS". A drill or a non-alarm MECP severity gets a muted
 * badge, so the row still shows what it is.
 */
export function DistressBadge({ messageId }: { messageId: number }) {
  const t = useT();
  const event = useDistressForMessage(messageId);
  if (!event) return null;
  const headline = distressHeadline(t, event);
  const codes = event.codes.join(' ');
  const title = [
    distressSource(t, event.kind),
    event.drill ? t('distress_drill') : null,
    event.acknowledged_at !== null ? t('distress_acknowledged') : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <span
      className={cn(
        'ml-1.5 align-middle text-[0.625rem] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded',
        event.alarm
          ? 'bg-destructive text-destructive-foreground'
          : 'bg-destructive/15 text-destructive'
      )}
      title={title}
      data-testid="distress-badge"
    >
      {event.drill ? `${headline} · ${t('distress_drill')}` : headline}
      {codes && <span className="ml-1 font-mono normal-case">{codes}</span>}
    </span>
  );
}

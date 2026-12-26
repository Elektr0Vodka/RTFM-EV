import type { ReactNode } from 'react';

import { useT } from '../../i18n';
import { useViewpoint } from '../../stores/viewpointStore';
import { formatTime } from '../../utils/messageParser';
import { shownName } from '../../utils/meshNames';
import type { ViewpointMessage } from '../../utils/viewpointChat';
import { Badge } from '../ui/badge';

/**
 * One message in a viewpoint, as plain text. No links, no names or channels to select, no
 * pictures, no map and no translation: a stranger wrote this, and our own radio may not
 * even have heard it, so nothing here may ask anything of anyone.
 */
export function ViewpointMessageRow({
  message,
  channelName,
  children,
}: {
  message: ViewpointMessage;
  channelName?: string;
  /** Buttons of the row. */
  children?: ReactNode;
}) {
  const t = useT();
  const { observers } = useViewpoint();
  const reports = message.lan?.reports ?? [];
  const details = reports.map((report) => {
    const observer = observers.find(({ public_key }) => public_key === report.observer);
    const name = observer?.name ?? report.observer.slice(0, 12);
    const facts = [
      report.hops === 0 && t('viewpoint_direct'),
      report.hops !== null && report.hops > 0 && t('viewpoint_relays', { count: report.hops }),
      report.snr !== null && t('viewpoint_snr', { value: report.snr.toFixed(1) }),
    ].filter(Boolean);
    return `${name}${facts.length ? ` (${facts.join(', ')})` : ''}`;
  });
  return (
    <li className="space-y-0.5 px-3 py-2" data-testid="viewpoint-message">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        {channelName !== undefined && (
          <span className="text-xs text-muted-foreground">{channelName}</span>
        )}
        <span className="min-w-0 break-words text-sm font-medium">
          {message.sender === null ? t('common_unknown') : shownName(message.sender)}
        </span>
        <span className="text-xs text-muted-foreground">{formatTime(message.at)}</span>
        {!message.ownRadio && (
          <Badge className="bg-primary/15 text-foreground">{t('viewpoint_chat_not_own')}</Badge>
        )}
      </div>
      <p className="whitespace-pre-wrap break-words text-sm">{message.text}</p>
      {details.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('viewpoint_heard_by')}: {details.join(' · ')}
        </p>
      )}
      {children}
    </li>
  );
}

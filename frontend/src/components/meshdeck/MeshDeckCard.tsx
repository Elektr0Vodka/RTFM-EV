import { memo } from 'react';
import { Radio, Route } from 'lucide-react';

import { useT } from '../../i18n';
import type { AnalyzerSite, Channel, Contact, Message } from '../../types';
import { formatTime } from '../../utils/messageParser';
import { formatHopCounts } from '../../utils/pathUtils';
import { DistressBadge } from '../DistressBadge';
import { MessageCardBody } from '../MessageList';
import { SignatureBadge } from '../SignatureBadge';
import { cn } from '@/lib/utils';

export interface MeshDeckCardProps {
  message: Message;
  senderName: string | null;
  /** Conversation the message is in; shown in columns that span conversations. */
  conversationName: string | null;
  channels: Channel[];
  contacts: Contact[];
  radioName?: string;
  parsePubkeys?: boolean;
  parseCoordinates?: boolean;
  linkifyUrls?: boolean;
  analyzerSites?: AnalyzerSite[];
  /** Opens the message's chat. Absent: a read-only card (dashboard feed), not a button. */
  onOpen?: (message: Message) => void;
}

/** A click on a link or button inside the card is that control's, not "open the chat". */
function fromInnerControl(target: EventTarget, card: HTMLElement): boolean {
  const control = (target as HTMLElement).closest?.('a, button, [role="button"]');
  return !!control && control !== card;
}

function MeshDeckCardImpl({
  message,
  senderName,
  conversationName,
  channels,
  contacts,
  radioName,
  parsePubkeys,
  parseCoordinates,
  linkifyUrls,
  analyzerSites,
  onOpen,
}: MeshDeckCardProps) {
  const t = useT();
  const paths = message.paths ?? [];
  const heard = message.outgoing ? message.acked : paths.length;
  const hops = !message.outgoing && paths.length > 0 ? formatHopCounts(paths).display : null;

  return (
    <div
      data-testid="meshdeck-card"
      {...(onOpen
        ? {
            role: 'button',
            tabIndex: 0,
            'aria-label': t('meshdeck_open_message', {
              sender: senderName ?? t('common_unknown'),
            }),
            onClick: (e: React.MouseEvent<HTMLDivElement>) => {
              if (fromInnerControl(e.target, e.currentTarget)) return;
              onOpen(message);
            },
            onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpen(message);
              }
            },
          }
        : {})}
      className={cn(
        'meshdeck-card block w-full rounded-md border border-border/70 bg-card px-2.5 py-2 text-left',
        onOpen &&
          'cursor-pointer transition-colors hover:border-primary/50 hover:bg-accent/40 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'
      )}
    >
      <div className="mb-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs">
        <span className="truncate font-semibold text-primary">
          {message.outgoing ? t('common_you') : (senderName ?? t('common_unknown'))}
        </span>
        {conversationName && (
          <span className="truncate text-muted-foreground">{conversationName}</span>
        )}
        {!message.outgoing && <DistressBadge messageId={message.id} />}
        {!message.outgoing && (
          <SignatureBadge status={message.signature_status} signerKey={message.signer_key} />
        )}
      </div>
      <div className="text-[0.8125rem] leading-snug text-foreground wrap-break-word">
        <MessageCardBody
          message={message}
          channels={channels}
          contacts={contacts}
          radioName={radioName}
          parsePubkeys={parsePubkeys}
          parseCoordinates={parseCoordinates}
          linkifyUrls={linkifyUrls}
          analyzerSites={analyzerSites}
        />
      </div>
      <div className="mt-1 flex items-center justify-end gap-2.5 text-[0.6875rem] text-muted-foreground">
        {hops !== null && (
          <span
            className="inline-flex items-center gap-0.5"
            title={t('meshdeck_hops_title')}
            aria-label={t('meshdeck_hops_aria', { hops })}
          >
            <Route className="h-3 w-3" aria-hidden="true" />
            {hops}
          </span>
        )}
        {heard > 0 && (
          <span
            className="inline-flex items-center gap-0.5"
            title={message.outgoing ? t('meshdeck_echoes_title') : t('meshdeck_heard_title')}
            aria-label={t('meshdeck_heard_aria', { count: heard })}
          >
            <Radio className="h-3 w-3" aria-hidden="true" />
            {heard}
          </span>
        )}
        <time dateTime={new Date(message.received_at * 1000).toISOString()}>
          {formatTime(message.received_at)}
        </time>
      </div>
    </div>
  );
}

export const MeshDeckCard = memo(MeshDeckCardImpl);

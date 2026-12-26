/**
 * Message search while the viewpoint is an observer or Merged: channel messages those
 * sources heard. Words only; the regular search knows more, and only our own messages.
 */
import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';

import { useT } from '../../i18n';
import type { Channel, Contact } from '../../types';
import { errorText } from '../../utils/localizedError';
import { blockedSender } from '../../utils/viewpointChat';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Loading } from '../ui/loading';
import { PageBody, PageHeader, PageShell } from '../ui/page';
import { useViewpointMessages } from './useViewpointMessages';
import { ViewpointMessageRow } from './ViewpointMessageRow';

const WAIT_MS = 300;
/** The server asks for as many. */
const MIN_CHARS = 2;

interface Props {
  channels: Channel[];
  contacts: Contact[];
  blockedNames?: string[];
  blockedKeys?: string[];
  onOpenChannel: (channel: Channel) => void;
}

export function ViewpointSearch(props: Props) {
  const t = useT();
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  return (
    <PageShell>
      <PageHeader icon={Search} title={t('nav_message_search')} />
      <PageBody className="space-y-3">
        <p className="text-xs text-muted-foreground">{t('viewpoint_search_caption')}</p>
        <Input
          type="search"
          className="h-9 w-full sm:w-80"
          value={typed}
          maxLength={100}
          onChange={(event) => setTyped(event.target.value)}
          placeholder={t('viewpoint_search_words')}
          aria-label={t('viewpoint_search_words')}
        />
        {query.length >= MIN_CHARS && <Results {...props} query={query} />}
      </PageBody>
    </PageShell>
  );
}

function Results({
  channels,
  contacts,
  blockedNames,
  blockedKeys,
  onOpenChannel,
  query,
}: Props & { query: string }) {
  const t = useT();
  const { messages, loaded, more, filling, error, loadingOlder, loadOlder } = useViewpointMessages({
    query,
  });
  const byKey = useMemo(
    () => new Map(channels.map((channel) => [channel.key.toUpperCase(), channel])),
    [channels]
  );
  const isBlocked = useMemo(
    () => blockedSender(blockedNames, blockedKeys, contacts),
    [blockedNames, blockedKeys, contacts]
  );
  // Without a channel the user has: it was removed since the answer came.
  const shown = messages.filter(
    (message) => byKey.has(message.channelKey.toUpperCase()) && !isBlocked(message)
  );
  return (
    <>
      {!loaded && error == null && <Loading />}
      {error != null && (
        <p className="text-xs text-destructive" role="alert">
          {errorText(error, t)}
        </p>
      )}
      {filling && (
        <p className="text-xs text-muted-foreground" role="status">
          {t('viewpoint_chat_filling')}
        </p>
      )}
      {loaded && shown.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('viewpoint_search_none')}</p>
      )}
      <ul className="divide-y divide-border rounded-md border border-border empty:hidden">
        {shown.map((message) => {
          const channel = byKey.get(message.channelKey.toUpperCase());
          return (
            <ViewpointMessageRow
              key={message.key}
              message={message}
              channelName={channel?.name ?? ''}
            >
              {channel && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => onOpenChannel(channel)}
                >
                  {t('viewpoint_search_open')}
                </Button>
              )}
            </ViewpointMessageRow>
          );
        })}
      </ul>
      {more && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loadingOlder}
          onClick={loadOlder}
        >
          {t('viewpoint_chat_older')}
        </Button>
      )}
    </>
  );
}

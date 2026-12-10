import { useEffect, useId, useMemo, useState } from 'react';
import { api } from '../../../../api';
import { useT } from '../../../../i18n';
import type { Channel, MeshDeckHide, Message } from '../../../../types';
import { isBotMessage, useBotLists } from '../../../../utils/botLists';
import {
  MESHDECK_HIDE_OPTIONS,
  MESHDECK_PAGE_SIZE,
  deckColumnMatches,
  deckHistoryParams,
  deckSenderName,
  mergeDeckMessages,
  passesDeckFilter,
} from '../../../../utils/meshDeck';
import { subscribeLiveMessageEvents } from '../../../../utils/messageEvents';
import { MeshDeckCard } from '../../../meshdeck/MeshDeckCard';
import type { CardRenderProps, CardSettingsProps } from '../../cardTypes';
import { refetchSharedQuery, useSharedQuery } from '../../data/sharedQuery';
import {
  CHANNELS_KEY,
  CONTACTS_KEY,
  RADIO_CONFIG_KEY,
  fetchAllContacts,
  fetchChannels,
  fetchRadioConfig,
} from './appData';
import { CardEmpty, CardError, CardLoading } from './CardState';
import { parseChannelRef, resolveChannel, withoutKey, type ChannelRef } from './channelRef';
import { SettingSelect } from './SettingSelect';
import { Checkbox } from '../../../ui/checkbox';

export interface ChannelFeedConfig {
  channel: ChannelRef | null;
  hide: MeshDeckHide[];
}

const DEFAULT_HIDE: MeshDeckHide[] = ['spam', 'duplicates', 'malformed', 'name_filtered', 'bots'];

const HIDE_LABEL_KEYS: Record<MeshDeckHide, string> = {
  spam: 'meshdeck_hide_spam',
  duplicates: 'meshdeck_hide_duplicates',
  malformed: 'meshdeck_hide_malformed',
  name_filtered: 'meshdeck_hide_name_filtered',
  bots: 'meshdeck_hide_bots',
  unscoped: 'meshdeck_hide_unscoped',
};

export function parseChannelFeedConfig(v: unknown): ChannelFeedConfig {
  const raw = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return {
    channel: parseChannelRef(raw.channel),
    hide: Array.isArray(raw.hide)
      ? MESHDECK_HIDE_OPTIONS.filter((kind) => (raw.hide as unknown[]).includes(kind))
      : [...DEFAULT_HIDE],
  };
}

/** Export: the channel key never leaves the install. */
export function exportChannelFeedConfig(config: ChannelFeedConfig): ChannelFeedConfig {
  const c = parseChannelFeedConfig(config);
  return { ...c, channel: withoutKey(c.channel) };
}

/** Live changes since the history page loaded; applied on top of it when rendering. */
interface LiveState {
  added: Message[];
  deleted: ReadonlySet<number>;
  patches: ReadonlyMap<number, Partial<Message>>;
}

const NO_LIVE: LiveState = { added: [], deleted: new Set(), patches: new Map() };

function patch(state: LiveState, id: number, change: Partial<Message>): LiveState {
  const patches = new Map(state.patches);
  patches.set(id, { ...patches.get(id), ...change });
  return { ...state, patches };
}

/** One channel's messages, newest first, as in a Mesh Deck column. Read-only. */
function ChannelFeed({ channel, hide }: { channel: Channel; hide: MeshDeckHide[] }) {
  const t = useT();
  const key = channel.key.toUpperCase();
  const target = useMemo(() => ({ kind: 'channel' as const, key, keyword: null }), [key]);
  const historyKey = `channel-feed:${key}`;
  const history = useSharedQuery(historyKey, (signal) =>
    api.getMessages({ ...deckHistoryParams(target), limit: MESHDECK_PAGE_SIZE }, signal)
  );
  const contacts = useSharedQuery(CONTACTS_KEY, fetchAllContacts);
  const radio = useSharedQuery(RADIO_CONFIG_KEY, fetchRadioConfig);
  const channels = useSharedQuery(CHANNELS_KEY, fetchChannels);
  const botLists = useBotLists();
  const [live, setLive] = useState<LiveState>(NO_LIVE);

  useEffect(
    () =>
      subscribeLiveMessageEvents((event) => {
        switch (event.kind) {
          case 'message':
            if (deckColumnMatches(target, event.message)) {
              setLive((s) => ({ ...s, added: mergeDeckMessages(s.added, [event.message]) }));
            }
            return;
          case 'acked':
            setLive((s) =>
              patch(s, event.messageId, {
                acked: event.ackCount,
                ...(event.paths !== undefined ? { paths: event.paths } : {}),
              })
            );
            return;
          case 'deleted':
            setLive((s) => ({ ...s, deleted: new Set(s.deleted).add(event.messageId) }));
            return;
          case 'spam':
            setLive((s) =>
              event.messageIds.reduce(
                (acc, id) =>
                  patch(acc, id, {
                    spam: event.spam,
                    ...(event.duplicate !== undefined ? { duplicate: event.duplicate } : {}),
                  }),
                s
              )
            );
            return;
          case 'reconnected':
            // Messages sent while the socket was down never came as events.
            refetchSharedQuery(historyKey);
        }
      }),
    [target, historyKey]
  );

  const contactList = useMemo(() => contacts.data ?? [], [contacts.data]);
  const ownName = radio.data?.name ?? null;
  const shown = useMemo(() => {
    const isBot = (m: Message) => botLists !== null && isBotMessage(m);
    const filter = { sender: '', hide };
    return mergeDeckMessages(history.data ?? [], live.added)
      .filter((m) => deckColumnMatches(target, m) && !live.deleted.has(m.id))
      .map((m) => {
        const change = live.patches.get(m.id);
        return change ? { ...m, ...change } : m;
      })
      .map((m) => ({ message: m, sender: deckSenderName(m, contactList, ownName) }))
      .filter(({ message, sender }) => passesDeckFilter(filter, message, sender, isBot));
  }, [history.data, live, target, hide, botLists, contactList, ownName]);

  if (history.loading) return <CardLoading />;
  if (history.error && !history.data) return <CardError />;
  if (shown.length === 0) return <CardEmpty text={t('dashboards_app_feed_empty')} />;
  return (
    <div className="space-y-1.5" data-testid="dashboard-channel-feed">
      {shown.map(({ message, sender }) => (
        <MeshDeckCard
          key={message.id}
          message={message}
          senderName={sender}
          conversationName={null}
          channels={channels.data ?? []}
          contacts={contactList}
          radioName={ownName ?? undefined}
        />
      ))}
    </div>
  );
}

/**
 * A channel's messages, as in a Mesh Deck column, kept current by the app's
 * live message events. Read-only: nothing is sent.
 */
export function ChannelFeedCard({ card }: CardRenderProps<ChannelFeedConfig>) {
  const t = useT();
  const config = parseChannelFeedConfig(card.config);
  const channels = useSharedQuery(CHANNELS_KEY, fetchChannels);
  if (!config.channel) return <CardEmpty text={t('dashboards_app_feed_pick')} />;
  if (channels.loading) return <CardLoading />;
  if (channels.error && !channels.data) return <CardError />;
  const resolved = resolveChannel(config.channel, channels.data ?? []);
  if (resolved.status === 'repick') {
    return <CardEmpty text={t('dashboards_app_feed_repick', { name: config.channel.name })} />;
  }
  if (resolved.status === 'missing') {
    return <CardEmpty text={t('dashboards_app_feed_missing', { name: config.channel.name })} />;
  }
  return <ChannelFeed channel={resolved.channel} hide={config.hide} />;
}

export function ChannelFeedSettings({ config, onChange }: CardSettingsProps<ChannelFeedConfig>) {
  const t = useT();
  const id = useId();
  const c = parseChannelFeedConfig(config);
  const { data } = useSharedQuery(CHANNELS_KEY, fetchChannels);
  const channels = useMemo(
    () => [...(data ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    [data]
  );
  const current = c.channel ? resolveChannel(c.channel, channels) : null;
  const value = current?.status === 'ok' ? current.channel.key : '';
  return (
    <div className="space-y-3">
      <SettingSelect
        label={t('dashboards_app_feed_channel_label')}
        value={value}
        options={[
          { value: '', label: t('dashboards_app_feed_channel_none') },
          ...channels.map((ch) => ({ value: ch.key, label: ch.name })),
        ]}
        onChange={(key) => {
          const ch = channels.find((x) => x.key === key);
          onChange({
            ...c,
            channel: ch
              ? { key: ch.key.toUpperCase(), name: ch.name, hashtag: ch.is_hashtag }
              : null,
          });
        }}
      />
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">{t('dashboards_app_feed_hide_label')}</legend>
        {MESHDECK_HIDE_OPTIONS.map((kind) => (
          <label key={kind} htmlFor={`${id}-${kind}`} className="flex items-center gap-2 text-sm">
            <Checkbox
              size="sm"
              id={`${id}-${kind}`}
              checked={c.hide.includes(kind)}
              onChange={(e) =>
                onChange({
                  ...c,
                  hide: e.target.checked
                    ? MESHDECK_HIDE_OPTIONS.filter((k) => k === kind || c.hide.includes(k))
                    : c.hide.filter((k) => k !== kind),
                })
              }
            />
            {t(HIDE_LABEL_KEYS[kind])}
          </label>
        ))}
      </fieldset>
    </div>
  );
}

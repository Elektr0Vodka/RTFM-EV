import { useState } from 'react';

import { useT } from '../../i18n';
import { useConfirm } from '../ui/confirm-dialog';
import type { Channel, SpamGuardState } from '../../types';
import { isPublicChannelKey } from '../../utils/publicChannel';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import type { SpamSettingsForm } from './useSpamSettingsForm';
import { Checkbox } from '../ui/checkbox';
import { ROW_COMPACT } from './spamRowLayout';

/** Search results shown at once; the rest is a matter of typing more. */
const MAX_CHANNEL_MATCHES = 8;

/** The channels Spam Guard protects, edited in the page's settings form. */
export function SpamChannelsTab({
  state,
  form,
  channels,
}: {
  state: SpamGuardState;
  form: SpamSettingsForm;
  channels: Channel[];
}) {
  const t = useT();
  const confirm = useConfirm();
  const [channelQuery, setChannelQuery] = useState('');
  const { draft, disabled } = form;

  const addChannel = (channel: Channel) => {
    form.edit((prev) => ({
      ...prev,
      channels: [...prev.channels, { key: channel.key.toUpperCase(), name: channel.name }],
    }));
  };

  const removeChannel = (key: string) => {
    form.edit((prev) => ({ ...prev, channels: prev.channels.filter((c) => c.key !== key) }));
  };

  // An OpenHop rule has to carry the channel key. For a private channel that
  // copies a secret to the node, so it only happens after the user agreed.
  const keyIsPrivate = (channel: Channel) => {
    const key = channel.key.toUpperCase();
    // The server knows for the channels already saved; guess for a new one.
    if (state.settings.channels.some((c) => c.key === key)) {
      return state.private_channels.includes(key);
    }
    return !(isPublicChannelKey(key) || channel.is_hashtag || channel.name.startsWith('#'));
  };

  const setShareKey = async (channel: Channel, on: boolean) => {
    if (
      on &&
      !(await confirm({
        description: t('spam_channels_share_key_confirm', { name: channel.name }),
        destructive: true,
      }))
    ) {
      return;
    }
    form.edit((prev) => ({
      ...prev,
      channels: prev.channels.map((c) =>
        c.key === channel.key.toUpperCase() ? { ...c, share_key: on } : c
      ),
    }));
  };

  const setDropBots = (key: string, on: boolean) => {
    form.edit((prev) => ({
      ...prev,
      channels: prev.channels.map((c) => (c.key === key ? { ...c, drop_bots: on } : c)),
    }));
  };

  const setDetect = (key: string, on: boolean) => {
    form.edit((prev) => ({
      ...prev,
      channels: prev.channels.map((c) => (c.key === key ? { ...c, detect: on } : c)),
    }));
  };

  const protectedKeys = new Set(draft.channels.map((c) => c.key));
  const channelByKey = new Map(channels.map((c) => [c.key.toUpperCase(), c]));
  const query = channelQuery.trim().toLowerCase();
  const matches = query
    ? channels.filter(
        (c) => !protectedKeys.has(c.key.toUpperCase()) && c.name.toLowerCase().includes(query)
      )
    : [];

  return (
    <section className="space-y-2 rounded-md border border-border/60 p-3">
      <h3 className="text-sm font-semibold text-foreground">{t('spam_channels_title')}</h3>
      <p className="text-compact text-muted-foreground">{t('spam_channels_desc')}</p>
      {draft.channels.length === 0 ? (
        <p className="text-compact text-warning">{t('spam_channels_none')}</p>
      ) : (
        <ul className="space-y-1" data-testid="spam-protected-channels">
          {draft.channels.map((selected) => {
            const channel = channelByKey.get(selected.key);
            const name = channel?.name ?? (selected.name || selected.key.slice(0, 8));
            const id = `spam-channel-${selected.key}`;
            const askForKey =
              state.backend === 'openhop' && channel !== undefined && keyIsPrivate(channel);
            return (
              <li key={selected.key} className="rounded bg-muted px-2 py-1 text-sm">
                <div className={ROW_COMPACT}>
                  <span
                    className={`min-w-0 wrap-break-word ${channel ? 'text-foreground' : 'text-muted-foreground'}`}
                  >
                    {channel ? name : t('spam_channels_missing', { name })}
                  </span>
                  <Button
                    variant="link"
                    size="inline"
                    type="button"
                    className="text-compact text-muted-foreground underline hover:text-destructive"
                    aria-label={t('spam_channels_remove_label', { name })}
                    disabled={disabled}
                    onClick={() => removeChannel(selected.key)}
                  >
                    {t('spam_channels_remove')}
                  </Button>
                </div>
                <div className="mt-1 flex items-start gap-2 text-compact text-muted-foreground">
                  <Checkbox
                    id={`${id}-drop-bots`}
                    className="mt-0.5"
                    checked={selected.drop_bots !== false}
                    disabled={disabled}
                    onChange={(e) => setDropBots(selected.key, e.target.checked)}
                  />
                  <label htmlFor={`${id}-drop-bots`}>{t('spam_channels_drop_bots')}</label>
                </div>
                <div className="mt-1 flex items-start gap-2 text-compact text-muted-foreground">
                  <Checkbox
                    id={`${id}-detect`}
                    className="mt-0.5"
                    checked={selected.detect !== false}
                    disabled={disabled}
                    onChange={(e) => setDetect(selected.key, e.target.checked)}
                  />
                  <label htmlFor={`${id}-detect`}>{t('spam_channels_detect')}</label>
                </div>
                {askForKey && channel && (
                  <div className="mt-1 flex items-start gap-2 text-compact text-muted-foreground">
                    <Checkbox
                      id={`${id}-share-key`}
                      className="mt-0.5"
                      checked={selected.share_key === true}
                      disabled={disabled}
                      onChange={(e) => setShareKey(channel, e.target.checked)}
                    />
                    <label htmlFor={`${id}-share-key`}>{t('spam_channels_share_key')}</label>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Input
        type="search"
        className="h-9 max-w-sm"
        aria-label={t('spam_channels_search_label')}
        placeholder={t('spam_channels_search_label')}
        value={channelQuery}
        disabled={disabled}
        onChange={(e) => setChannelQuery(e.target.value)}
      />
      {query !== '' &&
        (matches.length === 0 ? (
          <p className="text-compact text-muted-foreground">{t('spam_channels_no_match')}</p>
        ) : (
          <ul className="space-y-1" data-testid="spam-channel-matches">
            {matches.slice(0, MAX_CHANNEL_MATCHES).map((channel) => (
              <li key={channel.key} className={`text-sm ${ROW_COMPACT}`}>
                <span className="min-w-0 wrap-break-word">{channel.name}</span>
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={t('spam_channels_add_label', { name: channel.name })}
                  disabled={disabled}
                  onClick={() => addChannel(channel)}
                >
                  {t('spam_channels_add')}
                </Button>
              </li>
            ))}
            {matches.length > MAX_CHANNEL_MATCHES && (
              <li className="text-compact text-muted-foreground">
                {t('spam_channels_more', { count: matches.length - MAX_CHANNEL_MATCHES })}
              </li>
            )}
          </ul>
        ))}
    </section>
  );
}

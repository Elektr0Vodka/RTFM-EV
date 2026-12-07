import { useState } from 'react';

import type { SpamGuardController } from '../../hooks/useSpamGuard';
import { useT } from '../../i18n';
import type { SpamGuardState } from '../../types';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

/** Block a repeater by hand. On the Blocking by source repeater tab. */
export function SpamManualHopBlock({
  state,
  guard,
}: {
  state: SpamGuardState;
  guard: SpamGuardController;
}) {
  const t = useT();
  const [hop, setHop] = useState('');
  // Empty: the repeater is blocked on every protected channel.
  const [hopChannel, setHopChannel] = useState('');
  const disabled = guard.busy || !state.enabled;
  // A channel that is no longer protected cannot scope a block.
  const hopScope = state.settings.channels.some((c) => c.key === hopChannel) ? hopChannel : '';

  return (
    <section className="space-y-3 rounded-md border border-border/60 p-3">
      <h3 className="text-sm font-semibold text-foreground">{t('spam_manual_hop_title')}</h3>
      <p className="text-[0.8125rem] text-muted-foreground">{t('spam_manual_desc')}</p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void guard
            .action('block_hop', hopScope ? { hop, channel: hopScope } : { hop })
            .then((ok) => ok && setHop(''));
        }}
      >
        <div className="space-y-1">
          <label htmlFor="spam-block-hop" className="text-[0.8125rem] text-foreground">
            {t('spam_manual_hop_label')}
          </label>
          <Input
            id="spam-block-hop"
            className="h-9 w-32"
            value={hop}
            placeholder="27"
            maxLength={8}
            onChange={(e) => setHop(e.target.value)}
          />
        </div>
        <select
          aria-label={t('spam_manual_hop_channel_label')}
          title={t('spam_manual_hop_channel_hint')}
          className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          value={hopScope}
          onChange={(e) => setHopChannel(e.target.value)}
        >
          <option value="">{t('spam_manual_all_channels')}</option>
          {state.settings.channels.map((channel) => (
            <option key={channel.key} value={channel.key}>
              {channel.name || channel.key.slice(0, 8)}
            </option>
          ))}
        </select>
        <Button type="submit" size="sm" variant="outline" disabled={disabled || !hop.trim()}>
          {t('spam_manual_block_hop')}
        </Button>
      </form>
    </section>
  );
}

/** Block a spam text by hand. On the Blocking by message text tab. */
export function SpamManualTextBlock({
  state,
  guard,
}: {
  state: SpamGuardState;
  guard: SpamGuardController;
}) {
  const t = useT();
  const [text, setText] = useState('');
  const [textChannel, setTextChannel] = useState(state.settings.channels[0]?.key ?? '');
  const disabled = guard.busy || !state.enabled;

  return (
    <section className="space-y-3 rounded-md border border-border/60 p-3">
      <h3 className="text-sm font-semibold text-foreground">{t('spam_manual_text_title')}</h3>
      <p className="text-[0.8125rem] text-muted-foreground">{t('spam_manual_desc')}</p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void guard
            .action('block_text', { text, channel: textChannel })
            .then((ok) => ok && setText(''));
        }}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <label htmlFor="spam-block-text" className="text-[0.8125rem] text-foreground">
            {t('spam_manual_text_label')}
          </label>
          <Input
            id="spam-block-text"
            className="h-9"
            value={text}
            maxLength={100}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <select
          aria-label={t('spam_manual_channel_label')}
          className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          value={textChannel}
          onChange={(e) => setTextChannel(e.target.value)}
        >
          {state.settings.channels.map((channel) => (
            <option key={channel.key} value={channel.key}>
              {channel.name || channel.key.slice(0, 8)}
            </option>
          ))}
        </select>
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={disabled || text.trim().length < 12 || !textChannel}
        >
          {t('spam_manual_block_text')}
        </Button>
      </form>
    </section>
  );
}

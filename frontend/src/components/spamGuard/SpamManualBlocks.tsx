import { useState } from 'react';

import type { SpamGuardController } from '../../hooks/useSpamGuard';
import { useT } from '../../i18n';
import { CONTACT_TYPE_REPEATER } from '../../types';
import type { Contact, SpamGuardState } from '../../types';
import { NodePicker } from '../dashboards/NodePicker';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Select } from '../ui/select';
import { type BlockLasts, BlockLastsSelect, lastsArgs } from './BlockLastsSelect';
import { HopLengthChoice, RepeaterHopPreview } from './RepeaterHopPreview';
import { defaultHopBytes, type HopBytes, hopOf, parseHop } from './repeaterHop';

/** Block a repeater by hand. On the Blocking by source repeater tab. */
export function SpamManualHopBlock({
  state,
  guard,
  contacts,
}: {
  state: SpamGuardState;
  guard: SpamGuardController;
  contacts: Contact[];
}) {
  const t = useT();
  const [hop, setHop] = useState('');
  // Empty: the repeater is blocked on every protected channel.
  const [hopChannel, setHopChannel] = useState('');
  const [lasts, setLasts] = useState<BlockLasts>('default');
  const [listOpen, setListOpen] = useState(false);
  // The repeater chosen from the list; null while the hash is typed by hand.
  const [picked, setPicked] = useState<{ key: string; bytes: HopBytes } | null>(null);
  const disabled = guard.busy || !state.enabled;
  // A channel that is no longer protected cannot scope a block.
  const hopScope = state.settings.channels.some((c) => c.key === hopChannel) ? hopChannel : '';
  const parsed = parseHop(hop);
  const repeaters = listOpen ? contacts.filter((c) => c.type === CONTACT_TYPE_REPEATER) : [];

  const pick = (key: string, bytes: HopBytes) => {
    setPicked({ key, bytes });
    setHop(hopOf(key, bytes));
  };

  return (
    <section className="space-y-3 rounded-md border border-border/60 p-3">
      <h3 className="text-sm font-semibold text-foreground">{t('spam_manual_hop_title')}</h3>
      <p className="text-compact text-muted-foreground">{t('spam_manual_desc')}</p>
      <div className="space-y-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={listOpen}
          onClick={() => setListOpen((open) => !open)}
        >
          {t(listOpen ? 'spam_hop_hide_list' : 'spam_hop_choose_list')}
        </Button>
        {listOpen && (
          <div className="max-w-md">
            <NodePicker
              nodes={repeaters}
              value={picked?.key ?? null}
              onChange={(node) =>
                pick(node.public_key, defaultHopBytes(node.public_key, state.messages))
              }
            />
          </div>
        )}
        {picked && (
          <HopLengthChoice
            publicKey={picked.key}
            contacts={contacts}
            value={picked.bytes}
            onChange={(bytes) => pick(picked.key, bytes)}
          />
        )}
      </div>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!parsed) return;
          void guard
            .action('block_hop', {
              hop: parsed,
              ...(hopScope ? { channel: hopScope } : {}),
              ...lastsArgs(lasts),
            })
            .then((ok) => {
              if (!ok) return;
              setLasts('default');
              setHop('');
              setPicked(null);
            });
        }}
      >
        <div className="space-y-1">
          <label htmlFor="spam-block-hop" className="text-compact text-foreground">
            {t('spam_manual_hop_label')}
          </label>
          <Input
            id="spam-block-hop"
            className="h-9 w-32"
            value={hop}
            placeholder="27"
            maxLength={8}
            onChange={(e) => {
              setHop(e.target.value);
              setPicked(null);
            }}
          />
        </div>
        <Select
          fieldSize="sm"
          aria-label={t('spam_manual_hop_channel_label')}
          title={t('spam_manual_hop_channel_hint')}
          className="w-auto"
          value={hopScope}
          onChange={(e) => setHopChannel(e.target.value)}
        >
          <option value="">{t('spam_manual_all_channels')}</option>
          {state.settings.channels.map((channel) => (
            <option key={channel.key} value={channel.key}>
              {channel.name || channel.key.slice(0, 8)}
            </option>
          ))}
        </Select>
        <BlockLastsSelect value={lasts} onChange={setLasts} />
        <Button type="submit" size="sm" variant="outline" disabled={disabled || !parsed}>
          {t('spam_manual_block_hop')}
        </Button>
      </form>
      {parsed ? (
        <>
          {/* The tab has a Save settings button too, which does not make the block. */}
          <p className="text-compact text-warning">{t('spam_hop_not_made')}</p>
          <RepeaterHopPreview
            hop={parsed}
            channel={hopScope}
            lasts={lasts}
            state={state}
            contacts={contacts}
            picked={picked?.key}
          />
        </>
      ) : (
        hop.trim() !== '' && <p className="text-compact text-warning">{t('spam_hop_invalid')}</p>
      )}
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
  const [lasts, setLasts] = useState<BlockLasts>('default');
  const [textChannel, setTextChannel] = useState(state.settings.channels[0]?.key ?? '');
  const disabled = guard.busy || !state.enabled;

  return (
    <section className="space-y-3 rounded-md border border-border/60 p-3">
      <h3 className="text-sm font-semibold text-foreground">{t('spam_manual_text_title')}</h3>
      <p className="text-compact text-muted-foreground">{t('spam_manual_desc')}</p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void guard
            .action('block_text', { text, channel: textChannel, ...lastsArgs(lasts) })
            .then((ok) => {
              if (!ok) return;
              setText('');
              setLasts('default');
            });
        }}
      >
        <div className="min-w-56 flex-1 space-y-1">
          <label htmlFor="spam-block-text" className="text-compact text-foreground">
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
        <Select
          fieldSize="sm"
          aria-label={t('spam_manual_channel_label')}
          className="w-auto"
          value={textChannel}
          onChange={(e) => setTextChannel(e.target.value)}
        >
          {state.settings.channels.map((channel) => (
            <option key={channel.key} value={channel.key}>
              {channel.name || channel.key.slice(0, 8)}
            </option>
          ))}
        </Select>
        <BlockLastsSelect value={lasts} onChange={setLasts} />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={disabled || text.trim().length < 12 || !textChannel}
        >
          {t('spam_manual_block_text')}
        </Button>
      </form>
      {lasts === 'keep' && (
        <p className="text-compact text-warning">{t('spam_pattern_keep_note')}</p>
      )}
    </section>
  );
}

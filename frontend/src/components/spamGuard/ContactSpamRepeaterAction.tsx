import { useState } from 'react';
import { Ban } from 'lucide-react';

import { useSpamGuard } from '../../hooks/useSpamGuard';
import { useT } from '../../i18n';
import { getPopoutMode, openMainAppAt } from '../../popout/popoutMode';
import type { Contact, SpamGuardState } from '../../types';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Select } from '../ui/select';
import { type BlockLasts, BlockLastsSelect, lastsArgs } from './BlockLastsSelect';
import { HopLengthChoice, RepeaterHopPreview } from './RepeaterHopPreview';
import {
  defaultHopBytes,
  HOP_BYTES,
  type HopBytes,
  hopBlocksFor,
  hopOf,
  repeaterName,
} from './repeaterHop';
import { blockLabel, formatExpiry } from './spamGuardText';

/** An action row like the ones next to it: icon and text, no link underline. */
const ACTION = {
  type: 'button',
  variant: 'link',
  size: 'inline',
  className:
    'justify-start gap-2 text-left text-sm text-foreground hover:text-primary hover:no-underline',
} as const;

/**
 * Block this repeater in Spam Guard, on its contact page. Mount it for a
 * repeater only: it loads the Spam Guard state. `onLeave` closes what covers the
 * page before going to Spam Guard.
 */
export function ContactSpamRepeaterAction({
  contact,
  contacts,
  onLeave,
}: {
  contact: Contact;
  contacts: Contact[];
  onLeave?: () => void;
}) {
  const t = useT();
  const guard = useSpamGuard();
  const { state, loadError } = guard;

  if (!state) {
    return (
      <div className="space-y-1">
        <Button {...ACTION} disabled>
          <Ban className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
          <span>{t('spam_hop_contact_action')}</span>
        </Button>
        {loadError && (
          <p className="text-xs text-destructive">{t('spam_load_failed', { error: loadError })}</p>
        )}
      </div>
    );
  }

  const openPage = () => {
    if (getPopoutMode() !== null) {
      openMainAppAt('#spam-guard');
      return;
    }
    onLeave?.();
    window.location.hash = '#spam-guard';
  };

  return (
    <SpamRepeaterControls
      contact={contact}
      contacts={contacts}
      state={state}
      busy={guard.busy}
      action={guard.action}
      openPage={openPage}
    />
  );
}

function SpamRepeaterControls({
  contact,
  contacts,
  state,
  busy,
  action,
  openPage,
}: {
  contact: Contact;
  contacts: Contact[];
  state: SpamGuardState;
  busy: boolean;
  action: ReturnType<typeof useSpamGuard>['action'];
  openPage: () => void;
}) {
  const t = useT();
  // Null: the dialog is closed.
  const [chosen, setChosen] = useState<HopBytes | null>(null);
  const [channel, setChannel] = useState('');
  const [lasts, setLasts] = useState<BlockLasts>('default');
  const key = contact.public_key;
  const blocks = hopBlocksFor(state.block_list, key);
  const isBlocked = (hop: string) => blocks.some((b) => String(b.value) === hop);
  const free = HOP_BYTES.some((bytes) => !isBlocked(hopOf(key, bytes)));
  const disabled = busy || !state.enabled;
  const now = Date.now() / 1000;
  // A channel that is no longer protected cannot scope a block.
  const scope = state.settings.channels.some((c) => c.key === channel) ? channel : '';
  const hop = chosen === null ? null : hopOf(key, chosen);

  const channelName = (channelKey: string | null) =>
    channelKey
      ? (state.settings.channels.find((c) => c.key === channelKey)?.name ?? channelKey.slice(0, 8))
      : t('spam_manual_all_channels');

  return (
    <div className="space-y-2" data-testid="contact-spam-repeater">
      {blocks.map((block) => (
        <div key={block.key} className="space-y-0.5">
          <Button
            {...ACTION}
            disabled={disabled}
            onClick={() => void action('unblock', { key: block.key })}
          >
            <Ban className="h-6 w-6 shrink-0 text-destructive" aria-hidden="true" />
            <span>{t('spam_hop_contact_remove', { hop: String(block.value) })}</span>
          </Button>
          <p className="pl-8 text-xs text-muted-foreground">
            {blockLabel(block, t)}. {channelName(block.channel)}, {formatExpiry(block, now, t)}.
            {block.observe && ` ${t('spam_hop_observe')}`}
          </p>
        </div>
      ))}

      {(free || !state.enabled) && (
        <Button
          {...ACTION}
          disabled={disabled}
          aria-haspopup="dialog"
          onClick={() => setChosen(defaultHopBytes(key, state.messages, isBlocked))}
        >
          <Ban className="h-6 w-6 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>
            {t(blocks.length > 0 ? 'spam_hop_contact_add_length' : 'spam_hop_contact_action')}
          </span>
        </Button>
      )}

      {!state.enabled && (
        <div className="space-y-1 pl-8">
          <p className="text-xs text-muted-foreground">{t('spam_hop_contact_off')}</p>
          <Button size="sm" variant="outline" onClick={openPage}>
            {t('spam_hop_open_page')}
          </Button>
        </div>
      )}

      {state.enabled && chosen !== null && hop !== null && !isBlocked(hop) && (
        // A dialog: the column the action sits in is too narrow to read this in.
        <Dialog open onOpenChange={(open) => !open && setChosen(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t('spam_hop_contact_action')}</DialogTitle>
              <DialogDescription>{repeaterName(contact)}</DialogDescription>
            </DialogHeader>
            <HopLengthChoice
              publicKey={key}
              contacts={contacts}
              value={chosen}
              onChange={setChosen}
              isBlocked={isBlocked}
            />
            <Select
              fieldSize="sm"
              aria-label={t('spam_manual_hop_channel_label')}
              title={t('spam_manual_hop_channel_hint')}
              className="w-auto justify-self-start"
              value={scope}
              onChange={(e) => setChannel(e.target.value)}
            >
              <option value="">{t('spam_manual_all_channels')}</option>
              {state.settings.channels.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name || c.key.slice(0, 8)}
                </option>
              ))}
            </Select>
            <BlockLastsSelect
              className="w-auto max-w-full justify-self-start"
              value={lasts}
              onChange={setLasts}
            />
            <RepeaterHopPreview
              hop={hop}
              channel={scope}
              lasts={lasts}
              state={state}
              contacts={contacts}
              picked={key}
            />
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setChosen(null)}>
                {t('common_cancel')}
              </Button>
              <Button
                size="sm"
                disabled={disabled}
                onClick={() =>
                  void action('block_hop', {
                    hop,
                    ...(scope ? { channel: scope } : {}),
                    ...lastsArgs(lasts),
                  }).then((ok) => {
                    if (!ok) return;
                    setChosen(null);
                    setLasts('default');
                  })
                }
              >
                {t('spam_hop_confirm', { hop })}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

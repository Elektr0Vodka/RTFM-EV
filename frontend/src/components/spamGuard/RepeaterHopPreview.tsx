import { useId } from 'react';

import { useT } from '../../i18n';
import type { Contact, SpamGuardState } from '../../types';
import {
  HOP_BYTES,
  type HopBytes,
  hopOf,
  repeaterName,
  repeatersWithHop,
  seenThrough,
} from './repeaterHop';
import type { BlockLasts } from './BlockLastsSelect';
import { formatDuration } from './spamGuardText';
import { NO_END_SECONDS } from './spamGuardTunables';

/** A block that also stops known people lasts a week at most, unless kept (`MAX_PEOPLE_BLOCK_SECONDS`). */
const MAX_PEOPLE_BLOCK_SECONDS = 7 * 86400;

/** How many bytes of a picked repeater's key to block, with who shares each. */
export function HopLengthChoice({
  publicKey,
  contacts,
  value,
  onChange,
  isBlocked,
}: {
  publicKey: string;
  contacts: Contact[];
  value: HopBytes;
  onChange: (bytes: HopBytes) => void;
  isBlocked?: (hop: string) => boolean;
}) {
  const t = useT();
  const name = useId();
  const own = publicKey.toLowerCase();
  return (
    <fieldset className="space-y-1">
      <legend className="text-compact text-foreground">{t('spam_hop_length_legend')}</legend>
      {HOP_BYTES.map((bytes) => {
        const hop = hopOf(publicKey, bytes);
        const blocked = isBlocked?.(hop) ?? false;
        const shared = repeatersWithHop(contacts, hop).filter(
          (c) => c.public_key.toLowerCase() !== own
        ).length;
        return (
          <label key={bytes} className="flex flex-wrap items-baseline gap-x-2 text-compact">
            <input
              type="radio"
              name={name}
              checked={value === bytes}
              disabled={blocked}
              onChange={() => onChange(bytes)}
            />
            <span className="font-mono text-foreground">
              {t('spam_hop_length_option', { count: bytes, hop })}
            </span>
            <span className="text-muted-foreground">
              {blocked
                ? t('spam_hop_length_blocked')
                : shared === 0
                  ? t('spam_hop_length_alone')
                  : t('spam_hop_length_shared', { count: shared })}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

/**
 * What a repeater block on `hop` will do, shown before it is confirmed: who else
 * has this hash, what it matches, what it holds back and for how long.
 * `picked` is the repeater the user chose; without it the hash was typed.
 */
export function RepeaterHopPreview({
  hop,
  channel,
  lasts = 'default',
  state,
  contacts,
  picked,
}: {
  hop: string;
  /** Channel key, empty for every channel. */
  channel: string;
  lasts?: BlockLasts;
  state: SpamGuardState;
  contacts: Contact[];
  picked?: string | null;
}) {
  const t = useT();
  const bytes = hop.length / 2;
  const own = picked?.toLowerCase();
  const others = repeatersWithHop(contacts, hop).filter((c) => c.public_key.toLowerCase() !== own);
  const names = others.map(repeaterName).join(', ');
  const mode = state.tunables.hop_match_mode;
  const gated = mode === 'contains_known';
  const channelName = state.settings.channels.find((c) => c.key === channel)?.name;
  const where = channel
    ? t('spam_hop_where_channel', { name: channelName || channel.slice(0, 8) })
    : t(gated ? 'spam_hop_where_protected' : 'spam_hop_where_all');
  const effect = {
    contains_known: 'spam_hop_effect_known',
    contains: 'spam_hop_effect_any',
    starts_at: 'spam_hop_effect_starts',
    exact_paths: 'spam_hop_effect_paths',
  }[mode];
  const ttl = lasts === 'week' ? MAX_PEOPLE_BLOCK_SECONDS : state.tunables.block_ttl_seconds;
  const noEnd = lasts === 'keep' || ttl >= NO_END_SECONDS;
  const seconds = gated ? ttl : Math.min(ttl, MAX_PEOPLE_BLOCK_SECONDS);
  const allowed = state.settings.allow_hops.filter((a) => a.startsWith(hop) || hop.startsWith(a));
  const replaces = state.block_list.some((b) => b.key === `hop:${hop}`);

  return (
    <div
      className="space-y-1 text-compact text-muted-foreground"
      data-testid="repeater-hop-preview"
    >
      <p className="font-medium text-foreground">
        {t('spam_hop_will_block', { count: bytes, hop })}
      </p>
      <p className="wrap-break-word">
        {others.length === 0
          ? t(picked ? 'spam_hop_shares_none' : 'spam_hop_shares_none_typed')
          : t(picked ? 'spam_hop_shares' : 'spam_hop_shares_typed', { names })}
      </p>
      {state.messages.length > 0 && (
        <p>
          {t('spam_hop_seen', {
            seen: seenThrough(state.messages, hop),
            total: state.messages.length,
          })}
        </p>
      )}
      <p>{t('spam_hop_width_only', { count: bytes })}</p>
      <p>{t(effect, { where })}</p>
      <p>
        {t(state.tunables.mark_hop_catches ? 'spam_hop_chat_marked' : 'spam_hop_chat_untouched')}
      </p>
      {noEnd ? (
        <p className="text-warning">
          {t(gated ? 'spam_hop_lasts_keep' : 'spam_hop_lasts_keep_everyone')}
        </p>
      ) : (
        <p>{t('spam_hop_lasts', { time: formatDuration(seconds, t) })}</p>
      )}
      {replaces && <p className="text-warning">{t('spam_hop_already', { hop })}</p>}
      {allowed.length > 0 && (
        <p className="text-warning">{t('spam_hop_unallows', { hops: allowed.join(', ') })}</p>
      )}
      {state.mode !== 'protect' ? (
        <p className="text-warning">{t('spam_hop_monitor')}</p>
      ) : state.paused ? (
        <p className="text-warning">{t('spam_hop_paused')}</p>
      ) : (
        state.backend === 'host' &&
        state.backend_state !== 'armed' && <p className="text-warning">{t('spam_hop_not_armed')}</p>
      )}
    </div>
  );
}

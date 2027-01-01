import type { TFn } from '../../i18n';
import type { SpamActivityEntry, SpamBlock } from '../../types';

/** Blocks with an expiry this far out are "kept until removed" (the backend adds 10 years). */
const PERMANENT_SECONDS = 5 * 365 * 86400;

/** "12 min", "3 h", "2 d": a coarse duration for expiry and age columns. */
export function formatDuration(seconds: number, t: TFn): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 90) return t('spam_duration_seconds', { count: s });
  if (s < 90 * 60) return t('spam_duration_minutes', { count: Math.round(s / 60) });
  if (s < 36 * 3600) return t('spam_duration_hours', { count: Math.round(s / 3600) });
  return t('spam_duration_days', { count: Math.round(s / 86400) });
}

export function formatExpiry(block: SpamBlock, nowSeconds: number, t: TFn): string {
  if (hasNoEnd(block, nowSeconds)) return t('spam_expiry_permanent');
  return t('spam_expiry_in', { time: formatDuration(block.expires - nowSeconds, t) });
}

/** The block stays until the user removes it. */
export function hasNoEnd(block: SpamBlock, nowSeconds: number): boolean {
  return block.expires - nowSeconds > PERMANENT_SECONDS;
}

/** Marks shown for the spaces a text ends in; more than this becomes an ellipsis. */
const MAX_END_MARKS = 12;

/** A text without the spaces and line breaks at its end, and a visible mark for each of those. */
export function splitTextEnd(text: string): { body: string; marks: string; count: number } {
  const body = text.trimEnd();
  const end = [...text.slice(body.length).replace(/\r\n/g, '\n')];
  const marks = end
    .slice(0, MAX_END_MARKS)
    .map((char) =>
      char === '\n' || char === '\r' ? '\u21b5' : char === '\t' ? '\u21e5' : '\u2423'
    )
    .join('');
  return { body, marks: end.length > MAX_END_MARKS ? `${marks}\u2026` : marks, count: end.length };
}

// A repeated or single space (or line break, tab) right before the end of the text.
// `*`, `?` and `{0,}` also match without one, so they are left out.
const ENDS_IN_SPACE =
  /(?:(?:^|[^\\])(?:\\\\)*\\[snrtfv]|\[(?:\\[snrtfv]| )+\]| )(?:(?:\+|\{[1-9]\d*(?:,\d*)?\})[?+]?)?(?:\$|\\Z)(?=$|[|)])/;

/** Whether a pattern looks for spaces or line breaks at the end of a message,
 *  which an OpenHop node cuts off before its rules see the text. */
export function looksForSpaceAtEnd(pattern: string): boolean {
  return ENDS_IN_SPACE.test(pattern);
}

/** What a block holds back, in words. */
export function blockLabel(block: SpamBlock, t: TFn): string {
  switch (block.kind) {
    case 'hop': {
      const hop = String(block.value);
      switch (block.mode) {
        case 'exact_paths':
          return t('spam_block_hop_exact', { hop });
        case 'contains':
          return t('spam_block_hop_any', { hop });
        case 'starts_at':
          return t('spam_block_hop_starts', { hop });
        default:
          return t('spam_block_hop_known', { hop });
      }
    }
    case 'suffix': {
      const route = Array.isArray(block.value) ? block.value.join(' > ') : '';
      return route ? t('spam_block_suffix', { route }) : t('spam_block_suffix_direct');
    }
    case 'links':
      return t('spam_block_links');
    case 'lockdown':
      return t('spam_block_lockdown');
    case 'words':
      return t('spam_block_words', {
        words: Array.isArray(block.value) ? block.value.join(', ') : '',
      });
    case 'pattern': {
      const pattern = String(block.value ?? '');
      // Spaces at the ends count, and would not show without the quotes.
      const shown = pattern === pattern.trim() ? pattern : `"${pattern}"`;
      return t('spam_block_pattern', { pattern: shown });
    }
    default:
      return t('spam_block_text', { text: String(block.value ?? '') });
  }
}

const REASON_KEYS: Record<string, string> = {
  campaign: 'spam_reason_campaign',
  campaign_changed: 'spam_reason_campaign_changed',
  campaign_variant: 'spam_reason_campaign_variant',
  duplicate: 'spam_reason_duplicate',
  repeat: 'spam_reason_repeat',
  resent_changed: 'spam_reason_resent_changed',
  hop_random: 'spam_reason_hop_random',
  hop_new: 'spam_reason_hop_new',
  hop_campaign: 'spam_reason_hop_campaign',
  hop_random_long: 'spam_reason_hop_random_long',
  rotation: 'spam_reason_rotation',
  rotation_linked: 'spam_reason_rotation_linked',
  links_always: 'spam_reason_links_always',
  links_campaign: 'spam_reason_links_campaign',
  lockdown: 'spam_reason_lockdown',
  auto_lockdown: 'spam_reason_auto_lockdown',
  manual: 'spam_reason_manual',
  marked_spam: 'spam_reason_marked_spam',
};

function num(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

/** Why a block exists: the backend sends a code plus numbers, worded here. */
export function reasonLabel(block: SpamBlock, t: TFn): string {
  // A duplicate block says whose repeats it holds back (the "Block repeats from" setting).
  const key =
    block.reason === 'duplicate' && block.sender_only
      ? 'spam_reason_duplicate_same'
      : block.reason === 'duplicate' && !block.sender
        ? 'spam_reason_duplicate_everyone'
        : REASON_KEYS[block.reason];
  if (!key) return block.reason;
  const detail = block.detail ?? {};
  if (block.reason === 'lockdown' && detail.minutes === undefined) {
    return t('spam_reason_lockdown_no_end');
  }
  return t(key, {
    count: num(detail.count),
    senders: num(detail.senders),
    origins: num(detail.origins),
    minutes: num(detail.minutes),
  });
}

const ACTIVITY_KEYS: Record<string, string> = {
  block_started: 'spam_activity_block_started',
  block_expired: 'spam_activity_block_expired',
  block_removed: 'spam_activity_block_removed',
  path_learnt: 'spam_activity_path_learnt',
  origin_allowed: 'spam_activity_origin_allowed',
  trusted_new_place: 'spam_activity_trusted_new_place',
  not_spam: 'spam_activity_not_spam',
  lockdown_ended: 'spam_activity_lockdown_ended',
  lockdown_limit: 'spam_activity_lockdown_limit',
  contact_trust_changed: 'spam_activity_contact_trust_changed',
  cleared_auto: 'spam_activity_cleared_auto',
  reset_learned: 'spam_activity_reset_learned',
  known_seeded: 'spam_activity_known_seeded',
  campaign_corrected: 'spam_activity_campaign_corrected',
  known_forgotten: 'spam_activity_known_forgotten',
  known_added: 'spam_activity_known_added',
  sender_denied: 'spam_activity_sender_denied',
  auto_protect: 'spam_activity_auto_protect',
  watch_again: 'spam_activity_watch_again',
};

function str(value: unknown): string {
  if (Array.isArray(value)) return value.join(' > ');
  return value == null ? '' : String(value);
}

export function activityLabel(entry: SpamActivityEntry, t: TFn): string {
  const key = ACTIVITY_KEYS[entry.event];
  if (!key) return entry.event;
  return t(key, {
    key: str(entry.key),
    kind: str(entry.kind),
    value: str(entry.value),
    path: str(entry.path),
    hop: str(entry.hop),
    sender: str(entry.sender),
    hits: num(entry.hits),
    count: num(entry.count),
    hours: num(entry.hours),
  });
}

/** Seconds of airtime as "1.2 s" / "3 min". */
export function formatAirtime(ms: number, t: TFn): string {
  if (ms < 60_000) return t('spam_airtime_seconds', { value: (ms / 1000).toFixed(1) });
  return t('spam_duration_minutes', { count: Math.round(ms / 60_000) });
}

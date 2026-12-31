import type { SpamGuardTunables } from '../../types';

export type TunableKey = keyof SpamGuardTunables;

export type TunableSpec =
  | { key: TunableKey; type: 'bool' }
  | {
      key: TunableKey;
      type: 'int';
      min: number;
      max: number;
      unit?: 'seconds' | 'hours' | 'days' | 'percent';
      /** The highest value means "until I remove them" and gets its own tick box. */
      endless?: true;
    }
  | { key: TunableKey; type: 'choice'; choices: string[] }
  | { key: TunableKey; type: 'patterns' };

/** The Spam Guard tabs that hold settings from the shared form. */
export type SettingsTabName =
  'overview' | 'blocks' | 'exceptions' | 'repeater' | 'text' | 'duplicates' | 'names' | 'settings';

const int = (
  key: TunableKey,
  min: number,
  max: number,
  unit?: 'seconds' | 'hours' | 'days' | 'percent'
): TunableSpec => ({ key, type: 'int', min, max, unit });

/** A duration this long has no end (`PERMANENT_SECONDS` in `app/spam/settings.py`). */
export const NO_END_SECONDS = 315360000;

const duration = (key: TunableKey, min: number): TunableSpec => ({
  key,
  type: 'int',
  min,
  max: NO_END_SECONDS,
  unit: 'seconds',
  endless: true,
});

/**
 * Every tunable, by the tab that shows it. The bounds repeat the backend's
 * (`app/spam/settings.py`), which validates again. Labels live in the locale
 * files as `spam_set_<key>_label`, `_help` and `_risk` (the "watch out" note
 * on a setting's side effects).
 *
 * A setting that several functions read (see SHARED_TUNABLES) is listed in
 * each of their tabs; it stays one value, so changing it in one tab changes
 * it in the others.
 */
export const TAB_TUNABLES: Record<SettingsTabName, TunableSpec[]> = {
  overview: [{ key: 'auto_protect', type: 'bool' }],
  blocks: [int('max_total_rules', 20, 500)],
  exceptions: [
    { key: 'learn_known', type: 'bool' },
    int('known_min_msgs', 1, 20),
    int('known_days', 1, 365, 'days'),
    { key: 'hold_links', type: 'choice', choices: ['campaign', 'always', 'off'] },
  ],
  repeater: [
    { key: 'enable_hop_rules', type: 'bool' },
    {
      key: 'hop_match_mode',
      type: 'choice',
      choices: ['contains_known', 'exact_paths', 'contains', 'starts_at'],
    },
    { key: 'mark_hop_catches', type: 'bool' },
    int('hop_random_senders', 1, 100),
    int('hop_new_senders', 2, 200),
    int('hop_campaign_senders', 2, 100),
    int('hop_random_senders_long', 2, 500),
    { key: 'enable_rotation_guard', type: 'bool' },
    { key: 'auto_lockdown', type: 'bool' },
    int('rotate_first_hops', 2, 50),
    int('route_memory_days', 1, 60, 'days'),
    int('max_paths_per_hop', 1, 500),
    int('max_origins_per_route', 1, 500),
    int('window_seconds', 60, 86400, 'seconds'),
    int('long_window_seconds', 600, 86400, 'seconds'),
    duration('hop_block_ttl_seconds', 600),
    duration('block_ttl_seconds', 300),
  ],
  text: [
    { key: 'enable_text_rules', type: 'bool' },
    int('text_distinct_senders', 2, 50),
    int('similarity', 30, 100, 'percent'),
    int('min_rule_chars', 8, 80),
    int('long_window_seconds', 600, 86400, 'seconds'),
    int('spam_text_hours', 0, 168, 'hours'),
    duration('block_ttl_seconds', 300),
  ],
  duplicates: [
    { key: 'dedupe_enabled', type: 'bool' },
    {
      key: 'dedupe_scope',
      type: 'choice',
      choices: ['others', 'same', 'everyone', 'except_known'],
    },
    int('dedupe_seconds', 30, 86400, 'seconds'),
    int('dedupe_min_chars', 5, 150),
    int('text_rule_chars', 5, 150),
    { key: 'repeat_guard', type: 'bool' },
    int('repeat_max', 2, 20),
    int('repeat_window_seconds', 60, 7200, 'seconds'),
    int('repeat_block_seconds', 300, 86400, 'seconds'),
    int('long_window_seconds', 600, 86400, 'seconds'),
  ],
  names: [
    int('name_score_threshold', 1, 6),
    { key: 'random_name_patterns', type: 'patterns' },
    { key: 'malformed_signal', type: 'bool' },
    { key: 'detect_unreadable', type: 'bool' },
  ],
  settings: [{ key: 'evidence_log', type: 'bool' }, int('evidence_days', 1, 30, 'days')],
};

/**
 * Settings that more than one function reads, and the tabs that show them.
 * `long_window_seconds` is the look-back for text campaigns, the slow
 * repeater count and the events duplicate suppression and the repeat guard
 * look at; `block_ttl_seconds` is how long text campaign, route and hand-made
 * blocks last (`app/spam/detector.py`).
 */
export const SHARED_TUNABLES: Partial<Record<TunableKey, SettingsTabName[]>> = {
  long_window_seconds: ['repeater', 'text', 'duplicates'],
  block_ttl_seconds: ['repeater', 'text'],
};

export const UNIT_KEYS: Record<'seconds' | 'hours' | 'days' | 'percent', string> = {
  seconds: 'spam_unit_seconds',
  hours: 'spam_unit_hours',
  days: 'spam_unit_days',
  percent: 'spam_unit_percent',
};

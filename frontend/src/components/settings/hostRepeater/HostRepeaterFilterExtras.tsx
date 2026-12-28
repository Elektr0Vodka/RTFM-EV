import { useState } from 'react';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Select } from '../../ui/select';
import { useT } from '../../../i18n';
import { HostRepeaterFilterMore } from './HostRepeaterFilterMore';
import type {
  Contact,
  HostRepeaterFilterAllow,
  HostRepeaterFilterRule,
  HostRepeaterFilterStats,
  HostRepeaterSettings as Settings,
} from '../../../types';

/** Firmware limits (Filter.h, PathBlock.h, SenderRules.h, MessageAge.h, AdvertLimiter.h,
 * ChannelKey.h). */
const MAX_PATHS = 16;
const PATH_FIRST = [0, 1, 2, 3];
const MAX_RULES = 8;
const MAX_WATCH = 4;
const MAX_ALLOW = 8;
const SENDER_MAX = 15;
const TEXT_MAX = 23;

const PATH_RE = /^(?:[0-9a-fA-F]{2}){1,4}$/;
const WATCH_RE = /^#\S+$/;
const KEY_RE = /^(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{64})$/;
const PATTERN_HINT_ID = 'hr-filter-pattern-hint';

interface Props {
  draft: Settings;
  set: (patch: Partial<Settings>) => void;
  repeaters: Contact[];
  contacts: Contact[];
  stats?: HostRepeaterFilterStats;
}

function numOrNaN(value: string): number {
  return value === '' ? NaN : Number(value);
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * The second half of the DMC filter: dry-run, per-origin advert window, message age
 * limit, minimum SNR, blocked path prefixes, sender / text rules, the watch list the
 * rules may read, the senders they let through, and the group of less common checks.
 */
export function HostRepeaterFilterExtras({ draft, set, repeaters, contacts, stats }: Props) {
  const t = useT();
  const [newPath, setNewPath] = useState('');
  const [newWatch, setNewWatch] = useState('');
  const [newKey, setNewKey] = useState('');

  const pathDrops = new Map(stats?.paths.map((p) => [p.prefix, p.drops]) ?? []);
  const canAddPath =
    PATH_RE.test(newPath.trim()) &&
    draft.filter_paths.length < MAX_PATHS &&
    !draft.filter_paths.includes(newPath.trim().toUpperCase());
  const watchName = newWatch.trim();
  const watchKey = newKey.trim();
  // Without a key only a #name has one (derived); with a key the name is just a label.
  const canAddWatch =
    (watchKey === ''
      ? WATCH_RE.test(watchName)
      : KEY_RE.test(watchKey) && /^\S+$/.test(watchName) && watchName !== 'Public') &&
    byteLength(watchName) <= 31 &&
    draft.filter_watch.length < MAX_WATCH &&
    !draft.filter_watch.includes(watchName);
  const removeWatch = (name: string) => {
    const { [name]: _removed, ...keys } = draft.filter_watch_keys;
    set({ filter_watch: draft.filter_watch.filter((w) => w !== name), filter_watch_keys: keys });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2">
        <Checkbox
          id="hr-filter-dryrun"
          className="mt-0.5"
          checked={draft.filter_dryrun}
          onCheckedChange={(c) => set({ filter_dryrun: c === true })}
        />
        <div className="flex-1">
          <Label htmlFor="hr-filter-dryrun">{t('settings_host_repeater_filter_dryrun')}</Label>
          <p className="text-xs text-muted-foreground">
            {t('settings_host_repeater_filter_dryrun_desc')}
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="hr-filter-advert-hours">
            {t('settings_host_repeater_filter_advert_hours')}
          </Label>
          <Input
            id="hr-filter-advert-hours"
            type="number"
            min={0}
            max={720}
            className="w-32"
            value={Number.isFinite(draft.filter_advert_hours) ? draft.filter_advert_hours : ''}
            onChange={(e) => set({ filter_advert_hours: numOrNaN(e.target.value) })}
          />
          <p className="text-xs text-muted-foreground">
            {t('settings_host_repeater_filter_advert_hours_desc')}
          </p>
        </div>
        <div className="space-y-1">
          <Label htmlFor="hr-filter-age">{t('settings_host_repeater_filter_age')}</Label>
          <Input
            id="hr-filter-age"
            type="number"
            min={0}
            max={10080}
            className="w-32"
            value={Number.isFinite(draft.filter_age_minutes) ? draft.filter_age_minutes : ''}
            onChange={(e) => set({ filter_age_minutes: numOrNaN(e.target.value) })}
          />
          <p className="text-xs text-muted-foreground">
            {t('settings_host_repeater_filter_age_desc')}
          </p>
        </div>
        <div className="space-y-1">
          <Label htmlFor="hr-filter-snr">{t('settings_host_repeater_filter_snr')}</Label>
          <Input
            id="hr-filter-snr"
            type="number"
            min={-30}
            max={20}
            step={0.25}
            className="w-32"
            value={draft.filter_snr_min ?? ''}
            onChange={(e) =>
              set({ filter_snr_min: e.target.value === '' ? null : Number(e.target.value) })
            }
          />
          <p className="text-xs text-muted-foreground">
            {t('settings_host_repeater_filter_snr_desc')}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">{t('settings_host_repeater_filter_paths_heading')}</p>
        <p className="text-xs text-muted-foreground">
          {t('settings_host_repeater_filter_paths_desc')}
        </p>
        <ul className="space-y-1">
          {draft.filter_paths.map((prefix) => (
            <li key={prefix} className="flex items-center gap-2 text-sm">
              <span className="font-mono">{prefix}</span>
              {pathDrops.has(prefix) && (
                <span className="text-xs text-muted-foreground">
                  {t('settings_host_repeater_filter_drops', { count: pathDrops.get(prefix) ?? 0 })}
                </span>
              )}
              <Button
                variant="link"
                size="inline"
                type="button"
                className="text-xs text-destructive underline"
                onClick={() =>
                  set({ filter_paths: draft.filter_paths.filter((p) => p !== prefix) })
                }
              >
                {t('settings_host_repeater_channel_remove')}
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label={t('settings_host_repeater_filter_path_placeholder')}
            placeholder={t('settings_host_repeater_filter_path_placeholder')}
            value={newPath}
            onChange={(e) => setNewPath(e.target.value)}
            className="w-32 font-mono"
          />
          <Button
            type="button"
            variant="outline"
            disabled={!canAddPath}
            onClick={() => {
              set({ filter_paths: [...draft.filter_paths, newPath.trim().toUpperCase()] });
              setNewPath('');
            }}
          >
            {t('settings_host_repeater_channel_add')}
          </Button>
        </div>
      </div>

      {(draft.filter_paths.length > 0 || draft.filter_path_first > 0) && (
        <div className="space-y-1">
          <Label htmlFor="hr-filter-path-first">
            {t('settings_host_repeater_filter_path_first')}
          </Label>
          <Select
            id="hr-filter-path-first"
            className="w-auto"
            value={draft.filter_path_first}
            onChange={(e) => set({ filter_path_first: Number(e.target.value) })}
          >
            {PATH_FIRST.map((n) => (
              <option key={n} value={n}>
                {t(`settings_host_repeater_filter_path_first_${n}`)}
              </option>
            ))}
          </Select>
          <p className="text-xs text-muted-foreground">
            {t('settings_host_repeater_filter_path_first_desc')}
          </p>
        </div>
      )}

      <p id={PATTERN_HINT_ID} className="text-xs text-muted-foreground">
        {t('settings_host_repeater_filter_pattern_hint')}
      </p>
      <RuleList
        kind="sender"
        rules={draft.filter_sender_rules}
        maxLen={SENDER_MAX}
        stats={stats?.senders}
        onChange={(rules) => set({ filter_sender_rules: rules })}
      />
      <RuleList
        kind="text"
        rules={draft.filter_text_rules}
        maxLen={TEXT_MAX}
        stats={stats?.texts}
        onChange={(rules) => set({ filter_text_rules: rules })}
      />

      <div className="space-y-2">
        <p className="text-sm font-medium">{t('settings_host_repeater_filter_watch_heading')}</p>
        <p className="text-xs text-muted-foreground">
          {t('settings_host_repeater_filter_watch_desc')}
        </p>
        <ul className="space-y-1">
          {draft.filter_watch.map((name) => (
            <li key={name} className="flex items-center gap-2 text-sm">
              <span className="font-mono">{name}</span>
              {name in draft.filter_watch_keys && (
                <span className="text-xs text-muted-foreground">
                  {t('settings_host_repeater_filter_watch_key_set')}
                </span>
              )}
              <Button
                variant="link"
                size="inline"
                type="button"
                className="text-xs text-destructive underline"
                onClick={() => removeWatch(name)}
              >
                {t('settings_host_repeater_channel_remove')}
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label={t('settings_host_repeater_filter_watch_placeholder')}
            placeholder={t('settings_host_repeater_filter_watch_placeholder')}
            value={newWatch}
            onChange={(e) => setNewWatch(e.target.value)}
            className="w-40"
          />
          <Input
            type="password"
            autoComplete="new-password"
            aria-label={t('settings_host_repeater_filter_watch_key_placeholder')}
            placeholder={t('settings_host_repeater_filter_watch_key_placeholder')}
            value={newKey}
            onChange={(e) => setNewKey(e.target.value)}
            className="w-56 font-mono"
          />
          <Button
            type="button"
            variant="outline"
            disabled={!canAddWatch}
            onClick={() => {
              set({
                filter_watch: [...draft.filter_watch, watchName],
                ...(watchKey && {
                  filter_watch_keys: { ...draft.filter_watch_keys, [watchName]: watchKey },
                }),
              });
              setNewWatch('');
              setNewKey('');
            }}
          >
            {t('settings_host_repeater_filter_add')}
          </Button>
        </div>
      </div>

      <AllowList
        rules={draft.filter_allow}
        channels={['Public', ...draft.filter_watch]}
        stats={stats?.allow}
        onChange={(rules) => set({ filter_allow: rules })}
      />

      <HostRepeaterFilterMore draft={draft} set={set} repeaters={repeaters} contacts={contacts} />
    </div>
  );
}

interface AllowListProps {
  rules: HostRepeaterFilterAllow[];
  /** Channels the rules read: an exception on any other one would never apply. */
  channels: string[];
  stats?: HostRepeaterFilterStats['allow'];
  onChange: (rules: HostRepeaterFilterAllow[]) => void;
}

function AllowList({ rules, channels, stats, onChange }: AllowListProps) {
  const t = useT();
  const [pattern, setPattern] = useState('');
  const [channel, setChannel] = useState('');
  // The server names the "every channel" scope 'any' in the statistics.
  const hits = new Map(stats?.map((s) => [`${s.pattern} ${s.channel}`, s.hits]) ?? []);

  const p = pattern.trim();
  // The chosen channel may have left the watch list since.
  const scope = channels.includes(channel) ? channel : '';
  const valid =
    /^\S+$/.test(p) &&
    byteLength(p) <= SENDER_MAX &&
    rules.length < MAX_ALLOW &&
    !rules.some((r) => r.pattern === p && r.channel === scope);

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{t('settings_host_repeater_filter_allow_heading')}</p>
      <p className="text-xs text-muted-foreground">
        {t('settings_host_repeater_filter_allow_desc')}
      </p>
      <ul className="space-y-1">
        {rules.map((rule, i) => {
          const count = hits.get(`${rule.pattern} ${rule.channel || 'any'}`);
          return (
            <li
              key={`${rule.pattern} ${rule.channel}`}
              className="flex flex-wrap items-center gap-2 text-sm"
            >
              <span className="font-mono">{rule.pattern}</span>
              <span className="text-xs">
                {rule.channel || t('settings_host_repeater_filter_allow_any')}
              </span>
              {count !== undefined && (
                <span className="text-xs text-muted-foreground">
                  {t('settings_host_repeater_filter_allow_hits', { count })}
                </span>
              )}
              <Button
                variant="link"
                size="inline"
                type="button"
                className="text-xs text-destructive underline"
                onClick={() => onChange(rules.filter((_, k) => k !== i))}
              >
                {t('settings_host_repeater_channel_remove')}
              </Button>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={t('settings_host_repeater_filter_allow_placeholder')}
          aria-describedby={PATTERN_HINT_ID}
          placeholder={t('settings_host_repeater_filter_allow_placeholder')}
          value={pattern}
          onChange={(e) => setPattern(e.target.value)}
          className="w-40 font-mono"
        />
        <Select
          className="w-auto"
          aria-label={t('settings_host_repeater_filter_allow_channel')}
          value={scope}
          onChange={(e) => setChannel(e.target.value)}
        >
          <option value="">{t('settings_host_repeater_filter_allow_any')}</option>
          {channels.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
        <Button
          type="button"
          variant="outline"
          disabled={!valid}
          onClick={() => {
            onChange([...rules, { pattern: p, channel: scope }]);
            setPattern('');
          }}
        >
          {t('settings_host_repeater_filter_add')}
        </Button>
      </div>
    </div>
  );
}

interface RuleListProps {
  kind: 'sender' | 'text';
  rules: HostRepeaterFilterRule[];
  maxLen: number;
  stats?: { pattern: string; drops: number; pass: number }[];
  onChange: (rules: HostRepeaterFilterRule[]) => void;
}

function RuleList({ kind, rules, maxLen, stats, onChange }: RuleListProps) {
  const t = useT();
  const [pattern, setPattern] = useState('');
  const [secs, setSecs] = useState('0');
  const [prob, setProb] = useState('100');
  const byPattern = new Map(stats?.map((s) => [s.pattern, s]) ?? []);

  const p = pattern.trim();
  const s = Number(secs);
  const pr = Number(prob);
  const valid =
    p.length > 0 &&
    !/\s/.test(p) &&
    byteLength(p) <= maxLen &&
    !(kind === 'text' && p === '^') &&
    rules.length < MAX_RULES &&
    !rules.some((r) => r.pattern === p) &&
    Number.isInteger(s) &&
    s >= 0 &&
    s <= 65535 &&
    Number.isInteger(pr) &&
    pr >= 1 &&
    pr <= 100;

  const mode = (rule: HostRepeaterFilterRule) => {
    const base =
      rule.secs > 0
        ? t('settings_host_repeater_filter_rule_throttle', { secs: rule.secs })
        : t('settings_host_repeater_filter_rule_block');
    return rule.prob < 100 ? `${base} ${rule.prob}%` : base;
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{t(`settings_host_repeater_filter_${kind}_heading`)}</p>
      <p className="text-xs text-muted-foreground">
        {t(`settings_host_repeater_filter_${kind}_desc`)}
      </p>
      <ol className="space-y-1">
        {rules.map((rule, i) => {
          const st = byPattern.get(rule.pattern);
          return (
            <li key={rule.pattern} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-xs text-muted-foreground">{i + 1}.</span>
              <span className="font-mono">{rule.pattern}</span>
              <span className="text-xs">{mode(rule)}</span>
              {st && (
                <span className="text-xs text-muted-foreground">
                  {t('settings_host_repeater_filter_rule_stats', {
                    drops: st.drops,
                    passes: st.pass,
                  })}
                </span>
              )}
              <Button
                variant="link"
                size="inline"
                type="button"
                className="text-xs text-destructive underline"
                onClick={() => onChange(rules.filter((_, k) => k !== i))}
              >
                {t('settings_host_repeater_channel_remove')}
              </Button>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-end gap-2">
        <Input
          aria-label={t(`settings_host_repeater_filter_${kind}_placeholder`)}
          aria-describedby={PATTERN_HINT_ID}
          placeholder={t(`settings_host_repeater_filter_${kind}_placeholder`)}
          value={pattern}
          onChange={(e) => setPattern(e.target.value)}
          className="w-40 font-mono"
        />
        <Input
          aria-label={`${t(`settings_host_repeater_filter_${kind}_heading`)} ${t('settings_host_repeater_filter_rule_secs')}`}
          title={t('settings_host_repeater_filter_rule_secs')}
          type="number"
          min={0}
          max={65535}
          value={secs}
          onChange={(e) => setSecs(e.target.value)}
          className="w-24"
        />
        <Input
          aria-label={`${t(`settings_host_repeater_filter_${kind}_heading`)} ${t('settings_host_repeater_filter_rule_prob')}`}
          title={t('settings_host_repeater_filter_rule_prob')}
          type="number"
          min={1}
          max={100}
          value={prob}
          onChange={(e) => setProb(e.target.value)}
          className="w-20"
        />
        <Button
          type="button"
          variant="outline"
          disabled={!valid}
          onClick={() => {
            onChange([...rules, { pattern: p, secs: s, prob: pr }]);
            setPattern('');
            setSecs('0');
            setProb('100');
          }}
        >
          {t('settings_host_repeater_filter_add')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t('settings_host_repeater_filter_rule_args_hint')}
      </p>
    </div>
  );
}

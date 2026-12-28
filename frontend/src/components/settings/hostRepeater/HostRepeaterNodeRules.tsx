import { useState } from 'react';
import { FLOW_DEFAULTS } from '../../../filterTemplates/filterTemplates';
import { useT } from '../../../i18n';
import type {
  Contact,
  HostRepeaterFlowClass,
  HostRepeaterSettings as Settings,
} from '../../../types';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { KeyName } from './HopNames';

/** FILTER_KEY_COUNT, and the longest prefix a rule holds (FILTER_KEY_MAX_LEN) in digits. */
const MAX_RULES = 16;
const PREFIX_DIGITS = 16;
const PREFIX_RE = /^(?:[0-9A-F]{2}){4,8}$/;
const FULL_KEY_RE = /^[0-9A-F]{64}$/;
const FLOW_CLASSES = Object.keys(FLOW_DEFAULTS) as HostRepeaterFlowClass[];

interface Props {
  draft: Settings;
  set: (patch: Partial<Settings>) => void;
}

const shown = (value: number) => (Number.isFinite(value) ? value : '');
const typed = (value: string) => (value === '' ? NaN : Number(value));

const filled = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback);

/** Save refuses an empty number, so one that is hidden with its check gets its default back. */
function fillHidden(s: Settings): Partial<Settings> {
  const patch: Partial<Settings> = {};
  if (!s.filter_flow) {
    patch.filter_flow_acl = filled(s.filter_flow_acl, 4);
    patch.filter_flow_classes = { ...s.filter_flow_classes };
    for (const name of FLOW_CLASSES) {
      const { burst, secs } = s.filter_flow_classes[name];
      const usual = FLOW_DEFAULTS[name];
      patch.filter_flow_classes[name] = {
        burst: filled(burst, usual.burst),
        secs: filled(secs, usual.secs),
      };
    }
  }
  if (s.filter_sweep_targets === 0) {
    patch.filter_sweep_minutes = filled(s.filter_sweep_minutes, 60);
  }
  if (s.filter_dead_requests === 0) patch.filter_dead_minutes = filled(s.filter_dead_minutes, 10);
  return patch;
}

/** Block or slow down one node by its public key (`filter key`). */
export function HostRepeaterKeyRules({ draft, set, contacts }: Props & { contacts: Contact[] }) {
  const t = useT();
  const [text, setText] = useState('');
  const [secs, setSecs] = useState('0');
  const rules = draft.filter_keys;

  const key = text.trim().toUpperCase();
  const prefix = FULL_KEY_RE.test(key) ? key.slice(0, PREFIX_DIGITS) : key;
  const every = typed(secs);
  const listed = rules.some((r) => r.prefix === prefix);
  const validSecs = Number.isInteger(every) && every >= 0 && every <= 65535;
  const valid = PREFIX_RE.test(prefix) && !listed && rules.length < MAX_RULES && validSecs;

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{t('settings_host_repeater_filter_key_heading')}</p>
      <p className="text-xs text-muted-foreground">{t('settings_host_repeater_filter_key_desc')}</p>
      <p className="text-xs text-muted-foreground">
        {t('settings_host_repeater_filter_key_limits')}
      </p>
      {rules.length > 0 && (
        <ul className="space-y-1" aria-label={t('settings_host_repeater_filter_key_heading')}>
          {rules.map((rule) => (
            <li key={rule.prefix} className="flex flex-wrap items-center gap-x-2 text-sm">
              <KeyName prefix={rule.prefix} contacts={contacts} />
              <span className="text-xs text-muted-foreground">
                {rule.secs > 0
                  ? t('settings_host_repeater_filter_key_every', { secs: rule.secs })
                  : t('settings_host_repeater_filter_rule_block')}
              </span>
              <Button
                type="button"
                variant="link"
                size="inline"
                className="text-xs text-destructive underline"
                aria-label={t('settings_host_repeater_filter_key_remove', { key: rule.prefix })}
                onClick={() => set({ filter_keys: rules.filter((r) => r !== rule) })}
              >
                {t('settings_host_repeater_channel_remove')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={t('settings_host_repeater_filter_key_placeholder')}
          placeholder={t('settings_host_repeater_filter_key_placeholder')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="w-full font-mono placeholder:font-sans sm:w-80"
        />
        <Input
          type="number"
          min={0}
          max={65535}
          aria-label={t('settings_host_repeater_filter_rule_secs')}
          title={t('settings_host_repeater_filter_rule_secs')}
          value={secs}
          onChange={(e) => setSecs(e.target.value)}
          className="w-28"
        />
        <Button
          type="button"
          variant="outline"
          disabled={!valid}
          onClick={() => {
            set({ filter_keys: [...rules, { prefix, secs: every }] });
            setText('');
            setSecs('0');
          }}
        >
          {t('settings_host_repeater_filter_add')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t('settings_host_repeater_filter_key_hint', { max: MAX_RULES })}
      </p>
    </div>
  );
}

/**
 * The checks per conversation (`filter flow`): a packet budget each, logins to many nodes
 * with one key, and requests that never get an answer.
 */
export function HostRepeaterFlowRules({ draft, set: update }: Props) {
  const t = useT();
  const set = (patch: Partial<Settings>) =>
    update({ ...patch, ...fillHidden({ ...draft, ...patch }) });

  const toggle = (key: 'filter_flow' | 'filter_flow_direct', id: string) => (
    <div className="flex items-start gap-2">
      <Checkbox
        id={id}
        className="mt-0.5"
        checked={draft[key]}
        onCheckedChange={(c) => set({ [key]: c === true })}
      />
      <div className="flex-1">
        <Label htmlFor={id}>{t(`settings_host_repeater_${key}`)}</Label>
        <p className="text-xs text-muted-foreground">{t(`settings_host_repeater_${key}_desc`)}</p>
      </div>
    </div>
  );

  const number = (
    key:
      | 'filter_flow_acl'
      | 'filter_sweep_targets'
      | 'filter_sweep_minutes'
      | 'filter_dead_requests'
      | 'filter_dead_minutes',
    min: number,
    max: number
  ) => {
    const id = `hr-${key.replace(/_/g, '-')}`;
    return (
      <div className="space-y-1">
        <Label htmlFor={id}>{t(`settings_host_repeater_${key}`)}</Label>
        <Input
          id={id}
          type="number"
          min={min}
          max={max}
          className="w-32"
          value={shown(draft[key])}
          onChange={(e) => set({ [key]: typed(e.target.value) })}
        />
      </div>
    );
  };

  const budget = (name: HostRepeaterFlowClass, key: 'burst' | 'secs', min: number, max: number) => (
    <Input
      type="number"
      min={min}
      max={max}
      aria-label={`${t(`settings_host_repeater_filter_flow_${name}`)}: ${t(`settings_host_repeater_filter_flow_${key}`)}`}
      className="w-20 sm:w-24"
      value={shown(draft.filter_flow_classes[name][key])}
      onChange={(e) =>
        set({
          filter_flow_classes: {
            ...draft.filter_flow_classes,
            [name]: { ...draft.filter_flow_classes[name], [key]: typed(e.target.value) },
          },
        })
      }
    />
  );

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">{t('settings_host_repeater_filter_flow_heading')}</p>
      <p className="text-xs text-muted-foreground">{t('settings_host_repeater_filter_flow_try')}</p>
      {toggle('filter_flow', 'hr-filter-flow')}
      {draft.filter_flow && (
        <div className="space-y-2">
          <div className="grid max-w-md grid-cols-[1fr_auto_auto] items-center gap-2 text-sm">
            <span />
            <span className="w-20 text-xs text-muted-foreground sm:w-24">
              {t('settings_host_repeater_filter_flow_burst')}
            </span>
            <span className="w-20 text-xs text-muted-foreground sm:w-24">
              {t('settings_host_repeater_filter_flow_secs')}
            </span>
            {FLOW_CLASSES.map((name) => (
              <div key={name} className="contents">
                <span>{t(`settings_host_repeater_filter_flow_${name}`)}</span>
                {budget(name, 'burst', 0, 255)}
                {budget(name, 'secs', 1, 3600)}
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {t('settings_host_repeater_filter_flow_classes_desc')}
          </p>
          {number('filter_flow_acl', 1, 16)}
          <p className="text-xs text-muted-foreground">
            {t('settings_host_repeater_filter_flow_acl_desc')}
          </p>
        </div>
      )}

      <div className="space-y-2">
        <p className="text-sm font-medium">{t('settings_host_repeater_filter_sweep_heading')}</p>
        <p className="text-xs text-muted-foreground">
          {t('settings_host_repeater_filter_sweep_desc')}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {number('filter_sweep_targets', 0, 8)}
          {draft.filter_sweep_targets !== 0 && number('filter_sweep_minutes', 1, 1440)}
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">{t('settings_host_repeater_filter_dead_heading')}</p>
        <p className="text-xs text-muted-foreground">
          {t('settings_host_repeater_filter_dead_desc')}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {number('filter_dead_requests', 0, 50)}
          {draft.filter_dead_requests !== 0 && number('filter_dead_minutes', 1, 1440)}
        </div>
      </div>

      {(draft.filter_flow || draft.filter_sweep_targets !== 0) &&
        toggle('filter_flow_direct', 'hr-filter-flow-direct')}
      <p className="text-xs text-muted-foreground">
        {t('settings_host_repeater_filter_flow_contacts')}
      </p>
    </div>
  );
}

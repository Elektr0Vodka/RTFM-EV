import { useState } from 'react';
import { useT } from '../../../i18n';
import type { Contact, HostRepeaterSettings as Settings } from '../../../types';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Select } from '../../ui/select';
import { HostRepeaterChannelList } from './HostRepeaterChannelList';
import { HostRepeaterFlowRules, HostRepeaterKeyRules } from './HostRepeaterNodeRules';
import { HostRepeaterMadeUpHops } from './HostRepeaterMadeUpHops';
import { fillHidden } from './hiddenNumbers';

/** FILTER_HOPS_MAX. */
const MAX_HOPS = 64;

interface Props {
  draft: Settings;
  set: (patch: Partial<Settings>) => void;
  repeaters: Contact[];
  contacts: Contact[];
}

/** How many of the checks in this group are on, shown while it is closed. */
function checksOn(s: Settings): number {
  return [
    s.filter_forged_hops.length > 0,
    s.filter_air_gate,
    s.filter_keys.length > 0,
    s.filter_flow,
    s.filter_sweep_targets > 0,
    s.filter_dead_requests > 0,
    s.filter_loop_check,
    s.filter_advert_time,
    Object.keys(s.filter_unscoped_hops).length > 0,
    s.filter_whitelist_enabled,
  ].filter(Boolean).length;
}

/**
 * The filter checks few operators need, closed by default: made-up hops, the airtime
 * gate, rules by public key, the checks per conversation, loop check, advert time, the
 * hop limit for floods without a region, and the channel whitelist with its daily limit.
 */
export function HostRepeaterFilterMore({ draft, set: update, repeaters, contacts }: Props) {
  const t = useT();
  const set = (patch: Partial<Settings>) =>
    update({ ...patch, ...fillHidden({ ...draft, ...patch }) });
  const on = checksOn(draft);
  const whitelistHeading = t('settings_host_repeater_filter_whitelist_heading');

  const number = (
    key:
      | 'filter_air_limit'
      | 'filter_advert_skew_minutes'
      | 'filter_whitelist_limit'
      | 'filter_whitelist_limit_hour',
    id: string,
    min: number,
    max: number
  ) => (
    <div className="space-y-1">
      <Label htmlFor={id}>{t(`settings_host_repeater_${key}`)}</Label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        className="w-32"
        value={Number.isFinite(draft[key]) ? draft[key] : ''}
        onChange={(e) => set({ [key]: e.target.value === '' ? NaN : Number(e.target.value) })}
      />
      <p className="text-xs text-muted-foreground">{t(`settings_host_repeater_${key}_desc`)}</p>
    </div>
  );

  const toggle = (
    key:
      'filter_air_gate' | 'filter_loop_check' | 'filter_advert_time' | 'filter_whitelist_enabled',
    id: string
  ) => (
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

  return (
    <details className="rounded border border-input p-3">
      <summary className="cursor-pointer text-sm font-medium">
        {t('settings_host_repeater_filter_more_heading')}
        {on > 0 && (
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {t('settings_host_repeater_filter_more_on', { count: on })}
          </span>
        )}
      </summary>
      <div className="mt-3 space-y-4">
        <HostRepeaterMadeUpHops draft={draft} set={set} repeaters={repeaters} />

        <div className="space-y-2">
          <p className="text-sm font-medium">{t('settings_host_repeater_filter_air_heading')}</p>
          {toggle('filter_air_gate', 'hr-filter-air-gate')}
          {number('filter_air_limit', 'hr-filter-air-limit', 0, 100)}
          <p className="text-xs text-muted-foreground">
            {t('settings_host_repeater_filter_air_vs_budget')}
          </p>
        </div>

        <HostRepeaterKeyRules draft={draft} set={set} contacts={contacts} />
        <HostRepeaterFlowRules draft={draft} set={set} />

        {toggle('filter_loop_check', 'hr-filter-loop')}
        {toggle('filter_advert_time', 'hr-filter-advert-time')}
        {draft.filter_advert_time &&
          number('filter_advert_skew_minutes', 'hr-filter-advert-skew', 1, 10080)}

        <UnscopedHops
          types={Object.keys(draft.filter_types)}
          limits={draft.filter_unscoped_hops}
          onChange={(limits) => set({ filter_unscoped_hops: limits })}
        />

        <div className="space-y-2">
          <p className="text-sm font-medium">{whitelistHeading}</p>
          {toggle('filter_whitelist_enabled', 'hr-filter-whitelist')}
          <HostRepeaterChannelList
            entries={draft.filter_whitelist}
            heading={whitelistHeading}
            addNameLabel={t('settings_host_repeater_filter_whitelist_add_name')}
            addHashLabel={t('settings_host_repeater_filter_whitelist_add_hash')}
            onChange={(entries) => set({ filter_whitelist: entries })}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            {number('filter_whitelist_limit', 'hr-filter-whitelist-limit', 0, 9999)}
            {draft.filter_whitelist_limit !== 0 &&
              number('filter_whitelist_limit_hour', 'hr-filter-whitelist-hour', 0, 23)}
          </div>
        </div>
      </div>
    </details>
  );
}

interface UnscopedHopsProps {
  /** Packet type names, in the order of the limits table. */
  types: string[];
  limits: Record<string, number>;
  onChange: (limits: Record<string, number>) => void;
}

function UnscopedHops({ types, limits, onChange }: UnscopedHopsProps) {
  const t = useT();
  const free = types.filter((name) => !(name in limits));
  const [picked, setPicked] = useState('GRP_TXT');
  const [hops, setHops] = useState('');
  const type = free.includes(picked) ? picked : (free[0] ?? '');
  const max = Number(hops);
  const valid = type !== '' && hops !== '' && Number.isInteger(max) && max >= 0 && max <= MAX_HOPS;

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{t('settings_host_repeater_filter_unscoped_heading')}</p>
      <p className="text-xs text-muted-foreground">
        {t('settings_host_repeater_filter_unscoped_desc')}
      </p>
      <ul className="space-y-1">
        {types
          .filter((name) => name in limits)
          .map((name) => (
            <li key={name} className="flex items-center gap-2 text-sm">
              <span className="font-mono text-xs">{name}</span>
              <span className="text-xs">
                {t('settings_host_repeater_filter_unscoped_from', { hops: limits[name] })}
              </span>
              <Button
                variant="link"
                size="inline"
                type="button"
                className="text-xs text-destructive underline"
                onClick={() =>
                  onChange(Object.fromEntries(Object.entries(limits).filter(([k]) => k !== name)))
                }
              >
                {t('settings_host_repeater_channel_remove')}
              </Button>
            </li>
          ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          className="w-auto"
          aria-label={t('settings_host_repeater_filter_unscoped_type')}
          value={type}
          onChange={(e) => setPicked(e.target.value)}
        >
          {free.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
        <Input
          type="number"
          min={0}
          max={MAX_HOPS}
          aria-label={t('settings_host_repeater_filter_unscoped_hops')}
          placeholder={t('settings_host_repeater_col_hops_max')}
          value={hops}
          onChange={(e) => setHops(e.target.value)}
          className="w-28"
        />
        <Button
          type="button"
          variant="outline"
          disabled={!valid}
          onClick={() => {
            onChange({ ...limits, [type]: max });
            setHops('');
          }}
        >
          {t('settings_host_repeater_filter_add')}
        </Button>
      </div>
    </div>
  );
}

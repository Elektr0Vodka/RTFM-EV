import { useState } from 'react';
import { useT } from '../../../i18n';
import type { Contact, HostRepeaterSettings as Settings } from '../../../types';
import { Button } from '../../ui/button';
import { Checkbox } from '../../ui/checkbox';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { HopLabel, HopNamesToggle, useHopNames } from './HopNames';
import { KNOWN_MADE_UP_HOPS } from './knownMadeUpHops';

/** FILTER_FORGED_COUNT, FILTER_FORGED_RUN_MIN and FILTER_FORGED_RUN_MAX. */
const MAX_HOPS = 128;
const RUN_MIN = 2;
const RUN_MAX = 8;
const HOP_RE = /^(?:[0-9A-F]{2}){2,3}$/;

interface Props {
  draft: Settings;
  set: (patch: Partial<Settings>) => void;
  /** Known repeaters, to show a hash by name. */
  repeaters: Contact[];
}

/**
 * The list of made-up hops (`filter forged`): hashes a spam generator puts in front of its
 * path. Empty by default; one button fills in the list from the firmware documentation.
 */
export function HostRepeaterMadeUpHops({ draft, set, repeaters }: Props) {
  const t = useT();
  const [text, setText] = useState('');
  const hops = draft.filter_forged_hops;
  const names = useHopNames(hops, repeaters);

  const typed = text
    .toUpperCase()
    .split(/[\s,;]+/)
    .filter(Boolean);
  const merged = (more: readonly string[]) => [...new Set([...hops, ...more])];
  // All or nothing, like the firmware: one bad hash or too many and none is added.
  const valid = typed.every((hop) => HOP_RE.test(hop)) && merged(typed).length <= MAX_HOPS;
  const withKnown = merged(KNOWN_MADE_UP_HOPS);

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{t('settings_host_repeater_filter_forged_heading')}</p>
      <p className="text-xs text-muted-foreground">
        {t('settings_host_repeater_filter_forged_desc')}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={withKnown.length === hops.length || withKnown.length > MAX_HOPS}
          onClick={() => set({ filter_forged_hops: withKnown })}
        >
          {t('settings_host_repeater_filter_forged_fill', { count: KNOWN_MADE_UP_HOPS.length })}
        </Button>
        {hops.length > 0 && (
          <Button type="button" variant="outline" onClick={() => set({ filter_forged_hops: [] })}>
            {t('settings_host_repeater_filter_forged_clear')}
          </Button>
        )}
      </div>
      <p className="text-xs text-warning-text">{t('settings_host_repeater_filter_forged_real')}</p>
      {hops.length > 0 && (
        <>
          <p className="text-xs text-muted-foreground">
            {t('settings_host_repeater_filter_forged_count', { count: hops.length, max: MAX_HOPS })}
          </p>
          <HopNamesToggle hops={names} />
          <ul
            className="flex flex-wrap gap-1"
            aria-label={t('settings_host_repeater_filter_forged_heading')}
          >
            {hops.map((hop) => (
              <li key={hop} className="max-w-full">
                <Button
                  type="button"
                  variant="outline"
                  size="2xs"
                  className="max-w-full gap-1"
                  aria-label={t('settings_host_repeater_filter_forged_remove', { hash: hop })}
                  title={t('settings_host_repeater_filter_forged_remove', { hash: hop })}
                  onClick={() => set({ filter_forged_hops: hops.filter((h) => h !== hop) })}
                >
                  <HopLabel hash={hop} hops={names} className="min-w-0 truncate" />{' '}
                  <span aria-hidden="true">×</span>
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={t('settings_host_repeater_filter_forged_placeholder')}
          placeholder={t('settings_host_repeater_filter_forged_placeholder')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="w-64 font-mono"
        />
        <Button
          type="button"
          variant="outline"
          disabled={typed.length === 0 || !valid}
          onClick={() => {
            set({ filter_forged_hops: merged(typed) });
            setText('');
          }}
        >
          {t('settings_host_repeater_filter_add')}
        </Button>
      </div>
      {!valid && (
        <p className="text-xs text-destructive" role="alert">
          {t('settings_host_repeater_filter_forged_bad', { max: MAX_HOPS })}
        </p>
      )}
      <div className="space-y-1">
        <Label htmlFor="hr-filter-forged-run">
          {t('settings_host_repeater_filter_forged_run')}
        </Label>
        <Input
          id="hr-filter-forged-run"
          type="number"
          min={RUN_MIN}
          max={RUN_MAX}
          className="w-32"
          value={Number.isFinite(draft.filter_forged_run) ? draft.filter_forged_run : ''}
          onChange={(e) =>
            set({ filter_forged_run: e.target.value === '' ? NaN : Number(e.target.value) })
          }
        />
        <p className="text-xs text-muted-foreground">
          {t('settings_host_repeater_filter_forged_run_desc')}
        </p>
      </div>
      <div className="flex items-start gap-2">
        <Checkbox
          id="hr-filter-forged-dm"
          className="mt-0.5"
          checked={draft.filter_forged_dm}
          onCheckedChange={(c) => set({ filter_forged_dm: c === true })}
        />
        <div className="flex-1">
          <Label htmlFor="hr-filter-forged-dm">
            {t('settings_host_repeater_filter_forged_dm')}
          </Label>
          <p className="text-xs text-muted-foreground">
            {t('settings_host_repeater_filter_forged_dm_desc')}
          </p>
        </div>
      </div>
    </div>
  );
}

import { lazy, Suspense, useEffect, useId, useState } from 'react';
import { useT } from '../../i18n';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { THEME_CHANGE_EVENT } from '../../utils/theme';
import {
  BUDDY_AGENT_IDS,
  BUDDY_AGENT_NAMES,
  OWN_BUDDY_IDS,
  isBuddyAgentId,
  isEvOwnId,
  isMadeBuddy,
  madeAgentId,
  type BuddyAgentId,
} from '../../buddy/agents';
import { useMadeBuddyRows } from '../../buddy/own/madeBuddyRows';
import { BUDDY_GROUPS, type BuddyGroup } from '../../buddy/buddyLogic';
import {
  BUDDY_MOTIONS,
  BUDDY_SIZES,
  type BuddyMotion,
  type BuddySize,
} from '../../buddy/buddyLook';
import {
  BUDDY_PREFS_CHANGE_EVENT,
  MAX_BATTERY_THRESHOLD,
  MIN_BATTERY_THRESHOLD,
  getBuddyAgent,
  getBuddyBatteryThreshold,
  getBuddyGroupsOff,
  getBuddyLook,
  getBuddyMute,
  getBuddyQuietHours,
  isBuddyAvailable,
  muteBuddyFor,
  muteBuddyUntilReload,
  setBuddyAgent,
  setBuddyBatteryThreshold,
  setBuddyGroupOn,
  setBuddyMotion,
  setBuddyQuietHours,
  setBuddySize,
  unmuteBuddy,
} from '../../buddy/buddyPrefs';
import { setWhatsNewOfferOn, useWhatsNewOfferOn } from '../../buddy/buddyTour';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select } from '../ui/select';
import { ThisDeviceOnly } from './ThisDeviceOnly';

// The editor brings the character system (and three.js) with it: only when opened.
const BuddyEditor = lazy(() =>
  import('./BuddyEditor').then((module) => ({ default: module.BuddyEditorForRow }))
);

const GROUP_LABEL_KEYS: Record<BuddyGroup, string> = {
  messages: 'settings_buddy_group_messages',
  nodes: 'settings_buddy_group_nodes',
  radio: 'settings_buddy_group_radio',
  batteries: 'settings_buddy_group_batteries',
  watch: 'settings_buddy_group_watch',
  services: 'settings_buddy_group_services',
  updates: 'settings_buddy_group_updates',
  tips: 'settings_buddy_group_tips',
};

const SIZE_LABEL_KEYS: Record<BuddySize, string> = {
  small: 'settings_buddy_size_small',
  normal: 'settings_buddy_size_normal',
  large: 'settings_buddy_size_large',
};

const MOTION_LABEL_KEYS: Record<BuddyMotion, string> = {
  system: 'settings_buddy_motion_system',
  full: 'settings_buddy_motion_full',
  calm: 'settings_buddy_motion_calm',
};

const MUTE_15_MINUTES_MS = 15 * 60 * 1000;
const MUTE_1_HOUR_MS = 60 * 60 * 1000;

/**
 * Whether the buddy offers its what's-new tour after an update. Apart from
 * `BuddySettings`: the offer also comes without a buddy, so this always shows.
 */
export function WhatsNewSetting() {
  const t = useT();
  const id = useId();
  const on = useWhatsNewOfferOn();
  return (
    <div className="mt-4 flex items-start gap-2" data-testid="whats-new-setting">
      <Checkbox
        id={id}
        className="mt-0.5"
        checked={on}
        aria-describedby={`${id}-help`}
        onCheckedChange={(checked) => setWhatsNewOfferOn(checked === true)}
      />
      <div className="space-y-1">
        <Label htmlFor={id}>{t('settings_buddy_whatsnew_label')}</Label>
        <p id={`${id}-help`} className="text-compact text-muted-foreground">
          {t('settings_buddy_whatsnew_description')}
        </p>
      </div>
    </div>
  );
}

/** Desktop buddy picker + battery warning threshold, and (unless `compact`)
 *  its size and motion, what it talks about, the mute and the quiet hours. Always shown under the
 *  Windows 95 theme; under other themes only once Windows 95 has been used. */
export function BuddySettings({ compact = false }: { compact?: boolean }) {
  const t = useT();
  // Rendered in both Settings and the theme dialog; keep label ids unique.
  const selectId = useId();
  const sizeId = useId();
  const motionId = useId();
  const thresholdId = useId();
  const groupsId = useId();
  const quietFromId = useId();
  const quietToId = useId();
  const [available, setAvailable] = useState(() => isBuddyAvailable());
  const [agent, setAgent] = useState<BuddyAgentId | null>(() => getBuddyAgent());
  const made = useMadeBuddyRows();
  const [editing, setEditing] = useState(false);
  /** The made buddy that is picked, when it is one and it still exists. */
  const madeEntry =
    agent && isMadeBuddy(agent)
      ? (made.find((entry) => madeAgentId(entry.id) === agent) ?? null)
      : null;
  const [threshold, setThreshold] = useState(getBuddyBatteryThreshold);
  const [thresholdDraft, setThresholdDraft] = useState(() => String(getBuddyBatteryThreshold()));
  const [look, setLook] = useState(getBuddyLook);
  const [groupsOff, setGroupsOff] = useState(getBuddyGroupsOff);
  const [mute, setMute] = useState(() => getBuddyMute());
  // Drafts: quiet hours are only stored once both times are filled in.
  const [quietFrom, setQuietFrom] = useState(() => getBuddyQuietHours()?.from ?? '');
  const [quietTo, setQuietTo] = useState(() => getBuddyQuietHours()?.to ?? '');

  useEffect(() => {
    const sync = () => {
      setAvailable(isBuddyAvailable());
      setAgent(getBuddyAgent());
      setThreshold(getBuddyBatteryThreshold());
      setLook(getBuddyLook());
      setGroupsOff(getBuddyGroupsOff());
      setMute(getBuddyMute());
    };
    window.addEventListener(THEME_CHANGE_EVENT, sync);
    window.addEventListener(BUDDY_PREFS_CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, sync);
      window.removeEventListener(BUDDY_PREFS_CHANGE_EVENT, sync);
    };
  }, []);

  // A timed mute ends by itself; show the buttons again when it does.
  const muteUntil = mute?.kind === 'until' ? mute.until : null;
  useEffect(() => {
    if (muteUntil === null) return;
    const timer = window.setTimeout(
      () => setMute(getBuddyMute()),
      Math.max(0, muteUntil - Date.now()) + 50
    );
    return () => window.clearTimeout(timer);
  }, [muteUntil]);

  if (!available) return null;

  const commitThreshold = () => {
    const value = Number(thresholdDraft);
    if (thresholdDraft.trim() === '' || !Number.isFinite(value)) {
      setThresholdDraft(String(threshold));
      return;
    }
    setBuddyBatteryThreshold(value);
    setThresholdDraft(String(getBuddyBatteryThreshold()));
  };

  const changeQuietHours = (from: string, to: string) => {
    setQuietFrom(from);
    setQuietTo(to);
    if (from && to) setBuddyQuietHours({ from, to });
    else if (getBuddyQuietHours()) setBuddyQuietHours(null);
  };

  return (
    <section className="mt-4 space-y-3" data-testid="buddy-settings">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <Label htmlFor={selectId}>{t('settings_buddy_label')}</Label>
          <ThisDeviceOnly setting="buddy" />
        </div>
        <Select
          id={selectId}
          value={agent ?? 'off'}
          onChange={(event) => {
            const value = event.target.value;
            setBuddyAgent(isBuddyAgentId(value) ? value : null);
          }}
        >
          <option value="off">{t('settings_buddy_off')}</option>
          {/* Our own first, then what was made here, then the classics. */}
          {OWN_BUDDY_IDS.map((id) => (
            <option key={id} value={id}>
              {BUDDY_AGENT_NAMES[id]}
            </option>
          ))}
          {made.map((entry) => (
            <option key={entry.id} value={madeAgentId(entry.id)}>
              {t('settings_buddy_made_suffix', { name: entry.name })}
            </option>
          ))}
          {BUDDY_AGENT_IDS.map((id) => (
            <option key={id} value={id}>
              {BUDDY_AGENT_NAMES[id]}
            </option>
          ))}
        </Select>
        <p className="text-compact text-muted-foreground">{t('settings_buddy_description')}</p>
        {!compact && !editing && (
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>
            {t(madeEntry ? 'buddy_editor_edit' : 'buddy_editor_open')}
          </Button>
        )}
        {!compact && editing && (
          <Suspense fallback={null}>
            <BuddyEditor
              key={madeEntry?.id ?? 'new'}
              row={madeEntry}
              startFrom={agent && isEvOwnId(agent) ? agent : 'elektrovodka'}
              onSaved={(entry) => {
                setBuddyAgent(madeAgentId(entry.id));
                setEditing(false);
              }}
              onDeleted={() => {
                setBuddyAgent('elektrovodka');
                setEditing(false);
              }}
              onClose={() => setEditing(false)}
            />
          </Suspense>
        )}
      </div>

      {agent && !compact && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-3">
            <div className="space-y-2">
              <Label htmlFor={sizeId}>{t('settings_buddy_size_label')}</Label>
              <Select
                id={sizeId}
                value={look.size}
                onChange={(event) => setBuddySize(event.target.value as BuddySize)}
              >
                {BUDDY_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {t(SIZE_LABEL_KEYS[size])}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor={motionId}>{t('settings_buddy_motion_label')}</Label>
              <Select
                id={motionId}
                value={look.motion}
                aria-describedby={`${motionId}-help`}
                onChange={(event) => setBuddyMotion(event.target.value as BuddyMotion)}
              >
                {BUDDY_MOTIONS.map((motion) => (
                  <option key={motion} value={motion}>
                    {t(MOTION_LABEL_KEYS[motion])}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <p id={`${motionId}-help`} className="text-compact text-muted-foreground">
            {t('settings_buddy_motion_description')}
          </p>
        </div>
      )}

      {agent && (
        <div className="space-y-2">
          <Label htmlFor={thresholdId}>{t('settings_buddy_battery_threshold_label')}</Label>
          <Input
            id={thresholdId}
            type="number"
            inputMode="numeric"
            min={MIN_BATTERY_THRESHOLD}
            max={MAX_BATTERY_THRESHOLD}
            value={thresholdDraft}
            onChange={(e) => setThresholdDraft(e.target.value)}
            onBlur={commitThreshold}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitThreshold();
            }}
            className="w-28"
          />
          <p className="text-compact text-muted-foreground">
            {t('settings_buddy_battery_threshold_description')}
          </p>
        </div>
      )}

      {agent && !compact && (
        <>
          <div className="space-y-2">
            <p className="text-sm font-medium leading-none">{t('settings_buddy_groups_label')}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {BUDDY_GROUPS.map((group) => (
                <div key={group} className="flex items-center gap-2">
                  <Checkbox
                    id={`${groupsId}-${group}`}
                    checked={!groupsOff.includes(group)}
                    onCheckedChange={(checked) => setBuddyGroupOn(group, checked === true)}
                  />
                  <Label htmlFor={`${groupsId}-${group}`}>{t(GROUP_LABEL_KEYS[group])}</Label>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium leading-none">{t('settings_buddy_mute_label')}</p>
            {mute ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm" role="status">
                  {mute.kind === 'reload'
                    ? t('settings_buddy_mute_until_reload')
                    : t('settings_buddy_mute_until', {
                        time: formatDateTime(mute.until, { hour: '2-digit', minute: '2-digit' }),
                      })}
                </span>
                <Button type="button" variant="outline" size="sm" onClick={unmuteBuddy}>
                  {t('settings_buddy_mute_end')}
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => muteBuddyFor(MUTE_15_MINUTES_MS)}
                >
                  {t('settings_buddy_mute_15m')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => muteBuddyFor(MUTE_1_HOUR_MS)}
                >
                  {t('settings_buddy_mute_1h')}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={muteBuddyUntilReload}>
                  {t('settings_buddy_mute_reload')}
                </Button>
              </div>
            )}
            <p className="text-compact text-muted-foreground">
              {t('settings_buddy_mute_description')}
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium leading-none">
              {t('settings_buddy_quiet_hours_label')}
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label htmlFor={quietFromId}>{t('settings_buddy_quiet_hours_from')}</Label>
                <Input
                  id={quietFromId}
                  type="time"
                  value={quietFrom}
                  onChange={(e) => changeQuietHours(e.target.value, quietTo)}
                  className="w-32"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={quietToId}>{t('settings_buddy_quiet_hours_to')}</Label>
                <Input
                  id={quietToId}
                  type="time"
                  value={quietTo}
                  onChange={(e) => changeQuietHours(quietFrom, e.target.value)}
                  className="w-32"
                />
              </div>
              {(quietFrom || quietTo) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => changeQuietHours('', '')}
                >
                  {t('common_clear')}
                </Button>
              )}
            </div>
            <p className="text-compact text-muted-foreground">
              {t('settings_buddy_quiet_hours_description')}
            </p>
          </div>
        </>
      )}
    </section>
  );
}

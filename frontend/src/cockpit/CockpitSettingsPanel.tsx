import { useId } from 'react';
import { Maximize, Play } from 'lucide-react';

import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { SegmentedControl } from '../components/ui/segmented';
import { SettingRow } from '../components/ui/setting-row';
import { Slider } from '../components/ui/slider';
import { useT } from '../i18n';
import { SCREENSAVER_MAX_MINUTES, SCREENSAVER_MIN_MINUTES } from '../map/screensaver';
import { prefersReducedMotion } from '../utils/a11y';
import {
  COCKPIT_CHAT_LEVELS,
  COCKPIT_LAYOUTS,
  COCKPIT_MOTIONS,
  COCKPIT_QUALITIES,
  SCREENSAVER_CHOICES,
  WARP_MAX,
  WARP_MIN,
  effectiveMotion,
  setCockpitInstrumentShown,
  setCockpitPrefs,
  setIdleMinutes,
  setScreensaverChoice,
  useCockpitPrefs,
  useIdleMinutes,
  useScreensaverChoice,
  type CockpitInstrumentId,
} from './cockpitSettings';
import { instrumentsOfCockpit, useActiveCockpit } from './setup/activeCockpit';
import { canStartFullScreen, startCockpitScreensaver } from './startNow';
import { noStartOnKeyRepeat, tellStartRefusal } from './startNowNotice';

/** The name of each instrument, as a key of the locale files. */
const INSTRUMENT_NAMES: Record<CockpitInstrumentId, string> = {
  scope: 'cockpit_instrument_scope',
  radio: 'cockpit_instrument_radio',
  chat: 'cockpit_instrument_chat',
  speed: 'cockpit_instrument_speed',
  'node-facts': 'cockpit_instrument_node_facts',
  protection: 'cockpit_instrument_protection',
  watches: 'cockpit_instrument_watches',
  clock: 'cockpit_instrument_clock',
  'packet-kinds': 'cockpit_instrument_packet_kinds',
  text: 'cockpit_instrument_text',
};

/**
 * The Cockpit's settings: the screensaver choice, and how the cockpit looks
 * and what it may show. Shown in Settings and on the Cockpit page. All of it
 * belongs to this browser.
 */
export function CockpitSettingsPanel({ webgl = true }: { webgl?: boolean }) {
  const t = useT();
  const prefs = useCockpitPrefs();
  const active = useActiveCockpit();
  const choice = useScreensaverChoice();
  const minutes = useIdleMinutes();
  const reduced = prefersReducedMotion();
  const motion = effectiveMotion(prefs, reduced);
  const minutesId = useId();

  const group = (label: string, hint: string | null, control: React.ReactNode) => (
    <div className="space-y-1">
      <div className="text-xs font-medium text-foreground">{label}</div>
      {control}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );

  return (
    <section className="space-y-4" data-testid="cockpit-settings">
      <p className="text-xs text-muted-foreground">{t('cockpit_set_per_browser')}</p>

      {group(
        t('cockpit_set_screensaver'),
        t('cockpit_set_screensaver_hint'),
        <SegmentedControl
          aria-label={t('cockpit_set_screensaver')}
          size="sm"
          value={choice}
          onValueChange={setScreensaverChoice}
          data-testid="cockpit-screensaver-choice"
          options={SCREENSAVER_CHOICES.map((value) => ({
            value,
            label: t(`cockpit_set_screensaver_${value}`),
          }))}
        />
      )}
      {choice === 'cockpit' && !webgl && (
        <p className="text-xs text-warning" role="status">
          {t('cockpit_no_webgl')}
        </p>
      )}
      {choice !== 'off' && (
        <label
          htmlFor={minutesId}
          className="flex items-center justify-between gap-2 text-xs text-muted-foreground"
        >
          {t('cockpit_set_idle')}
          <Input
            id={minutesId}
            type="number"
            fieldSize="xs"
            min={SCREENSAVER_MIN_MINUTES}
            max={SCREENSAVER_MAX_MINUTES}
            step={1}
            value={minutes}
            onChange={(e) => {
              const value = Math.round(Number(e.target.value));
              if (Number.isFinite(value)) setIdleMinutes(value);
            }}
            className="w-16"
          />
        </label>
      )}
      <div className="space-y-1">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onKeyDown={noStartOnKeyRepeat}
            onClick={() => tellStartRefusal(startCockpitScreensaver(), t)}
            data-testid="cockpit-set-start-now"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            {t('cockpit_start_now')}
          </Button>
          {canStartFullScreen() && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onKeyDown={noStartOnKeyRepeat}
              onClick={() => tellStartRefusal(startCockpitScreensaver({ fullScreen: true }), t)}
              data-testid="cockpit-set-start-now-full"
            >
              <Maximize className="h-4 w-4" aria-hidden="true" />
              {t('cockpit_start_full_screen')}
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{t('cockpit_start_now_hint')}</p>
      </div>

      {group(
        t('cockpit_set_chat'),
        t('cockpit_set_chat_hint'),
        <SegmentedControl
          aria-label={t('cockpit_set_chat')}
          size="sm"
          value={prefs.chat}
          onValueChange={(chat) => setCockpitPrefs({ chat })}
          data-testid="cockpit-chat-level"
          options={COCKPIT_CHAT_LEVELS.map((value) => ({
            value,
            label: t(`cockpit_set_chat_${value}`),
          }))}
        />
      )}
      {prefs.chat === 'text' && (
        <SettingRow
          label={t('cockpit_set_dm_text')}
          hint={t('cockpit_set_dm_text_hint')}
          checked={prefs.dmText}
          onCheckedChange={(dmText) => setCockpitPrefs({ dmText })}
          data-testid="cockpit-dm-text"
        />
      )}

      {group(
        t('cockpit_set_motion'),
        reduced && prefs.motion === null
          ? t('cockpit_set_motion_system')
          : t('cockpit_set_motion_hint'),
        <SegmentedControl
          aria-label={t('cockpit_set_motion')}
          size="sm"
          value={motion}
          onValueChange={(value) => setCockpitPrefs({ motion: value })}
          data-testid="cockpit-motion"
          options={COCKPIT_MOTIONS.map((value) => ({
            value,
            label: t(`cockpit_set_motion_${value}`),
          }))}
        />
      )}

      {group(
        t('cockpit_set_quality'),
        t('cockpit_set_quality_hint'),
        <SegmentedControl
          aria-label={t('cockpit_set_quality')}
          size="sm"
          value={prefs.quality}
          onValueChange={(quality) => setCockpitPrefs({ quality })}
          data-testid="cockpit-quality"
          options={COCKPIT_QUALITIES.map((value) => ({
            value,
            label: t(`cockpit_set_quality_${value}`),
          }))}
        />
      )}

      {group(
        t('cockpit_set_layout'),
        t('cockpit_set_layout_hint'),
        <SegmentedControl
          aria-label={t('cockpit_set_layout')}
          size="sm"
          value={prefs.layout}
          onValueChange={(layout) => setCockpitPrefs({ layout })}
          data-testid="cockpit-layout"
          options={COCKPIT_LAYOUTS.map((value) => ({
            value,
            label: t(`cockpit_set_layout_${value}`),
          }))}
        />
      )}

      <div className="space-y-1">
        <div className="text-xs font-medium text-foreground">{t('cockpit_set_instruments')}</div>
        {instrumentsOfCockpit(active?.cockpit ?? null).map((id) => (
          <SettingRow
            key={id}
            label={t(INSTRUMENT_NAMES[id])}
            checked={!prefs.hidden.includes(id)}
            onCheckedChange={(shown) => setCockpitInstrumentShown(id, shown)}
            data-testid={`cockpit-instrument-${id}`}
          />
        ))}
        <p className="text-xs text-muted-foreground">{t('cockpit_set_instruments_hint')}</p>
      </div>

      <div>
        <Slider
          label={t('cockpit_set_warp')}
          min={WARP_MIN}
          max={WARP_MAX}
          step={5}
          value={prefs.warp}
          valueText={`${prefs.warp}%`}
          onValueChange={(warp) => setCockpitPrefs({ warp })}
          data-testid="cockpit-warp"
        />
        <p className="text-xs text-muted-foreground">{t('cockpit_set_warp_hint')}</p>
      </div>
    </section>
  );
}

import { useEffect, useState } from 'react';

import { useT } from '../../i18n';
import type { AppSettings, AppSettingsUpdate } from '../../types';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { toast } from '../ui/sonner';
import { markSettingsSaveErrorHandled } from '../../utils/settingsSaveError';
import { useSettingsUnsaved } from './settingsUnsavedGuard';

/** Server default and upper bound (`app/malformed.py`). */
export const DEFAULT_CLOCK_AHEAD_MINUTES = 60;
export const MAX_CLOCK_AHEAD_MINUTES = 10080;

interface MalformedClockSettingsProps {
  appSettings: Pick<AppSettings, 'malformed_clock_ahead_minutes' | 'malformed_strict_text'>;
  onSaveAppSettings: (update: AppSettingsUpdate) => Promise<void>;
}

/** A whole number of minutes within range, or null. */
export function parseClockAheadMinutes(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const minutes = Number(value.trim());
  return minutes <= MAX_CLOCK_AHEAD_MINUTES ? minutes : null;
}

/**
 * How far a sender's stamp may run ahead of the receive time before the
 * message is flagged malformed (`app_settings.malformed_clock_ahead_minutes`),
 * and the optional check for short random text (`malformed_strict_text`).
 * The server re-checks stored messages on save.
 */
export function MalformedClockSettings({
  appSettings,
  onSaveAppSettings,
}: MalformedClockSettingsProps) {
  const t = useT();
  const saved = String(appSettings.malformed_clock_ahead_minutes ?? DEFAULT_CLOCK_AHEAD_MINUTES);
  const [draft, setDraft] = useState(saved);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(saved);
  }, [saved]);

  const parsed = parseClockAheadMinutes(draft);
  useSettingsUnsaved('malformed-clock', draft !== saved && String(parsed) !== saved && !saving);

  const save = async () => {
    if (parsed === null) return;
    setSaving(true);
    try {
      await onSaveAppSettings({ malformed_clock_ahead_minutes: parsed });
      toast.success(t('settings_malformed_clock_saved'));
    } catch (err) {
      markSettingsSaveErrorHandled(err);
      toast.error(t('settings_malformed_clock_save_failed'), {
        description: err instanceof Error ? err.message : t('error_unknown'),
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleStrict = async (strict: boolean) => {
    try {
      await onSaveAppSettings({ malformed_strict_text: strict });
    } catch (err) {
      markSettingsSaveErrorHandled(err);
      toast.error(t('settings_malformed_strict_save_failed'), {
        description: err instanceof Error ? err.message : t('error_unknown'),
      });
    }
  };

  return (
    <div className="space-y-3">
      <h4 className="text-sm font-semibold">{t('settings_malformed_clock_heading')}</h4>
      <p className="text-compact text-muted-foreground">{t('settings_malformed_clock_desc')}</p>
      <div className="space-y-2">
        <Label htmlFor="malformed-clock-ahead">{t('settings_malformed_clock_label')}</Label>
        <Input
          id="malformed-clock-ahead"
          type="number"
          inputMode="numeric"
          min={0}
          max={MAX_CLOCK_AHEAD_MINUTES}
          step={1}
          value={draft}
          aria-invalid={parsed === null}
          onChange={(e) => setDraft(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">{t('settings_malformed_clock_hint')}</p>
      </div>
      <Button
        variant="outline"
        className="w-full"
        disabled={saving || parsed === null || String(parsed) === saved}
        onClick={() => void save()}
      >
        {t('settings_malformed_clock_save')}
      </Button>
      <h4 className="text-sm font-semibold">{t('settings_malformed_strict_heading')}</h4>
      <div className="flex items-start gap-2">
        <Checkbox
          id="malformed-strict-text"
          checked={appSettings.malformed_strict_text ?? false}
          onCheckedChange={(checked) => void toggleStrict(checked)}
          className="mt-0.5"
          aria-describedby="malformed-strict-text-desc"
        />
        <Label htmlFor="malformed-strict-text" className="font-normal">
          {t('settings_malformed_strict_label')}
        </Label>
      </div>
      <p id="malformed-strict-text-desc" className="text-compact text-muted-foreground">
        {t('settings_malformed_strict_desc')}
      </p>
    </div>
  );
}

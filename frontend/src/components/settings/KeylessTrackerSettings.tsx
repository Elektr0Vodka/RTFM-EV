import type { AppSettings, AppSettingsUpdate } from '../../types';
import { useT } from '../../i18n';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';

/** Settings > Map: whether tracker reports that came without a key are shown at all. */
export function KeylessTrackerSettings({
  appSettings,
  onSaveAppSettings,
}: {
  appSettings: AppSettings;
  onSaveAppSettings: (update: AppSettingsUpdate) => void;
}) {
  const t = useT();
  return (
    <div className="space-y-3">
      <h3 className="text-base font-semibold tracking-tight">
        {t('settings_keyless_trackers_heading')}
      </h3>
      <div className="flex items-start gap-3">
        <Checkbox
          id="keyless-tracker-reports"
          checked={appSettings.keyless_tracker_reports ?? false}
          onCheckedChange={(checked) =>
            onSaveAppSettings({ keyless_tracker_reports: checked === true })
          }
          className="mt-0.5"
        />
        <div className="space-y-1">
          <Label htmlFor="keyless-tracker-reports">{t('settings_keyless_trackers_label')}</Label>
          <p className="text-compact text-muted-foreground">
            {t('settings_keyless_trackers_desc')}
          </p>
        </div>
      </div>
    </div>
  );
}

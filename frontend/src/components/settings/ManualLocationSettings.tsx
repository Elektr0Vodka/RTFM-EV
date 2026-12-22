import type { AppSettings, AppSettingsUpdate } from '../../types';
import { useT } from '../../i18n';
import { Checkbox } from '../ui/checkbox';
import { Label } from '../ui/label';

/** Settings > Map: whether a contact's hand-set location goes before the advertised one. */
export function ManualLocationSettings({
  appSettings,
  onSaveAppSettings,
}: {
  appSettings: AppSettings;
  onSaveAppSettings: (update: AppSettingsUpdate) => void;
}) {
  const t = useT();
  return (
    <div className="space-y-3">
      <h3 className="text-base font-semibold tracking-tight">{t('settings_manual_loc_heading')}</h3>
      <div className="flex items-start gap-3">
        <Checkbox
          id="manual-location-first"
          checked={appSettings.manual_location_first ?? false}
          onCheckedChange={(checked) =>
            onSaveAppSettings({ manual_location_first: checked === true })
          }
          className="mt-0.5"
        />
        <div className="space-y-1">
          <Label htmlFor="manual-location-first">{t('settings_manual_loc_label')}</Label>
          <p className="text-compact text-muted-foreground">{t('settings_manual_loc_desc')}</p>
        </div>
      </div>
    </div>
  );
}

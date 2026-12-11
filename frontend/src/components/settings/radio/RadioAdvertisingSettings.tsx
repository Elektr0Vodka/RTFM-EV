import { useState, useEffect } from 'react';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Button } from '../../ui/button';
import { useSettingsUnsaved } from '../settingsUnsavedGuard';
import { toast } from '../../ui/sonner';
import { useT } from '../../../i18n';
import type { AppSettings, AppSettingsUpdate, HealthStatus, RadioAdvertMode } from '../../../types';
import { markSettingsSaveErrorHandled } from '../../../utils/settingsSaveError';

/** The Advertising block of the radio settings: periodic advert interval and the send buttons. */
export function RadioAdvertisingSettings({
  appSettings,
  health,
  onSaveAppSettings,
  onAdvertise,
}: {
  appSettings: AppSettings;
  health: HealthStatus | null;
  onSaveAppSettings: (update: AppSettingsUpdate) => Promise<void>;
  onAdvertise: (mode: RadioAdvertMode) => Promise<void>;
}) {
  const t = useT();
  const [advertIntervalHours, setAdvertIntervalHours] = useState('0');
  const [advertisingMode, setAdvertisingMode] = useState<RadioAdvertMode | null>(null);

  useEffect(() => {
    setAdvertIntervalHours(String(Math.round(appSettings.advert_interval / 3600)));
  }, [appSettings]);

  const [advertIntervalBusy, setAdvertIntervalBusy] = useState(false);
  const [advertIntervalError, setAdvertIntervalError] = useState<string | null>(null);

  const handleSaveAdvertInterval = async () => {
    setAdvertIntervalError(null);
    setAdvertIntervalBusy(true);

    try {
      const hours = parseInt(advertIntervalHours, 10);
      const newAdvertInterval = isNaN(hours) ? 0 : hours * 3600;
      if (newAdvertInterval !== appSettings.advert_interval) {
        await onSaveAppSettings({ advert_interval: newAdvertInterval });
      }
      toast.success(t('settings_radio_toast_advert_interval_saved'));
    } catch (err) {
      markSettingsSaveErrorHandled(err);
      setAdvertIntervalError(
        err instanceof Error ? err.message : t('settings_radio_failed_to_save')
      );
    } finally {
      setAdvertIntervalBusy(false);
    }
  };

  const handleAdvertise = async (mode: RadioAdvertMode) => {
    setAdvertisingMode(mode);
    try {
      await onAdvertise(mode);
    } finally {
      setAdvertisingMode(null);
    }
  };

  const advertIntervalDirty =
    advertIntervalHours !== String(Math.round(appSettings.advert_interval / 3600));
  useSettingsUnsaved('radio-advert-interval', advertIntervalDirty && !advertIntervalBusy);

  return (
    <div className="space-y-5">
      <h3 className="text-base font-semibold tracking-tight">
        {t('settings_radio_advertising_heading')}
      </h3>

      <div className="space-y-2">
        <Label htmlFor="advert-interval">{t('settings_radio_advert_interval_label')}</Label>
        <div className="flex items-center gap-2">
          <Input
            id="advert-interval"
            type="number"
            min="0"
            value={advertIntervalHours}
            onChange={(e) => setAdvertIntervalHours(e.target.value)}
            className="w-28"
          />
          <span className="text-sm text-muted-foreground">
            {t('settings_radio_hours_off_suffix')}
          </span>
        </div>
        <p className="text-compact text-muted-foreground">
          {t('settings_radio_advert_interval_desc')}
        </p>
        {advertIntervalError && (
          <div className="text-sm text-destructive" role="alert">
            {advertIntervalError}
          </div>
        )}
        <Button onClick={handleSaveAdvertInterval} disabled={advertIntervalBusy} className="w-full">
          {advertIntervalBusy
            ? t('settings_radio_saving')
            : t('settings_radio_save_advert_interval_button')}
        </Button>
      </div>

      <div className="space-y-2">
        <h4 className="text-sm font-semibold">{t('settings_radio_send_advert_heading')}</h4>
        <p className="text-compact text-muted-foreground">{t('settings_radio_send_advert_desc')}</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Button
            onClick={() => handleAdvertise('flood')}
            disabled={advertisingMode !== null || !health?.radio_connected}
            className="w-full bg-warning hover:bg-warning/90 text-warning-foreground"
          >
            {advertisingMode === 'flood'
              ? t('common_sending')
              : t('settings_radio_send_flood_button')}
          </Button>
          <Button
            onClick={() => handleAdvertise('zero_hop')}
            disabled={advertisingMode !== null || !health?.radio_connected}
            className="w-full"
          >
            {advertisingMode === 'zero_hop'
              ? t('common_sending')
              : t('settings_radio_send_zerohop_button')}
          </Button>
        </div>
        {!health?.radio_connected && (
          <p className="text-sm text-destructive">{t('settings_radio_not_connected')}</p>
        )}
      </div>
    </div>
  );
}

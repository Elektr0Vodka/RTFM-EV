import { useState, useEffect } from 'react';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Separator } from '../../ui/separator';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { formatCoordinates, useCoordinateFormat } from '../../../utils/coordinateFormat';
import { Checkbox } from '../../ui/checkbox';
import { getOptionalNumberInputValue, parseFloatInputValue } from './fanoutConfig';

export function MapUploadConfigEditor({
  config,
  onChange,
}: {
  config: Record<string, unknown>;
  onChange: (config: Record<string, unknown>) => void;
}) {
  const t = useT();
  const coordinateFormat = useCoordinateFormat();
  const isDryRun = config.dry_run !== false;
  const [radioLat, setRadioLat] = useState<number | null>(null);
  const [radioLon, setRadioLon] = useState<number | null>(null);

  useEffect(() => {
    api
      .getRadioConfig()
      .then((rc) => {
        setRadioLat(rc.lat ?? 0);
        setRadioLon(rc.lon ?? 0);
      })
      .catch(() => {
        setRadioLat(0);
        setRadioLon(0);
      });
  }, []);

  const radioLatLonConfigured =
    radioLat !== null && radioLon !== null && !(radioLat === 0 && radioLon === 0);

  return (
    <div className="space-y-3">
      <p className="text-compact text-muted-foreground">
        {t('settings_fanout_map_upload_desc_prefix')}{' '}
        {/* eslint-disable i18next/no-literal-string */}
        <a
          href="https://map.meshcore.io"
          target="_blank"
          rel="noopener noreferrer"
          className="underline hover:text-foreground"
        >
          map.meshcore.io
        </a>
        {/* eslint-enable i18next/no-literal-string */}.{' '}
        {t('settings_fanout_map_upload_desc_key_prefix')}{' '}
        {/* eslint-disable-next-line i18next/no-literal-string */}
        <code>ENABLE_PRIVATE_KEY_EXPORT=1</code>
        {t('settings_fanout_map_upload_desc_suffix')}
      </p>

      <div className="rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-xs text-warning">
        <strong>
          {t('settings_fanout_map_dry_run_status', {
            status: isDryRun ? t('settings_fanout_status_on') : t('settings_fanout_status_off'),
          })}
        </strong>{' '}
        {isDryRun
          ? t('settings_fanout_map_dry_run_on_desc')
          : t('settings_fanout_map_dry_run_off_desc')}
      </div>

      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox
          checked={isDryRun}
          onCheckedChange={(checked) => onChange({ ...config, dry_run: checked === true })}
        />
        <div>
          <span className="text-sm font-medium">{t('settings_fanout_map_dry_run_label')}</span>
          <p className="text-compact text-muted-foreground">
            {t('settings_fanout_map_dry_run_desc')}
          </p>
        </div>
      </label>

      <Separator />

      <div className="space-y-2">
        <Label htmlFor="fanout-map-api-url">{t('settings_fanout_map_api_url_label')}</Label>
        <Input
          id="fanout-map-api-url"
          type="url"
          placeholder="https://map.meshcore.io/api/v1/uploader/node"
          value={(config.api_url as string) || ''}
          onChange={(e) => onChange({ ...config, api_url: e.target.value })}
        />
        <p className="text-compact text-muted-foreground">
          {t('settings_fanout_map_api_url_hint_prefix')}{' '}
          {/* eslint-disable-next-line i18next/no-literal-string */}
          <code>map.meshcore.io</code> {t('settings_fanout_map_api_url_hint_suffix')}
        </p>
      </div>

      <Separator />

      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox
          checked={!!config.geofence_enabled}
          onCheckedChange={(checked) => onChange({ ...config, geofence_enabled: checked === true })}
        />
        <div>
          <span className="text-sm font-medium">
            {t('settings_fanout_map_enable_geofence_label')}
          </span>
          <p className="text-compact text-muted-foreground">
            {t('settings_fanout_map_enable_geofence_desc')}
          </p>
        </div>
      </label>

      {!!config.geofence_enabled && (
        <div className="space-y-3 pl-7">
          {!radioLatLonConfigured && (
            <div className="rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-xs text-warning">
              {t('settings_fanout_map_no_lat_lon_prefix')}{' '}
              <strong>{t('settings_fanout_map_settings_radio_location_path')}</strong>.
            </div>
          )}
          {radioLatLonConfigured && (
            <p className="text-compact text-muted-foreground">
              {t('settings_fanout_map_using_radio_position')}{' '}
              <code>{formatCoordinates(radioLat, radioLon, coordinateFormat, 5)}</code>{' '}
              {t('settings_fanout_map_geofence_center_suffix')}
            </p>
          )}
          <div className="space-y-2">
            <Label htmlFor="fanout-map-geofence-radius">
              {t('settings_fanout_map_radius_km_label')}
            </Label>
            <Input
              id="fanout-map-geofence-radius"
              type="number"
              min="0"
              step="any"
              placeholder={t('settings_fanout_map_radius_placeholder')}
              value={getOptionalNumberInputValue(config.geofence_radius_km)}
              onChange={(e) =>
                onChange({
                  ...config,
                  geofence_radius_km: parseFloatInputValue(e.target.value),
                })
              }
            />
            <p className="text-compact text-muted-foreground">
              {t('settings_fanout_map_radius_hint')}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

import { useState } from 'react';
import type { AppSettings, AppSettingsUpdate, LosElevationSource } from '../../types';
import { useT } from '../../i18n';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select } from '../ui/select';
import { useSettingsUnsaved } from './settingsUnsavedGuard';

const SOURCES: LosElevationSource[] = ['global', 'ahn_dtm', 'ahn_dsm', 'ahn_dtm_3dbag', 'custom'];

/** http(s) with the three tile placeholders; the server checks the same. */
export function isValidTileTemplate(url: string): boolean {
  const u = url.trim();
  return /^https?:\/\//.test(u) && ['{z}', '{x}', '{y}'].every((p) => u.includes(p));
}

/** Settings > Map: where the Line of sight tool reads elevation. */
export function LosElevationSettings({
  appSettings,
  onSaveAppSettings,
}: {
  appSettings: AppSettings;
  onSaveAppSettings: (update: AppSettingsUpdate) => void;
}) {
  const t = useT();
  const source = appSettings.los_elevation_source ?? 'global';
  const savedUrl = appSettings.los_custom_tiles_url ?? '';
  // Draft of the custom tile source, saved together with the button.
  const [url, setUrl] = useState(savedUrl);
  const [encoding, setEncoding] = useState(appSettings.los_custom_tiles_encoding ?? 'terrarium');
  const [maxZoom, setMaxZoom] = useState(String(appSettings.los_custom_tiles_max_zoom ?? 14));
  const zoom = Number(maxZoom);
  const zoomOk = Number.isInteger(zoom) && zoom >= 1 && zoom <= 20;
  const urlOk = isValidTileTemplate(url);
  useSettingsUnsaved(
    'los-custom-tiles',
    source === 'custom' &&
      (url.trim() !== savedUrl ||
        encoding !== (appSettings.los_custom_tiles_encoding ?? 'terrarium') ||
        maxZoom !== String(appSettings.los_custom_tiles_max_zoom ?? 14))
  );

  const isAhn = source === 'ahn_dtm' || source === 'ahn_dsm' || source === 'ahn_dtm_3dbag';

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <h3 className="text-base font-semibold tracking-tight">{t('settings_los_heading')}</h3>
        <p className="text-[0.8125rem] text-muted-foreground">{t('settings_los_description')}</p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="los-elevation-source">{t('settings_los_source_label')}</Label>
        <Select
          id="los-elevation-source"
          value={source}
          onChange={(e) =>
            onSaveAppSettings({ los_elevation_source: e.target.value as LosElevationSource })
          }
        >
          {SOURCES.map((s) => (
            <option key={s} value={s}>
              {t(`settings_los_source_${s}`)}
            </option>
          ))}
        </Select>
        {isAhn && (
          <p className="text-[0.8125rem] text-muted-foreground">{t('settings_los_ahn_note')}</p>
        )}
      </div>

      {source === 'custom' && (
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="los-custom-url">{t('settings_los_custom_url_label')}</Label>
            <Input
              id="los-custom-url"
              type="url"
              value={url}
              placeholder="https://tiles.example.org/dem/{z}/{x}/{y}.png"
              aria-invalid={url !== '' && !urlOk}
              onChange={(e) => setUrl(e.target.value)}
            />
            <p className="text-[0.8125rem] text-muted-foreground">
              {t('settings_los_custom_url_hint')}
            </p>
            {url !== '' && !urlOk && (
              <p className="text-[0.8125rem] text-destructive">
                {t('settings_los_custom_invalid')}
              </p>
            )}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="los-custom-encoding">{t('settings_los_custom_encoding_label')}</Label>
              <Select
                id="los-custom-encoding"
                value={encoding}
                onChange={(e) => setEncoding(e.target.value as 'terrarium' | 'mapbox')}
              >
                <option value="terrarium">{t('settings_los_custom_encoding_terrarium')}</option>
                <option value="mapbox">{t('settings_los_custom_encoding_mapbox')}</option>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="los-custom-max-zoom">{t('settings_los_custom_max_zoom_label')}</Label>
              <Input
                id="los-custom-max-zoom"
                type="number"
                inputMode="numeric"
                min={1}
                max={20}
                step={1}
                value={maxZoom}
                aria-invalid={!zoomOk}
                onChange={(e) => setMaxZoom(e.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              size="sm"
              disabled={!urlOk || !zoomOk}
              onClick={() =>
                onSaveAppSettings({
                  los_custom_tiles_url: url.trim(),
                  los_custom_tiles_encoding: encoding,
                  los_custom_tiles_max_zoom: zoom,
                })
              }
            >
              {t('settings_los_custom_save')}
            </Button>
            {!savedUrl && (
              <span className="text-[0.8125rem] text-muted-foreground">
                {t('settings_los_custom_unset')}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

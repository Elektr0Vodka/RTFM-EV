import { useState, useEffect } from 'react';
import { Input } from '../../ui/input';
import { Label } from '../../ui/label';
import { Button } from '../../ui/button';
import { toast } from '../../ui/sonner';
import { Checkbox } from '../../ui/checkbox';
import { useT } from '../../../i18n';
import { api } from '../../../api';
import { formatDateTime } from '../../../utils/dateTimeFormat';
import type { AppSettings, AppSettingsUpdate, ExternalMapSource } from '../../../types';
import { markSettingsSaveErrorHandled } from '../../../utils/settingsSaveError';
import { Select } from '../../ui/select';

export type ExternalMapCacheStatus = {
  count: number;
  last_synced_at: number | null;
};

/**
 * The External map block: analyzer source, URL and auto-sync interval (saved on
 * blur) and Sync now. The cache status is loaded by the radio host on mount and
 * handed in, so the request runs whether or not this block is shown.
 */
export function ExternalMapSyncSettings({
  appSettings,
  onSaveAppSettings,
  status: externalMapStatus,
  onStatus: setExternalMapStatus,
}: {
  appSettings: AppSettings;
  onSaveAppSettings: (update: AppSettingsUpdate) => Promise<void>;
  status: ExternalMapCacheStatus | null;
  onStatus: (status: ExternalMapCacheStatus) => void;
}) {
  const t = useT();
  const [externalMapUrl, setExternalMapUrl] = useState('');
  const [externalMapInterval, setExternalMapInterval] = useState('');
  const [externalMapSyncing, setExternalMapSyncing] = useState(false);

  useEffect(() => {
    setExternalMapUrl(appSettings.external_map_sync_url ?? '');
    setExternalMapInterval(String(appSettings.external_map_sync_interval_hours ?? 0));
  }, [appSettings]);

  const handleSaveExternalMapUrl = async () => {
    const trimmed = externalMapUrl.trim();
    setExternalMapUrl(trimmed);
    if (trimmed === (appSettings.external_map_sync_url ?? '')) return;
    try {
      await onSaveAppSettings({ external_map_sync_url: trimmed });
    } catch (err) {
      markSettingsSaveErrorHandled(err);
      setExternalMapUrl(appSettings.external_map_sync_url ?? '');
      toast.error(t('settings_external_map_save_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleSaveExternalMapInterval = async () => {
    const parsed = parseInt(externalMapInterval, 10);
    const value = isNaN(parsed) ? 0 : Math.max(0, Math.min(168, parsed));
    setExternalMapInterval(String(value));
    if (value === (appSettings.external_map_sync_interval_hours ?? 0)) return;
    try {
      await onSaveAppSettings({ external_map_sync_interval_hours: value });
    } catch (err) {
      markSettingsSaveErrorHandled(err);
      setExternalMapInterval(String(appSettings.external_map_sync_interval_hours ?? 0));
      toast.error(t('settings_external_map_save_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const externalMapSource: ExternalMapSource = appSettings.external_map_source ?? 'meshcore_map';

  const handleSaveExternalMapSource = async (value: ExternalMapSource) => {
    if (value === externalMapSource) return;
    try {
      await onSaveAppSettings({ external_map_source: value });
    } catch (err) {
      markSettingsSaveErrorHandled(err);
      toast.error(t('settings_external_map_save_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleSyncExternalMap = async () => {
    setExternalMapSyncing(true);
    try {
      const res = await api.syncExternalMap();
      setExternalMapStatus({ count: res.count, last_synced_at: res.synced_at });
      toast.success(t('settings_external_map_synced', { count: res.count }));
    } catch (err) {
      toast.error(t('settings_external_map_sync_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExternalMapSyncing(false);
    }
  };

  return (
    <div className="space-y-2 rounded-md border border-input bg-muted/20 p-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleSyncExternalMap}
          disabled={
            externalMapSyncing || (externalMapSource === 'analyzer' && !externalMapUrl.trim())
          }
        >
          {externalMapSyncing
            ? t('settings_external_map_sync_button_loading')
            : t('settings_external_map_sync_button')}
        </Button>
      </div>
      <label className="flex items-center gap-2">
        <Checkbox
          id="external-map-enabled"
          checked={appSettings.external_map_enabled}
          onCheckedChange={(checked) =>
            onSaveAppSettings({ external_map_enabled: checked === true })
          }
        />
        <span className="text-compact">{t('settings_external_map_enable_label')}</span>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="external-map-source" className="text-compact">
          {t('settings_external_map_source_label')}
        </Label>
        <Select
          fieldSize="xs"
          id="external-map-source"
          value={externalMapSource}
          onChange={(e) => handleSaveExternalMapSource(e.target.value as ExternalMapSource)}
          className="w-auto"
        >
          <option value="meshcore_map">{t('settings_external_map_source_meshcore_map')}</option>
          <option value="analyzer">{t('settings_external_map_source_analyzer')}</option>
        </Select>
      </div>
      <Label htmlFor="external-map-url" className="text-compact">
        {t('settings_external_map_url_label')}
      </Label>
      <Input
        id="external-map-url"
        type="url"
        value={externalMapUrl}
        placeholder="https://meshcore-analyzer.eu/api/nodes"
        onChange={(e) => setExternalMapUrl(e.target.value)}
        onBlur={handleSaveExternalMapUrl}
        className="font-mono text-xs"
      />
      <div className="flex items-center gap-2">
        <Label htmlFor="external-map-interval" className="text-compact">
          {t('settings_external_map_interval_label')}
        </Label>
        <Input
          id="external-map-interval"
          type="number"
          min={0}
          max={168}
          value={externalMapInterval}
          onChange={(e) => setExternalMapInterval(e.target.value)}
          onBlur={handleSaveExternalMapInterval}
          className="w-20 text-xs"
        />
      </div>
      <p className="text-compact text-muted-foreground">
        {externalMapStatus && externalMapStatus.last_synced_at
          ? t('settings_external_map_status', {
              count: externalMapStatus.count,
              when: formatDateTime(new Date(externalMapStatus.last_synced_at * 1000), {
                year: 'numeric',
                month: 'numeric',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
                second: '2-digit',
              }),
            })
          : t('settings_external_map_never_synced')}
      </p>
      <p className="text-compact text-muted-foreground">{t('settings_external_map_desc')}</p>
    </div>
  );
}

import { useState, useEffect } from 'react';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Button } from '../ui/button';
import { toast } from '../ui/sonner';
import { Checkbox } from '../ui/checkbox';
import { useT } from '../../i18n';
import { api } from '../../api';
import { formatDateTime } from '../../utils/dateTimeFormat';
import type { AppSettings, AppSettingsUpdate, ExternalMapSource } from '../../types';
import { markSettingsSaveErrorHandled } from '../../utils/settingsSaveError';
import { Select } from '../ui/select';

type ExternalMapCacheStatus = {
  count: number;
  last_synced_at: number | null;
  source_url: string | null;
};

/** Host of the URL the cached nodes came from, or null when it cannot be read. */
function sourceHost(url: string | null): string | null {
  try {
    return url ? new URL(url).host || null : null;
  } catch {
    return null;
  }
}

/**
 * The External map block: node source (MeshCore map by default, or an analyzer
 * with its node list URL), auto-sync interval (saved on blur) and Sync now.
 * Needs app settings only, so it works without a connected radio.
 */
export function ExternalMapSyncSettings({
  appSettings,
  onSaveAppSettings,
}: {
  appSettings: AppSettings;
  onSaveAppSettings: (update: AppSettingsUpdate) => Promise<void>;
}) {
  const t = useT();
  const [externalMapUrl, setExternalMapUrl] = useState('');
  const [externalMapInterval, setExternalMapInterval] = useState('');
  const [externalMapSyncing, setExternalMapSyncing] = useState(false);
  const [externalMapStatus, setExternalMapStatus] = useState<ExternalMapCacheStatus | null>(null);

  // Load the cache status (node count + last sync) once. Best effort: a failure
  // here must never break the settings panel.
  useEffect(() => {
    let cancelled = false;
    try {
      api
        .getExternalMapStatus()
        .then((s) => {
          if (!cancelled)
            setExternalMapStatus({
              count: s.count,
              last_synced_at: s.last_synced_at,
              source_url: s.source_url,
            });
        })
        .catch(() => {});
    } catch {
      // getExternalMapStatus unavailable; leave status unloaded.
    }
    return () => {
      cancelled = true;
    };
  }, []);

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

  const handleResetExternalMapSource = async () => {
    try {
      await onSaveAppSettings({ external_map_source: 'meshcore_map', external_map_sync_url: '' });
    } catch (err) {
      markSettingsSaveErrorHandled(err);
      toast.error(t('settings_external_map_save_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const cachedFrom = sourceHost(externalMapStatus?.source_url ?? null);
  const lastSynced = externalMapStatus?.last_synced_at
    ? formatDateTime(new Date(externalMapStatus.last_synced_at * 1000), {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  const handleSyncExternalMap = async () => {
    setExternalMapSyncing(true);
    try {
      const res = await api.syncExternalMap();
      setExternalMapStatus({
        count: res.count,
        last_synced_at: res.synced_at,
        source_url: res.source_url,
      });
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
        {(externalMapSource !== 'meshcore_map' || appSettings.external_map_sync_url) && (
          <Button type="button" variant="ghost" size="sm" onClick={handleResetExternalMapSource}>
            {t('settings_reset_to_default')}
          </Button>
        )}
      </div>
      {externalMapSource === 'analyzer' ? (
        <>
          <Label htmlFor="external-map-url" className="text-compact">
            {t('settings_external_map_url_label')}
          </Label>
          <Input
            id="external-map-url"
            type="url"
            value={externalMapUrl}
            placeholder="https://analyzer.example.org/api/nodes"
            onChange={(e) => setExternalMapUrl(e.target.value)}
            onBlur={handleSaveExternalMapUrl}
            className="font-mono text-xs"
          />
          <p className="text-compact text-muted-foreground">
            {t('settings_external_map_analyzer_desc')}
          </p>
        </>
      ) : (
        <p className="text-compact text-muted-foreground">
          {t('settings_external_map_meshcore_map_desc')}
        </p>
      )}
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
        {externalMapStatus && lastSynced
          ? cachedFrom
            ? t('settings_external_map_status_from', {
                count: externalMapStatus.count,
                source: cachedFrom,
                when: lastSynced,
              })
            : t('settings_external_map_status', {
                count: externalMapStatus.count,
                when: lastSynced,
              })
          : t('settings_external_map_never_synced')}
      </p>
      <p className="text-compact text-muted-foreground">{t('settings_external_map_desc')}</p>
    </div>
  );
}

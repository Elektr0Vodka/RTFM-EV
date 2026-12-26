import { useState, useEffect, useMemo, useRef } from 'react';
import { Download, MapPinned, Upload } from 'lucide-react';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Button } from '../ui/button';
import { downloadBlob } from '../../utils/download';
import { SettingsBlock } from './SettingsBlock';
import { SettingsScopeBadge } from './SettingsScopeBadge';
import { useSettingsUnsaved } from './settingsUnsavedGuard';
import { Separator } from '../ui/separator';
import { toast } from '../ui/sonner';
import { Checkbox } from '../ui/checkbox';
import { MeshcomodSettings } from './MeshcomodSettings';
import { CompanionFilterSettings } from './CompanionFilterSettings';
import { CompanionCliConsole } from '../CompanionCliConsole';
import { GpsSettings } from './GpsSettings';
import { OpenHopSettings } from './OpenHopSettings';
import { LoadoutDisconnectDialog } from './LoadoutDisconnectDialog';
import { toastChannelsPutBack } from './channelsPutBackToast';
import { RadioIdentitiesSettings } from './RadioIdentitiesSettings';
import { ContactLinkShare } from '../ContactLinkShare';
import { useT } from '../../i18n';
import { useConfirm } from '../ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { api, isAbortError } from '../../api';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { RADIO_PRESETS } from '../../utils/radioPresets';
import { stripRegionScopePrefix } from '../../utils/regionScope';
import { RadioDefaultScope } from './RadioDefaultScope';
import { CatalogRegionsDialog } from '../CatalogRegionsDialog';
import { formatContactShare } from '../../utils/chatEntities';
import { allDutchScopes } from '../../lib/dutchGeo';
import type {
  AppSettings,
  AppSettingsUpdate,
  ChannelPutBackResult,
  ChannelSet,
  HealthStatus,
  RadioContactOccupancy,
  RadioAdvertMode,
  RadioConfig,
  RadioConfigUpdate,
  RadioPresetEntry,
  RadioPresetsStore,
} from '../../types';
import { markSettingsSaveErrorHandled } from '../../utils/settingsSaveError';
import { Select } from '../ui/select';
import { Textarea } from '../ui/textarea';
import { RadioDetailsCollapsible } from './radio/RadioDetailsCollapsible';
import { RadioAdvertisingSettings } from './radio/RadioAdvertisingSettings';

/**
 * Stands in for the radio's settings while no radio is connected, so the
 * blocks that only use server settings can still be shown (disabled). The
 * blocks that read the radio itself are left out then.
 */
const NO_RADIO_CONFIG: RadioConfig = {
  public_key: '',
  name: '',
  lat: 0,
  lon: 0,
  tx_power: 0,
  max_tx_power: 0,
  radio: { freq: 0, bw: 0, sf: 0, cr: 0 },
  path_hash_mode: 0,
  path_hash_mode_supported: false,
};

export function SettingsRadioSection({
  config: connectedConfig,
  health,
  appSettings,
  pageMode,
  onSave,
  onSaveAppSettings,
  onSetPrivateKey,
  onReboot,
  onDisconnect,
  onReconnect,
  onAdvertise,
  onClose,
  className,
}: {
  /** Null when no radio is connected. */
  config: RadioConfig | null;
  health: HealthStatus | null;
  appSettings: AppSettings;
  pageMode: boolean;
  onSave: (update: RadioConfigUpdate) => Promise<void>;
  onSaveAppSettings: (update: AppSettingsUpdate) => Promise<void>;
  onSetPrivateKey: (key: string) => Promise<void>;
  onReboot: () => Promise<void>;
  onDisconnect: () => Promise<ChannelPutBackResult | null | void>;
  onReconnect: () => Promise<void>;
  onAdvertise: (mode: RadioAdvertMode) => Promise<void>;
  onClose: () => void;
  className?: string;
}) {
  const t = useT();
  const confirm = useConfirm();
  const radioMissing = connectedConfig === null;
  const config = connectedConfig ?? NO_RADIO_CONFIG;
  // Radio config state
  const [name, setName] = useState('');
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const [txPower, setTxPower] = useState('');
  const [freq, setFreq] = useState('');
  const [bw, setBw] = useState('');
  const [sf, setSf] = useState('');
  const [cr, setCr] = useState('');
  const [pathHashMode, setPathHashMode] = useState('0');
  const [advertLocationSource, setAdvertLocationSource] = useState<'off' | 'current'>('current');
  const [multiAcksEnabled, setMultiAcksEnabled] = useState(false);
  const [sendGapDraft, setSendGapDraft] = useState(String(appSettings.send_gap_seconds ?? 5));
  const [telemetryModeBase, setTelemetryModeBase] = useState(0);
  const [telemetryModeLoc, setTelemetryModeLoc] = useState(0);
  const [telemetryModeEnv, setTelemetryModeEnv] = useState(0);
  const [gettingLocation, setGettingLocation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rebooting, setRebooting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Spacing between sends: kept as typed until it is committed (blur or Enter),
  // then clamped to 0-30 whole seconds.
  useEffect(() => {
    setSendGapDraft(String(appSettings.send_gap_seconds ?? 5));
  }, [appSettings.send_gap_seconds]);
  const commitSendGap = () => {
    const parsed = Math.round(Number(sendGapDraft));
    if (sendGapDraft.trim() === '' || !Number.isFinite(parsed)) {
      setSendGapDraft(String(appSettings.send_gap_seconds ?? 5));
      return;
    }
    const clamped = Math.min(30, Math.max(0, parsed));
    setSendGapDraft(String(clamped));
    if (clamped !== appSettings.send_gap_seconds) {
      void onSaveAppSettings({ send_gap_seconds: clamped });
    }
  };

  // Identity state
  const [privateKey, setPrivateKey] = useState('');
  const [identityBusy, setIdentityBusy] = useState(false);
  const [identityRebooting, setIdentityRebooting] = useState(false);
  const [identityError, setIdentityError] = useState<string | null>(null);

  // Flood & advert control state
  const [floodScope, setFloodScope] = useState('');
  const [knownRegions, setKnownRegions] = useState('');
  const [maxRadioContacts, setMaxRadioContacts] = useState('');
  const [contactOccupancy, setContactOccupancy] = useState<RadioContactOccupancy | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .getRadioContactOccupancy(controller.signal)
      .then(setContactOccupancy)
      .catch((err) => {
        if (!isAbortError(err)) setContactOccupancy(null);
      });
    return () => controller.abort();
  }, []);
  const [floodBusy, setFloodBusy] = useState(false);
  const [floodError, setFloodError] = useState<string | null>(null);
  const [regionSyncUrl, setRegionSyncUrl] = useState('');
  const [regionSyncing, setRegionSyncing] = useState(false);

  const [connectionBusy, setConnectionBusy] = useState(false);
  // Loadouts offered before a disconnect (plan 08 slice 3); non-null = prompt open.
  const [disconnectLoadouts, setDisconnectLoadouts] = useState<ChannelSet[] | null>(null);

  useEffect(() => {
    setName(config.name);
    setLat(String(config.lat));
    setLon(String(config.lon));
    setTxPower(String(config.tx_power));
    setFreq(String(config.radio.freq));
    setBw(String(config.radio.bw));
    setSf(String(config.radio.sf));
    setCr(String(config.radio.cr));
    setPathHashMode(String(config.path_hash_mode));
    setAdvertLocationSource(config.advert_location_source ?? 'current');
    setMultiAcksEnabled(config.multi_acks_enabled ?? false);
    setTelemetryModeBase(config.telemetry_mode_base ?? 0);
    setTelemetryModeLoc(config.telemetry_mode_loc ?? 0);
    setTelemetryModeEnv(config.telemetry_mode_env ?? 0);
  }, [config]);

  useEffect(() => {
    setFloodScope(stripRegionScopePrefix(appSettings.flood_scope));
    setKnownRegions((appSettings.known_regions ?? []).join('\n'));
    setMaxRadioContacts(String(appSettings.max_radio_contacts));
    setRegionSyncUrl(appSettings.region_sync_url ?? '');
  }, [appSettings]);

  // The preset dropdown is driven by this list: the built-in RADIO_PRESETS by
  // default, or the list last synced from the official MeshCore presets API.
  const [presetList, setPresetList] = useState<RadioPresetEntry[]>(RADIO_PRESETS);
  const [presetSyncedAt, setPresetSyncedAt] = useState<number | null>(null);
  const [presetInfo, setPresetInfo] = useState('');
  const [presetSyncing, setPresetSyncing] = useState(false);
  const [presetError, setPresetError] = useState<string | null>(null);

  const applyPresetStore = (store: RadioPresetsStore) => {
    if (store.synced_at !== null && store.entries.length > 0) {
      setPresetList(store.entries);
      setPresetSyncedAt(store.synced_at);
      setPresetInfo(store.info_message);
    } else {
      // Never synced (or reset): fall back to the bundled built-in presets.
      setPresetList(RADIO_PRESETS);
      setPresetSyncedAt(null);
      setPresetInfo('');
    }
  };

  useEffect(() => {
    let cancelled = false;
    api
      .getRadioPresets()
      .then((store) => {
        if (!cancelled) applyPresetStore(store);
      })
      .catch(() => {
        // Keep the built-in list if the backend is unreachable.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSyncPresets = async () => {
    setPresetSyncing(true);
    setPresetError(null);
    try {
      applyPresetStore(await api.syncRadioPresets());
    } catch (err) {
      setPresetError(err instanceof Error ? err.message : t('settings_radio_presets_sync_failed'));
    } finally {
      setPresetSyncing(false);
    }
  };

  const handleResetPresets = async () => {
    setPresetError(null);
    try {
      applyPresetStore(await api.resetRadioPresets());
    } catch (err) {
      setPresetError(err instanceof Error ? err.message : t('settings_radio_presets_reset_failed'));
    }
  };

  const currentPreset = useMemo(() => {
    const freqNum = parseFloat(freq);
    const bwNum = parseFloat(bw);
    const sfNum = parseInt(sf, 10);
    const crNum = parseInt(cr, 10);

    for (const preset of presetList) {
      if (
        preset.freq === freqNum &&
        preset.bw === bwNum &&
        preset.sf === sfNum &&
        preset.cr === crNum
      ) {
        return preset.name;
      }
    }
    return 'custom';
  }, [freq, bw, sf, cr, presetList]);

  const handlePresetChange = (presetName: string) => {
    if (presetName === 'custom') return;
    const preset = presetList.find((p) => p.name === presetName);
    if (preset) {
      setFreq(String(preset.freq));
      setBw(String(preset.bw));
      setSf(String(preset.sf));
      setCr(String(preset.cr));
    }
  };

  const handleGetLocation = () => {
    if (!navigator.geolocation) {
      toast.error(t('settings_radio_toast_geo_not_supported_title'), {
        description: t('settings_radio_toast_geo_not_supported_desc'),
      });
      return;
    }

    setGettingLocation(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLat(position.coords.latitude.toFixed(6));
        setLon(position.coords.longitude.toFixed(6));
        setGettingLocation(false);
        toast.success(t('settings_radio_toast_location_updated'));
      },
      (err) => {
        setGettingLocation(false);
        toast.error(t('settings_radio_toast_failed_get_location'), {
          description: err.message,
        });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const buildUpdate = (): RadioConfigUpdate | null => {
    const parsedLat = parseFloat(lat);
    const parsedLon = parseFloat(lon);
    const parsedTxPower = parseInt(txPower, 10);
    const parsedFreq = parseFloat(freq);
    const parsedBw = parseFloat(bw);
    const parsedSf = parseInt(sf, 10);
    const parsedCr = parseInt(cr, 10);

    if (
      [parsedLat, parsedLon, parsedTxPower, parsedFreq, parsedBw, parsedSf, parsedCr].some((v) =>
        isNaN(v)
      )
    ) {
      setError(t('settings_radio_error_numeric_fields'));
      return null;
    }

    const parsedPathHashMode = parseInt(pathHashMode, 10);

    return {
      name,
      lat: parsedLat,
      lon: parsedLon,
      tx_power: parsedTxPower,
      ...(advertLocationSource !== (config.advert_location_source ?? 'current')
        ? { advert_location_source: advertLocationSource }
        : {}),
      ...(multiAcksEnabled !== (config.multi_acks_enabled ?? false)
        ? { multi_acks_enabled: multiAcksEnabled }
        : {}),
      ...(telemetryModeBase !== (config.telemetry_mode_base ?? 0)
        ? { telemetry_mode_base: telemetryModeBase }
        : {}),
      ...(telemetryModeLoc !== (config.telemetry_mode_loc ?? 0)
        ? { telemetry_mode_loc: telemetryModeLoc }
        : {}),
      ...(telemetryModeEnv !== (config.telemetry_mode_env ?? 0)
        ? { telemetry_mode_env: telemetryModeEnv }
        : {}),
      radio: {
        freq: parsedFreq,
        bw: parsedBw,
        sf: parsedSf,
        cr: parsedCr,
      },
      ...(config.path_hash_mode_supported &&
      !isNaN(parsedPathHashMode) &&
      parsedPathHashMode !== config.path_hash_mode
        ? { path_hash_mode: parsedPathHashMode }
        : {}),
    };
  };

  const handleSave = async () => {
    setError(null);
    const update = buildUpdate();
    if (!update) return;

    setBusy(true);
    try {
      await onSave(update);
      toast.success(t('settings_radio_toast_config_saved'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('settings_radio_failed_to_save'));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAndReboot = async () => {
    setError(null);
    const update = buildUpdate();
    if (!update) return;
    const ok = await confirm({
      description: t('settings_radio_confirm_save_reboot'),
      destructive: true,
    });
    if (!ok) return;

    setBusy(true);
    try {
      await onSave(update);
      toast.success(t('settings_radio_toast_config_saved_rebooting'));
      setRebooting(true);
      await onReboot();
      if (!pageMode) {
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('settings_radio_failed_to_save'));
    } finally {
      setRebooting(false);
      setBusy(false);
    }
  };

  const handleSetPrivateKey = async () => {
    if (!privateKey.trim()) {
      setIdentityError(t('settings_radio_private_key_required'));
      return;
    }
    const ok = await confirm({
      description: t('settings_radio_confirm_set_private_key'),
      destructive: true,
    });
    if (!ok) return;
    setIdentityError(null);
    setIdentityBusy(true);

    try {
      await onSetPrivateKey(privateKey.trim());
      setPrivateKey('');
      toast.success(t('settings_radio_toast_private_key_set_rebooting'));
      setIdentityRebooting(true);
      await onReboot();
      if (!pageMode) {
        onClose();
      }
    } catch (err) {
      setIdentityError(
        err instanceof Error ? err.message : t('settings_radio_failed_set_private_key')
      );
    } finally {
      setIdentityRebooting(false);
      setIdentityBusy(false);
    }
  };

  const handleSaveFloodSettings = async () => {
    setFloodError(null);
    setFloodBusy(true);

    try {
      const update: AppSettingsUpdate = {};
      if (floodScope !== stripRegionScopePrefix(appSettings.flood_scope)) {
        update.flood_scope = floodScope;
      }
      // Known regions: one per line (commas also accepted), trimmed, blanks dropped.
      const parsedRegions = knownRegions
        .split(/[\n,]/)
        .map((r) => r.trim())
        .filter((r) => r.length > 0);
      if (JSON.stringify(parsedRegions) !== JSON.stringify(appSettings.known_regions ?? [])) {
        update.known_regions = parsedRegions;
      }
      const newMaxRadioContacts = parseInt(maxRadioContacts, 10);
      if (!isNaN(newMaxRadioContacts) && newMaxRadioContacts !== appSettings.max_radio_contacts) {
        update.max_radio_contacts = newMaxRadioContacts;
      }
      if (Object.keys(update).length > 0) {
        await onSaveAppSettings(update);
      }
      toast.success(t('settings_radio_toast_settings_saved'));
    } catch (err) {
      markSettingsSaveErrorHandled(err);
      setFloodError(err instanceof Error ? err.message : t('settings_radio_failed_to_save'));
    } finally {
      setFloodBusy(false);
    }
  };

  const [dutchSeeding, setDutchSeeding] = useState(false);
  const [catalogRegionsOpen, setCatalogRegionsOpen] = useState(false);

  // Community region catalog picker: same path as the Dutch seed below. Merge
  // the ticked codes into known_regions (existing names stay), persist, then
  // backfill stored messages. Throws so the dialog can show the error.
  const handleAddCatalogRegions = async (codes: string[]) => {
    const existing = knownRegions
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const seen = new Set(existing.map((s) => s.toLowerCase()));
    const additions = codes.filter((c) => !seen.has(c.toLowerCase()));
    if (additions.length === 0) {
      toast.info(t('settings_radio_toast_regions_already_listed'));
      return;
    }
    const merged = [...existing, ...additions];
    setKnownRegions(merged.join('\n'));
    await onSaveAppSettings({ known_regions: merged });
    const result = await api.backfillRegions();
    toast.success(t('catalog_regions_added', { count: additions.length, named: result.named }));
  };

  // One-click offline seed: merge the bundled Dutch flood-scope names into
  // known_regions, persist immediately (so ingest resolves new packets), then
  // backfill stored messages so their region pills fill in too. Verified: this
  // network's transport codes resolve to the national "nl" scope.
  const handleSeedDutchScopes = async () => {
    setDutchSeeding(true);
    try {
      const existing = knownRegions
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const seen = new Set(existing.map((s) => s.toLowerCase()));
      const additions = allDutchScopes().filter((s) => !seen.has(s.toLowerCase()));
      const merged = [...existing, ...additions];
      setKnownRegions(merged.join('\n'));
      await onSaveAppSettings({ known_regions: merged });
      const result = await api.backfillRegions();
      toast.success(
        t('settings_radio_toast_dutch_scopes_seeded', {
          added: additions.length,
          named: result.named,
        })
      );
    } catch (err) {
      markSettingsSaveErrorHandled(err);
      toast.error(t('settings_radio_toast_dutch_scopes_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDutchSeeding(false);
    }
  };

  const handleSaveRegionSyncUrl = async () => {
    const trimmed = regionSyncUrl.trim();
    setRegionSyncUrl(trimmed);
    if (trimmed === (appSettings.region_sync_url ?? '')) return;
    try {
      await onSaveAppSettings({ region_sync_url: trimmed });
    } catch (err) {
      markSettingsSaveErrorHandled(err);
      setRegionSyncUrl(appSettings.region_sync_url ?? '');
      toast.error(t('settings_radio_toast_region_sync_url_save_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const handleSyncRegions = async () => {
    if (!regionSyncUrl.trim()) {
      toast.error(t('settings_radio_toast_region_sync_no_url'));
      return;
    }
    setRegionSyncing(true);
    try {
      const { regions } = await api.syncRegions();
      if (regions.length === 0) {
        toast.info(t('settings_radio_toast_region_sync_empty'));
        return;
      }
      // Additive merge into the textarea; the user reviews and persists via
      // Save Messaging Settings.
      const existing = knownRegions
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const seen = new Set(existing.map((s) => s.toLowerCase()));
      const additions = regions.filter((r) => !seen.has(r.toLowerCase()));
      if (additions.length === 0) {
        toast.info(t('settings_radio_toast_regions_already_listed'));
        return;
      }
      setKnownRegions([...existing, ...additions].join('\n'));
      toast.success(t('settings_radio_toast_regions_added', { count: additions.length }));
    } catch (err) {
      toast.error(t('settings_radio_toast_region_sync_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRegionSyncing(false);
    }
  };

  const importInputRef = useRef<HTMLInputElement>(null);
  const [keyImportDialogOpen, setKeyImportDialogOpen] = useState(false);
  const pendingImportRef = useRef<Record<string, unknown> | null>(null);

  const buildConfigProfile = () => ({
    version: 1,
    exported_at: new Date().toISOString(),
    name: config.name,
    lat: config.lat,
    lon: config.lon,
    tx_power: config.tx_power,
    radio: { ...config.radio },
    path_hash_mode: config.path_hash_mode,
    advert_location_source: config.advert_location_source ?? 'current',
    multi_acks_enabled: config.multi_acks_enabled ?? false,
    telemetry_mode_base: config.telemetry_mode_base ?? 0,
    telemetry_mode_loc: config.telemetry_mode_loc ?? 0,
    telemetry_mode_env: config.telemetry_mode_env ?? 0,
  });

  const downloadJson = (profile: object, suffix: string) => {
    const blob = new Blob([JSON.stringify(profile, null, 2)], { type: 'application/json' });
    const safeName = (config.name || 'radio').replace(/[^a-zA-Z0-9_-]/g, '_');
    const timestamp = formatDateTime(new Date(), {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).replace(/[/:, ]+/g, '-');
    downloadBlob(blob, `${safeName}-${suffix}-${timestamp}.json`);
  };

  const handleExportConfig = async () => {
    const profile = buildConfigProfile();
    try {
      const { private_key } = await api.getPrivateKey();
      downloadJson({ ...profile, private_key }, 'config');
      toast.success(t('settings_radio_toast_export_with_key'));
    } catch {
      downloadJson(profile, 'config');
      toast.info(t('settings_radio_toast_export_without_key'), {
        description: t('settings_radio_toast_export_without_key_desc'),
      });
    }
  };

  const validateImportData = (
    data: unknown
  ): data is {
    name: string;
    radio: { freq: number; bw: number; sf: number; cr: number };
    [k: string]: unknown;
  } =>
    typeof data === 'object' &&
    data !== null &&
    'name' in data &&
    typeof (data as Record<string, unknown>).name === 'string' &&
    'radio' in data &&
    typeof (data as Record<string, unknown>).radio === 'object' &&
    (data as Record<string, unknown>).radio !== null &&
    typeof (data as Record<string, Record<string, unknown>>).radio.freq === 'number' &&
    typeof (data as Record<string, Record<string, unknown>>).radio.bw === 'number' &&
    typeof (data as Record<string, Record<string, unknown>>).radio.sf === 'number' &&
    typeof (data as Record<string, Record<string, unknown>>).radio.cr === 'number';

  const populateFormFromImport = (data: Record<string, unknown>) => {
    const radio = data.radio as { freq: number; bw: number; sf: number; cr: number };
    setName(data.name as string);
    if (typeof data.lat === 'number') setLat(String(data.lat));
    if (typeof data.lon === 'number') setLon(String(data.lon));
    if (typeof data.tx_power === 'number') setTxPower(String(data.tx_power));
    setFreq(String(radio.freq));
    setBw(String(radio.bw));
    setSf(String(radio.sf));
    setCr(String(radio.cr));
    if (typeof data.path_hash_mode === 'number') setPathHashMode(String(data.path_hash_mode));
    if (data.advert_location_source === 'off' || data.advert_location_source === 'current')
      setAdvertLocationSource(data.advert_location_source);
    if (typeof data.multi_acks_enabled === 'boolean') setMultiAcksEnabled(data.multi_acks_enabled);
    if (typeof data.telemetry_mode_base === 'number')
      setTelemetryModeBase(data.telemetry_mode_base);
    if (typeof data.telemetry_mode_loc === 'number') setTelemetryModeLoc(data.telemetry_mode_loc);
    if (typeof data.telemetry_mode_env === 'number') setTelemetryModeEnv(data.telemetry_mode_env);
  };

  const buildUpdateFromImport = (data: Record<string, unknown>): RadioConfigUpdate => {
    const radio = data.radio as { freq: number; bw: number; sf: number; cr: number };
    const update: RadioConfigUpdate = {
      name: data.name as string,
      lat: typeof data.lat === 'number' ? data.lat : config.lat,
      lon: typeof data.lon === 'number' ? data.lon : config.lon,
      tx_power: typeof data.tx_power === 'number' ? (data.tx_power as number) : config.tx_power,
      radio,
    };
    if (data.advert_location_source === 'off' || data.advert_location_source === 'current')
      update.advert_location_source = data.advert_location_source;
    if (typeof data.multi_acks_enabled === 'boolean')
      update.multi_acks_enabled = data.multi_acks_enabled;
    if (typeof data.telemetry_mode_base === 'number')
      update.telemetry_mode_base = data.telemetry_mode_base as number;
    if (typeof data.telemetry_mode_loc === 'number')
      update.telemetry_mode_loc = data.telemetry_mode_loc as number;
    if (typeof data.telemetry_mode_env === 'number')
      update.telemetry_mode_env = data.telemetry_mode_env as number;
    if (config.path_hash_mode_supported && typeof data.path_hash_mode === 'number')
      update.path_hash_mode = data.path_hash_mode as number;
    return update;
  };

  // Translated title first; what the browser or server said follows as the detail.
  const importErrorText = (err: unknown) => {
    const title = t('settings_radio_failed_import_config');
    return err instanceof Error ? `${title}: ${err.message}` : title;
  };

  const applyImport = async (data: Record<string, unknown>) => {
    populateFormFromImport(data);
    const update = buildUpdateFromImport(data);

    setBusy(true);
    setRebooting(true);
    try {
      if (typeof data.private_key === 'string' && data.private_key) {
        await onSetPrivateKey(data.private_key);
        toast.success(t('settings_radio_toast_import_with_key'));
      } else {
        toast.success(t('settings_radio_toast_import_config'));
      }
      await onSave(update);
      await onReboot();
      if (!pageMode) onClose();
    } catch (err) {
      setError(importErrorText(err));
    } finally {
      setRebooting(false);
      setBusy(false);
    }
  };

  const handleImportConfig = async (file: File) => {
    try {
      const text = await file.text();
      const data = JSON.parse(text);

      if (!validateImportData(data)) {
        toast.error(t('settings_radio_toast_invalid_config_title'), {
          description: t('settings_radio_toast_invalid_config_desc'),
        });
        return;
      }

      if (typeof data.private_key === 'string' && data.private_key) {
        // Private key present - show warning dialog before applying
        pendingImportRef.current = data;
        setKeyImportDialogOpen(true);
      } else {
        await applyImport(data);
      }
    } catch (err) {
      setError(importErrorText(err));
    } finally {
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  const handleConfirmKeyImport = async () => {
    setKeyImportDialogOpen(false);
    const data = pendingImportRef.current;
    pendingImportRef.current = null;
    if (data) await applyImport(data);
  };

  const radioState =
    health?.radio_state ?? (health?.radio_initializing ? 'initializing' : 'disconnected');
  const connectionActionLabel =
    radioState === 'paused'
      ? t('common_reconnect')
      : radioState === 'connected' || radioState === 'initializing'
        ? t('settings_radio_disconnect')
        : t('settings_radio_stop_trying');

  const connectionStatusLabel =
    radioState === 'connected'
      ? health?.connection_info || t('settings_radio_status_connected')
      : radioState === 'initializing'
        ? t('settings_radio_status_initializing', {
            info: health?.connection_info || t('settings_radio_status_radio_fallback'),
          })
        : radioState === 'connecting'
          ? health?.connection_info
            ? t('settings_radio_status_connecting_to', { info: health.connection_info })
            : t('settings_radio_status_connecting')
          : radioState === 'paused'
            ? health?.connection_info
              ? t('settings_radio_status_paused_with_info', { info: health.connection_info })
              : t('settings_radio_status_paused')
            : t('settings_radio_status_not_connected');

  const deviceInfoLabel = useMemo(() => {
    const info = health?.radio_device_info;
    if (!info) {
      return null;
    }

    const model = info.model?.trim() || null;
    const firmwareParts = [info.firmware_build?.trim(), info.firmware_version?.trim()].filter(
      (value): value is string => Boolean(value)
    );
    const capacityParts = [
      typeof info.max_contacts === 'number'
        ? t('settings_radio_contacts_suffix', { n: info.max_contacts })
        : null,
      typeof info.max_channels === 'number'
        ? t('settings_radio_channels_suffix', { n: info.max_channels })
        : null,
    ].filter((value): value is string => value !== null);

    if (!model && firmwareParts.length === 0 && capacityParts.length === 0) {
      return null;
    }

    let label = model ?? t('settings_radio_device_label_fallback');
    if (firmwareParts.length > 0) {
      label = t('settings_radio_device_running', { label, firmware: firmwareParts.join('/') });
    }
    if (capacityParts.length > 0) {
      label = t('settings_radio_device_capacity_suffix', {
        label,
        capacity: capacityParts.join(', '),
      });
    }
    return label;
  }, [health?.radio_device_info, t]);

  const runConnectionAction = async (action: 'reconnect' | 'disconnect') => {
    setConnectionBusy(true);
    try {
      if (action === 'reconnect') {
        await onReconnect();
        toast.success(t('settings_radio_toast_reconnect_requested'));
      } else {
        const putBack = await onDisconnect();
        toast.success(t('settings_radio_toast_connection_paused'));
        toastChannelsPutBack(putBack ?? null, t);
      }
    } catch (err) {
      toast.error(t('settings_radio_toast_connection_change_failed'), {
        description:
          err instanceof Error ? err.message : t('settings_radio_toast_check_connection_retry'),
      });
    } finally {
      setConnectionBusy(false);
    }
  };

  const handleConnectionAction = async () => {
    if (radioState === 'paused') {
      await runConnectionAction('reconnect');
      return;
    }
    // Offer a loadout only while the radio is connected and at least one exists.
    if (radioState === 'connected') {
      let loadouts: ChannelSet[] = [];
      try {
        loadouts = (await api.getChannelSets()) ?? [];
      } catch {
        // No loadout list: disconnect as before.
      }
      if (loadouts.length > 0) {
        setDisconnectLoadouts(loadouts);
        return;
      }
    }
    await runConnectionAction('disconnect');
  };

  // Unsaved edits, for the guard when leaving the section. The send gap and the
  // blur-saved URLs are left out: they save as soon as the field is left.
  const configDirty =
    name !== config.name ||
    lat !== String(config.lat) ||
    lon !== String(config.lon) ||
    txPower !== String(config.tx_power) ||
    freq !== String(config.radio.freq) ||
    bw !== String(config.radio.bw) ||
    sf !== String(config.radio.sf) ||
    cr !== String(config.radio.cr) ||
    pathHashMode !== String(config.path_hash_mode) ||
    advertLocationSource !== (config.advert_location_source ?? 'current') ||
    multiAcksEnabled !== (config.multi_acks_enabled ?? false) ||
    telemetryModeBase !== (config.telemetry_mode_base ?? 0) ||
    telemetryModeLoc !== (config.telemetry_mode_loc ?? 0) ||
    telemetryModeEnv !== (config.telemetry_mode_env ?? 0);
  const messagingDirty =
    floodScope !== stripRegionScopePrefix(appSettings.flood_scope) ||
    knownRegions !== (appSettings.known_regions ?? []).join('\n') ||
    maxRadioContacts !== String(appSettings.max_radio_contacts);
  useSettingsUnsaved('radio-config', configDirty && !busy && !rebooting);
  useSettingsUnsaved('radio-private-key', privateKey.trim() !== '');
  useSettingsUnsaved('radio-messaging', messagingDirty && !floodBusy);

  return (
    <div className={className}>
      {radioMissing && (
        <div className="flex items-center justify-center py-6 text-sm text-muted-foreground">
          {t('settings_radio_unavailable')}
        </div>
      )}
      <SettingsBlock id="radio-connection" hidden={radioMissing}>
        {/* ── Connection ── */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold tracking-tight">
            {t('settings_radio_connection_heading')}
          </h3>
          <div className="flex items-center gap-2">
            <div
              className={`w-2 h-2 rounded-full ${
                radioState === 'connected'
                  ? 'bg-status-connected'
                  : radioState === 'initializing' || radioState === 'connecting'
                    ? 'bg-warning'
                    : 'bg-status-disconnected'
              }`}
            />
            <span
              className={
                radioState === 'paused' || radioState === 'disconnected'
                  ? 'text-muted-foreground'
                  : ''
              }
            >
              {connectionStatusLabel}
            </span>
          </div>
          {deviceInfoLabel && <p className="text-sm text-muted-foreground">{deviceInfoLabel}</p>}

          {health?.radio_stats && <RadioDetailsCollapsible stats={health.radio_stats} />}

          <Button
            type="button"
            variant="outline"
            onClick={handleConnectionAction}
            disabled={connectionBusy}
            className="w-full"
          >
            {connectionBusy ? `${connectionActionLabel}...` : connectionActionLabel}
          </Button>
          <LoadoutDisconnectDialog
            sets={disconnectLoadouts}
            defaultSetId={appSettings.channels_put_back_set}
            putsBack={appSettings.channels_put_back && !appSettings.channels_kept}
            onCancel={() => setDisconnectLoadouts(null)}
            onDisconnect={() => {
              setDisconnectLoadouts(null);
              void runConnectionAction('disconnect');
            }}
          />
          <p className="text-compact text-muted-foreground">
            {t('settings_radio_disconnect_note')}
          </p>
        </div>
      </SettingsBlock>

      <SettingsBlock id="radio-identity" hidden={radioMissing}>
        {/* ── Identity ── */}
        <div className="space-y-2">
          <h3 className="text-base font-semibold tracking-tight">
            {t('settings_radio_identity_heading')}
          </h3>
        </div>

        <div className="space-y-2">
          <Label htmlFor="name">{t('settings_radio_name_label')}</Label>
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>

        <div className="space-y-2">
          <Label htmlFor="public-key">{t('common_public_key')}</Label>
          <Input id="public-key" value={config.public_key} disabled className="font-mono text-xs" />
        </div>

        <ContactLinkShare
          key={config.public_key}
          load={() => api.getOwnContactUri()}
          shareTag={formatContactShare(
            config.public_key,
            1,
            config.name || config.public_key.slice(0, 8)
          )}
        />

        <div className="space-y-2">
          <Label htmlFor="private-key">{t('settings_radio_private_key_label')}</Label>
          <Input
            id="private-key"
            type="password"
            autoComplete="off"
            value={privateKey}
            onChange={(e) => setPrivateKey(e.target.value)}
            placeholder={t('settings_radio_private_key_placeholder')}
          />
          <Button
            onClick={handleSetPrivateKey}
            disabled={identityBusy || identityRebooting || !privateKey.trim()}
            className="w-full border-destructive/50 text-destructive hover:bg-destructive/10"
            variant="outline"
          >
            {identityBusy || identityRebooting
              ? t('settings_radio_setting_rebooting')
              : t('settings_radio_set_private_key_reboot')}
          </Button>
        </div>

        {identityError && (
          <div className="text-sm text-destructive" role="alert">
            {identityError}
          </div>
        )}
      </SettingsBlock>

      <SettingsBlock id="radio-identities">
        {/* ── Radios (plan 18) ── */}
        <RadioIdentitiesSettings health={health} />
      </SettingsBlock>

      <SettingsBlock id="radio-config" hidden={radioMissing}>
        {/* ── Radio Parameters ── */}
        <div className="space-y-2">
          <h3 className="text-base font-semibold tracking-tight">
            {t('settings_radio_parameters_heading')}
          </h3>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="preset">{t('settings_radio_preset_label')}</Label>
            <div className="flex items-center gap-2">
              {presetSyncedAt !== null && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleResetPresets}
                  disabled={presetSyncing}
                >
                  {t('settings_radio_preset_reset_builtin')}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSyncPresets}
                disabled={presetSyncing}
              >
                {presetSyncing
                  ? t('settings_radio_preset_syncing')
                  : t('settings_radio_preset_sync')}
              </Button>
            </div>
          </div>
          <Select
            id="preset"
            value={currentPreset}
            onChange={(e) => handlePresetChange(e.target.value)}
          >
            <option value="custom">{t('settings_radio_preset_custom')}</option>
            {presetList.map((preset) => (
              <option key={preset.name} value={preset.name}>
                {preset.name}
              </option>
            ))}
          </Select>
          {presetError && (
            <p className="text-sm text-destructive" role="alert">
              {presetError}
            </p>
          )}
          {presetSyncedAt !== null && (
            <p className="text-xs text-muted-foreground">
              {presetInfo ? `${presetInfo} ` : ''}
              {t('settings_radio_presets_synced_count', {
                count: presetList.length,
                date: formatDateTime(new Date(presetSyncedAt * 1000), {
                  year: 'numeric',
                  month: 'numeric',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                  second: '2-digit',
                }),
              })}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="freq">{t('settings_radio_frequency_label')}</Label>
            <Input
              id="freq"
              type="number"
              step="any"
              value={freq}
              onChange={(e) => setFreq(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="bw">{t('settings_radio_bandwidth_label')}</Label>
            <Input
              id="bw"
              type="number"
              step="any"
              value={bw}
              onChange={(e) => setBw(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="sf">{t('settings_radio_spreading_factor_label')}</Label>
            <Input
              id="sf"
              type="number"
              min="7"
              max="12"
              value={sf}
              onChange={(e) => setSf(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="cr">{t('settings_radio_coding_rate_label')}</Label>
            <Input
              id="cr"
              type="number"
              min="5"
              max="8"
              value={cr}
              onChange={(e) => setCr(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="tx-power">{t('settings_radio_tx_power_label')}</Label>
            <Input
              id="tx-power"
              type="number"
              value={txPower}
              onChange={(e) => setTxPower(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="max-tx">{t('settings_radio_max_tx_power_label')}</Label>
            <Input id="max-tx" type="number" value={config.max_tx_power} disabled />
          </div>
        </div>

        {config.path_hash_mode_supported && (
          <div className="space-y-2">
            <Label htmlFor="path-hash-mode">{t('settings_radio_path_hash_mode_label')}</Label>
            <Select
              id="path-hash-mode"
              value={pathHashMode}
              onChange={(e) => setPathHashMode(e.target.value)}
            >
              <option value="0">{t('settings_radio_path_hash_1byte')}</option>
              <option value="1">{t('settings_radio_path_hash_2byte')}</option>
              <option value="2">{t('settings_radio_path_hash_3byte')}</option>
            </Select>
            <div className="rounded-md border border-warning/50 bg-warning/10 p-3 text-xs text-warning">
              <p className="font-semibold mb-1">{t('settings_radio_compat_warning_heading')}</p>
              <p>{t('settings_radio_compat_warning_desc')}</p>
            </div>
          </div>
        )}

        <Separator />

        {/* ── Location ── */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold tracking-tight">
              {t('settings_radio_location_heading')}
            </h3>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleGetLocation}
              disabled={gettingLocation}
            >
              {gettingLocation ? (
                t('settings_radio_getting_location')
              ) : (
                <>
                  <MapPinned className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  {t('settings_radio_use_my_location')}
                </>
              )}
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="lat" className="text-xs text-muted-foreground">
                {t('settings_radio_latitude_label')}
              </Label>
              <Input
                id="lat"
                type="number"
                step="any"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lon" className="text-xs text-muted-foreground">
                {t('settings_radio_longitude_label')}
              </Label>
              <Input
                id="lon"
                type="number"
                step="any"
                value={lon}
                onChange={(e) => setLon(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="advert-location-source">
              {t('settings_radio_advert_location_source_label')}
            </Label>
            <Select
              id="advert-location-source"
              value={advertLocationSource}
              onChange={(e) => setAdvertLocationSource(e.target.value as 'off' | 'current')}
            >
              <option value="off">{t('settings_radio_location_off')}</option>
              <option value="current">{t('settings_radio_location_include')}</option>
            </Select>
            <p className="text-compact text-muted-foreground">
              {t('settings_radio_advert_location_desc')}
            </p>
          </div>
        </div>

        <Separator />

        {/* ── Telemetry Sharing ── */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold tracking-tight">
            {t('settings_radio_telemetry_heading')}
          </h3>
          <p className="text-compact text-muted-foreground">
            {t('settings_radio_telemetry_desc', {
              deny: t('settings_radio_telemetry_deny'),
              perContact: t('settings_radio_telemetry_per_contact'),
              allowAll: t('settings_radio_telemetry_allow_all'),
            })}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="telemetry-mode-base" className="text-sm">
                {t('settings_radio_telemetry_base_label')}
              </Label>
              <Select
                fieldSize="sm"
                id="telemetry-mode-base"
                value={telemetryModeBase}
                onChange={(e) => setTelemetryModeBase(Number(e.target.value))}
                className="px-3"
              >
                <option value={0}>{t('settings_radio_telemetry_deny')}</option>
                <option value={1}>{t('settings_radio_telemetry_per_contact')}</option>
                <option value={2}>{t('settings_radio_telemetry_allow_all')}</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="telemetry-mode-loc" className="text-sm">
                {t('settings_radio_telemetry_location_label')}
              </Label>
              <Select
                fieldSize="sm"
                id="telemetry-mode-loc"
                value={telemetryModeLoc}
                onChange={(e) => setTelemetryModeLoc(Number(e.target.value))}
                className="px-3"
              >
                <option value={0}>{t('settings_radio_telemetry_deny')}</option>
                <option value={1}>{t('settings_radio_telemetry_per_contact')}</option>
                <option value={2}>{t('settings_radio_telemetry_allow_all')}</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="telemetry-mode-env" className="text-sm">
                {t('settings_radio_telemetry_env_label')}
              </Label>
              <Select
                fieldSize="sm"
                id="telemetry-mode-env"
                value={telemetryModeEnv}
                onChange={(e) => setTelemetryModeEnv(Number(e.target.value))}
                className="px-3"
              >
                <option value={0}>{t('settings_radio_telemetry_deny')}</option>
                <option value={1}>{t('settings_radio_telemetry_per_contact')}</option>
                <option value={2}>{t('settings_radio_telemetry_allow_all')}</option>
              </Select>
            </div>
          </div>
        </div>

        {error && (
          <div className="text-sm text-destructive" role="alert">
            {error}
          </div>
        )}

        <div className="flex gap-2">
          <Button
            onClick={handleSave}
            disabled={busy || rebooting}
            variant="outline"
            className="flex-1"
          >
            {busy && !rebooting
              ? t('settings_radio_saving')
              : t('settings_radio_save_config_button')}
          </Button>
          <Button onClick={handleSaveAndReboot} disabled={busy || rebooting} className="flex-1">
            {rebooting
              ? t('settings_radio_rebooting')
              : t('settings_radio_save_config_reboot_button')}
          </Button>
        </div>
        <p className="text-compact text-muted-foreground">{t('settings_radio_reboot_note')}</p>

        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleExportConfig} className="flex-1">
            <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {t('settings_radio_export_config_button')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => importInputRef.current?.click()}
            disabled={busy || rebooting}
            className="flex-1"
          >
            <Upload className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {t('settings_radio_import_reboot_button')}
          </Button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleImportConfig(file);
            }}
          />
        </div>
        <p className="text-compact text-muted-foreground">
          {t('settings_radio_export_import_note')}
        </p>
      </SettingsBlock>

      <SettingsBlock id="radio-messaging" needsRadio={radioMissing}>
        {/* ── Messaging ── */}
        <div className="space-y-2">
          <h3 className="text-base font-semibold tracking-tight">
            {t('settings_radio_messaging_heading')}
          </h3>
        </div>

        <div className="space-y-2">
          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="multi-acks-enabled"
              checked={multiAcksEnabled}
              onCheckedChange={(checked) => setMultiAcksEnabled(checked === true)}
              className="mt-0.5"
            />
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor="multi-acks-enabled">{t('settings_radio_extra_ack_label')}</Label>
                <SettingsScopeBadge scope="radio" />
              </div>
              <p className="text-compact text-muted-foreground">
                {t('settings_radio_extra_ack_desc')}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="auto-resend-channel"
              checked={appSettings.auto_resend_channel}
              onCheckedChange={(checked) =>
                onSaveAppSettings({ auto_resend_channel: checked === true })
              }
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="auto-resend-channel">{t('settings_radio_auto_resend_label')}</Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_radio_auto_resend_desc')}
              </p>
            </div>
          </div>

          <div className="space-y-1 rounded-md border border-border/60 p-3">
            <Label htmlFor="send-gap-seconds">{t('settings_radio_send_gap_label')}</Label>
            <Input
              id="send-gap-seconds"
              type="number"
              min={0}
              max={30}
              step={1}
              className="w-24"
              value={sendGapDraft}
              onChange={(event) => setSendGapDraft(event.target.value)}
              onBlur={commitSendGap}
              onKeyDown={(event) => {
                if (event.key === 'Enter') commitSendGap();
              }}
            />
            <p className="text-compact text-muted-foreground">
              {t('settings_radio_send_gap_desc')}
            </p>
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="show-mention-ticker"
              checked={appSettings.show_mention_ticker}
              onCheckedChange={(checked) =>
                onSaveAppSettings({ show_mention_ticker: checked === true })
              }
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="show-mention-ticker">
                {t('settings_radio_show_mention_ticker_label')}
              </Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_radio_show_mention_ticker_desc')}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border/60 p-3">
            <Checkbox
              id="auto-add-mentioned-channels"
              checked={appSettings.auto_add_mentioned_channels}
              onCheckedChange={(checked) =>
                onSaveAppSettings({ auto_add_mentioned_channels: checked === true })
              }
              className="mt-0.5"
            />
            <div className="space-y-1">
              <Label htmlFor="auto-add-mentioned-channels">
                {t('settings_radio_auto_add_mentioned_label')}
              </Label>
              <p className="text-compact text-muted-foreground">
                {t('settings_radio_auto_add_mentioned_desc')}
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="flood-scope">{t('settings_radio_flood_scope_label')}</Label>
          <Input
            id="flood-scope"
            value={floodScope}
            onChange={(e) => setFloodScope(e.target.value)}
            placeholder={t('settings_radio_flood_scope_placeholder')}
          />
          <p className="text-compact text-muted-foreground">
            {t('settings_radio_flood_scope_desc')}
          </p>
          <RadioDefaultScope
            connected={health?.radio_connected ?? false}
            appFloodScope={floodScope}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="known-regions">{t('settings_radio_known_regions_label')}</Label>
          <Textarea
            id="known-regions"
            value={knownRegions}
            onChange={(e) => setKnownRegions(e.target.value)}
            rows={4}
            placeholder={t('settings_radio_known_regions_placeholder')}
            spellCheck={false}
            className="flex font-mono"
          />
          <p className="text-compact text-muted-foreground">
            {t('settings_radio_known_regions_desc')}
          </p>

          <div className="space-y-2 rounded-md border border-input bg-muted/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
                {t('settings_radio_region_sync_label')}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSyncRegions}
                disabled={regionSyncing || !regionSyncUrl.trim()}
              >
                {regionSyncing
                  ? t('settings_radio_region_sync_button_loading')
                  : t('settings_radio_region_sync_button')}
              </Button>
            </div>
            <Input
              aria-label={t('settings_radio_region_sync_label')}
              id="region-sync-url"
              type="url"
              value={regionSyncUrl}
              placeholder="https://meshcore-analyzer.eu/api/regions/scopes"
              onChange={(e) => setRegionSyncUrl(e.target.value)}
              onBlur={handleSaveRegionSyncUrl}
              className="font-mono text-xs"
            />
            <p className="text-compact text-muted-foreground">
              {t('settings_radio_region_sync_desc_prefix')}{' '}
              <code className="text-xs">{'{code, name}'}</code>{' '}
              {t('settings_radio_region_sync_desc_suffix')}
            </p>
          </div>

          <div className="space-y-2 rounded-md border border-input bg-muted/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
                {t('catalog_regions_label')}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCatalogRegionsOpen(true)}
              >
                {t('catalog_regions_open_button')}
              </Button>
            </div>
            <p className="text-compact text-muted-foreground">{t('catalog_regions_desc')}</p>
            {catalogRegionsOpen && (
              <CatalogRegionsDialog
                onClose={() => setCatalogRegionsOpen(false)}
                knownRegions={
                  new Set(
                    knownRegions
                      .split(/[\n,]/)
                      .map((s) => s.trim().toLowerCase())
                      .filter(Boolean)
                  )
                }
                onAdd={handleAddCatalogRegions}
              />
            )}
          </div>

          <div className="space-y-2 rounded-md border border-input bg-muted/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
                {t('settings_radio_dutch_scopes_label')}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSeedDutchScopes}
                disabled={dutchSeeding}
              >
                {dutchSeeding
                  ? t('settings_radio_dutch_scopes_button_loading')
                  : t('settings_radio_dutch_scopes_button')}
              </Button>
            </div>
            <p className="text-compact text-muted-foreground">
              {t('settings_radio_dutch_scopes_desc')}
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="max-contacts">{t('settings_radio_max_contacts_label')}</Label>
          <Input
            id="max-contacts"
            type="number"
            min="1"
            max="1000"
            value={maxRadioContacts}
            onChange={(e) => setMaxRadioContacts(e.target.value)}
          />
          <p className="text-compact text-muted-foreground">
            {t('settings_radio_max_contacts_desc')}
          </p>
          {health?.radio_device_info?.max_contacts != null &&
            Number(maxRadioContacts) > health.radio_device_info.max_contacts && (
              <p className="text-xs text-warning">
                {t('settings_radio_max_contacts_warning', {
                  n: health.radio_device_info.max_contacts,
                })}
              </p>
            )}
          {contactOccupancy && (
            <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-compact">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{t('settings_radio_occupancy_label')}</span>
                <span className="font-medium tabular-nums">
                  {t('settings_radio_occupancy_count', {
                    used: contactOccupancy.selected_count,
                    total: contactOccupancy.effective_capacity,
                  })}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {t('settings_radio_occupancy_desc', {
                  refill: contactOccupancy.refill_target,
                  offload: contactOccupancy.full_sync_trigger,
                })}
              </p>
            </div>
          )}
        </div>

        {floodError && (
          <div className="text-sm text-destructive" role="alert">
            {floodError}
          </div>
        )}

        <Button onClick={handleSaveFloodSettings} disabled={floodBusy} className="w-full">
          {floodBusy ? t('settings_radio_saving') : t('settings_radio_save_messaging_button')}
        </Button>
      </SettingsBlock>

      <SettingsBlock id="radio-advertising" needsRadio={radioMissing}>
        {/* ── Advertising & Discovery ── */}
        <RadioAdvertisingSettings
          appSettings={appSettings}
          health={health}
          onSaveAppSettings={onSaveAppSettings}
          onAdvertise={onAdvertise}
        />
      </SettingsBlock>

      <SettingsBlock id="radio-firmware" hidden={radioMissing}>
        <MeshcomodSettings health={health} />
        <CompanionFilterSettings health={health} />
        {health?.radio_connected && (
          <div className="space-y-2">
            <Separator />
            <h3 className="text-sm font-medium">{t('settings_radio_cli_heading')}</h3>
            <CompanionCliConsole
              target={{ kind: 'radio' }}
              cliSupported={!!health.radio_device_info?.cli_supported}
              meshcomod={!!health.radio_device_info?.is_meshcomod}
            />
          </div>
        )}
        <GpsSettings health={health} />
      </SettingsBlock>

      <SettingsBlock id="radio-openhop-link" needsRadio={radioMissing}>
        <OpenHopSettings
          health={health}
          appSettings={appSettings}
          onSaveAppSettings={onSaveAppSettings}
        />
      </SettingsBlock>

      {/* ── Private Key Import Warning ── */}
      <Dialog
        open={keyImportDialogOpen}
        onOpenChange={(open) => {
          setKeyImportDialogOpen(open);
          if (!open) pendingImportRef.current = null;
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('settings_radio_import_key_dialog_title')}</DialogTitle>
            <DialogDescription>{t('settings_radio_import_key_dialog_desc')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setKeyImportDialogOpen(false);
                pendingImportRef.current = null;
              }}
            >
              {t('common_cancel')}
            </Button>
            <Button
              onClick={handleConfirmKeyImport}
              className="border-destructive/50 text-destructive hover:bg-destructive/10"
              variant="outline"
            >
              {t('settings_radio_import_key_confirm_button')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

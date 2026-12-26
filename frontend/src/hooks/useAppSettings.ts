import { useState, useCallback, useEffect, useRef } from 'react';
import { api, ApiError } from '../api';
import { takePrefetchOrFetch } from '../prefetch';
import { toast } from '../components/ui/sonner';
import { readLegacyLocalOrders, clearLegacyLocalOrders } from '../utils/sidebarLayout';
import {
  readLegacyHiddenHopWidths,
  clearLegacyHiddenHopWidths,
} from '../utils/messageHopFilterPreference';
import { reportIfUnhandled } from '../utils/settingsSaveError';
import { useT } from '../i18n';
import { receiveSharedSettings } from '../utils/sharedSettings';
import type { AppSettings, AppSettingsUpdate, SharedSettingsPayload } from '../types';
import { nameListed, withoutName } from '../utils/meshNames';

export function useAppSettings() {
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);

  // One-time migration guards
  const hasMigratedRef = useRef(false);
  const hasMigratedOrdersRef = useRef(false);
  const hasMigratedHopWidthsRef = useRef(false);
  // Bumped each time the server confirms a new hop-size or malformed filter, so
  // the app can re-fetch the unread counts the server derives from it.
  const [hiddenHopWidthsVersion, setHiddenHopWidthsVersion] = useState(0);

  const fetchAppSettings = useCallback(async () => {
    try {
      const data = await takePrefetchOrFetch('settings', api.getSettings);
      setAppSettings(data);
    } catch (err) {
      console.error('Failed to fetch app settings:', err);
    }
  }, []);

  // Another browser changed a shared setting (or this one reconnected).
  const applySharedSettings = useCallback((changed: SharedSettingsPayload) => {
    setAppSettings(
      (prev) =>
        prev && {
          ...prev,
          interface_settings: changed.interface_settings,
          sound_events: changed.sound_events,
          mention_sound_volume: changed.mention_sound_volume,
          mention_sound_custom: changed.mention_sound_custom,
        }
    );
  }, []);

  // The theme and the rest of the look are read outside React. An optimistic
  // change of another setting keeps this object, so it cannot bring back an old look.
  const sharedLook = appSettings?.interface_settings;
  useEffect(() => {
    if (sharedLook) receiveSharedSettings(sharedLook);
  }, [sharedLook]);

  // Rejects when the save fails, so callers can revert or show their own
  // message. Most do neither, so the failure is reported here too.
  const handleSaveAppSettings = useCallback(
    async (update: AppSettingsUpdate) => {
      try {
        await api.updateSettings(update);
      } catch (err) {
        console.error('Failed to save app settings:', err);
        // Show what the server really holds, not the value that was not saved.
        await fetchAppSettings();
        // Scheduled right before the rethrow, so the caller's catch runs first.
        reportIfUnhandled(err, () =>
          toast.error(t('settings_save_failed'), {
            description: err instanceof Error ? err.message : t('error_unknown'),
          })
        );
        throw err;
      }
      await fetchAppSettings();
    },
    [fetchAppSettings, t]
  );

  // Chat "Hide by hop size" filter. Optimistic so the message list reacts at
  // once; the server copy drives unread counts and Web Push.
  const handleSetHiddenHopWidths = useCallback(async (widths: number[]) => {
    const next = [...new Set(widths)].sort();
    setAppSettings((prev) => (prev ? { ...prev, hidden_hop_widths: next } : prev));
    try {
      setAppSettings(await api.updateSettings({ hidden_hop_widths: next }));
      setHiddenHopWidthsVersion((v) => v + 1);
    } catch (err) {
      console.error('Failed to save hop-size filter:', err);
      try {
        setAppSettings(await api.getSettings());
      } catch {
        // If refetch also fails, leave optimistic state
      }
    }
  }, []);

  // Chat SF filter (0 = messages without stored radio settings). Optimistic
  // like the hop-size filter; shares its version counter for unread refresh.
  const handleSetHiddenRadioSfs = useCallback(async (sfs: number[]) => {
    const next = [...new Set(sfs)].sort((a, b) => a - b);
    setAppSettings((prev) => (prev ? { ...prev, hidden_radio_sfs: next } : prev));
    try {
      setAppSettings(await api.updateSettings({ hidden_radio_sfs: next }));
      setHiddenHopWidthsVersion((v) => v + 1);
    } catch (err) {
      console.error('Failed to save SF filter:', err);
      try {
        setAppSettings(await api.getSettings());
      } catch {
        // If refetch also fails, leave optimistic state
      }
    }
  }, []);

  // Chat "Hide malformed" filter. Optimistic like the hop-size filter; the
  // server copy drives unread counts and Web Push.
  const handleSetHideMalformed = useCallback(async (hide: boolean) => {
    setAppSettings((prev) => (prev ? { ...prev, hide_malformed: hide } : prev));
    try {
      setAppSettings(await api.updateSettings({ hide_malformed: hide }));
      setHiddenHopWidthsVersion((v) => v + 1);
    } catch (err) {
      console.error('Failed to save malformed filter:', err);
      try {
        setAppSettings(await api.getSettings());
      } catch {
        // If refetch also fails, leave optimistic state
      }
    }
  }, []);

  // Chat "Hide by name pattern" filter (`messages.name_filtered`), same pattern.
  const handleSetHideNameFiltered = useCallback(async (hide: boolean) => {
    setAppSettings((prev) => (prev ? { ...prev, hide_name_filtered: hide } : prev));
    try {
      setAppSettings(await api.updateSettings({ hide_name_filtered: hide }));
      setHiddenHopWidthsVersion((v) => v + 1);
    } catch (err) {
      console.error('Failed to save name filter:', err);
      try {
        setAppSettings(await api.getSettings());
      } catch {
        // If refetch also fails, leave optimistic state
      }
    }
  }, []);

  // Chat "Hide spam" filter (Spam Guard's flag), same pattern.
  const handleSetHideSpam = useCallback(async (hide: boolean) => {
    setAppSettings((prev) => (prev ? { ...prev, hide_spam: hide } : prev));
    try {
      setAppSettings(await api.updateSettings({ hide_spam: hide }));
      setHiddenHopWidthsVersion((v) => v + 1);
    } catch (err) {
      console.error('Failed to save spam filter:', err);
      try {
        setAppSettings(await api.getSettings());
      } catch {
        // If refetch also fails, leave optimistic state
      }
    }
  }, []);

  // Chat "Hide duplicates" filter (Spam Guard's duplicate flag), same pattern.
  const handleSetHideDuplicates = useCallback(async (hide: boolean) => {
    setAppSettings((prev) => (prev ? { ...prev, hide_duplicates: hide } : prev));
    try {
      setAppSettings(await api.updateSettings({ hide_duplicates: hide }));
    } catch (err) {
      console.error('Failed to save duplicate filter:', err);
      try {
        setAppSettings(await api.getSettings());
      } catch {
        // If refetch also fails, leave optimistic state
      }
    }
  }, []);

  // Chat "Hide bots" filter (senders on enabled bot lists), same pattern.
  const handleSetHideBots = useCallback(async (hide: boolean) => {
    setAppSettings((prev) => (prev ? { ...prev, hide_bots: hide } : prev));
    try {
      setAppSettings(await api.updateSettings({ hide_bots: hide }));
      setHiddenHopWidthsVersion((v) => v + 1);
    } catch (err) {
      console.error('Failed to save bot filter:', err);
      try {
        setAppSettings(await api.getSettings());
      } catch {
        // If refetch also fails, leave optimistic state
      }
    }
  }, []);

  const handleToggleBlockedKey = useCallback(async (key: string) => {
    const normalizedKey = key.toLowerCase();
    setAppSettings((prev) => {
      if (!prev) return prev;
      const current = prev.blocked_keys ?? [];
      const wasBlocked = current.includes(normalizedKey);
      const optimistic = wasBlocked
        ? current.filter((k) => k !== normalizedKey)
        : [...current, normalizedKey];
      return { ...prev, blocked_keys: optimistic };
    });

    try {
      const updatedSettings = await api.toggleBlockedKey(key);
      setAppSettings(updatedSettings);
    } catch (err) {
      console.error('Failed to toggle blocked key:', err);
      try {
        const settings = await api.getSettings();
        setAppSettings(settings);
      } catch {
        // If refetch also fails, leave optimistic state
      }
      toast.error(tRef.current('toast_blocked_key_update_failed'));
    }
  }, []);

  const handleToggleBlockedName = useCallback(async (name: string) => {
    setAppSettings((prev) => {
      if (!prev) return prev;
      const current = prev.blocked_names ?? [];
      // As the server decides it: blocked when an entry reads like the name.
      const wasBlocked = nameListed(current, name);
      const optimistic = wasBlocked ? withoutName(current, name) : [...current, name];
      return { ...prev, blocked_names: optimistic };
    });

    try {
      const updatedSettings = await api.toggleBlockedName(name);
      setAppSettings(updatedSettings);
    } catch (err) {
      console.error('Failed to toggle blocked name:', err);
      try {
        const settings = await api.getSettings();
        setAppSettings(settings);
      } catch {
        // If refetch also fails, leave optimistic state
      }
      toast.error(tRef.current('toast_blocked_name_update_failed'));
    }
  }, []);

  const handleToggleTrackedTelemetry = useCallback(async (publicKey: string) => {
    const key = publicKey.toLowerCase();
    setAppSettings((prev) => {
      if (!prev) return prev;
      const current = prev.tracked_telemetry_repeaters ?? [];
      const wasTracked = current.includes(key);
      const optimistic = wasTracked ? current.filter((k) => k !== key) : [...current, key];
      return { ...prev, tracked_telemetry_repeaters: optimistic };
    });

    try {
      const result = await api.toggleTrackedTelemetry(publicKey);
      setAppSettings((prev) =>
        prev ? { ...prev, tracked_telemetry_repeaters: result.tracked_telemetry_repeaters } : prev
      );
    } catch (err) {
      console.error('Failed to toggle tracked telemetry:', err);
      try {
        const settings = await api.getSettings();
        setAppSettings(settings);
      } catch {
        // If refetch also fails, leave optimistic state
      }
      toast.error(tRef.current('toast_tracked_telemetry_update_failed'), {
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }, []);

  const handleToggleTrackedTelemetryContact = useCallback(async (publicKey: string) => {
    const key = publicKey.toLowerCase();
    setAppSettings((prev) => {
      if (!prev) return prev;
      const current = prev.tracked_telemetry_contacts ?? [];
      const wasTracked = current.includes(key);
      const optimistic = wasTracked ? current.filter((k) => k !== key) : [...current, key];
      return { ...prev, tracked_telemetry_contacts: optimistic };
    });

    try {
      const result = await api.toggleTrackedTelemetryContact(publicKey);
      setAppSettings((prev) =>
        prev ? { ...prev, tracked_telemetry_contacts: result.tracked_telemetry_contacts } : prev
      );
    } catch (err) {
      console.error('Failed to toggle tracked contact telemetry:', err);
      try {
        const settings = await api.getSettings();
        setAppSettings(settings);
      } catch {
        // If refetch also fails, leave optimistic state
      }
      toast.error(tRef.current('toast_tracked_contact_telemetry_update_failed'), {
        description: err instanceof ApiError ? err.message : undefined,
      });
    }
  }, []);

  // Legacy favorites migration: if pre-server-side favorites exist in
  // localStorage, toggle each one via the existing API and clear the key.
  useEffect(() => {
    if (!appSettings || hasMigratedRef.current) return;
    hasMigratedRef.current = true;

    const FAVORITES_KEY = 'remoteterm-favorites';
    let localFavorites: Array<{ type: 'channel' | 'contact'; id: string }> = [];
    try {
      const stored = localStorage.getItem(FAVORITES_KEY);
      if (stored) localFavorites = JSON.parse(stored);
    } catch {
      // corrupt or unavailable
    }
    if (localFavorites.length === 0) return;

    const migrate = async () => {
      let migrated = 0;
      for (const f of localFavorites) {
        try {
          await api.toggleFavorite(f.type, f.id);
          migrated++;
        } catch {
          // Entity may have been deleted; skip and continue
        }
      }
      localStorage.removeItem(FAVORITES_KEY);
      // Reload so contacts/channels pick up the new favorite flags
      if (migrated > 0) window.location.reload();
    };
    migrate();
  }, [appSettings]);

  // One-time migration: move any pre-server-side sidebar drag orders from
  // localStorage to the backend (reverses the old localStorage-only behaviour).
  // Runs once when settings first load; if the server already has an order, the
  // stale local keys are just cleared.
  useEffect(() => {
    if (!appSettings || hasMigratedOrdersRef.current) return;
    hasMigratedOrdersRef.current = true;

    const serverUnset =
      (appSettings.sidebar_section_order?.length ?? 0) === 0 &&
      (appSettings.sidebar_tool_order?.length ?? 0) === 0;
    if (!serverUnset) {
      clearLegacyLocalOrders();
      return;
    }

    const legacy = readLegacyLocalOrders();
    if (!legacy.section && !legacy.tool) return;

    const update: AppSettingsUpdate = {};
    if (legacy.section) update.sidebar_section_order = legacy.section;
    if (legacy.tool) update.sidebar_tool_order = legacy.tool;

    const migrateOrders = async () => {
      try {
        await api.updateSettings(update);
        await fetchAppSettings();
      } finally {
        clearLegacyLocalOrders();
      }
    };
    void migrateOrders();
  }, [appSettings, fetchAppSettings]);

  // One-time migration: the hop-size filter used to be browser-local. Carry an
  // old local choice to the server when the server has none, then drop the key.
  useEffect(() => {
    if (!appSettings || hasMigratedHopWidthsRef.current) return;
    hasMigratedHopWidthsRef.current = true;

    const legacy = readLegacyHiddenHopWidths();
    if (legacy.length === 0 || (appSettings.hidden_hop_widths?.length ?? 0) > 0) {
      clearLegacyHiddenHopWidths();
      return;
    }
    const migrateHopWidths = async () => {
      try {
        setAppSettings(await api.updateSettings({ hidden_hop_widths: legacy }));
        setHiddenHopWidthsVersion((v) => v + 1);
        clearLegacyHiddenHopWidths();
      } catch (err) {
        // Keep the local key so the next load can retry.
        console.error('Failed to migrate hop-size filter:', err);
      }
    };
    void migrateHopWidths();
  }, [appSettings]);

  return {
    appSettings,
    fetchAppSettings,
    applySharedSettings,
    handleSaveAppSettings,
    handleSetHiddenHopWidths,
    handleSetHiddenRadioSfs,
    handleSetHideMalformed,
    handleSetHideSpam,
    handleSetHideDuplicates,
    handleSetHideBots,
    handleSetHideNameFiltered,
    hiddenHopWidthsVersion,
    handleToggleBlockedKey,
    handleToggleBlockedName,
    handleToggleTrackedTelemetry,
    handleToggleTrackedTelemetryContact,
  };
}

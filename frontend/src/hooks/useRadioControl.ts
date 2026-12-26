import { useState, useCallback, useEffect, useRef } from 'react';
import { api } from '../api';
import { takePrefetchOrFetch } from '../prefetch';
import { toast } from '../components/ui/sonner';
import type {
  HealthStatus,
  RadioAdvertMode,
  RadioConfig,
  RadioConfigUpdate,
  RadioDiscoveryResponse,
  RadioDiscoveryTarget,
  RadioRegionDiscoveryResponse,
} from '../types';
import { useT } from '../i18n';
import { setConnectedRadioKey } from '../utils/repeaterLoginMemory';

export function useRadioControl() {
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [config, setConfig] = useState<RadioConfig | null>(null);
  const [meshDiscovery, setMeshDiscovery] = useState<RadioDiscoveryResponse | null>(null);
  const [meshDiscoveryLoadingTarget, setMeshDiscoveryLoadingTarget] =
    useState<RadioDiscoveryTarget | null>(null);
  const [regionDiscovery, setRegionDiscovery] = useState<RadioRegionDiscoveryResponse | null>(null);
  const [regionDiscoveryLoading, setRegionDiscoveryLoading] = useState(false);

  const prevHealthRef = useRef<HealthStatus | null>(null);
  const rebootPollTokenRef = useRef(0);

  useEffect(() => setConnectedRadioKey(config?.public_key), [config?.public_key]);

  // Cancel any in-flight reboot polling on unmount
  useEffect(() => {
    return () => {
      rebootPollTokenRef.current += 1;
    };
  }, []);

  const fetchConfig = useCallback(async () => {
    try {
      const data = await takePrefetchOrFetch('config', api.getRadioConfig);
      setConfig(data);
    } catch (err) {
      console.error('Failed to fetch config:', err);
    }
  }, []);

  const handleSaveConfig = useCallback(
    async (update: RadioConfigUpdate) => {
      await api.updateRadioConfig(update);
      await fetchConfig();
    },
    [fetchConfig]
  );

  const handleSetPrivateKey = useCallback(
    async (key: string) => {
      await api.setPrivateKey(key);
      await fetchConfig();
    },
    [fetchConfig]
  );

  const handleReboot = useCallback(async () => {
    await api.rebootRadio();
    setHealth((prev) =>
      prev ? { ...prev, radio_connected: false, radio_initializing: false } : prev
    );
    const pollToken = ++rebootPollTokenRef.current;
    const pollUntilReconnected = async () => {
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        if (rebootPollTokenRef.current !== pollToken) return;
        try {
          const data = await api.getHealth();
          if (rebootPollTokenRef.current !== pollToken) return;
          setHealth(data);
          if (data.radio_connected) {
            fetchConfig();
            return;
          }
        } catch {
          // Keep polling
        }
      }
    };
    pollUntilReconnected();
  }, [fetchConfig]);

  const handleDisconnect = useCallback(async () => {
    const answer = await api.disconnectRadio();
    const pausedHealth = await api.getHealth();
    setHealth(pausedHealth);
    return answer?.channels_put_back ?? null;
  }, []);

  const handleReconnect = useCallback(async () => {
    await api.reconnectRadio();
    const refreshedHealth = await api.getHealth();
    setHealth(refreshedHealth);
    if (refreshedHealth.radio_connected) {
      await fetchConfig();
    }
  }, [fetchConfig]);

  const handleAdvertise = useCallback(async (mode: RadioAdvertMode = 'flood') => {
    try {
      await api.sendAdvertisement(mode);
      toast.success(
        tRef.current(mode === 'zero_hop' ? 'toast_advert_sent_zero_hop' : 'toast_advert_sent')
      );
    } catch (err) {
      const label = mode === 'zero_hop' ? 'zero-hop advertisement' : 'advertisement';
      console.error(`Failed to send ${label}:`, err);
      toast.error(
        tRef.current(mode === 'zero_hop' ? 'toast_advert_failed_zero_hop' : 'toast_advert_failed'),
        {
          description:
            err instanceof Error ? err.message : tRef.current('error_check_radio_connection'),
        }
      );
    }
  }, []);

  const handleDiscoverMesh = useCallback(async (target: RadioDiscoveryTarget) => {
    setMeshDiscoveryLoadingTarget(target);
    try {
      const data = await api.discoverMesh(target);
      setMeshDiscovery(data);
      toast.success(
        data.results.length === 0
          ? tRef.current('toast_discovery_no_response')
          : tRef.current('toast_discovery_found', { count: data.results.length })
      );
    } catch (err) {
      console.error('Failed to discover nearby nodes:', err);
      toast.error(tRef.current('settings_radio_failed_mesh_discovery'), {
        description:
          err instanceof Error ? err.message : tRef.current('error_check_radio_connection'),
      });
    } finally {
      setMeshDiscoveryLoadingTarget(null);
    }
  }, []);

  const handleDiscoverRegions = useCallback(async (publicKeys?: string[]) => {
    setRegionDiscoveryLoading(true);
    try {
      const data = await api.discoverRegions(publicKeys);
      setRegionDiscovery(data);
      if (data.repeaters_queried === 0) {
        toast.info(tRef.current('toast_regions_no_repeaters'));
      } else if (data.regions.length === 0) {
        toast.info(
          tRef.current('toast_regions_none_reported', {
            answered: data.repeaters_answered,
            queried: data.repeaters_queried,
          })
        );
      } else {
        toast.success(
          tRef.current('toast_regions_found', {
            count: data.regions.length,
            answered: data.repeaters_answered,
            queried: data.repeaters_queried,
          })
        );
      }
    } catch (err) {
      console.error('Failed to discover regions:', err);
      toast.error(tRef.current('toast_regions_discover_failed'), {
        description:
          err instanceof Error ? err.message : tRef.current('error_check_radio_connection'),
      });
    } finally {
      setRegionDiscoveryLoading(false);
    }
  }, []);

  const handleHealthRefresh = useCallback(async () => {
    try {
      const data = await api.getHealth();
      setHealth(data);
    } catch (err) {
      console.error('Failed to refresh health:', err);
    }
  }, []);

  return {
    health,
    setHealth,
    config,
    setConfig,
    prevHealthRef,
    fetchConfig,
    handleSaveConfig,
    handleSetPrivateKey,
    handleReboot,
    handleDisconnect,
    handleReconnect,
    handleAdvertise,
    meshDiscovery,
    meshDiscoveryLoadingTarget,
    handleDiscoverMesh,
    regionDiscovery,
    regionDiscoveryLoading,
    handleDiscoverRegions,
    handleHealthRefresh,
  };
}

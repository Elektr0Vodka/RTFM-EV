import { useCallback } from 'react';

import { toast } from '../components/ui/sonner';
import { useT } from '../i18n';
import type { HealthStatus } from '../types';
import { useMeshcomodConfig } from './useMeshcomodConfig';

/** Meshcomod (DMC-EV) CAD state, shared with the Settings panel via a cached hook. */
export function useCadToggle(health: HealthStatus | null) {
  const t = useT();
  const isMeshcomod = health?.radio_device_info?.is_meshcomod ?? false;
  const { cadSupported, cadEnabled, toggleCad } = useMeshcomodConfig(isMeshcomod);
  const handleToggleCad = useCallback(async () => {
    const next = cadEnabled === true ? false : true;
    try {
      await toggleCad();
      toast.success(next ? t('toast_cad_enabled') : t('toast_cad_disabled'));
    } catch {
      toast.error(t('toast_cad_toggle_failed'));
    }
  }, [cadEnabled, toggleCad, t]);

  return { isMeshcomod, cadSupported, cadEnabled, handleToggleCad };
}

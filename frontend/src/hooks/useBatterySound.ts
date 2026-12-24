import { useEffect, useRef, useState } from 'react';
import { BatteryWatch } from '../buddy/buddyLogic';
import { getBuddyBatteryThreshold } from '../buddy/buddyPrefs';
import { radioKey } from '../gateway/context';
import { mvToPercent } from '../utils/batteryDisplay';
import { subscribeNodeWatchEvents } from '../utils/nodeWatchEvents';

const WARNED_KEY = 'meshcore_battery_sound_warned';

function readWarned(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(radioKey(WARNED_KEY)) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((k) => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

function writeWarned(warned: string[]): void {
  try {
    localStorage.setItem(radioKey(WARNED_KEY), JSON.stringify(warned));
  } catch {
    /* storage unavailable */
  }
}

interface UseBatterySoundArgs {
  enabled: boolean;
  /** The own radio's last reading from the health updates; nothing is polled here. */
  ownBatteryMv: number | null | undefined;
  play: () => void;
}

/**
 * The "battery low" sound. Watched nodes: Node watch raising its battery
 * condition (its thresholds, hysteresis and re-alert guard). Own radio: once
 * per drop under the battery warning level, again only after it recovered.
 */
export function useBatterySound({ enabled, ownBatteryMv, play }: UseBatterySoundArgs): void {
  const [watch] = useState(() => new BatteryWatch(readWarned(), writeWarned));
  const latest = useRef({ enabled, play });
  latest.current = { enabled, play };

  // Tracked also while switched off, so switching on does not replay an old drop.
  useEffect(() => {
    if (!ownBatteryMv || ownBatteryMv <= 0) return;
    const low = watch.observe('self', mvToPercent(ownBatteryMv), getBuddyBatteryThreshold());
    if (low && latest.current.enabled) latest.current.play();
  }, [watch, ownBatteryMv]);

  useEffect(
    () =>
      subscribeNodeWatchEvents((payload) => {
        if (payload?.event.kind !== 'battery') return;
        if (payload.phase !== 'fired' || !payload.notify) return;
        if (latest.current.enabled) latest.current.play();
      }),
    []
  );
}

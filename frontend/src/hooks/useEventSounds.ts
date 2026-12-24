import { useCallback, useEffect } from 'react';
import type { SoundEvents } from '../types';
import { playPacketTick, unlockPacketTick } from '../lib/packetTick';
import { TICK_CHOICE } from '../lib/soundEvents';
import { useBatterySound } from './useBatterySound';
import { usePacketTick } from './usePacketTick';
import { useSoundPlayer } from './useSoundPlayer';

interface UseEventSoundsArgs {
  events: SoundEvents;
  volume: number;
  customVersion: number | null;
  ownBatteryMv: number | null | undefined;
  /** See useNotifyGate: silent where another tab makes the noise. */
  shouldNotifyHere: () => boolean;
}

/** The event sounds that do not come from a message: battery low and packet tick. */
export function useEventSounds({
  events,
  volume,
  customVersion,
  ownBatteryMv,
  shouldNotifyHere,
}: UseEventSoundsArgs): void {
  const { battery, tick } = events;
  const playBatteryFile = useSoundPlayer({ volume, customVersion, initialChoice: battery.choice });
  const playTickFile = useSoundPlayer({
    volume,
    customVersion,
    // The built-in tick has no file; load the default one so the element is valid.
    initialChoice: tick.choice === TICK_CHOICE ? 'beep' : tick.choice,
  });

  const playBattery = useCallback(() => {
    if (shouldNotifyHere()) playBatteryFile(battery.choice);
  }, [playBatteryFile, battery.choice, shouldNotifyHere]);
  useBatterySound({ enabled: battery.enabled, ownBatteryMv, play: playBattery });

  const playTick = useCallback(() => {
    if (!shouldNotifyHere()) return;
    if (tick.choice === TICK_CHOICE) playPacketTick(volume);
    else playTickFile(tick.choice);
  }, [playTickFile, tick.choice, volume, shouldNotifyHere]);
  usePacketTick({ enabled: tick.enabled, play: playTick });

  // The built-in tick needs a user gesture before it can be heard.
  useEffect(() => {
    if (!tick.enabled || tick.choice !== TICK_CHOICE) return;
    window.addEventListener('pointerdown', unlockPacketTick, { once: true });
    window.addEventListener('keydown', unlockPacketTick, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlockPacketTick);
      window.removeEventListener('keydown', unlockPacketTick);
    };
  }, [tick.enabled, tick.choice]);
}

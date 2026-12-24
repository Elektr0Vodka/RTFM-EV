import { useMemo, useSyncExternalStore } from 'react';

import { DEFAULT_SOUND_EVENTS } from '../lib/soundEvents';
import type { AppSettings, SoundEvents } from '../types';
import {
  isOwnSetting,
  onSharedChange,
  ownSettings,
  readSetting,
  type SharedSettingId,
} from '../utils/sharedSettings';

/** Whether this browser keeps its own value of `id` ("This device only"). */
export function useIsOwnSetting(id: SharedSettingId): boolean {
  return useSyncExternalStore(onSharedChange, () => isOwnSetting(id));
}

/** The settings this browser keeps to itself. */
export function useOwnSettings(): SharedSettingId[] {
  const joined = useSyncExternalStore(onSharedChange, () => ownSettings().join());
  return useMemo(() => (joined ? (joined.split(',') as SharedSettingId[]) : []), [joined]);
}

function parseEvents(raw: string | null): SoundEvents | null {
  try {
    const parsed: unknown = JSON.parse(raw ?? 'null');
    return parsed && typeof parsed === 'object'
      ? { ...DEFAULT_SOUND_EVENTS, ...(parsed as Partial<SoundEvents>) }
      : null;
  } catch {
    return null;
  }
}

export interface SoundSettings {
  events: SoundEvents;
  volume: number;
  /** This browser has its own switches; the ones in the app settings do not count here. */
  own: boolean;
}

/** The event sounds in force in this browser: its own, or the ones of the server. */
export function useSoundSettings(appSettings: AppSettings | null | undefined): SoundSettings {
  const own = useIsOwnSetting('sounds');
  const rawEvents = useSyncExternalStore(onSharedChange, () => readSetting('sounds', 'events'));
  const rawVolume = useSyncExternalStore(onSharedChange, () => readSetting('sounds', 'volume'));
  const sharedEvents = appSettings?.sound_events ?? DEFAULT_SOUND_EVENTS;
  const sharedVolume = appSettings?.mention_sound_volume ?? 80;
  return useMemo(
    () => ({
      events: (own && parseEvents(rawEvents)) || sharedEvents,
      volume: own && rawVolume !== null ? Number(rawVolume) : sharedVolume,
      own,
    }),
    [own, rawEvents, rawVolume, sharedEvents, sharedVolume]
  );
}

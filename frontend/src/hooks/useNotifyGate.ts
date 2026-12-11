import { useCallback, useEffect, useRef } from 'react';

import { createMainPresenceTracker, type MainPresenceTracker } from '../popout/mainPresence';
import type { PopoutMode } from '../popout/popoutMode';

/**
 * Whether this window may play sounds and show notifications. A popup stays
 * silent while a main tab is open: both receive the same messages. The finder
 * window never alerts. The main app has no tracker, so there it is always true.
 */
export function useNotifyGate(popoutMode: PopoutMode | null, finderPopout: boolean): () => boolean {
  const mainPresenceRef = useRef<MainPresenceTracker | null>(null);
  useEffect(() => {
    if (popoutMode === null) return;
    const tracker = createMainPresenceTracker();
    mainPresenceRef.current = tracker;
    return () => {
      mainPresenceRef.current = null;
      tracker.close();
    };
  }, [popoutMode]);
  return useCallback(() => !finderPopout && !mainPresenceRef.current?.isMainOpen(), [finderPopout]);
}

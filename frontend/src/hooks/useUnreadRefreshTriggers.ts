import { useEffect, type RefObject } from 'react';

import { subscribeBotLists } from '../utils/botLists';

/** Re-fetch the unread counts when the server counts other messages than before. */
export function useUnreadRefreshTriggers(
  hiddenHopWidthsVersion: number,
  hideBotsRef: RefObject<boolean>,
  refreshUnreads: () => Promise<void>
): void {
  // The server excludes hop-hidden and malformed-hidden messages from unread
  // counts, so re-fetch them once it has stored a new filter selection.
  useEffect(() => {
    if (hiddenHopWidthsVersion > 0) void refreshUnreads();
  }, [hiddenHopWidthsVersion, refreshUnreads]);

  // A bot list changed: with "Hide bots" on, the server's unread totals moved.
  useEffect(
    () =>
      subscribeBotLists(() => {
        if (hideBotsRef.current) void refreshUnreads();
      }),
    [hideBotsRef, refreshUnreads]
  );
}

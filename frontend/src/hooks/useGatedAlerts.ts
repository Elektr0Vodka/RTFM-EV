import { useCallback } from 'react';

import type { useBrowserNotifications } from './useBrowserNotifications';
import type { useMentionSound } from './useMentionSound';
import type { useNewNodeNotifications } from './useNewNodeNotifications';

interface UseGatedAlertsArgs {
  /** See useNotifyGate. */
  shouldNotifyHere: () => boolean;
  notifyIncomingMessage: ReturnType<typeof useBrowserNotifications>['notifyIncomingMessage'];
  handleNewNodeEvent: ReturnType<typeof useNewNodeNotifications>['handleNewNodeEvent'];
  notifyMentionSound: ReturnType<typeof useMentionSound>['notifyMentionSound'];
}

/** The live alerts (message, new node, mention sound), silent where the gate is closed. */
export function useGatedAlerts({
  shouldNotifyHere,
  notifyIncomingMessage,
  handleNewNodeEvent,
  notifyMentionSound,
}: UseGatedAlertsArgs) {
  const gatedNotifyIncomingMessage = useCallback(
    (...args: Parameters<typeof notifyIncomingMessage>) => {
      if (shouldNotifyHere()) notifyIncomingMessage(...args);
    },
    [notifyIncomingMessage, shouldNotifyHere]
  );
  const gatedNotifyNewNode = useCallback(
    (...args: Parameters<typeof handleNewNodeEvent>) => {
      if (shouldNotifyHere()) handleNewNodeEvent(...args);
    },
    [handleNewNodeEvent, shouldNotifyHere]
  );
  const gatedNotifyMentionSound = useCallback(
    (...args: Parameters<typeof notifyMentionSound>) => {
      if (shouldNotifyHere()) notifyMentionSound(...args);
    },
    [notifyMentionSound, shouldNotifyHere]
  );

  return { gatedNotifyIncomingMessage, gatedNotifyNewNode, gatedNotifyMentionSound };
}

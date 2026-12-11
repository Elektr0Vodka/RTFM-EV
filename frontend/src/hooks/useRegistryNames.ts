import { useCallback, useState } from 'react';

import { loadRegistry, recordMention, saveRegistry } from '../lib/channelManager';
import { buildNameSet } from '../lib/hashtagChannelState';

const readRegistryNames = () => buildNameSet(loadRegistry().map((e) => e.channel));

/**
 * Channel Registry names (lowercased, '#'-normalised) for classifying #hashtag
 * references in chat. The registry lives in localStorage, which React cannot
 * watch, so this is a copy: read once, and read again when a mention is captured.
 */
export function useRegistryNames() {
  const [registryNames, setRegistryNames] = useState(readRegistryNames);
  const handleHashtagAdded = useCallback((channelName: string) => {
    const { result, added } = recordMention(channelName, loadRegistry());
    if (added) {
      saveRegistry(result);
      setRegistryNames(readRegistryNames());
    }
  }, []);

  return { registryNames, handleHashtagAdded };
}

import { useCallback, type Dispatch, type SetStateAction } from 'react';

import { api } from '../api';
import type { Channel } from '../types';

/** Add a channel the finder cracked, then decrypt the stored packets with its key. */
export function useCreateCrackedChannel(
  setChannels: Dispatch<SetStateAction<Channel[]>>,
  fetchUndecryptedCount: () => Promise<void>
): (name: string, key: string) => Promise<void> {
  return useCallback(
    async (name: string, key: string) => {
      const created = await api.createChannel(name, key);
      const updatedChannels = await api.getChannels();
      setChannels(updatedChannels);
      await api.decryptHistoricalPackets({
        key_type: 'channel',
        channel_key: created.key,
      });
      void fetchUndecryptedCount().catch((error) => {
        console.error('Failed to refresh undecrypted count after cracked channel create:', error);
      });
    },
    [fetchUndecryptedCount, setChannels]
  );
}

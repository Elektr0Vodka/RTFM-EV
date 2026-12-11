import { useEffect, type Dispatch, type SetStateAction } from 'react';

import { api } from '../api';
import type { PopoutMode } from '../popout/popoutMode';
import { takePrefetchOrFetch } from '../prefetch';
import { MAX_RAW_PACKETS, seedRawPacketStore } from '../stores/rawPacketStore';
import type { Channel, Contact } from '../types';

interface UseInitialAppDataArgs {
  fetchConfig: () => Promise<void>;
  fetchAppSettings: () => Promise<void>;
  fetchUndecryptedCount: () => Promise<void>;
  fetchAllContacts: () => Promise<Contact[]>;
  setChannels: Dispatch<SetStateAction<Channel[]>>;
  setContacts: Dispatch<SetStateAction<Contact[]>>;
  setContactsLoaded: Dispatch<SetStateAction<boolean>>;
  popoutMode: PopoutMode | null;
}

/**
 * Initial fetch for config, settings, and data.
 *
 * App calls this after useWebSocket, so the socket is already connecting when
 * the first request goes out.
 */
export function useInitialAppData({
  fetchConfig,
  fetchAppSettings,
  fetchUndecryptedCount,
  fetchAllContacts,
  setChannels,
  setContacts,
  setContactsLoaded,
  popoutMode,
}: UseInitialAppDataArgs): void {
  useEffect(() => {
    fetchConfig();
    fetchAppSettings();
    fetchUndecryptedCount();

    // Seed the raw packet feed from the DB so recent history is present on load
    // (and after a full reload), not just packets observed live over the WS.
    // The first screen does not need it, so it waits until the contacts are in
    // and the page is idle. The chat popup has no packet views, so it skips this.
    const seedRecentPackets = () => {
      if (popoutMode !== null) return;
      const load = () =>
        api
          .getRecentPackets({ limit: MAX_RAW_PACKETS })
          .then((data) => seedRawPacketStore({ packets: Array.isArray(data) ? data : [] }))
          .catch(console.error);
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => void load(), { timeout: 1000 });
      } else {
        window.setTimeout(() => void load(), 0);
      }
    };

    // Fetch contacts and channels via REST (parallel, faster than WS serial push)
    takePrefetchOrFetch('channels', api.getChannels).then(setChannels).catch(console.error);
    fetchAllContacts()
      .then((data) => {
        setContacts(data);
        setContactsLoaded(true);
      })
      .catch((err) => {
        console.error(err);
        setContactsLoaded(true);
      })
      .finally(seedRecentPackets);
  }, [
    fetchConfig,
    fetchAppSettings,
    fetchUndecryptedCount,
    fetchAllContacts,
    setChannels,
    setContacts,
    setContactsLoaded,
    popoutMode,
  ]);
}

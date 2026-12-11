import { useCallback, type Dispatch, type SetStateAction } from 'react';

import { api } from '../api';
import { toast } from '../components/ui/sonner';
import { useT } from '../i18n';
import type { Channel, Contact } from '../types';

type SetChannels = Dispatch<SetStateAction<Channel[]>>;
type SetContacts = Dispatch<SetStateAction<Contact[]>>;

/** Toggle a favorite: shown at once, reverted when the server refuses. */
export function useToggleFavorite(setContacts: SetContacts, setChannels: SetChannels) {
  const t = useT();
  return useCallback(
    async (type: 'channel' | 'contact', id: string) => {
      // Optimistically toggle the favorite flag
      if (type === 'contact') {
        setContacts((prev) =>
          prev.map((c) => (c.public_key === id ? { ...c, favorite: !c.favorite } : c))
        );
      } else {
        setChannels((prev) =>
          prev.map((c) => (c.key === id ? { ...c, favorite: !c.favorite } : c))
        );
      }

      try {
        await api.toggleFavorite(type, id);
      } catch {
        // Revert on failure
        if (type === 'contact') {
          setContacts((prev) =>
            prev.map((c) => (c.public_key === id ? { ...c, favorite: !c.favorite } : c))
          );
        } else {
          setChannels((prev) =>
            prev.map((c) => (c.key === id ? { ...c, favorite: !c.favorite } : c))
          );
        }
        toast.error(t('toast_favorite_update_failed'));
      }
    },
    [setContacts, setChannels, t]
  );
}

/** Toggle a channel mute: shown at once, reverted when the server refuses. */
export function useToggleMute(setChannels: SetChannels, refreshUnreads: () => Promise<void>) {
  const t = useT();
  return useCallback(
    async (key: string) => {
      setChannels((prev) => prev.map((c) => (c.key === key ? { ...c, muted: !c.muted } : c)));
      try {
        await api.toggleChannelMute(key);
        await refreshUnreads();
      } catch {
        setChannels((prev) => prev.map((c) => (c.key === key ? { ...c, muted: !c.muted } : c)));
        toast.error(t('toast_mute_update_failed'));
      }
    },
    [setChannels, refreshUnreads, t]
  );
}

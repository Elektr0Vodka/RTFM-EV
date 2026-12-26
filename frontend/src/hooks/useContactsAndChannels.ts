import { useState, useCallback, useMemo, useRef, type MutableRefObject } from 'react';
import { api } from '../api';
import { takePrefetchOrFetch } from '../prefetch';
import { toast } from '../components/ui/sonner';
import { withManualLocation } from '../utils/pathUtils';
import { getContactDisplayName } from '../utils/pubkey';
import { findPublicChannel, PUBLIC_CHANNEL_KEY, PUBLIC_CHANNEL_NAME } from '../utils/publicChannel';
import type {
  BulkCreateHashtagChannelsResult,
  Channel,
  Contact,
  ContactDeleteOptions,
  Conversation,
} from '../types';
import { useT } from '../i18n';
import { useConfirm } from '../components/ui/confirm-dialog';
import {
  addSharedChannel,
  HASHTAG_KEY_MISMATCH,
  NAME_CLASH,
  type ChannelShare,
} from '../utils/channelShare';

interface UseContactsAndChannelsArgs {
  setActiveConversation: (conv: Conversation | null) => void;
  pendingDeleteFallbackRef: MutableRefObject<boolean>;
  hasSetDefaultConversation: MutableRefObject<boolean>;
  removeConversationMessages: (conversationId: string) => void;
  /** App setting: a contact's hand-set location goes before the advertised one. */
  manualLocationFirst?: boolean;
}

export function useContactsAndChannels({
  setActiveConversation,
  pendingDeleteFallbackRef,
  hasSetDefaultConversation,
  removeConversationMessages,
  manualLocationFirst = false,
}: UseContactsAndChannelsArgs) {
  const t = useT();
  const confirm = useConfirm();
  const tRef = useRef(t);
  tRef.current = t;
  // As the server has them; `contacts` below is what the screens get.
  const [storedContacts, setContacts] = useState<Contact[]>([]);
  const contacts = useMemo(
    () =>
      manualLocationFirst ? storedContacts.map((c) => withManualLocation(c, true)) : storedContacts,
    [storedContacts, manualLocationFirst]
  );
  const [contactsLoaded, setContactsLoaded] = useState(false);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [undecryptedCount, setUndecryptedCount] = useState(0);

  const fetchUndecryptedCountInternal = useCallback(async () => {
    try {
      const data = await takePrefetchOrFetch('undecryptedCount', api.getUndecryptedPacketCount);
      setUndecryptedCount(data.count);
    } catch (err) {
      console.error('Failed to fetch undecrypted count:', err);
    }
  }, []);

  // Fetch all contacts, paginating if >1000
  const fetchAllContacts = useCallback(async (): Promise<Contact[]> => {
    const pageSize = 1000;
    const first = await takePrefetchOrFetch('contacts', () => api.getContacts(pageSize, 0));
    if (first.length < pageSize) return first;
    let all = [...first];
    let offset = pageSize;
    while (true) {
      const page = await api.getContacts(pageSize, offset);
      all = all.concat(page);
      if (page.length < pageSize) break;
      offset += pageSize;
    }
    return all;
  }, []);

  const handleCreateContact = useCallback(
    async (
      name: string,
      publicKey: string,
      tryHistorical: boolean,
      type?: number,
      location?: { manual_lat: number; manual_lon: number }
    ) => {
      const created = await api.createContact(
        publicKey,
        name || undefined,
        tryHistorical,
        type,
        location
      );
      const data = await fetchAllContacts();
      setContacts(data);

      setActiveConversation({
        type: 'contact',
        id: created.public_key,
        name: getContactDisplayName(
          created.name,
          created.public_key,
          created.last_advert,
          created.nickname
        ),
      });
    },
    [fetchAllContacts, setActiveConversation]
  );

  const handleImportContactUri = useCallback(
    async (uri: string) => {
      const imported = await api.importContactUri(uri);
      const data = await fetchAllContacts();
      setContacts(data);

      setActiveConversation({
        type: 'contact',
        id: imported.public_key,
        name: getContactDisplayName(
          imported.name,
          imported.public_key,
          imported.last_advert,
          imported.nickname
        ),
      });
    },
    [fetchAllContacts, setActiveConversation]
  );

  const handleCreateChannel = useCallback(
    async (name: string, key: string, tryHistorical: boolean) => {
      const created = await api.createChannel(name, key);
      const data = await api.getChannels();
      setChannels(data);

      setActiveConversation({
        type: 'channel',
        id: created.key,
        name,
      });

      if (tryHistorical) {
        await api.decryptHistoricalPackets({
          key_type: 'channel',
          channel_key: created.key,
        });
        fetchUndecryptedCountInternal();
      }
    },
    [fetchUndecryptedCountInternal, setActiveConversation]
  );

  const handleImportChannelLink = useCallback(
    async (share: ChannelShare, tryHistorical: boolean, allowNameClash = false) => {
      const { channel, added } = await addSharedChannel(share, { allowNameClash }).catch(
        (err: unknown) => {
          if (err instanceof Error && err.message === HASHTAG_KEY_MISMATCH) {
            throw new Error(tRef.current('channel_link_key_mismatch'));
          }
          if (err instanceof Error && err.message === NAME_CLASH) {
            throw new Error(tRef.current('channel_link_confirm_title_clash'));
          }
          throw err;
        }
      );
      const data = await api.getChannels();
      setChannels(data);
      setActiveConversation({ type: 'channel', id: channel.key, name: channel.name });

      if (!added) {
        toast.success(tRef.current('channel_link_exists', { name: channel.name }));
      } else if (tryHistorical) {
        await api.decryptHistoricalPackets({ key_type: 'channel', channel_key: channel.key });
        fetchUndecryptedCountInternal();
      }
    },
    [fetchUndecryptedCountInternal, setActiveConversation]
  );

  const handleCreateHashtagChannel = useCallback(
    async (name: string, tryHistorical: boolean) => {
      const channelName = name.startsWith('#') ? name : `#${name}`;

      const created = await api.createChannel(channelName);
      const data = await api.getChannels();
      setChannels(data);

      setActiveConversation({
        type: 'channel',
        id: created.key,
        name: channelName,
      });

      if (tryHistorical) {
        await api.decryptHistoricalPackets({
          key_type: 'channel',
          channel_name: channelName,
        });
        fetchUndecryptedCountInternal();
      }
    },
    [fetchUndecryptedCountInternal, setActiveConversation]
  );

  const handleBulkCreateHashtagChannels = useCallback(
    async (
      channelNames: string[],
      tryHistorical: boolean
    ): Promise<BulkCreateHashtagChannelsResult> => {
      const result = await api.bulkCreateHashtagChannels(channelNames, tryHistorical);
      const data = await api.getChannels();
      setChannels(data);

      if (tryHistorical && result.decrypt_started) {
        fetchUndecryptedCountInternal();
      }

      return result;
    },
    [fetchUndecryptedCountInternal]
  );

  const handleDeleteChannel = useCallback(
    async (key: string) => {
      const ok = await confirm({
        description: tRef.current('confirm_delete_channel'),
        confirmLabel: tRef.current('common_delete'),
        destructive: true,
      });
      if (!ok) return;
      try {
        pendingDeleteFallbackRef.current = true;
        await api.deleteChannel(key);
        removeConversationMessages(key);
        const refreshedChannels = await api.getChannels();
        setChannels(refreshedChannels);
        const publicChannel = findPublicChannel(refreshedChannels);
        hasSetDefaultConversation.current = true;
        setActiveConversation({
          type: 'channel',
          id: publicChannel?.key || PUBLIC_CHANNEL_KEY,
          name: publicChannel?.name || PUBLIC_CHANNEL_NAME,
        });
        toast.success(tRef.current('toast_channel_deleted'));
      } catch (err) {
        console.error('Failed to delete channel:', err);
        toast.error(tRef.current('toast_channel_delete_failed'), {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [
      confirm,
      hasSetDefaultConversation,
      pendingDeleteFallbackRef,
      removeConversationMessages,
      setActiveConversation,
    ]
  );

  const handleDeleteContact = useCallback(
    // The caller asks the user first (DeleteContactDialog) and passes the choice.
    async (publicKey: string, opts?: ContactDeleteOptions) => {
      try {
        pendingDeleteFallbackRef.current = true;
        const deleteResult = await api.deleteContact(publicKey, opts);
        removeConversationMessages(publicKey);
        setContacts((prev) => prev.filter((c) => c.public_key !== publicKey));
        const refreshedChannels = await api.getChannels();
        setChannels(refreshedChannels);
        const publicChannel = findPublicChannel(refreshedChannels);
        hasSetDefaultConversation.current = true;
        setActiveConversation({
          type: 'channel',
          id: publicChannel?.key || PUBLIC_CHANNEL_KEY,
          name: publicChannel?.name || PUBLIC_CHANNEL_NAME,
        });
        if (deleteResult.status === 'partial') {
          toast.warning(tRef.current('toast_contact_deleted_radio_kept'), {
            description: deleteResult.radio_error ?? undefined,
          });
        } else {
          toast.success(tRef.current('toast_contact_deleted'));
        }
      } catch (err) {
        console.error('Failed to delete contact:', err);
        toast.error(tRef.current('toast_contact_delete_failed'), {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [
      hasSetDefaultConversation,
      pendingDeleteFallbackRef,
      removeConversationMessages,
      setActiveConversation,
    ]
  );

  return {
    contacts,
    contactsLoaded,
    channels,
    undecryptedCount,
    setContacts,
    setContactsLoaded,
    setChannels,
    fetchAllContacts,
    fetchUndecryptedCount: fetchUndecryptedCountInternal,
    handleCreateContact,
    handleImportContactUri,
    handleImportChannelLink,
    handleCreateChannel,
    handleCreateHashtagChannel,
    handleBulkCreateHashtagChannels,
    handleDeleteChannel,
    handleDeleteContact,
  };
}

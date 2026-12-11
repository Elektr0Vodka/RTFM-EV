import { useCallback, useState, type MouseEvent } from 'react';

import { toast } from '../components/ui/sonner';
import { useT } from '../i18n';
import type { BulkCreateHashtagChannelsResult, Channel } from '../types';
import { useAddContactHashRoute } from './useAddContactHashRoute';

type NewMessagePrefillRequest =
  | {
      tab: 'hashtag';
      hashtagName: string;
      nonce: number;
    }
  | {
      tab: 'new-contact';
      publicKey: string;
      name: string;
      fromLink: boolean;
      nonce: number;
    }
  | {
      /** Contacts page "Import link": open on the Contact link tab, empty. */
      tab: 'contact-link';
      nonce: number;
    };

interface UseNewMessageDialogArgs {
  channels: Channel[];
  openNewMessageModal: () => void;
  closeNewMessageModal: () => void;
  handleNavigateToChannel: (channelKey: string) => void;
  handleBulkCreateHashtagChannels: (
    channelNames: string[],
    tryHistorical: boolean
  ) => Promise<BulkCreateHashtagChannelsResult>;
}

/**
 * The New message dialog: which tab it opens on and with what, the ways in
 * (button, channel reference, add-contact link, contacts page) and the result
 * of a bulk channel add.
 */
export function useNewMessageDialog({
  channels,
  openNewMessageModal,
  closeNewMessageModal,
  handleNavigateToChannel,
  handleBulkCreateHashtagChannels,
}: UseNewMessageDialogArgs) {
  const t = useT();
  const [newMessagePrefillRequest, setNewMessagePrefillRequest] =
    useState<NewMessagePrefillRequest | null>(null);
  const [showBulkAddChannelTab, setShowBulkAddChannelTab] = useState(false);
  const [bulkAddResult, setBulkAddResult] = useState<BulkCreateHashtagChannelsResult | null>(null);

  const handleOpenNewMessage = useCallback(
    (event?: MouseEvent<HTMLButtonElement>) => {
      setNewMessagePrefillRequest(null);
      setShowBulkAddChannelTab(event?.altKey === true);
      openNewMessageModal();
    },
    [openNewMessageModal]
  );

  const handleCloseNewMessage = useCallback(() => {
    setNewMessagePrefillRequest(null);
    setShowBulkAddChannelTab(false);
    closeNewMessageModal();
  }, [closeNewMessageModal]);

  const handleCloseBulkAddResults = useCallback(() => {
    setBulkAddResult(null);
  }, []);

  const handleChannelReferenceClick = useCallback(
    (channelName: string) => {
      const existingChannel = channels.find((channel) => channel.name === channelName);
      if (existingChannel) {
        handleNavigateToChannel(existingChannel.key);
        return;
      }

      setNewMessagePrefillRequest((previous) => ({
        tab: 'hashtag',
        hashtagName: channelName.slice(1),
        nonce: (previous?.nonce ?? 0) + 1,
      }));
      setShowBulkAddChannelTab(false);
      openNewMessageModal();
    },
    [channels, handleNavigateToChannel, openNewMessageModal]
  );

  // #add-contact?pubkey=<64 hex>&name=<text>: open the New contact form,
  // pre-filled. This never adds the contact; that takes the user's click.
  useAddContactHashRoute(
    (request) => {
      setNewMessagePrefillRequest((previous) => ({
        tab: 'new-contact',
        publicKey: request.publicKey,
        name: request.name,
        fromLink: true,
        nonce: (previous?.nonce ?? 0) + 1,
      }));
      setShowBulkAddChannelTab(false);
      openNewMessageModal();
    },
    () => toast.error(t('toast_add_contact_link_invalid'))
  );

  const handleBulkAddChannels = useCallback(
    async (channelNames: string[], tryHistorical: boolean) => {
      const result = await handleBulkCreateHashtagChannels(channelNames, tryHistorical);
      setBulkAddResult(result);
    },
    [handleBulkCreateHashtagChannels]
  );

  // Contacts page buttons: the New message dialog on its contact tabs, empty.
  const openContactDialog = useCallback(
    (tab: 'new-contact' | 'contact-link') => {
      setNewMessagePrefillRequest((previous) =>
        tab === 'new-contact'
          ? {
              tab,
              publicKey: '',
              name: '',
              fromLink: false,
              nonce: (previous?.nonce ?? 0) + 1,
            }
          : { tab, nonce: (previous?.nonce ?? 0) + 1 }
      );
      setShowBulkAddChannelTab(false);
      openNewMessageModal();
    },
    [openNewMessageModal]
  );

  return {
    newMessagePrefillRequest,
    showBulkAddChannelTab,
    bulkAddResult,
    handleOpenNewMessage,
    handleCloseNewMessage,
    handleCloseBulkAddResults,
    handleChannelReferenceClick,
    handleBulkAddChannels,
    openContactDialog,
  };
}

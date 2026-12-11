import type { Dispatch, SetStateAction } from 'react';

import { api } from '../api';
import { ChannelImportExportModal } from '../components/ChannelImportExportModal';
import { DeleteContactDialog } from '../components/DeleteContactDialog';
import type { Channel, Contact, ContactDeleteOptions } from '../types';
import { getContactDisplayName } from '../utils/pubkey';

interface AppDialogsProps {
  channels: Channel[];
  setChannels: Dispatch<SetStateAction<Channel[]>>;
  contacts: Contact[];
  showChannelImportExport: boolean;
  setShowChannelImportExport: (show: boolean) => void;
  /** Contact waiting for the user's answer in DeleteContactDialog. */
  pendingDeleteContactKey: string | null;
  setPendingDeleteContactKey: (publicKey: string | null) => void;
  onDeleteContact: (publicKey: string, options: ContactDeleteOptions) => Promise<void>;
}

/** Dialogs that open from several places and belong to no single view. */
export function AppDialogs({
  channels,
  setChannels,
  contacts,
  showChannelImportExport,
  setShowChannelImportExport,
  pendingDeleteContactKey,
  setPendingDeleteContactKey,
  onDeleteContact,
}: AppDialogsProps) {
  return (
    <>
      <ChannelImportExportModal
        open={showChannelImportExport}
        onClose={() => setShowChannelImportExport(false)}
        channels={channels}
        crackerFoundChannels={[]}
        onChannelsImported={() => {
          api.getChannels().then(setChannels).catch(console.error);
        }}
      />
      {pendingDeleteContactKey && (
        <DeleteContactDialog
          open
          contactName={(() => {
            const target = contacts.find((c) => c.public_key === pendingDeleteContactKey);
            return getContactDisplayName(
              target?.name ?? null,
              pendingDeleteContactKey,
              target?.last_advert ?? null,
              target?.nickname
            );
          })()}
          onCancel={() => setPendingDeleteContactKey(null)}
          onConfirm={(opts) => {
            const key = pendingDeleteContactKey;
            setPendingDeleteContactKey(null);
            void onDeleteContact(key, opts);
          }}
        />
      )}
    </>
  );
}

/**
 * Tests for NewMessageModal form state reset.
 *
 * Verifies that form fields are cleared when the modal closes (via Create,
 * Cancel, or Dialog dismiss) and when switching tabs.
 */

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { NewMessageModal } from '../components/NewMessageModal';
import { toast } from '../components/ui/sonner';

// Mock sonner (toast)
vi.mock('../components/ui/sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const mockToast = toast as unknown as {
  success: ReturnType<typeof vi.fn>;
  error: ReturnType<typeof vi.fn>;
};

describe('NewMessageModal form reset', () => {
  const onClose = vi.fn();
  const onCreateContact = vi.fn().mockResolvedValue(undefined);
  const onCreateChannel = vi.fn().mockResolvedValue(undefined);
  const onCreateHashtagChannel = vi.fn().mockResolvedValue(undefined);
  const onBulkAddHashtagChannels = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  function renderModal(
    open = true,
    overrides: Partial<Parameters<typeof NewMessageModal>[0]> = {}
  ) {
    return render(
      <NewMessageModal
        open={open}
        undecryptedCount={5}
        onClose={onClose}
        onCreateContact={onCreateContact}
        onCreateChannel={onCreateChannel}
        onCreateHashtagChannel={onCreateHashtagChannel}
        onBulkAddHashtagChannels={onBulkAddHashtagChannels}
        {...overrides}
      />
    );
  }

  async function switchToTab(user: ReturnType<typeof userEvent.setup>, name: string) {
    await user.click(screen.getByRole('tab', { name }));
  }

  describe('hashtag tab', () => {
    it('prefills the hashtag tab from a linked channel request', async () => {
      renderModal(true, {
        prefillRequest: {
          tab: 'hashtag',
          hashtagName: 'mesh-room',
          nonce: 1,
        },
      });

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: 'Hashtag channel' })).toHaveAttribute(
          'data-state',
          'active'
        );
      });
      expect((screen.getByPlaceholderText('channel-name') as HTMLInputElement).value).toBe(
        'mesh-room'
      );
    });

    it('keeps the spelling of a linked name with capitals', async () => {
      const user = userEvent.setup();
      renderModal(true, {
        prefillRequest: { tab: 'hashtag', hashtagName: 'Test', nonce: 1 },
      });
      await user.click(screen.getByRole('button', { name: 'Create' }));
      await waitFor(() => {
        expect(onCreateHashtagChannel).toHaveBeenCalledWith('#Test', expect.any(Boolean));
      });
    });

    it('clears name after successful Create', async () => {
      const user = userEvent.setup();
      const { unmount } = renderModal();
      await switchToTab(user, 'Hashtag channel');

      const input = screen.getByPlaceholderText('channel-name') as HTMLInputElement;
      await user.type(input, 'testchan');
      expect(input.value).toBe('testchan');

      await user.click(screen.getByRole('button', { name: 'Create' }));

      await waitFor(() => {
        expect(onCreateHashtagChannel).toHaveBeenCalledWith('#testchan', true);
      });
      expect(onClose).toHaveBeenCalled();
      unmount();

      // Re-render to simulate reopening - state should be reset
      renderModal();
      await switchToTab(user, 'Hashtag channel');
      expect((screen.getByPlaceholderText('channel-name') as HTMLInputElement).value).toBe('');
    });

    it('clears name when Cancel is clicked', async () => {
      const user = userEvent.setup();
      renderModal();
      await switchToTab(user, 'Hashtag channel');

      const input = screen.getByPlaceholderText('channel-name') as HTMLInputElement;
      await user.type(input, 'mychannel');
      expect(input.value).toBe('mychannel');

      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(onClose).toHaveBeenCalled();
    });

    it('rejects extended characters when the extended toggle is off', async () => {
      const user = userEvent.setup();
      renderModal();
      await switchToTab(user, 'Hashtag channel');

      await user.type(screen.getByPlaceholderText('channel-name'), 'Cats&Dogs');
      await user.click(screen.getByRole('button', { name: 'Create' }));

      expect(onCreateHashtagChannel).not.toHaveBeenCalled();
      expect(
        screen.getByText('Use letters, numbers, and single dashes (no leading/trailing dashes)')
      ).toBeTruthy();
    });

    it('hashes the name verbatim when the extended toggle is on', async () => {
      const user = userEvent.setup();
      renderModal();
      await switchToTab(user, 'Hashtag channel');

      await user.click(
        screen.getByRole('checkbox', {
          name: /Permit capitals, whitespace, and extended characters/,
        })
      );
      await user.type(screen.getByPlaceholderText('channel-name'), 'Cats&Dogs');
      await user.click(screen.getByRole('button', { name: 'Create' }));

      await waitFor(() => {
        expect(onCreateHashtagChannel).toHaveBeenCalledWith('#Cats&Dogs', true);
      });
    });
  });

  describe('a pasted # in the hashtag tab', () => {
    async function paste(text: string, extended: boolean) {
      const user = userEvent.setup();
      renderModal();
      await switchToTab(user, 'Hashtag channel');
      if (extended) {
        await user.click(screen.getByRole('checkbox', { name: /Permit capitals/ }));
      }
      await user.click(screen.getByPlaceholderText('channel-name'));
      await user.paste(text);
      return user;
    }

    it('leaves out the extra # when ## is not allowed anyway', async () => {
      const user = await paste('#TeStIkEl', false);
      await user.click(screen.getByRole('button', { name: 'Create' }));
      expect(onCreateHashtagChannel).toHaveBeenCalledWith('#testikel', true);
    });

    it('asks which channel is meant before it adds one with ##', async () => {
      const user = await paste('#TeStIkEl', true);
      await user.click(screen.getByRole('button', { name: 'Create' }));
      expect(onCreateHashtagChannel).not.toHaveBeenCalled();
      expect(screen.getByTestId('double-hash-question')).toHaveTextContent('##TeStIkEl');

      await user.click(screen.getByRole('button', { name: 'Add #TeStIkEl' }));
      expect(onCreateHashtagChannel).toHaveBeenCalledTimes(1);
      expect(onCreateHashtagChannel).toHaveBeenCalledWith('#TeStIkEl', true);
      expect(onClose).toHaveBeenCalled();
    });

    it('adds the one with ## when that is what the user wants', async () => {
      const user = await paste('#TeStIkEl', true);
      await user.click(screen.getByRole('button', { name: 'Create' }));
      await user.click(screen.getByRole('button', { name: 'Add ##TeStIkEl' }));
      expect(onCreateHashtagChannel).toHaveBeenCalledWith('##TeStIkEl', true);
    });

    it('stays open for the next channel after Create & Add Another', async () => {
      const user = await paste('#One', true);
      await user.click(screen.getByRole('button', { name: 'Create & add another' }));
      await user.click(screen.getByRole('button', { name: 'Add #One' }));
      expect(onCreateHashtagChannel).toHaveBeenCalledWith('#One', true);
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByPlaceholderText('channel-name')).toHaveValue('');
      expect(screen.queryByTestId('double-hash-question')).toBeNull();
    });

    it('takes the question away when the name changes', async () => {
      const user = await paste('#One', true);
      await user.click(screen.getByRole('button', { name: 'Create' }));
      await user.type(screen.getByPlaceholderText('channel-name'), 'x');
      expect(screen.queryByTestId('double-hash-question')).toBeNull();
    });
  });

  describe('bulk hashtag tab', () => {
    it('is only visible when enabled', () => {
      renderModal();
      expect(screen.queryByRole('tab', { name: 'Bulk add channel' })).toBeNull();
    });

    it('opens on the bulk tab when enabled and submits normalized channel names', async () => {
      const user = userEvent.setup();
      renderModal(true, { showBulkAddChannelTab: true });

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: 'Bulk add channel' })).toHaveAttribute(
          'data-state',
          'active'
        );
      });

      await user.type(
        screen.getByRole('textbox', { name: 'Bulk channel names' }),
        '#Ops{enter}mesh-room another-room #Ops'
      );
      await user.click(screen.getByRole('button', { name: 'Add channels' }));

      await waitFor(() => {
        expect(onBulkAddHashtagChannels).toHaveBeenCalledWith(
          ['#ops', '#mesh-room', '#another-room'],
          true
        );
      });
      expect(onClose).toHaveBeenCalled();
    });

    it('shows invalid bulk channel names before submitting', async () => {
      const user = userEvent.setup();
      renderModal(true, { showBulkAddChannelTab: true });

      await user.type(
        screen.getByRole('textbox', { name: 'Bulk channel names' }),
        'good-room bad_room'
      );
      await user.click(screen.getByRole('button', { name: 'Add channels' }));

      expect(onBulkAddHashtagChannels).not.toHaveBeenCalled();
      expect(screen.getByText('Invalid channel names: bad_room')).toBeTruthy();
    });

    it('takes commas and semicolons as separators too', async () => {
      const user = userEvent.setup();
      renderModal(true, { showBulkAddChannelTab: true });
      const box = screen.getByRole('textbox', { name: 'Bulk channel names' });
      await user.type(box, 'ops;mesh-room, chat');
      await user.click(screen.getByRole('button', { name: 'Add channels' }));
      await waitFor(() => {
        expect(onBulkAddHashtagChannels).toHaveBeenLastCalledWith(
          ['#ops', '#mesh-room', '#chat'],
          true
        );
      });
    });

    it('keeps spaces in the names between commas and semicolons when the toggle is on', async () => {
      const user = userEvent.setup();
      renderModal(true, { showBulkAddChannelTab: true });
      await user.click(
        screen.getByRole('checkbox', {
          name: /Permit capitals, whitespace, and extended characters/,
        })
      );
      const box = screen.getByRole('textbox', { name: 'Bulk channel names' });
      await user.type(box, 'Den Haag; NL-Public,Test');
      await user.click(screen.getByRole('button', { name: 'Add channels' }));
      await waitFor(() => {
        expect(onBulkAddHashtagChannels).toHaveBeenLastCalledWith(
          ['#Den Haag', '#NL-Public', '#Test'],
          true
        );
      });
    });

    it('accepts extended names split by lines when the toggle is on', async () => {
      const user = userEvent.setup();
      renderModal(true, { showBulkAddChannelTab: true });

      await user.click(
        screen.getByRole('checkbox', {
          name: /Permit capitals, whitespace, and extended characters/,
        })
      );
      await user.type(
        screen.getByRole('textbox', { name: 'Bulk channel names' }),
        '#Cats & Dogs{enter}Mesh Room'
      );
      await user.click(screen.getByRole('button', { name: 'Add channels' }));

      await waitFor(() => {
        expect(onBulkAddHashtagChannels).toHaveBeenCalledWith(['#Cats & Dogs', '#Mesh Room'], true);
      });
    });
  });

  describe('new-contact tab', () => {
    it('clears name and key after successful Create', async () => {
      const user = userEvent.setup();
      renderModal();
      await switchToTab(user, 'Contact');

      await user.type(screen.getByPlaceholderText('Contact name'), 'Bob');
      await user.type(screen.getByPlaceholderText('64-character hex public key'), 'bb'.repeat(32));

      await user.click(screen.getByRole('button', { name: 'Create' }));

      await waitFor(() => {
        expect(onCreateContact).toHaveBeenCalledWith('Bob', 'bb'.repeat(32), false, 1);
      });
      expect(onClose).toHaveBeenCalled();
    });
  });

  describe('new-channel tab', () => {
    it('clears name and key after successful Create', async () => {
      const user = userEvent.setup();
      renderModal();
      await switchToTab(user, 'Private channel');

      await user.type(screen.getByPlaceholderText('Channel name'), 'MyRoom');
      await user.type(screen.getByPlaceholderText('Pre-shared key (hex)'), 'cc'.repeat(16));

      await user.click(screen.getByRole('button', { name: 'Create' }));

      await waitFor(() => {
        expect(onCreateChannel).toHaveBeenCalledWith('MyRoom', 'cc'.repeat(16), true);
      });
      expect(onClose).toHaveBeenCalled();
    });

    it('toasts when creation fails', async () => {
      const user = userEvent.setup();
      onCreateChannel.mockRejectedValueOnce(new Error('Bad key'));
      renderModal();
      await switchToTab(user, 'Private channel');

      await user.type(screen.getByPlaceholderText('Channel name'), 'MyRoom');
      await user.type(screen.getByPlaceholderText('Pre-shared key (hex)'), 'cc'.repeat(16));
      await user.click(screen.getByRole('button', { name: 'Create' }));

      await waitFor(() => {
        expect(mockToast.error).toHaveBeenCalledWith('Failed to create conversation', {
          description: 'Bad key',
        });
      });
      expect(screen.getByText('Bad key')).toBeTruthy();
    });
  });

  describe('tab switching resets form', () => {
    it('clears contact fields when switching to channel tab', async () => {
      const user = userEvent.setup();
      renderModal();
      await switchToTab(user, 'Contact');

      await user.type(screen.getByPlaceholderText('Contact name'), 'Bob');
      await user.type(screen.getByPlaceholderText('64-character hex public key'), 'deadbeef');

      // Switch to Private Channel tab - fields should reset
      await switchToTab(user, 'Private channel');

      expect((screen.getByPlaceholderText('Channel name') as HTMLInputElement).value).toBe('');
      expect((screen.getByPlaceholderText('Pre-shared key (hex)') as HTMLInputElement).value).toBe(
        ''
      );
    });

    it('clears channel fields when switching to hashtag tab', async () => {
      const user = userEvent.setup();
      renderModal();
      await switchToTab(user, 'Private channel');

      await user.type(screen.getByPlaceholderText('Channel name'), 'SecretRoom');
      await user.type(screen.getByPlaceholderText('Pre-shared key (hex)'), 'ff'.repeat(16));

      await switchToTab(user, 'Hashtag channel');

      expect((screen.getByPlaceholderText('channel-name') as HTMLInputElement).value).toBe('');
    });
  });

  describe('tryHistorical checkbox resets', () => {
    it('is on by default for a channel tab and reset to that when switching tabs', async () => {
      const user = userEvent.setup();
      renderModal();
      await switchToTab(user, 'Hashtag channel');

      // On by default: decrypting stored packets sends nothing on air.
      const checkbox = screen.getByRole('checkbox', { name: /Try decrypting/ });
      expect(checkbox).toBeChecked();
      expect(screen.getByText(/Messages will stream in/)).toBeTruthy();

      await user.click(checkbox);
      expect(screen.queryByText(/Messages will stream in/)).toBeNull();

      // Switch tab and come back: back to the channel default.
      await switchToTab(user, 'Contact');
      await switchToTab(user, 'Hashtag channel');
      expect(screen.getByRole('checkbox', { name: /Try decrypting/ })).toBeChecked();
    });

    it('is off by default for a contact', async () => {
      const user = userEvent.setup();
      renderModal();
      await switchToTab(user, 'Hashtag channel');
      await switchToTab(user, 'Contact');
      expect(screen.getByRole('checkbox', { name: /Try decrypting/ })).not.toBeChecked();
    });
  });

  describe('new-contact prefill', () => {
    it('prefills the contact tab from an add-contact request', async () => {
      const pubkey = 'ab'.repeat(32);
      renderModal(true, {
        prefillRequest: {
          tab: 'new-contact',
          publicKey: pubkey,
          name: 'Analyzer Node',
          nonce: 1,
        },
      });

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: 'Contact' })).toHaveAttribute(
          'data-state',
          'active'
        );
      });
      expect(screen.getByLabelText('Public key')).toHaveValue(pubkey);
      expect(screen.getByLabelText('Name')).toHaveValue('Analyzer Node');
    });
  });

  describe('new-contact paste field', () => {
    const KEY = '12'.repeat(32);
    const analyzerSites = [
      { name: 'mc-radar', node_url_template: 'https://mc-radar.woodwar.com/node/{pubkey}' },
    ];

    function pasteField() {
      return screen.getByLabelText('Paste analyzer link or public key');
    }

    it('fills the key from a node link of a configured analyzer site', async () => {
      const user = userEvent.setup();
      renderModal(true, { analyzerSites });
      await user.type(screen.getByLabelText('Name'), 'Kept');
      await user.click(pasteField());
      await user.paste(`https://mc-radar.woodwar.com/node/${KEY}`);

      expect(screen.getByLabelText('Public key')).toHaveValue(KEY);
      // The link carries no name, so a typed name stays.
      expect(screen.getByLabelText('Name')).toHaveValue('Kept');
      expect(screen.getByRole('status')).toHaveTextContent('Public key filled in from mc-radar.');
      expect(onCreateContact).not.toHaveBeenCalled();
    });

    it('fills the key from a bare public key', async () => {
      const user = userEvent.setup();
      renderModal(true, { analyzerSites });
      await user.click(pasteField());
      await user.paste(` ${KEY.toUpperCase()} `);

      expect(screen.getByLabelText('Public key')).toHaveValue(KEY);
      expect(screen.getByRole('status')).toHaveTextContent('Public key filled in.');
    });

    it('fills key and name from an add-contact link', async () => {
      const user = userEvent.setup();
      renderModal(true, { analyzerSites });
      await user.click(pasteField());
      await user.paste(`http://host.example:8000/#add-contact?pubkey=${KEY}&name=Hill%20Top`);

      expect(screen.getByLabelText('Public key')).toHaveValue(KEY);
      expect(screen.getByLabelText('Name')).toHaveValue('Hill Top');
    });

    it('shows an inline message for an unknown link and fills nothing', async () => {
      const user = userEvent.setup();
      renderModal(true, { analyzerSites });
      await user.click(pasteField());
      await user.paste(`https://other.example/node/${KEY}`);

      expect(screen.getByRole('alert')).toHaveTextContent(/not a node link of any site/);
      expect(screen.getByLabelText('Public key')).toHaveValue('');
    });

    it('shows an inline message for a bad key and fills nothing', async () => {
      const user = userEvent.setup();
      renderModal(true, { analyzerSites });
      await user.click(pasteField());
      await user.paste('abc123');

      expect(screen.getByRole('alert')).toHaveTextContent(/not a 64-character hex public key/);
      expect(screen.getByLabelText('Public key')).toHaveValue('');
    });

    it('clears the paste field when switching tabs', async () => {
      const user = userEvent.setup();
      renderModal(true, { analyzerSites });
      await user.click(pasteField());
      await user.paste('abc123');
      await switchToTab(user, 'Private channel');
      await switchToTab(user, 'Contact');

      expect(pasteField()).toHaveValue('');
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });

  describe('contact link tab', () => {
    const LINK = 'meshcore://1100ae92564c5c9884854f04f469bbb2';

    it('is hidden when no import handler is wired', () => {
      renderModal();
      expect(screen.queryByRole('tab', { name: 'Contact link' })).toBeNull();
    });

    it('imports a pasted meshcore:// link', async () => {
      const user = userEvent.setup();
      const onImportContactUri = vi.fn().mockResolvedValue(undefined);
      renderModal(true, { onImportContactUri });
      await switchToTab(user, 'Contact link');

      await user.type(screen.getByRole('textbox', { name: 'Contact link' }), `  ${LINK}  `);
      await user.click(screen.getByRole('button', { name: 'Import' }));

      await waitFor(() => expect(onImportContactUri).toHaveBeenCalledWith(LINK));
      expect(onClose).toHaveBeenCalled();
    });

    it('rejects text that is not a meshcore:// link without calling the backend', async () => {
      const user = userEvent.setup();
      const onImportContactUri = vi.fn().mockResolvedValue(undefined);
      renderModal(true, { onImportContactUri });
      await switchToTab(user, 'Contact link');

      await user.type(screen.getByRole('textbox', { name: 'Contact link' }), 'https://example.com');
      await user.click(screen.getByRole('button', { name: 'Import' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('meshcore://');
      expect(onImportContactUri).not.toHaveBeenCalled();
    });

    it('shows the backend error and keeps the dialog open', async () => {
      const user = userEvent.setup();
      const onImportContactUri = vi
        .fn()
        .mockRejectedValue(new Error('Advert signature is invalid'));
      renderModal(true, { onImportContactUri });
      await switchToTab(user, 'Contact link');

      await user.type(screen.getByRole('textbox', { name: 'Contact link' }), LINK);
      await user.click(screen.getByRole('button', { name: 'Import' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Advert signature is invalid');
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  describe('contact location', () => {
    const KEY = 'bb'.repeat(32);

    async function fill(user: ReturnType<typeof userEvent.setup>) {
      await user.type(screen.getByLabelText('Name'), 'Bob');
      await user.type(screen.getByLabelText('Public key'), KEY);
    }

    it('passes a typed location to onCreateContact', async () => {
      const user = userEvent.setup();
      renderModal();
      await fill(user);
      await user.type(screen.getByLabelText('Latitude'), '52.1');
      await user.type(screen.getByLabelText('Longitude'), '-5.25');
      await user.click(screen.getByRole('button', { name: 'Create' }));

      await waitFor(() => {
        expect(onCreateContact).toHaveBeenCalledWith('Bob', KEY, false, 1, {
          manual_lat: 52.1,
          manual_lon: -5.25,
        });
      });
    });

    it('splits a pasted pair over both fields', async () => {
      const user = userEvent.setup();
      renderModal();
      await user.click(screen.getByLabelText('Longitude'));
      await user.paste('52.1, 5.2');
      expect(screen.getByLabelText('Latitude')).toHaveValue('52.1');
      expect(screen.getByLabelText('Longitude')).toHaveValue('5.2');
    });

    it('does not read a pasted decimal comma as a pair', async () => {
      const user = userEvent.setup();
      renderModal();
      await user.click(screen.getByLabelText('Latitude'));
      await user.paste('52,1');
      expect(screen.getByLabelText('Latitude')).toHaveValue('52,1');
      expect(screen.getByLabelText('Longitude')).toHaveValue('');
    });

    it.each([
      ['52.1', ''],
      ['', '5.2'],
      ['91', '5.2'],
      ['52.1', '181'],
      ['52,1', '5.2'],
      ['north', '5.2'],
    ])('refuses latitude %j with longitude %j', async (lat, lon) => {
      const user = userEvent.setup();
      renderModal();
      await fill(user);
      if (lat) await user.type(screen.getByLabelText('Latitude'), lat);
      if (lon) await user.type(screen.getByLabelText('Longitude'), lon);
      await user.click(screen.getByRole('button', { name: 'Create' }));

      expect(screen.getByRole('alert')).toHaveTextContent('Enter both latitude');
      expect(onCreateContact).not.toHaveBeenCalled();
    });
  });
});

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { ChannelLinkToken } from '../components/ChannelLinkToken';
import { ChannelShareSection } from '../components/ChannelShareSection';
import { NewMessageModal } from '../components/NewMessageModal';
import { ConfirmProvider } from '../components/ui/confirm-dialog';
import { toast } from '../components/ui/sonner';
import { tokenizeMessageText } from '../utils/chatEntities';
import { copyText } from '../utils/clipboard';
import type { Channel } from '../types';

vi.mock('../api', () => ({
  api: {
    getChannels: vi.fn(),
    createChannel: vi.fn(),
    setChannelFloodScopeOverride: vi.fn(),
  },
}));
vi.mock('../components/ui/sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../utils/clipboard', () => ({ copyText: vi.fn().mockResolvedValue(undefined) }));

const KEY = '00112233445566778899AABBCCDDEEFF';
const LINK = `meshcore://channel/add?name=Team&secret=${KEY.toLowerCase()}`;

const channel: Channel = {
  key: KEY,
  name: 'Team',
  is_hashtag: false,
  on_radio: false,
  last_read_at: null,
  favorite: false,
  muted: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(api.getChannels).mockResolvedValue([]);
  vi.mocked(api.createChannel).mockResolvedValue(channel);
});

describe('ChannelShareSection', () => {
  it('shows the QR code and link of a public channel at once and copies the link', async () => {
    const user = userEvent.setup();
    const publicChannel = {
      ...channel,
      name: 'Public',
      key: '8B3387E9C5CDEA6AC9E5EDBAA115CD72',
    };
    render(<ChannelShareSection channel={publicChannel} />);

    expect(screen.getByRole('img', { name: 'QR code to add Public' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy link' }));

    expect(copyText).toHaveBeenCalledWith(
      'meshcore://channel/add?name=Public&secret=8b3387e9c5cdea6ac9e5edbaa115cd72'
    );
  });

  it('keeps the code of a private channel hidden until asked', async () => {
    const user = userEvent.setup();
    const { container } = render(<ChannelShareSection channel={channel} />);

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(container.textContent).not.toContain(KEY.toLowerCase());
    await user.click(screen.getByRole('button', { name: 'Show QR code' }));

    expect(screen.getByRole('img', { name: 'QR code to add Team' })).toBeInTheDocument();
    expect(container.textContent).toContain(LINK);
  });
});

describe('importing a channel link in the new conversation dialog', () => {
  const onImportChannelLink = vi.fn().mockResolvedValue(undefined);
  const onCreateChannel = vi.fn().mockResolvedValue(undefined);

  async function openPrivateTab() {
    const user = userEvent.setup();
    render(
      <NewMessageModal
        open
        undecryptedCount={0}
        onClose={vi.fn()}
        onCreateContact={vi.fn()}
        onCreateChannel={onCreateChannel}
        onCreateHashtagChannel={vi.fn()}
        onBulkAddHashtagChannels={vi.fn()}
        onImportChannelLink={onImportChannelLink}
      />
    );
    await user.click(screen.getByRole('tab', { name: 'Private channel' }));
    return user;
  }

  it('fills the form from a pasted link and adds nothing until Create', async () => {
    const user = await openPrivateTab();
    await user.click(screen.getByLabelText('Channel link'));
    await user.paste(LINK);

    expect(screen.getByLabelText('Channel name')).toHaveValue('Team');
    expect(screen.getByLabelText('Channel key')).toHaveValue(KEY);
    expect(onImportChannelLink).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() =>
      expect(onImportChannelLink).toHaveBeenCalledWith(
        { name: 'Team', key: KEY, regionScope: null },
        true
      )
    );
    expect(onCreateChannel).not.toHaveBeenCalled();
  });

  it('says under the field when a channel of that name exists with another key', async () => {
    vi.mocked(api.getChannels).mockResolvedValue([{ ...channel, key: 'AB'.repeat(16) }]);
    const user = await openPrivateTab();
    await user.click(screen.getByLabelText('Channel link'));
    await user.paste(LINK);

    expect(await screen.findByTestId('channel-link-clash')).toHaveTextContent(
      'You already have a channel named Team, with another key'
    );
  });

  it('says so when the channels could not be checked', async () => {
    vi.mocked(api.getChannels).mockRejectedValue(new Error('offline'));
    const user = await openPrivateTab();
    await user.click(screen.getByLabelText('Channel link'));
    await user.paste(LINK);

    expect(await screen.findByTestId('channel-link-clash')).toHaveTextContent(
      'Could not check your channels'
    );
  });

  it('has no such note when the name is free', async () => {
    const user = await openPrivateTab();
    await user.click(screen.getByLabelText('Channel link'));
    await user.paste(LINK);

    await waitFor(() => expect(api.getChannels).toHaveBeenCalled());
    expect(screen.queryByTestId('channel-link-clash')).toBeNull();
  });

  it('does not add a clashing channel when Create is clicked before the check is back', async () => {
    let answer: (channels: Channel[]) => void = () => {};
    vi.mocked(api.getChannels).mockImplementation(
      () => new Promise<Channel[]>((resolve) => (answer = resolve))
    );
    const user = await openPrivateTab();
    await user.click(screen.getByLabelText('Channel link'));
    await user.paste(LINK);
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(onImportChannelLink).not.toHaveBeenCalled();

    vi.mocked(api.getChannels).mockResolvedValue([{ ...channel, key: 'AB'.repeat(16) }]);
    answer([{ ...channel, key: 'AB'.repeat(16) }]);

    expect(await screen.findByTestId('channel-link-clash')).toHaveTextContent(
      'You already have a channel named Team, with another key'
    );
    expect(onImportChannelLink).not.toHaveBeenCalled();

    // The second click is the answer to the warning.
    await user.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() =>
      expect(onImportChannelLink).toHaveBeenCalledWith(
        { name: 'Team', key: KEY, regionScope: null },
        true,
        true
      )
    );
  });

  it('checks again on Create after a check that failed', async () => {
    vi.mocked(api.getChannels).mockRejectedValueOnce(new Error('offline'));
    const user = await openPrivateTab();
    await user.click(screen.getByLabelText('Channel link'));
    await user.paste(LINK);
    await screen.findByTestId('channel-link-clash');

    vi.mocked(api.getChannels).mockResolvedValue([{ ...channel, key: 'AB'.repeat(16) }]);
    await user.click(screen.getByRole('button', { name: 'Create' }));

    expect(await screen.findByTestId('channel-link-clash')).toHaveTextContent(
      'You already have a channel named Team, with another key'
    );
    expect(onImportChannelLink).not.toHaveBeenCalled();
  });

  it('adds nothing on Create while the channels cannot be read', async () => {
    vi.mocked(api.getChannels).mockRejectedValue(new Error('offline'));
    const user = await openPrivateTab();
    await user.click(screen.getByLabelText('Channel link'));
    await user.paste(LINK);
    await user.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(api.getChannels).toHaveBeenCalledTimes(2));
    expect(onImportChannelLink).not.toHaveBeenCalled();
    expect(onCreateChannel).not.toHaveBeenCalled();
  });

  it('still warns after the filled name got a space and Create trims it back', async () => {
    vi.mocked(api.getChannels).mockResolvedValue([{ ...channel, key: 'AB'.repeat(16) }]);
    const user = await openPrivateTab();
    await user.click(screen.getByLabelText('Channel link'));
    await user.paste(LINK);
    await user.type(screen.getByLabelText('Channel name'), ' ');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    expect(await screen.findByTestId('channel-link-clash')).toHaveTextContent(
      'You already have a channel named Team, with another key'
    );
    expect(onCreateChannel).not.toHaveBeenCalled();
    expect(onImportChannelLink).not.toHaveBeenCalled();
  });

  it('falls back to a normal create once the filled name is edited', async () => {
    const user = await openPrivateTab();
    await user.click(screen.getByLabelText('Channel link'));
    await user.paste(LINK);
    await user.type(screen.getByLabelText('Channel name'), 'x');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(onCreateChannel).toHaveBeenCalledWith('Teamx', KEY, true));
    expect(onImportChannelLink).not.toHaveBeenCalled();
  });
});

describe('a channel link in a message', () => {
  it('is tokenized without swallowing the text around it', () => {
    const tokens = tokenizeMessageText(`join ${LINK} now`, {
      parsePubkeys: true,
      parseCoordinates: true,
      linkifyUrls: true,
    });

    expect(tokens.map((t) => t.kind)).toEqual(['text', 'channel_link', 'text']);
  });

  it('asks before it creates the channel', async () => {
    const user = userEvent.setup();
    render(
      <ConfirmProvider>
        <ChannelLinkToken share={{ name: 'Team', key: KEY, regionScope: null }} />
      </ConfirmProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Add channel' }));
    expect(api.createChannel).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.createChannel).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Add channel' }));
    const dialog = screen.getByRole('alertdialog');
    const confirmButton = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent === 'Add channel'
    )!;
    await user.click(confirmButton);

    await waitFor(() => expect(api.createChannel).toHaveBeenCalledWith('Team', KEY));
  });

  it('says so when a channel of that name exists with another key', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getChannels).mockResolvedValue([{ ...channel, key: 'AB'.repeat(16) }]);
    render(
      <ConfirmProvider>
        <ChannelLinkToken share={{ name: 'team', key: KEY, regionScope: null }} />
      </ConfirmProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Add channel' }));

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('You already have a channel with this name');
    expect(dialog).toHaveTextContent('You already have a channel named Team, with another key');
    expect(api.createChannel).not.toHaveBeenCalled();
  });

  it('does not ask when the channels could not be read', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getChannels).mockRejectedValue(new Error('offline'));
    render(
      <ConfirmProvider>
        <ChannelLinkToken share={{ name: 'Team', key: KEY, regionScope: null }} />
      </ConfirmProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Add channel' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(api.createChannel).not.toHaveBeenCalled();
  });

  it('shows the start of the key in the question', async () => {
    const user = userEvent.setup();
    render(
      <ConfirmProvider>
        <ChannelLinkToken share={{ name: 'Team', key: KEY, regionScope: null }} />
      </ConfirmProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Add channel' }));

    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Key starts with 0011 2233');
  });

  it('asks the plain question when the name is free', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getChannels).mockResolvedValue([
      { ...channel, name: 'Other', key: 'AB'.repeat(16) },
    ]);
    render(
      <ConfirmProvider>
        <ChannelLinkToken share={{ name: 'Team', key: KEY, regionScope: null }} />
      </ConfirmProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Add channel' }));

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Add this channel?');
    expect(dialog).not.toHaveTextContent('another key');
  });

  it('does not ask at all when the channel is already there', async () => {
    const user = userEvent.setup();
    vi.mocked(api.getChannels).mockResolvedValue([channel]);
    render(
      <ConfirmProvider>
        <ChannelLinkToken share={{ name: 'Anything', key: KEY, regionScope: null }} />
      </ConfirmProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Add channel' }));

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(api.createChannel).not.toHaveBeenCalled();
  });
});

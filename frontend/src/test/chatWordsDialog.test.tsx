import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatWordsDialog } from '../components/ChatWordsDialog';
import type { ChatWordsConfig } from '../types';

vi.mock('../api', () => ({
  api: {
    getChatWordsConfig: vi.fn(),
    updateChatWordsConfig: vi.fn(),
    getChatWordsPending: vi.fn(),
    scanChatWords: vi.fn(),
    addChatWords: vi.fn(),
    rejectChatWords: vi.fn(),
    clearRejectedChatWords: vi.fn(),
    getChannelMentions: vi.fn(),
  },
}));

vi.mock('../components/ui/sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

import { api } from '../api';

const mockedApi = vi.mocked(api);

const CONFIG: ChatWordsConfig = {
  enabled: false,
  mode: 'review',
  wordlist_id: null,
  exclude_channels: ['#coredrive', '#wardrive'],
  mentions_enabled: true,
  words_added: 0,
  pending_count: 2,
  last_run_at: null,
};

const WORDLISTS = [{ id: 7, name: 'Mine', entry_count: 3, size_bytes: 20, created_at: 1 }];

function renderDialog(onWordsAdded = vi.fn(), loadedWords = new Set<string>(['apple'])) {
  render(
    <ChatWordsDialog
      open
      onClose={vi.fn()}
      wordlists={WORDLISTS}
      loadedWords={loadedWords}
      onWordsAdded={onWordsAdded}
    />
  );
  return onWordsAdded;
}

describe('ChatWordsDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedApi.getChatWordsConfig.mockResolvedValue(CONFIG);
    mockedApi.getChatWordsPending.mockResolvedValue({
      words: [
        { word: 'apple', mentions: 4, last_seen: 10, channel: '#ops' },
        { word: 'secretroom', mentions: 2, last_seen: 9, channel: '#ops' },
      ],
      total: 2,
    });
    mockedApi.getChannelMentions.mockResolvedValue({
      mentions: [
        {
          name: 'ops',
          mentions: 3,
          first_seen: 1,
          last_seen: 2,
          source_channel: '#chat',
          last_message: 'join #ops',
          known: true,
        },
        {
          name: 'hidden',
          mentions: 1,
          first_seen: 1,
          last_seen: 2,
          source_channel: '#chat',
          last_message: 'try #hidden',
          known: false,
        },
      ],
      total_names: 2,
      total_mentions: 4,
      known: 1,
      not_found: 1,
    });
  });

  it('saves the live learning settings', async () => {
    const user = userEvent.setup();
    mockedApi.updateChatWordsConfig.mockResolvedValue({ ...CONFIG, enabled: true, mode: 'auto' });
    renderDialog();

    const enabled = await screen.findByRole('checkbox', {
      name: 'Learn new words as chat comes in',
    });
    expect(screen.getByLabelText('Never learn from these channels')).toHaveValue(
      '#coredrive, #wardrive'
    );
    await user.click(enabled);
    await user.click(screen.getByRole('radio', { name: 'Add new words straight to the wordlist' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(mockedApi.updateChatWordsConfig).toHaveBeenCalledWith({
        enabled: true,
        mode: 'auto',
        mentions_enabled: true,
        exclude_channels: ['#coredrive', '#wardrive'],
        clear_wordlist: true,
      })
    );
  });

  it('takes a semicolon between the channels to leave out', async () => {
    const user = userEvent.setup();
    mockedApi.updateChatWordsConfig.mockResolvedValue(CONFIG);
    renderDialog();
    const box = await screen.findByLabelText('Never learn from these channels');
    await user.clear(box);
    await user.type(box, '#Den Haag; #ops, #test');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(mockedApi.updateChatWordsConfig).toHaveBeenCalledWith(
        expect.objectContaining({ exclude_channels: ['#Den Haag', '#ops', '#test'] })
      )
    );
  });

  it('reviews held words, hiding ones the finder already has', async () => {
    const user = userEvent.setup();
    mockedApi.addChatWords.mockResolvedValue({ wordlist_id: 7, added: 1 });
    const onWordsAdded = renderDialog();

    await user.click(await screen.findByRole('tab', { name: 'Review (2)' }));
    expect(await screen.findByText('secretroom')).toBeInTheDocument();
    expect(screen.queryByText('apple')).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'secretroom' }));
    await user.selectOptions(screen.getByLabelText('Add to'), '7');
    await user.click(screen.getByRole('button', { name: 'Add 1 word' }));

    await waitFor(() =>
      expect(mockedApi.addChatWords).toHaveBeenCalledWith({
        words: ['secretroom'],
        wordlist_id: 7,
        new_list_name: undefined,
      })
    );
    await waitFor(() => expect(onWordsAdded).toHaveBeenCalledWith(7));

    await user.click(screen.getByRole('checkbox', { name: 'Hide words the finder already has' }));
    expect(await screen.findByText('apple')).toBeInTheDocument();
  });

  it('scans stored chat over the chosen range', async () => {
    const user = userEvent.setup();
    mockedApi.scanChatWords.mockResolvedValue({
      words: [{ word: 'brandnew', mentions: 5, last_seen: 3, channel: '#ops' }],
      total: 1,
      messages_scanned: 40,
    });
    renderDialog();

    await user.click(await screen.findByRole('tab', { name: 'Scan stored chat' }));
    await user.selectOptions(screen.getByLabelText('Look back'), '24');
    await user.click(screen.getByRole('button', { name: 'Scan' }));

    expect(mockedApi.scanChatWords).toHaveBeenCalledWith(24);
    expect(await screen.findByText('brandnew')).toBeInTheDocument();
    expect(screen.getByText(/1 new words in 40 messages/)).toBeInTheDocument();
  });

  it('lists #channel mentions with known and not found counts', async () => {
    const user = userEvent.setup();
    renderDialog();

    await user.click(await screen.findByRole('tab', { name: '#channel mentions' }));
    expect(await screen.findByText('#ops')).toBeInTheDocument();
    expect(screen.getByText('1 known')).toBeInTheDocument();
    expect(screen.getByText('1 not found yet')).toBeInTheDocument();
    const hiddenRow = screen.getByText('#hidden').closest('tr');
    expect(hiddenRow).not.toBeNull();
    expect(within(hiddenRow as HTMLElement).getByText('Not found yet')).toBeInTheDocument();
    expect(hiddenRow).toHaveAttribute('title', 'try #hidden');
  });
});

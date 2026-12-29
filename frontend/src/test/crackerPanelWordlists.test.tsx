import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CrackerPanel } from '../components/CrackerPanel';

const { setWordlist } = vi.hoisted(() => ({ setWordlist: vi.fn() }));

vi.mock('meshcore-hashtag-cracker', async (importOriginal) => {
  const actual = await importOriginal<typeof import('meshcore-hashtag-cracker')>();
  return {
    ...actual,
    GroupTextCracker: class {
      decodePacket(hex: string) {
        return actual.GroupTextCracker.prototype.decodePacket(hex);
      }
      isGpuAvailable() {
        return false;
      }
      destroy() {}
      setWordlist(words: string[]) {
        setWordlist(words);
      }
      abort() {}
    },
  };
});

vi.mock('meshcore-hashtag-cracker/wordlist', () => ({
  ENGLISH_WORDLIST: ['apple', 'banana'],
}));

vi.mock('nosleep.js', () => ({
  default: class {
    enable() {}
    disable() {}
  },
}));

vi.mock('../api', () => ({
  api: {
    getUndecryptedPacketCount: vi.fn(),
    listWordlists: vi.fn(),
    getWordlistWords: vi.fn(),
    getChannelMentionWords: vi.fn(),
    addWordlistWords: vi.fn(),
    removeWordlistWords: vi.fn(),
  },
}));

vi.mock('../components/ui/sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

import { api } from '../api';

const mockedApi = vi.mocked(api);

const FILES: Record<string, string> = {
  'wordlists/nl.txt': 'fiets\ngracht\n',
  'wordlists/known-channels.txt': 'amsterdam\nmeshcore-nl\n',
};

function lastWordlist(): string[] {
  const calls = setWordlist.mock.calls;
  return calls[calls.length - 1][0] as string[];
}

describe('CrackerPanel wordlist selection', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockedApi.getUndecryptedPacketCount.mockResolvedValue({ count: 0 });
    mockedApi.listWordlists.mockResolvedValue({ wordlists: [] });
    mockedApi.getChannelMentionWords.mockResolvedValue({ words: [] });
    fetchMock = vi.fn(async (url: string) => {
      const body = FILES[url];
      return {
        ok: body !== undefined,
        status: body !== undefined ? 200 : 404,
        text: async () => body ?? '',
      };
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads English and the known channels by default, not the Dutch list', async () => {
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);

    await waitFor(() => expect(setWordlist).toHaveBeenCalled());

    expect(lastWordlist()).toEqual(['apple', 'banana', 'amsterdam', 'meshcore-nl']);
    expect(fetchMock).toHaveBeenCalledWith('wordlists/known-channels.txt');
    expect(fetchMock).not.toHaveBeenCalledWith('wordlists/nl.txt');
  });

  it('lets the known channels be switched off on their own', async () => {
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    await waitFor(() => expect(setWordlist).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: 'Wordlists' }));
    const known = screen.getByRole('checkbox', { name: /Known channels \(MCCL\)/ });
    expect(known).toBeChecked();
    fireEvent.click(known);

    await waitFor(() => expect(lastWordlist()).toEqual(['apple', 'banana']));
  });

  it('merges every selected list when several are on at once', async () => {
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    await waitFor(() => expect(setWordlist).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: 'Wordlists' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Dutch \(NL\)/ }));

    await waitFor(() =>
      expect(lastWordlist()).toEqual([
        'apple',
        'banana',
        'fiets',
        'gracht',
        'amsterdam',
        'meshcore-nl',
      ])
    );
  });

  it('adds #channel names mentioned in chat, and lets them be switched off', async () => {
    mockedApi.getChannelMentionWords.mockResolvedValue({ words: ['secretroom', 'apple'] });
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);

    await waitFor(() =>
      expect(lastWordlist()).toEqual(['apple', 'banana', 'amsterdam', 'meshcore-nl', 'secretroom'])
    );

    fireEvent.click(screen.getByRole('button', { name: 'Wordlists' }));
    const mentioned = screen.getByRole('checkbox', { name: /Mentioned #channels/ });
    expect(mentioned).toBeChecked();
    fireEvent.click(mentioned);

    await waitFor(() =>
      expect(lastWordlist()).toEqual(['apple', 'banana', 'amsterdam', 'meshcore-nl'])
    );
  });

  it('still builds the wordlist when the mentioned channels cannot be loaded', async () => {
    mockedApi.getChannelMentionWords.mockRejectedValue(new Error('offline'));
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);

    await waitFor(() =>
      expect(lastWordlist()).toEqual(['apple', 'banana', 'amsterdam', 'meshcore-nl'])
    );
  });

  it('tries lists in the chosen order and shows their word counts', async () => {
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    await waitFor(() =>
      expect(lastWordlist()).toEqual(['apple', 'banana', 'amsterdam', 'meshcore-nl'])
    );

    fireEvent.click(screen.getByRole('button', { name: 'Wordlists' }));
    expect(
      await screen.findByRole('checkbox', { name: /Known channels \(MCCL\).*2 entries/ })
    ).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Move Known channels (MCCL) up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Known channels (MCCL) up' }));

    await waitFor(() =>
      expect(lastWordlist()).toEqual(['amsterdam', 'meshcore-nl', 'apple', 'banana'])
    );
    expect(JSON.parse(localStorage.getItem('meshcore-wordlist-layout') ?? '{}').order[0]).toBe(
      'known'
    );

    fireEvent.click(screen.getByRole('button', { name: 'All off' }));
    await waitFor(() => expect(lastWordlist()).toEqual([]));
  });

  it('views and edits a stored list', async () => {
    mockedApi.listWordlists.mockResolvedValue({
      wordlists: [{ id: 5, name: 'Mine', entry_count: 2, size_bytes: 10, created_at: 1 }],
    });
    mockedApi.getWordlistWords.mockResolvedValue({ words: ['alpha', 'beta'] });
    mockedApi.addWordlistWords.mockResolvedValue({ changed: 1, entry_count: 3 });
    localStorage.setItem(
      'meshcore-wordlist-selection',
      JSON.stringify({ english: false, dutch: false, knownChannels: false, customIds: [5] })
    );
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    await waitFor(() => expect(lastWordlist()).toEqual(['alpha', 'beta']));

    fireEvent.click(screen.getByRole('button', { name: 'Wordlists' }));
    fireEvent.click(await screen.findByRole('button', { name: 'View Mine' }));
    expect(await screen.findByText('2 words')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Words to add'), { target: { value: 'gamma, delta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add words' }));
    await waitFor(() =>
      expect(mockedApi.addWordlistWords).toHaveBeenCalledWith(5, ['gamma', 'delta'])
    );
  });

  it('uses only the known channels when the other lists are off', async () => {
    localStorage.setItem(
      'meshcore-wordlist-selection',
      JSON.stringify({
        english: false,
        dutch: false,
        knownChannels: true,
        mentionedChannels: false,
        customIds: [],
      })
    );

    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);

    await waitFor(() => expect(setWordlist).toHaveBeenCalled());
    expect(lastWordlist()).toEqual(['amsterdam', 'meshcore-nl']);
  });
});

// The finder panel with names that hold capitals or spaces: the real library
// checks self-made packets, only its GPU/CPU search is replaced.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CrackerPanel } from '../components/CrackerPanel';
import { groupTextPacket } from './helpers/finderTestPackets';
import type { Channel } from '../types';

const { engineCrack, setWordlist } = vi.hoisted(() => ({
  engineCrack: vi.fn(),
  setWordlist: vi.fn(),
}));

vi.mock('meshcore-hashtag-cracker', async (importOriginal) => {
  const actual = await importOriginal<typeof import('meshcore-hashtag-cracker')>();
  return {
    ...actual,
    GroupTextCracker: class extends actual.GroupTextCracker {
      isGpuAvailable() {
        return true;
      }
      setWordlist(words: string[]) {
        setWordlist(words);
      }
      async crack(hex: string) {
        return engineCrack(hex);
      }
    },
  };
});
vi.mock('meshcore-hashtag-cracker/wordlist', () => ({ ENGLISH_WORDLIST: ['apple'] }));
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
    getUndecryptedGroupSamples: vi.fn(),
    checkStillUndecrypted: vi.fn(),
    decryptHistoricalPackets: vi.fn(),
    addWordlistWords: vi.fn(),
  },
}));
vi.mock('../components/ui/sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { api } from '../api';

const mockedApi = vi.mocked(api);

const channel = (name: string): Channel =>
  ({
    key: groupTextPacket(name, 'x: y').key.toUpperCase(),
    name: '#' + name,
    is_hashtag: true,
  }) as Channel;

/** Put one stored packet of `name` in the queue and start the search. */
async function search(name: string, props: { channels?: Channel[] } = {}) {
  const packet = groupTextPacket(name, 'carol: hello');
  const now = Math.floor(Date.now() / 1000);
  mockedApi.getUndecryptedGroupSamples.mockResolvedValueOnce({
    samples: [{ id: 21, timestamp: now, data: packet.hex, channel_hash: 'aa' }],
    total_packets: 1,
    remaining: 1,
    groups: [{ channel_hash: 'aa', packets: 1, newest: now, oldest: now, sampled: 1 }],
  });
  const onChannelCreate = vi.fn(async () => {});
  const view = render(
    <CrackerPanel channels={props.channels ?? []} onChannelCreate={onChannelCreate} visible />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Historical scan' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start historical scan' }));
  await screen.findByText(/Stored messages: 1 waiting/);
  const start = screen.getByRole('button', { name: 'Find channels' });
  await waitFor(() => expect(start).not.toBeDisabled());
  fireEvent.click(start);
  return { packet, onChannelCreate, view };
}

describe('CrackerPanel: names with capitals and spaces', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    engineCrack.mockResolvedValue({ found: false });
    mockedApi.getUndecryptedPacketCount.mockResolvedValue({ count: 1 });
    mockedApi.listWordlists.mockResolvedValue({ wordlists: [] });
    mockedApi.getChannelMentionWords.mockResolvedValue({ words: [] });
    mockedApi.getUndecryptedGroupSamples.mockResolvedValue({
      samples: [],
      total_packets: 1,
      remaining: 0,
      groups: [],
    });
    mockedApi.checkStillUndecrypted.mockImplementation(async (ids: number[]) => ({
      undecrypted: ids,
    }));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, text: async () => 'test\n' }))
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('adds #Test beside the #test that is already there, and points at the twin', async () => {
    const { packet, onChannelCreate, view } = await search('Test', { channels: [channel('test')] });
    await waitFor(() => expect(onChannelCreate).toHaveBeenCalledWith('#Test', packet.key));
    expect(engineCrack).not.toHaveBeenCalled();
    expect(mockedApi.decryptHistoricalPackets).toHaveBeenCalledWith({
      key_type: 'channel',
      channel_name: '#Test',
    });
    const registry = JSON.parse(localStorage.getItem('meshcore-channel-registry') ?? '[]');
    expect(registry.map((e: { channel: string }) => e.channel)).toEqual(['#Test']);

    // Both channels are in the list now; the note stays.
    view.rerender(
      <CrackerPanel
        channels={[channel('test'), channel('Test')]}
        onChannelCreate={onChannelCreate}
        visible
      />
    );
    expect(await screen.findByText(/Not the same channel as #test/)).toBeInTheDocument();
  });

  it('does not add a channel that is there already, whatever the case of its key', async () => {
    const { onChannelCreate } = await search('Test', { channels: [channel('Test')] });
    await screen.findByText('#Test');
    expect(onChannelCreate).not.toHaveBeenCalled();
    expect(screen.queryByText(/Not the same channel as/)).toBeNull();
  });

  it('tries a name with a space from an own list as written', async () => {
    mockedApi.listWordlists.mockResolvedValue({
      wordlists: [{ id: 5, name: 'Mine', entry_count: 1, size_bytes: 9, created_at: 1 }],
    });
    mockedApi.getWordlistWords.mockResolvedValue({ words: ['Den Haag'] });
    localStorage.setItem('meshcore-wordlist-selection', JSON.stringify({ customIds: [5] }));
    const { packet, onChannelCreate } = await search('Den Haag');
    await waitFor(() => expect(onChannelCreate).toHaveBeenCalledWith('#Den Haag', packet.key));
  });

  it('does not spell the words of an own list in other ways', async () => {
    mockedApi.listWordlists.mockResolvedValue({
      wordlists: [{ id: 5, name: 'Mine', entry_count: 1, size_bytes: 9, created_at: 1 }],
    });
    mockedApi.getWordlistWords.mockResolvedValue({ words: ['almere'] });
    localStorage.setItem('meshcore-wordlist-selection', JSON.stringify({ customIds: [5] }));
    const { onChannelCreate } = await search('Almere');
    await waitFor(() => expect(engineCrack).toHaveBeenCalled());
    expect(onChannelCreate).not.toHaveBeenCalled();
  });

  it('leaves the other spellings out when the search method is off', async () => {
    localStorage.setItem(
      'meshcore-finder-methods',
      JSON.stringify({ stored: { spellings: false } })
    );
    const { onChannelCreate } = await search('Test');
    await waitFor(() => expect(engineCrack).toHaveBeenCalled());
    expect(onChannelCreate).not.toHaveBeenCalled();
  });

  it('gives the large search each word once in lowercase', async () => {
    mockedApi.getChannelMentionWords.mockResolvedValue({ words: ['Test', 'NewRoom', 'newroom'] });
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    await waitFor(() => expect(setWordlist).toHaveBeenLastCalledWith(['apple', 'test', 'newroom']));
  });

  it('has the setting per kind of packet, tied to the wordlists', async () => {
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    fireEvent.click(screen.getByRole('button', { name: 'Search methods' }));
    const live = screen.getByRole('checkbox', { name: 'Other spellings (Live)' });
    expect(live).toBeChecked();
    fireEvent.click(live);
    expect(live).not.toBeChecked();
    const stored = screen.getByRole('checkbox', { name: 'Other spellings (Stored)' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Wordlists (Stored)' }));
    expect(stored).toBeDisabled();
  });

  it('adds a name with a space to an own list as one name', async () => {
    mockedApi.listWordlists.mockResolvedValue({
      wordlists: [{ id: 5, name: 'Mine', entry_count: 1, size_bytes: 9, created_at: 1 }],
    });
    mockedApi.getWordlistWords.mockResolvedValue({ words: ['Zwolle', 'almere'] });
    mockedApi.addWordlistWords.mockResolvedValue({ changed: 2, entry_count: 3 });
    localStorage.setItem('meshcore-wordlist-selection', JSON.stringify({ customIds: [5] }));
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    fireEvent.click(screen.getByRole('button', { name: 'Wordlists' }));
    fireEvent.click(await screen.findByRole('button', { name: 'View Mine' }));
    await screen.findByText('Zwolle');
    fireEvent.change(screen.getByRole('textbox', { name: 'Search words' }), {
      target: { value: 'zwol' },
    });
    expect(screen.getByText('Zwolle')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Names to add'), {
      target: { value: 'Den Haag\n  NL-Public ,test; ops' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add names' }));
    await waitFor(() =>
      expect(mockedApi.addWordlistWords).toHaveBeenCalledWith(5, [
        'Den Haag',
        'NL-Public',
        'test',
        'ops',
      ])
    );
  });
});

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CrackerPanel } from '../components/CrackerPanel';
import { timestampWindowSeconds } from '../lib/finderMethods';
import * as finderPresence from '../popout/finderPresence';
import * as popoutMode from '../popout/popoutMode';

const { crack } = vi.hoisted(() => ({ crack: vi.fn() }));

vi.mock('meshcore-hashtag-cracker', () => ({
  GroupTextCracker: class {
    isGpuAvailable() {
      return true;
    }
    destroy() {}
    setWordlist() {}
    abort() {}
    crack(data: string, options: unknown) {
      return crack(data, options);
    }
  },
}));

vi.mock('meshcore-hashtag-cracker/wordlist', () => ({
  ENGLISH_WORDLIST: ['apple'],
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
    getUndecryptedGroupSamples: vi.fn(),
    checkStillUndecrypted: vi.fn(),
  },
}));

vi.mock('../components/ui/sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

import { api } from '../api';

const mockedApi = vi.mocked(api);

// GROUP_TEXT flood header, empty path, then channel hash + MAC + 16 bytes.
const STORED_A = '1500aa1111' + '00'.repeat(16);
const STORED_B = '1500bb2222' + '01'.repeat(16);

describe('timestampWindowSeconds', () => {
  it('is 30 days for a new packet and grows with the packet age', () => {
    const now = 1_000_000_000_000;
    expect(timestampWindowSeconds(now / 1000, 30, now)).toBe(30 * 86400);
    expect(timestampWindowSeconds(now / 1000 - 60 * 86400, 30, now)).toBe(90 * 86400);
    expect(timestampWindowSeconds(now / 1000, 7, now)).toBe(7 * 86400);
  });
});

describe('CrackerPanel historical scan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockedApi.getUndecryptedPacketCount.mockResolvedValue({ count: 2 });
    mockedApi.listWordlists.mockResolvedValue({ wordlists: [] });
    mockedApi.getChannelMentionWords.mockResolvedValue({ words: [] });
    mockedApi.getUndecryptedGroupSamples.mockResolvedValue({
      samples: [
        { id: 11, timestamp: 100, data: STORED_A, channel_hash: 'aa' },
        { id: 12, timestamp: 90, data: STORED_B, channel_hash: 'bb' },
      ],
      total_packets: 40,
      groups: [
        { channel_hash: 'aa', packets: 30, newest: 100, oldest: 1, sampled: 1 },
        { channel_hash: 'bb', packets: 10, newest: 90, oldest: 1, sampled: 1 },
      ],
    });
    // Packet 11 was decrypted meanwhile (a found key decrypted it); 12 was not.
    mockedApi.checkStillUndecrypted.mockImplementation(async (ids: number[]) => ({
      undecrypted: ids.filter((id) => id !== 11),
    }));
    crack.mockResolvedValue({ found: false });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, text: async () => 'amsterdam\n' }))
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('queues stored group messages and skips ones decrypted meanwhile', async () => {
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);

    fireEvent.click(screen.getByRole('button', { name: 'Historical scan' }));
    fireEvent.change(screen.getByRole('combobox', { name: /Look back/ }), {
      target: { value: '24' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add to queue' }));

    await waitFor(() =>
      expect(mockedApi.getUndecryptedGroupSamples).toHaveBeenCalledWith({
        hours: 24,
        perHash: 3,
        limit: 500,
      })
    );
    expect(
      await screen.findByText(/40 undecrypted group messages in this range over 2 channel hashes/)
    ).toBeInTheDocument();
    expect(screen.getByText(/Stored messages: 2 waiting/)).toBeInTheDocument();

    const start = await screen.findByRole('button', { name: 'Find Channels' });
    await waitFor(() => expect(start).not.toBeDisabled());
    fireEvent.click(start);

    await waitFor(() => expect(crack).toHaveBeenCalledTimes(1));
    expect(crack).toHaveBeenCalledWith(STORED_B, expect.objectContaining({ useDictionary: true }));
    expect(mockedApi.checkStillUndecrypted).toHaveBeenCalledWith([11]);
    await waitFor(() =>
      expect(
        screen.getByText(/Stored messages: 0 waiting, 0 found, 1 not found/)
      ).toBeInTheDocument()
    );

    fireEvent.click(screen.getByRole('button', { name: 'Stop Search' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove stored messages from the queue' }));
    expect(screen.queryByText(/Stored messages:/)).not.toBeInTheDocument();
  });
});

describe('CrackerPanel finder window hand-over', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockedApi.getUndecryptedPacketCount.mockResolvedValue({ count: 0 });
    mockedApi.listWordlists.mockResolvedValue({ wordlists: [] });
    mockedApi.getChannelMentionWords.mockResolvedValue({ words: [] });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, text: async () => 'amsterdam\n' }))
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('does not search in the main tab while the finder window is open', async () => {
    const watched = vi.spyOn(finderPresence, 'watchFinderWindow');
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    await waitFor(() => expect(watched).toHaveBeenCalled());
    const onChange = watched.mock.calls[0][0];

    act(() => onChange({ open: true, running: true }));
    expect(
      await screen.findByText('The Channel Finder is searching in its own window.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Find Channels' })).toBeDisabled();

    act(() => onChange({ open: false, running: false }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Find Channels' })).not.toBeDisabled()
    );
  });

  it('opens the finder window from Pop out, and has no Pop out inside it', async () => {
    const open = vi.spyOn(popoutMode, 'openFinderPopout').mockReturnValue(true);
    const { unmount } = render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    fireEvent.click(screen.getByRole('button', { name: 'Pop out' }));
    expect(open).toHaveBeenCalled();
    unmount();

    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible inPopout />);
    expect(screen.queryByRole('button', { name: 'Pop out' })).not.toBeInTheDocument();
  });
});

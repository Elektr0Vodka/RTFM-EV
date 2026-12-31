import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CrackerPanel } from '../components/CrackerPanel';
import { timestampWindowSeconds } from '../lib/finderMethods';
import * as finderPresence from '../popout/finderPresence';
import * as popoutMode from '../popout/popoutMode';

const { crack } = vi.hoisted(() => ({ crack: vi.fn() }));

vi.mock('meshcore-hashtag-cracker', async (importOriginal) => {
  const actual = await importOriginal<typeof import('meshcore-hashtag-cracker')>();
  return {
    ...actual,
    GroupTextCracker: class {
      decodePacket(hex: string) {
        return actual.GroupTextCracker.prototype.decodePacket(hex);
      }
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
  };
});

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
    mockedApi.getUndecryptedGroupSamples.mockResolvedValueOnce({
      samples: [
        { id: 11, timestamp: 100, data: STORED_A, channel_hash: 'aa' },
        { id: 12, timestamp: 90, data: STORED_B, channel_hash: 'bb' },
      ],
      total_packets: 40,
      remaining: 40,
      groups: [
        { channel_hash: 'aa', packets: 30, newest: 100, oldest: 1, sampled: 1 },
        { channel_hash: 'bb', packets: 10, newest: 90, oldest: 1, sampled: 1 },
      ],
    });
    // The second round finds nothing left: the scan is done.
    mockedApi.getUndecryptedGroupSamples.mockResolvedValue({
      samples: [],
      total_packets: 40,
      remaining: 0,
      groups: [],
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

  it('scans stored group messages in rounds and skips ones decrypted meanwhile', async () => {
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);

    fireEvent.click(screen.getByRole('button', { name: 'Historical scan' }));
    fireEvent.change(screen.getByRole('combobox', { name: /Look back/ }), {
      target: { value: '24' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Start historical scan' }));

    await waitFor(() =>
      expect(mockedApi.getUndecryptedGroupSamples).toHaveBeenCalledWith({
        hours: 24,
        perHash: 8,
        limit: 2048,
        excludeIds: [],
      })
    );
    expect(
      await screen.findByText(
        /Round 1: 2 added, 2 tried so far\. 40 undecrypted group messages left/
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/Stored messages: 2 waiting/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop historical scan' })).toBeInTheDocument();

    const start = await screen.findByRole('button', { name: 'Find channels' });
    await waitFor(() => expect(start).not.toBeDisabled());
    fireEvent.click(start);

    await waitFor(() => expect(crack).toHaveBeenCalledTimes(1));
    expect(crack).toHaveBeenCalledWith(STORED_B, expect.objectContaining({ useDictionary: true }));
    expect(mockedApi.checkStillUndecrypted).toHaveBeenCalledWith([11]);

    // Round one worked through: round two asks for the rest, leaving out what was tried.
    await waitFor(() =>
      expect(mockedApi.getUndecryptedGroupSamples).toHaveBeenLastCalledWith({
        hours: 24,
        perHash: 8,
        limit: 2048,
        excludeIds: [11, 12],
      })
    );
    expect(
      await screen.findByRole('button', { name: 'Start historical scan' })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop search' }));
  });

  it('stops a historical scan and takes its waiting packets out', async () => {
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    fireEvent.click(screen.getByRole('button', { name: 'Historical scan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start historical scan' }));
    expect(await screen.findByText(/Stored messages: 2 waiting/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop historical scan' }));
    expect(screen.queryByText(/Stored messages:/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start historical scan' })).toBeInTheDocument();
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
    expect(screen.getByRole('button', { name: 'Find channels' })).toBeDisabled();

    act(() => onChange({ open: false, running: false }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Find channels' })).not.toBeDisabled()
    );
  });

  it('re-checks an open finder window every 10 seconds', async () => {
    const probe = vi.fn();
    const watched = vi
      .spyOn(finderPresence, 'watchFinderWindow')
      .mockReturnValue({ probe, close: vi.fn() });
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    await waitFor(() => expect(watched).toHaveBeenCalled());
    vi.useFakeTimers();
    try {
      act(() => watched.mock.calls[0][0]({ open: true, running: false }));
      probe.mockClear();
      act(() => vi.advanceTimersByTime(10_000));
      expect(probe).toHaveBeenCalledTimes(1);
      act(() => watched.mock.calls[0][0]({ open: false, running: false }));
      probe.mockClear();
      act(() => vi.advanceTimersByTime(30_000));
      expect(probe).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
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

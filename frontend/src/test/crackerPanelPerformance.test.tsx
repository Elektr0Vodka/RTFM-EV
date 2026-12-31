import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CrackerPanel } from '../components/CrackerPanel';
import { DEFAULT_METHODS, crackOptionsFor } from '../lib/finderMethods';
import { STORAGE_KEY } from '../lib/finderPerformance';

const { crack, gpu, cpuEngines, cpuCrack } = vi.hoisted(() => ({
  crack: vi.fn(),
  gpu: { available: true },
  cpuEngines: [] as number[],
  cpuCrack: vi.fn(),
}));

vi.mock('meshcore-hashtag-cracker', async (importOriginal) => {
  const actual = await importOriginal<typeof import('meshcore-hashtag-cracker')>();
  return {
    ...actual,
    GroupTextCracker: class {
      decodePacket(hex: string) {
        return actual.GroupTextCracker.prototype.decodePacket(hex);
      }
      isGpuAvailable() {
        return gpu.available;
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

// The worker pool: records the worker count it was made with and its cracks.
vi.mock('../lib/finderCpuEngine', () => ({
  FinderCpuEngine: class {
    workerCount: number;
    constructor(workers: number) {
      this.workerCount = workers;
      cpuEngines.push(workers);
    }
    setWordlist() {}
    abort() {}
    destroy() {}
    crack(data: string, options: unknown, onProgress?: (p: unknown) => void) {
      return cpuCrack(data, options, onProgress);
    }
  },
}));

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
  },
}));

vi.mock('../components/ui/sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

import { api } from '../api';

const mockedApi = vi.mocked(api);
const STORED = '1500aa1111' + '00'.repeat(16);
const RECEIVED = 100;
const NOW = 1_700_000_000_000;

/** Queue one stored packet through a historical scan, then press Find channels. */
async function startOnePacket() {
  fireEvent.click(screen.getByRole('button', { name: 'Historical scan' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start historical scan' }));
  expect(await screen.findByText(/Stored messages: 1 waiting/)).toBeInTheDocument();
  const start = await screen.findByRole('button', { name: 'Find channels' });
  await waitFor(() => expect(start).not.toBeDisabled());
  fireEvent.click(start);
}

describe('CrackerPanel performance settings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    cpuEngines.length = 0;
    gpu.available = true;
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: 8, configurable: true });
    vi.stubGlobal('Worker', class {});
    mockedApi.getUndecryptedPacketCount.mockResolvedValue({ count: 1 });
    mockedApi.listWordlists.mockResolvedValue({ wordlists: [] });
    mockedApi.getChannelMentionWords.mockResolvedValue({ words: [] });
    mockedApi.getUndecryptedGroupSamples.mockResolvedValueOnce({
      samples: [{ id: 21, timestamp: RECEIVED, data: STORED, channel_hash: 'aa' }],
      total_packets: 1,
      remaining: 1,
      groups: [{ channel_hash: 'aa', packets: 1, newest: RECEIVED, oldest: RECEIVED, sampled: 1 }],
    });
    mockedApi.getUndecryptedGroupSamples.mockResolvedValue({
      samples: [],
      total_packets: 1,
      remaining: 0,
      groups: [],
    });
    mockedApi.checkStillUndecrypted.mockImplementation(async (ids: number[]) => ({
      undecrypted: ids,
    }));
    crack.mockResolvedValue({ found: false });
    cpuCrack.mockImplementation(
      async (_d: string, _o: unknown, onProgress?: (p: unknown) => void) => {
        onProgress?.({
          checked: 10,
          total: 100,
          percent: 10,
          rateKeysPerSec: 2_500_000,
          etaSeconds: 5,
          elapsedSeconds: 1,
          currentLength: 3,
          currentPosition: 'abc',
          phase: 'bruteforce',
        });
        return new Promise(() => {});
      }
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, text: async () => 'amsterdam\n' }))
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('with the defaults runs the library on the GPU with the same options as before', async () => {
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    await startOnePacket();

    await waitFor(() => expect(crack).toHaveBeenCalledTimes(1));
    const options = crack.mock.calls[0][1];
    // The options the finder passed before the performance settings existed.
    expect(options).toEqual(crackOptionsFor(DEFAULT_METHODS.stored, RECEIVED, 30, { nowMs: NOW }));
    expect(options).not.toHaveProperty('gpuDispatchMs');
    expect(options).not.toHaveProperty('forceCpu');
    expect(cpuEngines).toEqual([]);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(
      JSON.stringify({ gpu: 'auto', intensity: 'normal', workers: 'auto' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Stop search' }));
  });

  it('passes the Turbo intensity to the library as the old Turbo mode did', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ gpu: 'auto', intensity: 'turbo', workers: 'auto' })
    );
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    await startOnePacket();
    await waitFor(() => expect(crack).toHaveBeenCalledTimes(1));
    expect(crack.mock.calls[0][1]).toMatchObject({ gpuDispatchMs: 10000 });
    fireEvent.click(screen.getByRole('button', { name: 'Stop search' }));
  });

  it('with the GPU off searches on the chosen number of CPU workers', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ gpu: 'off', intensity: 'normal', workers: 3 })
    );
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    await startOnePacket();

    await waitFor(() => expect(cpuCrack).toHaveBeenCalledTimes(1));
    expect(cpuEngines).toEqual([3]);
    expect(crack).not.toHaveBeenCalled();
    expect(cpuCrack.mock.calls[0][1]).not.toHaveProperty('gpuDispatchMs');
    expect(await screen.findByTestId('finder-readout')).toHaveTextContent(
      'CPU, 3 workers • 2.5 Mkeys/s'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Stop search' }));
  });

  it('without WebGPU starts on Auto workers instead of refusing', async () => {
    gpu.available = false;
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    expect(
      await screen.findByText(/the finder searches on CPU workers instead/)
    ).toBeInTheDocument();
    await startOnePacket();
    await waitFor(() => expect(cpuCrack).toHaveBeenCalledTimes(1));
    // Auto: one fewer than the 8 logical cores.
    expect(cpuEngines).toEqual([7]);
    fireEvent.click(screen.getByRole('button', { name: 'Stop search' }));
  });

  it('shows the Performance block collapsed, remembers changes and resets them', async () => {
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    expect(screen.queryByTestId('finder-performance')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Performance' }));
    const block = screen.getByTestId('finder-performance');
    expect(within(block).getByTestId('finder-performance-engine')).toHaveTextContent(
      'GPU (WebGPU)'
    );
    const reset = within(block).getByRole('button', { name: 'Reset to defaults' });
    expect(reset).toBeDisabled();

    fireEvent.click(within(block).getByRole('button', { name: 'Off (CPU only)' }));
    fireEvent.click(within(block).getByRole('button', { name: 'Light' }));
    fireEvent.change(within(block).getByLabelText('CPU workers'), { target: { value: '2' } });
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      gpu: 'off',
      intensity: 'light',
      workers: 2,
    });
    expect(within(block).getByTestId('finder-performance-engine')).toHaveTextContent(
      'CPU, 2 workers'
    );
    // Workers offered: 1 to the 8 logical cores, plus Auto (7).
    expect(within(block).getAllByRole('option')).toHaveLength(9);
    expect(within(block).getByRole('option', { name: 'Auto (7)' })).toBeInTheDocument();

    fireEvent.click(reset);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      gpu: 'auto',
      intensity: 'normal',
      workers: 'auto',
    });
  });

  it('locks GPU use and workers while searching, but not the intensity', async () => {
    render(<CrackerPanel channels={[]} onChannelCreate={vi.fn()} visible />);
    fireEvent.click(screen.getByRole('button', { name: 'Performance' }));
    crack.mockReturnValue(new Promise(() => {}));
    await startOnePacket();
    await waitFor(() => expect(crack).toHaveBeenCalledTimes(1));

    const block = screen.getByTestId('finder-performance');
    expect(within(block).getByRole('button', { name: 'Off (CPU only)' })).toBeDisabled();
    expect(within(block).getByLabelText('CPU workers')).toBeDisabled();
    expect(within(block).getByRole('button', { name: 'Turbo' })).not.toBeDisabled();
    expect(within(block).getByText(/locked while the finder searches/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop search' }));
  });
});

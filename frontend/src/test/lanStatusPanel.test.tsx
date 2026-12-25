import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LanStatusPanel, airtimePoints } from '../components/lanObservers/LanStatusPanel';
import type { LanStatusSample } from '../types';
import { ATTIC } from './viewpointFixtures';

const mocks = vi.hoisted(() => ({
  lanObserverHistory: vi.fn(),
  getEventCategories: async () => [{ id: 1, name: 'Hardware', hidden: false, event_count: 1 }],
}));
vi.mock('../api', async (load) => ({ ...(await load<object>()), api: mocks }));

const sample = (at: number, changes: Partial<LanStatusSample> = {}): LanStatusSample => ({
  data_source: 'lan_observer',
  received_at: at,
  battery_mv: 4100,
  noise_floor: -115,
  tx_air_secs: at / 100,
  rx_air_secs: at / 10,
  ...changes,
});

beforeEach(() => {
  mocks.lanObserverHistory.mockReset();
});

describe('LanStatusPanel', () => {
  it('shows battery, noise floor and airtime, with no way to share them', async () => {
    mocks.lanObserverHistory.mockResolvedValue([sample(1000), sample(1300), sample(1600)]);
    render(<LanStatusPanel publicKey={ATTIC} hours={24} />);
    for (const name of ['Battery', 'Noise floor', 'Send airtime', 'Receive airtime']) {
      expect(await screen.findByRole('img', { name })).toBeTruthy();
    }
    expect(mocks.lanObserverHistory.mock.calls[0].slice(0, 2)).toEqual([ATTIC, 24]);
    // The usual chart opens a panel with a Share button; these are LAN data and may not leave.
    const buttons = (await screen.findAllByRole('button')).map((b) => b.getAttribute('aria-label'));
    expect(new Set(buttons)).toEqual(new Set(['Event marks (off)']));
  });

  it('leaves out what the observer does not report', async () => {
    const mains = { battery_mv: null, tx_air_secs: null, rx_air_secs: null };
    mocks.lanObserverHistory.mockResolvedValue([sample(1000, mains), sample(1300, mains)]);
    render(<LanStatusPanel publicKey={ATTIC} hours={24} />);
    expect(await screen.findByRole('img', { name: 'Noise floor' })).toBeTruthy();
    expect(screen.getAllByRole('img')).toHaveLength(1);
  });

  it('says so when there is nothing to draw, or no answer', async () => {
    mocks.lanObserverHistory.mockResolvedValue([sample(1000)]);
    const { unmount } = render(<LanStatusPanel publicKey={ATTIC} hours={24} />);
    expect(await screen.findByText('Not enough stored yet for a graph.')).toBeTruthy();
    unmount();
    mocks.lanObserverHistory.mockRejectedValue(new Error('no'));
    render(<LanStatusPanel publicKey={ATTIC} hours={24} />);
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});

describe('airtimePoints', () => {
  it('is the share of the time between two reports', () => {
    const samples = [
      sample(1000, { tx_air_secs: 10 }),
      sample(1300, { tx_air_secs: 25 }),
      sample(1600, { tx_air_secs: 25 }),
    ];
    expect(airtimePoints(samples, 'tx_air_secs')).toEqual([
      { time: 1300, value: 5 },
      { time: 1600, value: 0 },
    ]);
  });

  it('skips a restart, a missing value and never exceeds the whole time', () => {
    const samples = [
      sample(1000, { tx_air_secs: 100 }),
      sample(1300, { tx_air_secs: 5 }), // restarted
      sample(1600, { tx_air_secs: null }),
      sample(1900, { tx_air_secs: 65 }), // since 1300
      sample(1901, { tx_air_secs: 68 }), // both clocks round
    ];
    expect(airtimePoints(samples, 'tx_air_secs')).toEqual([
      { time: 1900, value: 10 },
      { time: 1901, value: 100 },
    ]);
  });
});

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfirmProvider } from '../components/ui/confirm-dialog';
import { LanObserversView } from '../components/lanObservers/LanObserversView';
import { resetViewpointStore } from '../stores/viewpointStore';
import type { LanObserverSettings, LanPacket, LanStatus, LanTrafficCell } from '../types';
import { ATTIC, SHED, lanOverview, lanTraffic } from './viewpointFixtures';

const mocks = vi.hoisted(() => ({
  lanObservers: vi.fn(),
  lanObserverHistory: vi.fn(),
  lanTraffic: vi.fn(),
  lanPackets: vi.fn(),
  deleteLanObserver: vi.fn(),
  updateLanObserver: vi.fn(),
  getEventCategories: async () => [],
}));
vi.mock('../api', async (load) => ({ ...(await load<object>()), api: mocks }));

const HOUR = 3600;
const cell = (bucket: number, packets: number, payload_type: string): LanTrafficCell => ({
  data_source: 'lan_observer',
  bucket,
  packets,
  payload_type,
  route_type: 'Flood',
  hash_size: 1,
});
const heard = (id: number, snr: number, rssi: number): LanPacket => ({
  data_source: 'lan_observer',
  id,
  public_key: ATTIC,
  hash: '11'.repeat(32),
  direction: 'rx',
  data: '0d01b1c3112233',
  snr,
  rssi,
  score: null,
  received_at: 1,
  reported_at: null,
});

const NO_STATUS: LanStatus = {
  status: 'online',
  model: null,
  firmware_version: null,
  client_version: null,
  radio: null,
  role: 'repeater',
  repeat: null,
  battery_mv: null,
  uptime_secs: null,
  noise_floor: null,
  tx_air_secs: null,
  rx_air_secs: null,
  packets_sent: null,
  packets_received: null,
  recv_errors: null,
  errors: null,
  queue_len: null,
  mqtt_slots_up: null,
  mqtt_slots_total: null,
};

function show(
  observerKey: string | null,
  settings: Partial<LanObserverSettings> = {},
  overview = lanOverview(settings)
) {
  mocks.lanObservers.mockResolvedValue(overview);
  const onOpen = vi.fn();
  render(
    <ConfirmProvider>
      <LanObserversView observerKey={observerKey} onOpen={onOpen} />
    </ConfirmProvider>
  );
  return onOpen;
}

beforeEach(() => {
  vi.clearAllMocks();
  resetViewpointStore();
  mocks.lanObserverHistory.mockResolvedValue([]);
  mocks.lanPackets.mockResolvedValue({ packets: [], next_cursor: null });
  mocks.lanTraffic.mockImplementation(async ({ startTs, endTs, bucketSeconds, observers }) =>
    lanTraffic({
      start_ts: startTs,
      end_ts: endTs,
      bucket_seconds: bucketSeconds,
      bucket_count: Math.ceil((endTs - startTs) / bucketSeconds),
      total_packets: 1234,
      receptions: { [observers[0]]: 1500 },
      cells: [cell(0, 1000, 'ADVERT'), cell(1, 234, 'ACK')],
    })
  );
});

describe('the list', () => {
  it('shows a day of packets per observer, and opens one', async () => {
    const onOpen = show(null);
    const row = await screen.findByTestId(`lan-obs-${ATTIC}`);
    const bars = await within(row).findByRole('img', {
      name: '1,234 packets heard in the last 24 hours',
    });
    expect(bars.children).toHaveLength(24);
    const asked = mocks.lanTraffic.mock.calls.find(([q]) => q.observers[0] === ATTIC)![0];
    expect(asked).toMatchObject({ observers: [ATTIC], bucketSeconds: HOUR, extra: false });
    expect(asked.startTs % HOUR).toBe(0);
    fireEvent.click(within(row).getByRole('button', { name: 'Attic' }));
    expect(onOpen).toHaveBeenCalledWith(ATTIC);
  });

  it.each([
    ['viewpoints', { viewpoints: false }],
    ['reading packets', { read_packets: false }],
    ['reading observers', { enabled: false }],
  ])('asks for no counts without %s', async (_name, settings) => {
    show(null, settings);
    const row = await screen.findByTestId(`lan-obs-${ATTIC}`);
    expect(within(row).queryByRole('img')).not.toBeInTheDocument();
    expect(mocks.lanTraffic).not.toHaveBeenCalled();
  });

  it('counts nothing for one that is not read', async () => {
    show(null);
    await screen.findByTestId(`lan-obs-${ATTIC}`);
    await waitFor(() => expect(mocks.lanTraffic).toHaveBeenCalledTimes(2));
    expect(mocks.lanTraffic.mock.calls.map(([q]) => q.observers[0]).sort()).toEqual([ATTIC, SHED]);
  });
});

describe('one observer', () => {
  it('shows what it heard, by type, over the chosen period', async () => {
    show(ATTIC);
    const section = await screen.findByRole('region', { name: 'Packets heard' });
    expect(await within(section).findByText('1,234')).toBeInTheDocument();
    expect(within(section).getByText('1,500')).toBeInTheDocument();
    expect(within(section).getByText('ADVERT')).toBeInTheDocument();
    const span = () => {
      const [{ startTs, endTs }] = mocks.lanTraffic.mock.lastCall!;
      return Math.floor((endTs - startTs) / HOUR);
    };
    expect(span()).toBe(24);
    fireEvent.click(screen.getByRole('button', { name: '7d' }));
    await waitFor(() => expect(span()).toBe(7 * 24));
    expect(mocks.lanObserverHistory.mock.lastCall![1]).toBe(7 * 24);
  });

  it('shows the signal of the newest packets', async () => {
    mocks.lanPackets.mockResolvedValue({
      packets: [heard(3, 5, -90), heard(2, 7.5, -100), heard(1, -3, -110)],
      next_cursor: null,
    });
    show(ATTIC);
    const section = await screen.findByRole('region', { name: 'Signal' });
    expect(await within(section).findByText('5 dB')).toBeInTheDocument();
    expect(within(section).getByText('-100 dBm')).toBeInTheDocument();
    expect(mocks.lanPackets).toHaveBeenCalledWith({ limit: 500, observers: [ATTIC] });
  });

  it('says what to turn on, and asks for nothing', async () => {
    show(ATTIC, { read_packets: false });
    expect(await screen.findByText(/Turn on Read packets/)).toBeInTheDocument();
    expect(mocks.lanTraffic).not.toHaveBeenCalled();
    expect(mocks.lanPackets).not.toHaveBeenCalled();
  });

  it('asks for nothing while observers are not read, whatever else is on', async () => {
    show(ATTIC, { enabled: false });
    // Under Packets heard and under Packet filter.
    expect(await screen.findAllByText(/Turn on Read observers/)).toHaveLength(2);
    expect(mocks.lanTraffic).not.toHaveBeenCalled();
    expect(mocks.lanPackets).not.toHaveBeenCalled();
  });

  it('asks again for all of it on the same beat, and keeps it when that fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const at = Math.floor(Date.now() / 1000);
      const status = (received_at: number) => ({
        data_source: 'lan_observer',
        received_at,
        battery_mv: null,
        noise_floor: -110,
        tx_air_secs: null,
        rx_air_secs: null,
      });
      mocks.lanObserverHistory.mockResolvedValue([status(at - 600), status(at - 300)]);
      mocks.lanPackets.mockResolvedValue({ packets: [heard(1, 5, -90)], next_cursor: null });
      show(ATTIC);
      await screen.findByText('5 dB');
      const asked = [mocks.lanTraffic, mocks.lanPackets, mocks.lanObserverHistory];
      expect(asked.map((mock) => mock.mock.calls.length)).toEqual([1, 1, 1]);
      mocks.lanPackets.mockResolvedValue({ packets: [heard(2, 7, -80)], next_cursor: null });
      await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
      expect(asked.map((mock) => mock.mock.calls.length)).toEqual([2, 2, 2]);
      expect(screen.getByText('7 dB')).toBeInTheDocument();
      for (const mock of asked) mock.mockRejectedValue(new Error('no'));
      await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
      expect(asked.map((mock) => mock.mock.calls.length)).toEqual([3, 3, 3]);
      expect(screen.getByText('7 dB')).toBeInTheDocument();
      expect(screen.getByText('1,234')).toBeInTheDocument();
      expect(screen.getByRole('img', { name: 'Noise floor' })).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('has the noise floor per hour of the day from two days on', async () => {
    const midnight = new Date(2026, 11, 25).getTime() / 1000;
    mocks.lanObserverHistory.mockResolvedValue(
      [-7200, -3600, 3600, 7200].map((offset) => ({
        data_source: 'lan_observer',
        received_at: midnight + offset,
        battery_mv: null,
        noise_floor: -110,
        tx_air_secs: null,
        rx_air_secs: null,
      }))
    );
    show(ATTIC);
    // The last 24 hours: two dates, but no two days.
    await screen.findByRole('img', { name: 'Noise floor' });
    expect(screen.queryByText('Noise floor by hour of the day')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '3d' }));
    expect(await screen.findByText('Noise floor by hour of the day')).toBeInTheDocument();
  });

  it('counts a fault this app has no name for', async () => {
    const overview = lanOverview();
    const attic = overview.observers[0];
    attic.status = {
      data_source: 'lan_observer',
      received_at: 1,
      reported_at: null,
      data: { ...NO_STATUS, errors: 17 },
    };
    show(ATTIC, {}, overview);
    const tile = (await screen.findByText('Radio faults')).parentElement!;
    expect(tile).toHaveTextContent('2');
    expect(tile).toHaveTextContent('send queue full, unknown (0x10)');
  });

  it('still has the signal while nothing is counted', async () => {
    show(ATTIC, { viewpoints: false });
    expect(await screen.findByText(/Turn on Viewpoints/)).toBeInTheDocument();
    await waitFor(() => expect(mocks.lanPackets).toHaveBeenCalled());
    expect(mocks.lanTraffic).not.toHaveBeenCalled();
  });

  it('goes back to the list, also after it was removed', async () => {
    const onOpen = show(ATTIC);
    fireEvent.click(await screen.findByRole('button', { name: 'Back to the observers' }));
    expect(onOpen).toHaveBeenLastCalledWith(null);
    onOpen.mockClear();
    mocks.deleteLanObserver.mockResolvedValue({ status: 'ok' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Attic' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith(null));
  });

  it('stays where the user went while the removal was under way', async () => {
    let removed = () => {};
    mocks.deleteLanObserver.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          removed = resolve;
        })
    );
    mocks.lanObservers.mockResolvedValue(lanOverview());
    const onOpen = vi.fn();
    const page = (key: string) => (
      <ConfirmProvider>
        <LanObserversView observerKey={key} onOpen={onOpen} />
      </ConfirmProvider>
    );
    const { rerender, unmount } = render(page(ATTIC));
    const remove = async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Remove Attic' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
      await waitFor(() => expect(mocks.deleteLanObserver).toHaveBeenCalled());
    };
    await remove();
    rerender(page(SHED));
    await act(async () => removed());
    expect(onOpen).not.toHaveBeenCalled();
    unmount();

    // And when the whole page is gone.
    mocks.deleteLanObserver.mockClear();
    const second = render(page(ATTIC));
    await remove();
    second.unmount();
    await act(async () => removed());
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('says so when the key in the address is not on the list', async () => {
    show('ee'.repeat(32));
    expect(await screen.findByText('This observer is not on the list')).toBeInTheDocument();
    expect(mocks.lanObserverHistory).not.toHaveBeenCalled();
  });
});

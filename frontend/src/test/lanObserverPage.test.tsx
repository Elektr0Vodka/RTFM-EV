import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConfirmProvider } from '../components/ui/confirm-dialog';
import { LanObserversView } from '../components/lanObservers/LanObserversView';
import { resetViewpointStore } from '../stores/viewpointStore';
import type { LanObserverSettings, LanPacket, LanTrafficCell } from '../types';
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

function show(observerKey: string | null, settings: Partial<LanObserverSettings> = {}) {
  mocks.lanObservers.mockResolvedValue(lanOverview(settings));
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

  it('still has the signal while nothing is counted', async () => {
    show(ATTIC, { viewpoints: false });
    expect(await screen.findByText(/Turn on Viewpoints/)).toBeInTheDocument();
    expect(mocks.lanPackets).toHaveBeenCalled();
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

  it('says so when the key in the address is not on the list', async () => {
    show('ee'.repeat(32));
    expect(await screen.findByText('This observer is not on the list')).toBeInTheDocument();
    expect(mocks.lanObserverHistory).not.toHaveBeenCalled();
  });
});

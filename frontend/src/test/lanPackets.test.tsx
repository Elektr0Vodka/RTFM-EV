/**
 * Packets reported by LAN observers on the Packets page. The rule they live by:
 * shown when asked for, marked, and never taken along by anything that leaves the app.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LanPacket, RawPacket } from '../types';

const mocks = vi.hoisted(() => ({
  getPacketHistory: vi.fn(),
  packetWhoHeard: vi.fn(),
  lanObservers: vi.fn(),
  lanPackets: vi.fn(),
  lookupLanPacket: vi.fn(),
  knownPackets: vi.fn(),
  downloadBlob: vi.fn(),
}));

vi.mock('../api', () => ({ api: mocks, isAbortError: () => false }));
vi.mock('../utils/download', () => ({ downloadBlob: mocks.downloadBlob }));

import { PacketsPage } from '../components/PacketsPage';
import { LanReports } from '../components/lanPackets/LanReports';
import { useLanPacketList } from '../components/lanPackets/useLanPacketList';
import { ReportButton } from '../components/report/ReportButton';
import { usePacketFilters } from '../hooks/usePacketFilters';
import { recordRawPacket, resetRawPacketStore } from '../stores/rawPacketStore';
import { emitLanPacketsEvent } from '../utils/lanObserverEvents';
import { setSavedReportButton } from '../utils/reportButtonPreference';

// Read when the test runs, not imported: an image build from a tar stream
// type-checks this file with only frontend/ present, where the shared fixtures
// folder does not exist.
const fixtures = JSON.parse(
  readFileSync(resolve(__dirname, '../../../tests/fixtures/websocket_events.json'), 'utf-8')
) as { channel_message: { channel_key_hex?: string; raw_packet_hex: string } };

const KEY = 'a1'.repeat(32);
const SHED = 'b2'.repeat(32);
const NOW = 1_800_000_000;
// Flood acknowledgements: over b1 (ours), over b1 b2 (theirs), and one only they heard.
const OURS = '0d01b1c3112233';
const SAME_VIA_TWO = '0d02b1b2c3112233';
const ONLY_THEIRS = '0d01b1c3998877';
const HASHES: Record<string, string> = { [SAME_VIA_TWO]: '11'.repeat(32) };

function lanPacket(id: number, data = ONLY_THEIRS, changes: Partial<LanPacket> = {}): LanPacket {
  return {
    data_source: 'lan_observer',
    id,
    public_key: KEY,
    hash: HASHES[data] ?? '22'.repeat(32),
    direction: 'rx',
    data,
    snr: 6.5,
    rssi: -101,
    score: 900,
    freq_error: null,
    received_at: NOW + id,
    reported_at: NOW + id - 1,
    ...changes,
  };
}

function ownPacket(id: number, changes: Partial<RawPacket> = {}): RawPacket {
  return {
    id,
    observation_id: id,
    timestamp: NOW + id,
    data: OURS,
    payload_type: 'ACK',
    snr: 7.5,
    rssi: -80,
    decrypted: false,
    decrypted_info: null,
    ...changes,
  };
}

function page(tab: 'feed' | 'history') {
  return render(
    <PacketsPage
      tab={tab}
      onTab={() => {}}
      channels={[
        {
          key: fixtures.channel_message.channel_key_hex ?? '',
          name: '#six77',
        } as never,
      ]}
      contacts={[]}
      analyzerSites={[{ name: 'Radar', node_url_template: 'https://radar.example/node/{pubkey}' }]}
    />
  );
}

function choose(source: 'My radio' | 'LAN observers' | 'Both') {
  const select = screen.getByLabelText('Source');
  const option = within(select).getByRole('option', { name: source }) as HTMLOptionElement;
  fireEvent.change(select, { target: { value: option.value } });
}

const lanRows = () => screen.queryAllByTestId('lan-packet-row');
const ownHex = () => screen.queryAllByText(OURS.toUpperCase());

beforeEach(() => {
  vi.clearAllMocks();
  resetRawPacketStore();
  mocks.getPacketHistory.mockResolvedValue({ packets: [ownPacket(1)], next_cursor: null });
  mocks.packetWhoHeard.mockResolvedValue({
    packet_hash: 'ab12',
    analyzer_url: 'https://analyzer.example',
    links: [{ name: 'Radar', url: 'https://radar.example/packet/ab12' }],
    looked_up: false,
    found: false,
    observation_count: 0,
    observer_count: 0,
    truncated: false,
    observers: [],
  });
  mocks.lanObservers.mockResolvedValue({
    observers: [
      { public_key: KEY, name: 'Attic', color: '#336699' },
      { public_key: SHED, name: 'Shed', color: null },
    ],
  });
  mocks.lanPackets.mockResolvedValue({ packets: [lanPacket(1)], next_cursor: null });
  mocks.lookupLanPacket.mockResolvedValue([]);
  mocks.knownPackets.mockResolvedValue({ known: {} });
});

afterEach(() => vi.restoreAllMocks());

describe('where LAN packets show', () => {
  it.each(['feed', 'history'] as const)('not on the %s until asked for', async (tab) => {
    recordRawPacket(ownPacket(1));
    page(tab);
    await waitFor(() => expect(ownHex()).toHaveLength(1));
    act(() => emitLanPacketsEvent({ receptions: [lanPacket(5)], more: 0 }));
    expect(screen.getByLabelText('Source')).toHaveDisplayValue('My radio');
    expect(lanRows()).toHaveLength(0);
    expect(mocks.lanPackets).not.toHaveBeenCalled();
    expect(mocks.lanObservers).not.toHaveBeenCalled();
  });

  it.each(['feed', 'history'] as const)('alone or mixed by time on the %s', async (tab) => {
    recordRawPacket(ownPacket(1));
    recordRawPacket(ownPacket(9));
    mocks.getPacketHistory.mockResolvedValue({
      packets: [ownPacket(9), ownPacket(1)],
      next_cursor: null,
    });
    mocks.lanPackets.mockResolvedValue({ packets: [lanPacket(5)], next_cursor: null });
    page(tab);
    await waitFor(() => expect(ownHex()).toHaveLength(2));
    choose('Both');
    await waitFor(() => expect(lanRows()).toHaveLength(1));
    const [first, second] = ownHex();
    const before = first.compareDocumentPosition(lanRows()[0]);
    const after = second.compareDocumentPosition(lanRows()[0]);
    expect(before & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(after & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(within(lanRows()[0]).getByText('Attic')).toBeInTheDocument();

    choose('LAN observers');
    await waitFor(() => expect(ownHex()).toHaveLength(0));
    expect(lanRows()).toHaveLength(1);
  });

  it('adds live batches to the feed, and reads the list again after a cut one', async () => {
    page('feed');
    choose('LAN observers');
    await waitFor(() => expect(lanRows()).toHaveLength(1));
    act(() => emitLanPacketsEvent({ receptions: [lanPacket(2), lanPacket(1)], more: 0 }));
    expect(lanRows()).toHaveLength(2);

    mocks.lanPackets.mockResolvedValue({
      packets: [4, 3, 2].map((id) => lanPacket(id)),
      next_cursor: null,
    });
    act(() => emitLanPacketsEvent({ receptions: [lanPacket(4)], more: 2 }));
    await waitFor(() => expect(lanRows()).toHaveLength(4));
  });

  it('marks what an observer sent, and what our own radio received too', async () => {
    mocks.lanPackets.mockResolvedValue({
      packets: [
        lanPacket(2, SAME_VIA_TWO, { direction: 'tx', snr: null, rssi: null }),
        lanPacket(1),
      ],
      next_cursor: null,
    });
    mocks.knownPackets.mockResolvedValue({ known: { [HASHES[SAME_VIA_TWO]]: 7 } });
    page('feed');
    choose('LAN observers');
    await waitFor(() => expect(screen.getByText('Also my radio')).toBeInTheDocument());
    const [heard, sent] = lanRows();
    expect(within(sent).getByText('Also my radio')).toBeInTheDocument();
    expect(within(sent).getByText('sent')).toBeInTheDocument();
    expect(within(heard).queryByText('sent')).not.toBeInTheDocument();
  });

  it('follows the filters of the page', async () => {
    page('feed');
    choose('LAN observers');
    await waitFor(() => expect(lanRows()).toHaveLength(1));
    const hex = screen.getByLabelText('Filter loaded packets by hex substring');
    fireEvent.change(hex, { target: { value: '998877' } });
    expect(lanRows()).toHaveLength(1);
    fireEvent.change(hex, { target: { value: 'c3112233' } });
    expect(lanRows()).toHaveLength(0);
  });

  it('does not open a channel message with a channel key', async () => {
    const { raw_packet_hex } = fixtures.channel_message;
    recordRawPacket(ownPacket(1, { data: raw_packet_hex, payload_type: 'GROUP_TEXT' }));
    mocks.lanPackets.mockResolvedValue({
      packets: [lanPacket(1, raw_packet_hex)],
      next_cursor: null,
    });
    page('feed');
    choose('Both');
    await waitFor(() => expect(lanRows()).toHaveLength(1));
    // The test key does open it: our own copy is read.
    expect(screen.getByText(/^GT from /)).toBeInTheDocument();
    expect(within(lanRows()[0]).getByText(/^GT ch:/)).toBeInTheDocument();
  });

  it('keeps the rows as they are when only the page draws again', async () => {
    const contacts: never[] = [];
    const { result, rerender } = renderHook(() =>
      useLanPacketList({ source: 'lan', filters: usePacketFilters(), contacts })
    );
    await waitFor(() => expect(result.current.groups).toHaveLength(1));
    const { groups, rowsOf } = result.current;
    rerender();
    expect(result.current.groups).toBe(groups);
    expect(result.current.rowsOf).toBe(rowsOf);
  });

  it('says where to turn it on when there is nothing', async () => {
    mocks.lanPackets.mockResolvedValue({ packets: [], next_cursor: null });
    page('feed');
    choose('LAN observers');
    expect(await screen.findByText(/LAN Observers page/)).toBeInTheDocument();
  });
});

describe('also reported by', () => {
  it('shows on our own packet which observers reported it', async () => {
    recordRawPacket(ownPacket(1));
    mocks.lookupLanPacket.mockResolvedValue([
      lanPacket(3, SAME_VIA_TWO),
      lanPacket(4, SAME_VIA_TWO, { public_key: SHED, direction: 'tx', snr: null, rssi: null }),
    ]);
    page('feed');
    fireEvent.click(ownHex()[0]);
    const section = await screen.findByTestId('lan-reports');
    expect(mocks.lookupLanPacket).toHaveBeenCalledWith(OURS);
    expect(within(section).getByText('Also reported by')).toBeInTheDocument();
    await within(section).findByText('Attic');
    const rows = within(section).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent(/Attic.*received.*2.*-101.*6\.5/);
    expect(rows[1]).toHaveTextContent(/Shed.*sent.*2/);
  });

  it('looks again when a new report of this packet comes in', async () => {
    recordRawPacket(ownPacket(1));
    page('feed');
    fireEvent.click(ownHex()[0]);
    await waitFor(() => expect(mocks.lookupLanPacket).toHaveBeenCalledTimes(1));
    act(() => emitLanPacketsEvent({ receptions: [lanPacket(3)], more: 0 }));
    expect(mocks.lookupLanPacket).toHaveBeenCalledTimes(1);
    mocks.lookupLanPacket.mockResolvedValue([lanPacket(4, SAME_VIA_TWO)]);
    act(() => emitLanPacketsEvent({ receptions: [lanPacket(4, SAME_VIA_TWO)], more: 0 }));
    expect(await screen.findByTestId('lan-reports')).toBeInTheDocument();
  });

  it('shows nothing, and asks no names, when no observer reported it', async () => {
    recordRawPacket(ownPacket(1));
    page('feed');
    fireEvent.click(ownHex()[0]);
    await waitFor(() => expect(mocks.lookupLanPacket).toHaveBeenCalled());
    expect(screen.queryByTestId('lan-reports')).not.toBeInTheDocument();
    expect(mocks.lanObservers).not.toHaveBeenCalled();
  });
});

/** Everything in here that can be pressed, followed or filled in, by name. */
function actionsIn(root: HTMLElement): string[] {
  const found = root.querySelectorAll<HTMLElement>(
    'button, a[href], input, select, textarea, [role="button"], [role="menuitem"], [role="tab"]'
  );
  const names = [...found].map(
    (el) =>
      el.getAttribute('aria-label') ??
      (el.closest('label')?.textContent || el.getAttribute('placeholder') || el.textContent || '')
  );
  return [...new Set(names.map((name) => name.trim()))].sort();
}

/**
 * Every action the app offers on a packet of our own radio, each with a decision for a
 * packet of a LAN observer. That data must not leave RTFM-EV by itself, so most say no.
 * A test below fails for an action that is not listed: decide about LAN packets first,
 * then add it here.
 */
const ON_OWN_PACKET: Record<string, 'lan too' | 'own only'> = {
  Close: 'lan too',
  Copy: 'own only', // the bytes, to paste anywhere
  'Look up sender on Radar': 'own only', // an outside site
  'Ask analyzer.example': 'own only', // sends the hash to an outside site
  'Open in Radar': 'own only', // an outside site
};

/** The same for the Packets page: what works on the packets that are shown. */
const ON_PAGE: Record<string, 'view only' | 'own only'> = {
  // Which packets show, and how.
  'Live feed': 'view only',
  History: 'view only',
  Analyze: 'view only', // paste field, takes nothing from the page
  Source: 'view only',
  Sound: 'view only',
  Pause: 'view only',
  Autoscroll: 'view only',
  Filters: 'view only',
  Refresh: 'view only',
  'Load older': 'view only',
  'Filter loaded packets by hex substring': 'view only',
  'Search decrypted message text, sender, channel and policy rule name': 'view only',
  'Sort order': 'view only',
  'Scroll to top': 'view only',
  'Scroll to bottom': 'view only',
  ...Object.fromEntries(
    '20m 1h 3h 6h 12h 24h 48h 3d 7d 14d 30d All Custom'
      .split(' ')
      .map((range) => [range, 'view only' as const])
  ),
  // Takes packets along.
  'Select all': 'own only',
  'Deselect all': 'own only',
  'Select packet for export': 'own only',
  'Export CSV': 'own only',
  'Export pcapng': 'own only',
};

describe('a LAN packet does not leave the app', () => {
  async function openOwn(): Promise<HTMLElement> {
    recordRawPacket(
      ownPacket(1, {
        decrypted: true,
        decrypted_info: { contact_key: 'cd'.repeat(32), sender: 'Bob' } as never,
      })
    );
    page('feed');
    fireEvent.click(ownHex()[0]);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByTestId('packet-who-heard');
    return dialog;
  }

  it('has a decision for every action on a packet of our own', async () => {
    expect(actionsIn(await openOwn())).toEqual(Object.keys(ON_OWN_PACKET).sort());
  });

  it('offers only the allowed ones on a LAN packet', async () => {
    page('feed');
    choose('LAN observers');
    await waitFor(() => expect(lanRows()).toHaveLength(1));
    fireEvent.click(lanRows()[0]);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Packet of a LAN observer')).toBeInTheDocument();
    const allowed = Object.keys(ON_OWN_PACKET).filter((name) => ON_OWN_PACKET[name] === 'lan too');
    expect(actionsIn(dialog)).toEqual(allowed);
    expect(mocks.packetWhoHeard).not.toHaveBeenCalled();
  });

  it.each(['feed', 'history'] as const)(
    'has a decision for every action on the %s',
    async (tab) => {
      recordRawPacket(ownPacket(1));
      mocks.getPacketHistory.mockResolvedValue({ packets: [ownPacket(1)], next_cursor: 1 });
      const { container } = page(tab);
      choose('Both');
      await waitFor(() => expect(lanRows()).toHaveLength(1));
      // The rows themselves open the details, which the tests above cover.
      const rows = [...lanRows(), ownHex()[0].closest('button')!].map((row) => row.textContent);
      const names = actionsIn(container).filter((name) => !rows.includes(name));
      expect(names.filter((name) => !(name in ON_PAGE))).toEqual([]);
    }
  );

  it('is left out of the selection and of both exports', async () => {
    page('history');
    choose('Both');
    await waitFor(() => expect(lanRows()).toHaveLength(1));
    expect(screen.getAllByLabelText('Select packet for export')).toHaveLength(1);
    expect(screen.getByText(/not exported/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export pcapng' }));
    const [csv, pcapng] = mocks.downloadBlob.mock.calls.map((call) => call[0] as Blob);
    const text = (await csv.text()).toLowerCase();
    expect(text).toContain(OURS);
    expect(text).not.toContain(ONLY_THEIRS);
    const bytes = [...new Uint8Array(await pcapng.arrayBuffer())]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    expect(bytes).toContain(OURS);
    expect(bytes).not.toContain(ONLY_THEIRS);
  });

  it('has nothing to export when only LAN packets show', async () => {
    page('history');
    choose('LAN observers');
    await waitFor(() => expect(lanRows()).toHaveLength(1));
    for (const name of [/Select/, /Export/]) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });
});

describe('the report button in the top bar', () => {
  const button = () => screen.queryByRole('button', { name: 'Report a bug' });
  beforeEach(() => {
    setSavedReportButton(true);
    render(<ReportButton />);
  });

  it.each(['feed', 'history'] as const)('is away while the %s shows observers', async (tab) => {
    page(tab);
    expect(button()).toBeInTheDocument();
    for (const source of ['LAN observers', 'Both'] as const) {
      choose(source);
      await waitFor(() => expect(button()).not.toBeInTheDocument());
    }
    choose('My radio');
    expect(button()).toBeInTheDocument();
  });

  it('is away while the details of our own packet list observers', async () => {
    mocks.lookupLanPacket.mockResolvedValue([]);
    const { unmount } = render(<LanReports packetHex={OURS} title="Also reported by" />);
    await act(async () => {});
    expect(button()).toBeInTheDocument();
    unmount();
    mocks.lookupLanPacket.mockResolvedValue([lanPacket(1, OURS)]);
    render(<LanReports packetHex={OURS} title="Also reported by" />);
    await screen.findByText('Also reported by');
    expect(button()).not.toBeInTheDocument();
  });
});

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ContactLoopsSection } from '../components/ContactLoopsSection';
import {
  MeshLoopsPanel,
  type LoopFinderResponse,
  type LoopPacket,
  type NodeLoopsResponse,
} from '../components/MeshLoopsPanel';
import { api } from '../api';

const { getLoops, getNodeLoops, getPacket } = vi.hoisted(() => ({
  getLoops: vi.fn(),
  getNodeLoops: vi.fn(),
  getPacket: vi.fn(),
}));

vi.mock('../api', () => ({
  api: { getLoops, getNodeLoops, getPacket },
  isAbortError: () => false,
}));

const MAST = 'ab12' + '00'.repeat(30);
const WINDOW = { key: '1h', label: '1h', hours: 1, autoRefresh: false };

function loopPacket(overrides: Partial<LoopPacket> = {}): LoopPacket {
  return {
    payload_hash: '01'.repeat(32),
    payload_type: 'GROUP_TEXT',
    route_type: 'Flood',
    kind: 'loop',
    first_seen: 1_700_000_000,
    last_seen: 1_700_000_000,
    looped_copies: 1,
    raw_packet_id: 7,
    path_hex: 'ab12cd34ab12',
    hash_size: 2,
    hop_count: 3,
    repeats: [
      {
        hop: 'ab12',
        positions: [0, 2],
        kind: 'loop',
        public_key: MAST,
        name: 'Mast',
        candidates: 1,
        plausible: 1,
      },
    ],
    preview: 'hello',
    message_id: 3,
    ...overrides,
  };
}

function response(overrides: Partial<LoopFinderResponse> = {}): LoopFinderResponse {
  return {
    start_ts: 1_699_996_400,
    end_ts: 1_700_000_000,
    min_hash: 2,
    max_hop_km: 80,
    raw_since: 1_699_990_000,
    scanned_copies: 40,
    scanned_packets: 30,
    looped_copies: 1,
    kinds: { loop: 1, probable: 0, possible: 0 },
    packets: [loopPacket()],
    packet_offset: 0,
    packet_total: 1,
    nodes: [
      {
        public_key: MAST,
        hop: 'ab12',
        name: 'Mast',
        loop: 1,
        probable: 0,
        possible: 0,
        last_seen: 1_700_000_000,
      },
      {
        public_key: null,
        hop: '9999',
        name: null,
        loop: 0,
        probable: 0,
        possible: 2,
        last_seen: 1_699_999_000,
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  getLoops.mockReset();
  getNodeLoops.mockReset();
  getPacket.mockReset();
});

describe('MeshLoopsPanel', () => {
  it('shows totals, the looped packet with its repeated hops marked, and per-node counts', async () => {
    getLoops.mockResolvedValue(response());
    const onOpenNode = vi.fn();
    render(<MeshLoopsPanel selectedWindow={WINDOW} refreshKey={0} onOpenNode={onOpenNode} />);

    const table = await screen.findByTestId('loop-finder-packets');
    expect(getLoops).toHaveBeenCalledWith(
      expect.objectContaining({ minHash: 2, maxHopKm: 80, kind: undefined, offset: 0 }),
      expect.anything()
    );
    const marks = within(table).getAllByText('ab12', { selector: 'mark' });
    expect(marks).toHaveLength(2);
    expect(within(table).getByText('cd34', { exact: false })).toBeInTheDocument();
    expect(screen.getByTestId('loop-finder-stored-note')).toHaveTextContent(/stored copies/i);

    const nodes = screen.getByTestId('loop-finder-nodes');
    expect(within(nodes).getByText('Unknown node')).toBeInTheDocument();
    await userEvent.click(within(nodes).getByRole('button', { name: 'Mast' }));
    expect(onOpenNode).toHaveBeenCalledWith(MAST, 'Mast');
  });

  it('filters by kind and remembers the settings', async () => {
    getLoops.mockResolvedValue(response());
    render(<MeshLoopsPanel selectedWindow={WINDOW} refreshKey={0} />);
    await screen.findByTestId('loop-finder-packets');

    await userEvent.click(screen.getByRole('button', { name: /^Probable/ }));
    await waitFor(() =>
      expect(getLoops).toHaveBeenLastCalledWith(
        expect.objectContaining({ kind: 'probable' }),
        expect.anything()
      )
    );

    await userEvent.selectOptions(screen.getByTestId('loop-finder-min-hash'), '3');
    await waitFor(() =>
      expect(getLoops).toHaveBeenLastCalledWith(
        expect.objectContaining({ minHash: 3 }),
        expect.anything()
      )
    );
    const hop = screen.getByTestId('loop-finder-max-hop');
    await userEvent.clear(hop);
    await userEvent.type(hop, '120{Enter}');
    await waitFor(() =>
      expect(getLoops).toHaveBeenLastCalledWith(
        expect.objectContaining({ minHash: 3, maxHopKm: 120 }),
        expect.anything()
      )
    );
    expect(JSON.parse(localStorage.getItem('rtfm-loop-finder-settings') ?? '{}')).toEqual({
      minHash: 3,
      maxHopKm: 120,
    });
  });

  it('says so when nothing looped', async () => {
    getLoops.mockResolvedValue(
      response({
        packets: [],
        packet_total: 0,
        nodes: [],
        looped_copies: 0,
        kinds: { loop: 0, probable: 0, possible: 0 },
      })
    );
    render(<MeshLoopsPanel selectedWindow={WINDOW} refreshKey={0} />);
    expect(await screen.findByText('No looped packets in this window.')).toBeInTheDocument();
  });

  it('warns that 1-byte ids are noise', async () => {
    localStorage.setItem('rtfm-loop-finder-settings', JSON.stringify({ minHash: 1, maxHopKm: 80 }));
    getLoops.mockResolvedValue(response());
    render(<MeshLoopsPanel selectedWindow={WINDOW} refreshKey={0} />);
    expect(await screen.findByText(/1-byte ids are shared by many nodes/)).toBeInTheDocument();
  });
});

describe('ContactLoopsSection', () => {
  const nodeResponse = (overrides: Partial<NodeLoopsResponse> = {}): NodeLoopsResponse => ({
    public_key: MAST,
    start_ts: 1,
    end_ts: 2,
    min_hash: 2,
    max_hop_km: 80,
    raw_since: 1,
    kinds: { loop: 1, probable: 0, possible: 2 },
    last_seen: 1_700_000_000,
    packets: [loopPacket()],
    ...overrides,
  });

  it('shows the counts and recent looped packets', async () => {
    getNodeLoops.mockResolvedValue(nodeResponse());
    render(<ContactLoopsSection publicKey={MAST} alwaysShow={false} />);
    const section = await screen.findByTestId('contact-loops');
    expect(section).toHaveTextContent('Loop 1, Probable 0, Possible 2');
    expect(within(section).getAllByText('ab12', { selector: 'mark' })).toHaveLength(2);
    expect(api.getNodeLoops).toHaveBeenCalledWith(
      MAST,
      { minHash: 2, maxHopKm: 80, limit: 5 },
      expect.anything()
    );
  });

  it('renders nothing for a non-repeater without loops, a none line for a repeater', async () => {
    const none = nodeResponse({ kinds: { loop: 0, probable: 0, possible: 0 }, packets: [] });
    getNodeLoops.mockResolvedValue(none);
    const { unmount } = render(<ContactLoopsSection publicKey={MAST} alwaysShow={false} />);
    await waitFor(() => expect(getNodeLoops).toHaveBeenCalled());
    // Let the resolved response render before checking it rendered nothing.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByTestId('contact-loops')).not.toBeInTheDocument();
    unmount();

    render(<ContactLoopsSection publicKey={MAST} alwaysShow />);
    expect(await screen.findByText('No stored packet passed this node twice.')).toBeInTheDocument();
  });
});

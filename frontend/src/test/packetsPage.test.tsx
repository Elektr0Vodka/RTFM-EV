import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RawPacket } from '../types';

const mocks = vi.hoisted(() => ({
  getPacketHistory: vi.fn(),
}));

vi.mock('../api', () => ({ api: { getPacketHistory: mocks.getPacketHistory } }));

// The list itself is tested elsewhere; here only what the feed hands it counts.
vi.mock('../components/RawPacketList', () => ({
  RawPacketList: ({ packets }: { packets: RawPacket[] }) => (
    <div data-testid="raw-packet-list">{packets.map((p) => p.observation_id).join(',')}</div>
  ),
}));

import { PacketsPage } from '../components/PacketsPage';
import { recordRawPacket, resetRawPacketStore } from '../stores/rawPacketStore';
import type { PacketsTab } from '../navigation/pageTabs';

function packet(id: number): RawPacket {
  return {
    id,
    observation_id: id,
    timestamp: 1700000000 + id,
    data: 'aabb',
    payload_type: 'GROUP_TEXT',
    snr: 7.5,
    rssi: -80,
    decrypted: false,
    decrypted_info: null,
  };
}

/** The page as ConversationPane drives it: the tab is the conversation id. */
function Harness({ initial = 'feed', onTab }: { initial?: string; onTab?: (t: string) => void }) {
  const [tab, setTab] = useState(initial);
  return (
    <PacketsPage
      tab={tab}
      onTab={(next: PacketsTab) => {
        onTab?.(next);
        setTab(next);
      }}
      channels={[]}
      contacts={[]}
    />
  );
}

describe('PacketsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRawPacketStore();
    mocks.getPacketHistory.mockResolvedValue({ packets: [], next_cursor: null });
  });

  it('shows the three tabs with the tab from the id selected', async () => {
    render(<Harness initial="history" />);
    const tabs = (await screen.findAllByRole('tab')).map((tab) => tab.textContent);
    expect(tabs).toEqual(['Live feed', 'History', 'Analyze']);
    expect(screen.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: 'Packets' })).toBeInTheDocument();
  });

  it('opens the feed for an id from before the merge', () => {
    render(<Harness initial="raw" />);
    expect(screen.getByRole('tab', { name: 'Live feed' })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps the live feed buffer across a tab switch', async () => {
    const onTab = vi.fn();
    render(<Harness onTab={onTab} />);
    act(() => {
      recordRawPacket(packet(1));
      recordRawPacket(packet(2));
    });
    expect(screen.getByTestId('raw-packet-list')).toHaveTextContent('1,2');

    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    expect(onTab).toHaveBeenLastCalledWith('history');
    await waitFor(() => expect(mocks.getPacketHistory).toHaveBeenCalled());
    // Packets keep arriving while another tab is open.
    act(() => recordRawPacket(packet(3)));

    fireEvent.click(screen.getByRole('tab', { name: 'Live feed' }));
    expect(onTab).toHaveBeenLastCalledWith('feed');
    expect(screen.getByTestId('raw-packet-list')).toHaveTextContent('1,2,3');
  });

  it('loads the analyzer tab on demand', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('tab', { name: 'Analyze' }));
    expect(
      await screen.findByText('Paste and inspect a raw packet hex string.')
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Analyze' })).toHaveAttribute('aria-selected', 'true');
  });
});

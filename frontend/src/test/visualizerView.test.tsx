import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VisualizerView } from '../components/VisualizerView';
import { recordRawPacket, resetRawPacketStore, seedRawPacketStore } from '../stores/rawPacketStore';
import type { RawPacket } from '../types';

const { graph, list } = vi.hoisted(() => ({
  graph: { mounts: 0 },
  list: { renders: 0 },
}));

// The scene needs WebGL, which jsdom does not provide.
vi.mock('../components/PacketVisualizer3D', async () => {
  const { useEffect } = await import('react');
  return {
    PacketVisualizer3D: () => {
      useEffect(() => {
        graph.mounts++;
      }, []);
      return <div data-testid="packet-visualizer-3d" />;
    },
  };
});

vi.mock('../components/RawPacketList', async () => {
  const actual = await vi.importActual<typeof import('../components/RawPacketList')>(
    '../components/RawPacketList'
  );
  return {
    RawPacketList: (props: Parameters<typeof actual.RawPacketList>[0]) => {
      list.renders++;
      return actual.RawPacketList(props);
    },
  };
});

function createPacket(overrides: Partial<RawPacket> = {}): RawPacket {
  return {
    id: 1,
    timestamp: 1700000000,
    data: '000000000000',
    payload_type: 'REQ',
    snr: null,
    rssi: null,
    decrypted: false,
    decrypted_info: null,
    ...overrides,
  };
}

function screenIs(phone: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: phone && query.includes('max-width'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

const open = () => render(<VisualizerView contacts={[]} channels={[]} config={null} />);

beforeEach(() => {
  window.localStorage.clear();
  resetRawPacketStore();
  graph.mounts = 0;
  list.renders = 0;
});
afterEach(() => vi.unstubAllGlobals());

describe.each([
  ['desktop', false],
  ['phone', true],
])('VisualizerView on a %s', (_name, phone) => {
  beforeEach(() => screenIs(phone));

  it('has one graph', () => {
    open();
    expect(screen.getAllByTestId('packet-visualizer-3d')).toHaveLength(1);
    expect(graph.mounts).toBe(1);
  });

  it('starts with the packet feed closed, and does no feed work until it opens', () => {
    seedRawPacketStore({ packets: [createPacket()] });
    open();
    act(() => recordRawPacket(createPacket({ id: 2, observation_id: 2 })));
    expect(list.renders).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'Packet Feed' }));
    expect(screen.getAllByRole('button', { name: /TF/ })).toHaveLength(2);

    // The graph is the same one, so what it built up is still there.
    fireEvent.click(screen.getByRole('button', { name: 'Packet Feed' }));
    expect(screen.queryByRole('button', { name: /TF/ })).not.toBeInTheDocument();
    expect(graph.mounts).toBe(1);
  });

  it('opens the packet analyzer when a feed packet is clicked', () => {
    seedRawPacketStore({ packets: [createPacket({ id: 7, observation_id: 21 })] });
    open();
    expect(screen.queryByText('Packet details')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Packet Feed' }));
    fireEvent.click(screen.getByRole('button', { name: /TF/ }));
    expect(screen.getByText('Packet details')).toBeInTheDocument();
  });
});

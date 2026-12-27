import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { VisualizerTooltip } from '../components/visualizer/VisualizerTooltip';
import type { PacketNetworkNode } from '../networkGraph/packetNetworkGraph';
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
  type Contact,
} from '../types';

function createNode(
  overrides: Partial<PacketNetworkNode> & Pick<PacketNetworkNode, 'id' | 'type'>
): PacketNetworkNode {
  return {
    id: overrides.id,
    type: overrides.type,
    name: overrides.name ?? null,
    isAmbiguous: overrides.isAmbiguous ?? false,
    lastActivity: overrides.lastActivity ?? Date.now(),
    probableIdentity: overrides.probableIdentity,
    ambiguousNames: overrides.ambiguousNames,
    lastActivityReason: overrides.lastActivityReason,
  };
}

describe('VisualizerTooltip', () => {
  it('renders nothing without an active node', () => {
    const { container } = render(
      <VisualizerTooltip
        activeNodeId={null}
        contact={undefined}
        canonicalNodes={new Map()}
        canonicalNeighborIds={new Map()}
        storedNeighbors={null}
        renderedNodeIds={new Set()}
        folded={[]}
        isOpen={false}
        onToggleOpen={vi.fn()}
        onPick={vi.fn()}
        onClose={vi.fn()}
      />
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('renders ambiguous node details and neighbors', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-10T22:00:00Z'));

    const node = createNode({
      id: '?32',
      type: 'repeater',
      name: 'Likely Relay',
      isAmbiguous: true,
      probableIdentity: 'Likely Relay',
      ambiguousNames: ['Relay A', 'Relay B'],
      lastActivity: new Date('2026-03-10T21:58:30Z').getTime(),
      lastActivityReason: 'Relayed GT',
    });
    const neighbor = createNode({
      id: 'abcd1234ef56',
      type: 'client',
      name: 'Neighbor Node',
      ambiguousNames: ['Alt Neighbor'],
    });
    const hiddenRepeater = createNode({
      id: '?44',
      type: 'repeater',
      name: '44',
      isAmbiguous: true,
    });

    render(
      <VisualizerTooltip
        activeNodeId={node.id}
        contact={undefined}
        canonicalNodes={
          new Map([
            [node.id, node],
            [neighbor.id, neighbor],
            [hiddenRepeater.id, hiddenRepeater],
          ])
        }
        canonicalNeighborIds={new Map([[node.id, [neighbor.id, hiddenRepeater.id]]])}
        storedNeighbors={null}
        renderedNodeIds={new Set([node.id, neighbor.id])}
        folded={[]}
        isOpen={false}
        onToggleOpen={vi.fn()}
        onPick={vi.fn()}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText('Likely Relay')).toBeInTheDocument();
    expect(screen.getByText('ID: ?32')).toBeInTheDocument();
    expect(screen.getByText('Type: Repeater (ambiguous)')).toBeInTheDocument();
    expect(screen.getByText('Probably: Likely Relay')).toBeInTheDocument();
    expect(screen.getByText('Other possible: Relay A, Relay B')).toBeInTheDocument();
    expect(screen.getByText('Last active: 1m 30s ago')).toBeInTheDocument();
    expect(screen.getByText('Reason: Relayed GT')).toBeInTheDocument();
    expect(screen.getByText('Neighbor Node')).toBeInTheDocument();
    expect(screen.getByText('(Alt Neighbor)')).toBeInTheDocument();
    expect(screen.getByText('44')).toBeInTheDocument();
    expect(screen.getByText('(hidden)')).toBeInTheDocument();

    vi.useRealTimers();
  });

  it.each([
    [CONTACT_TYPE_CLIENT, 'Companion'],
    [CONTACT_TYPE_REPEATER, 'Repeater'],
    [CONTACT_TYPE_ROOM, 'Room server'],
    [CONTACT_TYPE_SENSOR, 'Sensor'],
    [undefined, 'Unknown'],
  ])('names what the node is: contact type %s is %s', (type, name) => {
    const node = createNode({ id: 'abcd1234ef56', type: 'client', name: 'Some node' });
    render(
      <VisualizerTooltip
        activeNodeId={node.id}
        contact={type === undefined ? undefined : ({ type } as Contact)}
        canonicalNodes={new Map([[node.id, node]])}
        canonicalNeighborIds={new Map()}
        storedNeighbors={null}
        renderedNodeIds={new Set([node.id])}
        folded={[]}
        isOpen={false}
        onToggleOpen={vi.fn()}
        onPick={vi.fn()}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText(`Type: ${name}`)).toBeInTheDocument();
  });
});

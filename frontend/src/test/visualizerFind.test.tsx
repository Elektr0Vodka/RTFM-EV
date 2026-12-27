import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PacketVisualizer3D } from '../components/PacketVisualizer3D';
import { findNodes, meshNodes, type ShownMesh } from '../components/visualizer/meshNodes';
import type { NodeRoutes } from '../components/visualizer/NodeLinks';
import { api } from '../api';
import type { Contact, LinkPair, RadioConfig } from '../types';

const phone = vi.hoisted(() => ({ on: false }));
vi.mock('../map/controls/breakpoints', () => ({ useIsSidebarDrawer: () => phone.on }));
// The scene needs WebGL, which jsdom does not have. What it says about the node that is
// shown is all the page needs.
vi.mock('../components/visualizer/useVisualizer3DScene', () => ({
  useVisualizer3DScene: () => {
    const [pinnedNodeId, setPinned] = useState<string | null>(null);
    const [api] = useState(() => ({
      clearActiveNode: () => setPinned(null),
      focusNode: (id: string) => setPinned(id),
      fit: () => {},
    }));
    return { hoveredNodeId: null, hoveredNeighborIds: [], pinnedNodeId, ...api };
  },
}));
vi.mock('../api', async () => ({
  ...(await vi.importActual<typeof import('../api')>('../api')),
  api: {
    getRepeaterAdvertPaths: () => Promise.resolve([]),
    listPartialResolutions: () => Promise.resolve([]),
    getLinkPairs: vi.fn(),
  },
}));

const key = (id: string) => id.padEnd(64, '0');
const own = 'f0'.repeat(32);
const [hill, tower, anna, room] = ['a1', 'a2', 'b1', 'c1'].map(key);
const contacts = [
  { public_key: hill, type: 2, name: 'Hill', lat: 52, lon: 5 },
  { public_key: tower, type: 2, name: 'Tower' },
  { public_key: anna, type: 1, name: 'Anna' },
  { public_key: room, type: 3, name: 'Old hill room' },
].map((contact) => ({ lat: null, lon: null, ...contact })) as unknown as Contact[];
const pair = (a: string, b: string, count: number): LinkPair =>
  ({
    a,
    b,
    count,
    confident: true,
    first_seen: Date.now() / 1000 - 80_000,
    last_seen: Date.now() / 1000 - 600,
  }) as unknown as LinkPair;
const pairs = [
  pair(own, hill, 30),
  pair(hill, tower, 12),
  pair(tower, anna, 4),
  pair(hill, room, 2),
];
const config = { public_key: own, name: 'Base' } as unknown as RadioConfig;

const routes: NodeRoutes = {
  onDetails: vi.fn(),
  onLinkWalk: vi.fn(),
  onMap: vi.fn(),
  onChat: vi.fn(),
};
async function open(over: object = {}) {
  localStorage.setItem(
    'remoteterm-visualizer-settings',
    JSON.stringify({ version: 2, period: '24h', ...over })
  );
  await act(
    async () =>
      void render(
        <PacketVisualizer3D packets={[]} contacts={contacts} config={config} routes={routes} />
      )
  );
}
const box = () => screen.getByRole('combobox', { name: 'Find a node' });
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const card = () => screen.queryByRole('group', { name: 'Node' });
const names = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getByRole('button').textContent);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  phone.on = false;
  vi.mocked(api.getLinkPairs).mockResolvedValue(pairs);
});

describe('the nodes as rows', () => {
  const node = (id: string, type: 'self' | 'repeater' | 'client', name: string) => ({
    id,
    type,
    name,
    isAmbiguous: false,
    lastActivity: type === 'self' ? 0 : 1000,
  });
  const shown: ShownMesh = {
    nodes: [
      node('self', 'self', 'Base'),
      node('aaaaaaaaaaaa', 'repeater', 'Tower'),
      node('bbbbbbbbbbbb', 'client', 'Anna Tower'),
      node('cccccccccccc', 'repeater', 'Far'),
    ],
    links: [
      { a: 'self', b: 'aaaaaaaaaaaa', count: 9, isGuess: false },
      { a: 'aaaaaaaaaaaa', b: 'bbbbbbbbbbbb', count: 3, isGuess: false },
    ],
  };
  const rows = meshNodes(shown, new Map([['aaaaaaaaaaaa', ['bbbbbbbbbbbb']]]), []);

  it('counts hops, neighbours and packets, folded or not', () => {
    expect(rows.map((r) => [r.name, r.hops, r.neighbours, r.packets, r.foldedInto])).toEqual([
      ['Base', 0, 1, 9, null],
      ['Tower', 1, 2, 12, null],
      ['Anna Tower', 2, 1, 3, 'aaaaaaaaaaaa'],
      ['Far', null, 0, 0, null],
    ]);
  });

  it('are found by name or key, the start of a name first', () => {
    const find = (text: string) => findNodes(rows, text).map((row) => row.name);
    expect(find('tower')).toEqual(['Tower', 'Anna Tower']);
    expect(find('BBBB')).toEqual(['Anna Tower']);
    expect(find('c'.repeat(64))).toEqual(['Far']);
    expect(find('c'.repeat(11) + 'd')).toEqual([]);
    expect(find('  ')).toEqual([]);
  });
});

describe('finding a node on the page', () => {
  it('goes by keyboard: type, arrow, Enter, and Escape to step out', async () => {
    await open();
    type('hill');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Hilla10000',
      'Old hill roomc10000',
    ]);
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(within(card()!).getByText('Old hill room')).toBeInTheDocument();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    // With something typed Escape empties the box; the next one steps out.
    type('x');
    expect(screen.getByText('Not in this graph')).toBeInTheDocument();
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(card()).toBeInTheDocument();
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(card()).not.toBeInTheDocument();
  });

  it('opens the repeater a companion is folded into', async () => {
    await open();
    expect(screen.getByTestId('visualizer-scope')).toHaveTextContent('1 companion is folded');
    type('anna');
    fireEvent.mouseDown(screen.getByRole('option'));
    expect(within(card()!).getByText('Anna')).toBeInTheDocument();
    expect(screen.getByTestId('visualizer-scope')).not.toHaveTextContent('folded');
  });

  it('goes from the card to the other pages and to a neighbour', async () => {
    await open();
    type('hill');
    fireEvent.keyDown(box(), { key: 'Enter' });
    const click = (name: string) => fireEvent.click(within(card()!).getByRole('button', { name }));
    click('Details');
    click('Link walk');
    click('Show on map');
    click('Open conversation');
    expect(routes.onDetails).toHaveBeenCalledWith(contacts[0]);
    expect(routes.onLinkWalk).toHaveBeenCalledWith(hill);
    expect(routes.onMap).toHaveBeenCalledWith(contacts[0]);
    expect(routes.onChat).toHaveBeenCalledWith(contacts[0]);
    click('Tower');
    expect(within(card()!).getByText('Hill')).toBeInTheDocument();
    // The tower has no known place.
    expect(within(card()!).queryByText('Show on map')).not.toBeInTheDocument();
  });
});

describe('the list', () => {
  it('has every node of the graph, busiest first, and sorts', async () => {
    await open({ showList: true });
    expect(names()).toEqual(['Hill', 'Base', 'Tower', 'Anna', 'Old hill room']);
    expect(screen.getByText('folded into Tower')).toBeInTheDocument();
    expect(screen.getByText(/Nodes: 5, links: 4/)).toBeInTheDocument();
    const name = screen.getByRole('columnheader', { name: /Name/ });
    fireEvent.keyDown(name, { key: 'Enter' });
    expect(name).toHaveAttribute('aria-sort', 'ascending');
    expect(names()).toEqual(['Anna', 'Base', 'Hill', 'Old hill room', 'Tower']);
  });

  it('follows the filter of the graph', async () => {
    await open({ showList: true, minSeen: 10 });
    expect(names()).toEqual(['Hill', 'Base', 'Tower']);
  });

  it('shows the chosen node in the graph and marks it', async () => {
    await open({ showList: true });
    fireEvent.click(screen.getByRole('button', { name: 'Tower' }));
    expect(card()).toBeInTheDocument();
    expect(
      within(screen.getByRole('table')).getByRole('button', { name: 'Tower' })
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('is a view of its own on a phone, closed at first, and gives way to the chosen node', async () => {
    phone.on = true;
    await open({ showList: true });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'List' }));
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('img', { hidden: true }).parentElement).toHaveClass('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Hill' }));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('img').parentElement).not.toHaveClass('hidden');
    expect(card()).toBeInTheDocument();
  });
});

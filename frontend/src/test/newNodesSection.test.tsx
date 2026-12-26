import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { NewNodesResponse, NewNodesWindow } from '../types';

const { getNewNodes, getNewNodeList } = vi.hoisted(() => ({
  getNewNodes: vi.fn(),
  getNewNodeList: vi.fn(),
}));
vi.mock('../api', () => ({
  // The bars ask for event categories to know whether marks can be offered.
  api: { getNewNodes, getNewNodeList, getEventCategories: async () => [] },
}));

import { NewNodesSection } from '../components/NewNodesSection';

const DAY = 86400;
const START = 1_780_000_000;

function response(window: NewNodesWindow = '30d'): NewNodesResponse {
  return {
    window,
    bucket: window === '24h' ? 'hour' : 'day',
    timezone: 'UTC',
    total: 7,
    buckets: [
      { start: START, end: START + DAY, count: 6 },
      { start: START + DAY, end: START + 2 * DAY, count: 0 },
      { start: START + 2 * DAY, end: START + 3 * DAY, count: 1 },
    ],
    peak: { start: START, count: 6, names: ['A', 'B', 'C', 'D', 'E'] },
  };
}

beforeEach(() => {
  getNewNodes.mockReset();
  getNewNodes.mockImplementation((w: NewNodesWindow) => Promise.resolve(response(w)));
  getNewNodeList.mockReset();
  getNewNodeList.mockResolvedValue([
    { public_key: 'ab'.repeat(32), name: 'Alpha', type: 2, first_seen: START + 60 },
    { public_key: 'cd'.repeat(32), name: null, type: 1, first_seen: START + 120 },
  ]);
});

describe('NewNodesSection', () => {
  it('asks for 30 days in the browser time zone and sums it up', async () => {
    render(<NewNodesSection />);
    expect(await screen.findByText('7 nodes heard for the first time')).toBeInTheDocument();
    expect(screen.getByText(/in the last 30 days/)).toHaveTextContent(
      '(6): A, B, C, D, E and 1 more'
    );
    expect(getNewNodes).toHaveBeenCalledWith(
      '30d',
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      null
    );
    // Empty days keep their bar.
    expect(screen.getAllByRole('button', { name: /: \d+$/ })).toHaveLength(3);
  });

  it('reloads for another window and node type', async () => {
    render(<NewNodesSection />);
    await screen.findByText('7 nodes heard for the first time');

    for (const [label, id] of [
      ['24h', '24h'],
      ['7d', '7d'],
      ['All', 'all'],
    ]) {
      fireEvent.click(screen.getByRole('button', { name: label }));
      await screen.findByText('7 nodes heard for the first time');
      expect(getNewNodes).toHaveBeenLastCalledWith(id, expect.any(String), null);
    }

    fireEvent.change(screen.getByRole('combobox'), { target: { value: '2' } });
    await screen.findByText('7 nodes heard for the first time');
    expect(getNewNodes).toHaveBeenLastCalledWith('all', expect.any(String), 2);
  });

  it('lists a clicked day, with links to the contacts', async () => {
    const onOpenNode = vi.fn();
    render(<NewNodesSection onOpenNode={onOpenNode} />);
    await screen.findByText('7 nodes heard for the first time');

    fireEvent.click(screen.getAllByRole('button', { name: /: 6$/ })[0]);
    expect(getNewNodeList).toHaveBeenCalledWith(START, START + DAY, null);

    fireEvent.click(await screen.findByRole('button', { name: 'Alpha' }));
    expect(onOpenNode).toHaveBeenCalledWith('ab'.repeat(32), 'Alpha');
    // A node without a name is shown by its key.
    expect(screen.getByRole('button', { name: 'cdcdcdcdcdcd' })).toBeInTheDocument();
  });

  it('says so when nothing is new, and when loading fails', async () => {
    getNewNodes.mockResolvedValueOnce({ ...response(), total: 0, buckets: [], peak: null });
    const first = render(<NewNodesSection />);
    expect(await screen.findByText('No new nodes in this window.')).toBeInTheDocument();
    first.unmount();

    getNewNodes.mockRejectedValueOnce(new Error('down'));
    render(<NewNodesSection />);
    expect(await screen.findByText('Failed to load new nodes.')).toBeInTheDocument();
  });
});

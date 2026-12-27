import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LinkPair, RadioConfig } from '../types';
import { getVisualizerSettings } from '../utils/visualizerSettings';

const getLinkPairs = vi.hoisted(() => vi.fn());
vi.mock('../api', async () => ({
  ...(await vi.importActual<typeof import('../api')>('../api')),
  api: { getLinkPairs, getRepeaterAdvertPaths: () => Promise.resolve([]) },
}));
// The scene needs WebGL, which jsdom does not provide.
vi.mock('../components/visualizer/useVisualizer3DScene', () => ({
  useVisualizer3DScene: () => ({
    hoveredNodeId: null,
    pinnedNodeId: null,
    clearActiveNode: () => {},
    fit: () => {},
  }),
}));

import { PacketVisualizer3D } from '../components/PacketVisualizer3D';

const OWN = 'f0'.repeat(32);
const key = (code: string) => code.repeat(32);
const now = Math.floor(Date.now() / 1000);
const link = (a: string, b: string, count: number, first = now - 86_000): LinkPair => ({
  a,
  b,
  count,
  first_seen: first,
  last_seen: now - 60,
  confident: true,
});

const show = (config: RadioConfig | null = { public_key: OWN, name: 'Base' } as RadioConfig) =>
  act(async () => render(<PacketVisualizer3D packets={[]} contacts={[]} config={config} />));
const choose = async (period: string) => {
  fireEvent.click(screen.getByRole('button', { name: period }));
  await act(async () => {});
};
const scope = () => screen.getByTestId('visualizer-scope').textContent;

beforeEach(() => {
  localStorage.clear();
  getLinkPairs.mockReset().mockResolvedValue([]);
});

describe('the period of the visualizer', () => {
  it('opens on Live, without asking for stored links', async () => {
    await show();
    expect(screen.getByRole('button', { name: 'Live' })).toHaveAttribute('aria-pressed', 'true');
    expect(getLinkPairs).not.toHaveBeenCalled();
    expect(screen.queryByRole('slider', { name: 'Seen at least' })).toBeNull();
  });

  it('says which period this is and whose, and opens on it the next time', async () => {
    getLinkPairs.mockResolvedValue([link(key('aa'), OWN, 4)]);
    const { unmount } = await show();
    await choose('24 h');
    expect(scope()).toBe(
      'What Base itself heard in the last 24 hours. This is not the whole mesh.'
    );
    expect(getVisualizerSettings().period).toBe('24h');
    unmount();
    await show();
    expect(screen.getByRole('button', { name: '24 h' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('says so when the period is empty, and when reading it failed', async () => {
    await show();
    await choose('1 h');
    expect(scope()).toBe(
      'No links are stored in the last hour: Base heard no packet that proves one. ' +
        'New links appear here as they come in.'
    );
    getLinkPairs.mockRejectedValue(new Error('503'));
    await choose('7 d');
    expect(scope()).toBe('The links in the last 7 days could not be read. Trying again shortly.');
  });

  it('says from when the log is, if that starts inside the period', async () => {
    getLinkPairs.mockResolvedValue([link(key('aa'), OWN, 4)]);
    await show();
    await choose('30 d');
    expect(scope()).toMatch(/The first stored link is from/);
  });

  it('says how many nodes are left out when there are too many', async () => {
    const many = Array.from({ length: 450 }, (_, i) =>
      link(i.toString(16).padStart(4, '0').padEnd(64, '0'), OWN, 1 + i)
    );
    getLinkPairs.mockResolvedValue(many);
    await show();
    await choose('24 h');
    expect(scope()).toContain('the 400 busiest of 450 nodes are shown, 50 are left out');
  });

  it('says that the filter hides everything, not that nothing was heard', async () => {
    getLinkPairs.mockResolvedValue([link(key('aa'), OWN, 1)]);
    await show();
    await choose('24 h');
    fireEvent.change(screen.getByRole('slider', { name: 'Seen at least' }), {
      target: { value: '1' },
    });
    expect(scope()).toMatch(/2 times/);
    expect(getVisualizerSettings().minSeen).toBe(2);
  });
});

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { VisualizerData3D } from '../components/visualizer/useVisualizerData3D';
import type { EventCategory, EventMark, LinkPair, PlaybackSpan, RadioConfig } from '../types';
import { resetEventStoreForTests } from '../eventMarks/store';
import { setMarksEnabled } from '../eventMarks/choices';

const calls = vi.hoisted(() => ({
  getLinkPairs: vi.fn(),
  getPlaybackSpan: vi.fn(),
  getPlaybackFloods: vi.fn(),
  getEventMarks: vi.fn(),
  getEventCategories: vi.fn(),
}));
vi.mock('../api', async () => ({
  ...(await vi.importActual<typeof import('../api')>('../api')),
  api: { ...calls, getRepeaterAdvertPaths: () => Promise.resolve([]) },
}));
const scene = vi.hoisted(() => ({ data: null as unknown }));
// The scene needs WebGL, which jsdom does not provide.
vi.mock('../components/visualizer/useVisualizer3DScene', () => ({
  useVisualizer3DScene: ({ data }: { data: unknown }) => {
    scene.data = data;
    return {
      hoveredNodeId: null,
      pinnedNodeId: null,
      clearActiveNode: () => {},
      fit: () => {},
    };
  },
}));
const reduced = vi.hoisted(() => ({ on: false }));
vi.mock('../utils/a11y', async () => ({
  ...(await vi.importActual<typeof import('../utils/a11y')>('../utils/a11y')),
  useReducedMotion: () => reduced.on,
}));

import { PacketVisualizer3D } from '../components/PacketVisualizer3D';

const OWN = 'f0'.repeat(32);
const A = 'aa'.repeat(32);
const B = 'bb'.repeat(32);
const START = Math.floor(new Date(2026, 11, 27, 12, 0, 0).getTime() / 1000);
const END = START + 3600;
const span = (over: Partial<PlaybackSpan> = {}): PlaybackSpan => ({
  start: START,
  end: END + 1,
  oldest: START - 86_400,
  sampled: true,
  gaps: [],
  ...over,
});
const link = (a: string, b: string, confident = true): LinkPair => ({
  a,
  b,
  count: 9,
  first_seen: START,
  last_seen: END,
  confident,
});
const event = (id: number, title: string, at: number): EventMark =>
  ({
    id,
    title,
    starts_at: at,
    ends_at: null,
    ongoing: false,
    category_id: 1,
    subject_type: 'install',
    subject_key: null,
    note: null,
  }) as unknown as EventMark;
const category = (id: number, hidden = false): EventCategory =>
  ({
    id,
    name: `Kind ${id}`,
    builtin: null,
    colour: 'blue',
    shape: 'flag',
    sort: id,
    hidden,
    shown_by_default: true,
    event_count: 1,
  }) as unknown as EventCategory;

const data = () => scene.data as VisualizerData3D;
const lines = () =>
  [...data().links.values()].filter((one) => !one.stored?.quiet).map(({ isGuess }) => isGuess);
const time = () => screen.getByTestId('playback-time').textContent;
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const open = async () => {
  const view = render(
    <PacketVisualizer3D
      packets={[]}
      contacts={[]}
      config={{ public_key: OWN, name: 'Base' } as RadioConfig}
    />
  );
  await wait(0);
  return view;
};
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await wait(0);
};

beforeEach(() => {
  vi.useFakeTimers({ now: END * 1000 });
  localStorage.clear();
  resetEventStoreForTests();
  reduced.on = false;
  calls.getLinkPairs.mockReset().mockResolvedValue([link(A, OWN), link(A, B, false)]);
  calls.getPlaybackSpan.mockReset().mockResolvedValue(span());
  calls.getPlaybackFloods.mockReset().mockImplementation(async (start: number) => ({
    nodes: [B, A, OWN],
    floods:
      start === START
        ? [
            {
              at: START + 120,
              packet: 1,
              type: 'GROUP_TEXT',
              links: [
                [0, 1],
                [1, 2],
              ],
            },
          ]
        : [],
    next: null,
  }));
  calls.getEventMarks.mockReset().mockResolvedValue({ items: [], total: 0 });
  calls.getEventCategories.mockReset().mockResolvedValue([category(1)]);
});
afterEach(() => vi.useRealTimers());

describe('playing back', () => {
  it('asks nothing until it is pressed', async () => {
    await open();
    await wait(2000);
    expect(calls.getPlaybackSpan).not.toHaveBeenCalled();
    expect(calls.getEventMarks).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Playback' })).toBeNull();
  });

  it('draws a link when its packet comes by, and drops it after the trail', async () => {
    await open();
    await press('Play back');
    expect(calls.getPlaybackSpan.mock.calls[0][0]).toBe(3);
    // Every node of the time that is played is there from the start, without lines.
    expect(data().nodes.size).toBe(3);
    expect(lines()).toEqual([]);
    expect(data().particles).toHaveLength(0);
    const place = { ...data().nodes.get('bbbbbbbbbbbb')! };
    // 60 times as fast: a minute for every second.
    await wait(2500);
    expect(lines().sort()).toEqual([false, true]);
    expect(data().particles.map(({ progress }) => progress)).toEqual([-0, -1]);
    await wait(16_000);
    expect(lines()).toEqual([]);
    expect(data().nodes.get('bbbbbbbbbbbb')).toMatchObject({ x: place.x, y: place.y });
  });

  it('pauses, and goes where the bar is dragged', async () => {
    await open();
    await press('Play back');
    await wait(2500);
    expect(data().particles).toHaveLength(2);
    await press('Pause');
    const paused = time();
    await wait(3000);
    expect(time()).toBe(paused);
    const bar = screen.getByRole('slider', { name: 'Playback timeline' });
    fireEvent.change(bar, { target: { value: (START + 180) * 1000 } });
    await wait(0);
    expect(lines()).toHaveLength(2);
    // Dragged there: nothing travels, also not what was on its way.
    expect(data().particles).toHaveLength(0);
    fireEvent.keyDown(bar, { key: ' ' });
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });

  it('waits for packets that are not here yet', async () => {
    let answer = (_: unknown) => {};
    calls.getPlaybackFloods.mockImplementation(() => new Promise((done) => (answer = done)));
    await open();
    await press('Play back');
    const before = time();
    await wait(5000);
    expect(time()).toBe(before);
    expect(screen.getByText('Reading the stored packets...')).toBeInTheDocument();
    await act(async () => answer({ nodes: [], floods: [], next: null }));
    await wait(1000);
    expect(time()).not.toBe(before);
  });

  it('says so when reading fails, and tries again', async () => {
    calls.getPlaybackFloods.mockRejectedValueOnce(new Error('no'));
    await open();
    await press('Play back');
    expect(screen.getByRole('alert')).toHaveTextContent('could not be read');
    await press('Try again');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('jumps over a time that was not heard, and gives no picture of it', async () => {
    const gap = { start: START + 300, end: START + 2400 };
    calls.getPlaybackSpan.mockResolvedValue(span({ gaps: [gap] }));
    await open();
    await press('Play back');
    expect(screen.getByTestId('playback-gap')).toHaveAttribute(
      'title',
      expect.stringMatching(/^The app was not listening from /)
    );
    await wait(4000);
    expect(lines()).toHaveLength(2);
    await wait(2000);
    expect(lines()).toEqual([]);
    expect(screen.getByText(/Before that nothing was recorded/)).toBeInTheDocument();
    const bar = screen.getByRole('slider', { name: 'Playback timeline' });
    await press('Pause');
    fireEvent.change(bar, { target: { value: (START + 360) * 1000 } });
    await wait(0);
    expect(lines()).toEqual([]);
    expect(screen.getByText(/No picture of this moment/)).toBeInTheDocument();
  });

  it('does not call silence deafness when the radio gives no statistics', async () => {
    calls.getPlaybackSpan.mockResolvedValue(
      span({ sampled: false, gaps: [{ start: START + 300, end: START + 900 }] })
    );
    await open();
    await press('Play back');
    expect(screen.getByTestId('playback-gap').title).toMatch(/or there was nothing to hear/);
  });

  it('says where the data starts', async () => {
    calls.getPlaybackSpan.mockResolvedValue(span({ oldest: START }));
    await open();
    await press('Play back');
    expect(screen.getByText(/^Stored from /)).toBeInTheDocument();
  });

  it('says so when nothing is stored', async () => {
    calls.getPlaybackSpan.mockResolvedValue(span({ start: END, end: END, oldest: null }));
    await open();
    await press('Play back');
    expect(screen.getByText(/no stored packets to play back yet/)).toBeInTheDocument();
    expect(calls.getPlaybackFloods).not.toHaveBeenCalled();
  });

  it('returns to the period that was chosen', async () => {
    await open();
    await press('24 h');
    const scope = screen.getByTestId('visualizer-scope').textContent;
    await press('Play back');
    expect(screen.getByTestId('visualizer-scope')).toHaveTextContent('Playback of what Base');
    const periods = screen.getByRole('group', { name: 'Period' });
    const day = within(periods).getByRole('button', { name: '24 h', pressed: false });
    await press('Close playback');
    expect(day).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('visualizer-scope').textContent).toBe(scope);
    expect(lines()).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Play back' })).toHaveFocus();
    const asked = calls.getPlaybackFloods.mock.calls.length;
    await wait(5000);
    expect(calls.getPlaybackFloods.mock.calls.length).toBe(asked);
  });

  it('moves in steps of a second and sends no dots with reduced motion', async () => {
    reduced.on = true;
    await open();
    await press('Play back');
    const seen = new Set<string | null>();
    for (let i = 0; i < 50; i++) {
      await wait(100);
      seen.add(time());
      expect(data().particles).toHaveLength(0);
    }
    expect(seen.size).toBeLessThanOrEqual(6);
    expect(lines()).toHaveLength(2);
  });
});

describe('events on the time bar', () => {
  beforeEach(() => {
    calls.getEventMarks.mockResolvedValue({
      items: [event(1, 'New repeater', START + 600)],
      total: 1,
    });
  });

  it('stand there by name and time, and a press goes there', async () => {
    await open();
    await press('Play back');
    await wait(10);
    expect(screen.getByTestId('playback-flag')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Events in this time' });
    await press('Pause');
    fireEvent.click(within(list).getByRole('button', { name: /New repeater/ }));
    await wait(0);
    expect(time()).toMatch(/12:10:00/);
  });

  it('leaves out what the graphs may not show', async () => {
    calls.getEventCategories.mockResolvedValue([category(1, true)]);
    await open();
    await press('Play back');
    await wait(10);
    expect(screen.queryByTestId('playback-flag')).toBeNull();
    expect(screen.queryByText('New repeater')).toBeNull();
  });

  it('asks for none while the marks are off', async () => {
    setMarksEnabled(false);
    await open();
    await press('Play back');
    await wait(10);
    expect(calls.getEventMarks).not.toHaveBeenCalled();
    expect(screen.queryByText('New repeater')).toBeNull();
  });
});

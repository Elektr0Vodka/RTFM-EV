import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../../api';
import { ZoomableChart } from '../../components/charts/ZoomableChart';
import { NewNodesSection } from '../../components/NewNodesSection';
import { setGraphChoice } from '../../eventMarks/choices';
import { resetEventStoreForTests } from '../../eventMarks/store';
import { INSTALL } from '../../eventMarks/subject';
import { I18nProvider } from '../../i18n/I18nProvider';
import type { ChartSnapshot } from '../../share/cards/chartCapture';
import { drawChartFrame, drawChartPlot, CHART_BOX } from '../../share/cards/chartCardRender';
import type { EventCategory, EventMark } from '../../types';
import { recordingCtx } from './recordingCtx';

const { built } = vi.hoisted(() => ({ built: vi.fn() }));
vi.mock('../../share/cards/useChartShare', () => ({
  useChartShareBuild: (snap: unknown, _title: string, range: unknown) => {
    built(snap, range);
    return async () => new Promise(() => {});
  },
}));
vi.mock('../../share/cards/chartCapture', async (original) => ({
  ...(await original<typeof import('../../share/cards/chartCapture')>()),
  captureChart: () => ({ ...snap() }),
}));

function snap(over: Partial<ChartSnapshot> = {}): ChartSnapshot {
  return {
    width: 800,
    height: 300,
    fullSvg: '<svg/>',
    baseSvg: '<svg/>',
    plot: { x: 40, y: 10, w: 740, h: 260 },
    reveal: 'x',
    legend: [],
    background: 'rgb(10, 10, 10)',
    tone: 'dark',
    ...over,
  };
}

const marks: NonNullable<ChartSnapshot['marks']> = {
  flags: [
    { x: 0.25, colour: 'rgb(1, 2, 3)', clip: 'circle(50%)', label: 'Antenna' },
    { x: 0.75, colour: 'rgb(4, 5, 6)', clip: 'polygon(50% 0, 100% 100%, 0 100%)', label: 'Storm' },
  ],
  bands: [{ x: 0.75, width: 0.1, colour: 'rgb(4, 5, 6)' }],
  opacity: 0.16,
};

const images = { full: {} as CanvasImageSource, base: {} as CanvasImageSource };
const text = {
  kicker: 'k',
  title: 'Signal',
  speed: null,
  clock: null,
  marks: 'Events',
  marksMore: (count: number) => `+${count} more`,
};

describe('marks on a shared graph', () => {
  const lines = (p: number) => {
    const ctx = recordingCtx();
    drawChartPlot(ctx, snap({ marks }), images, CHART_BOX, '#fff', p);
    return ctx.calls('setLineDash').filter((c) => (c.args[0] as number[]).length > 0).length;
  };

  it('appear as the animation passes them', () => {
    expect([lines(0.1), lines(0.5), lines(1)]).toEqual([0, 1, 2]);
  });

  it('are named in a line of their own, with a count for the rest', () => {
    const ctx = recordingCtx();
    drawChartFrame(ctx, snap({ marks }), images, text, { name: '', icon: null }, 1);
    expect(ctx.texts()).toEqual(expect.arrayContaining(['Events', 'Antenna', 'Storm']));

    const many = recordingCtx();
    const flags = Array.from({ length: 30 }, (_, i) => ({ ...marks.flags[0], label: `Mark ${i}` }));
    drawChartFrame(
      many,
      snap({ marks: { ...marks, flags } }),
      images,
      text,
      { name: '', icon: null },
      1
    );
    expect(many.texts().some((s) => /^\+\d+ more$/.test(s))).toBe(true);
    expect(many.texts()).not.toContain('Mark 29');
  });

  it('are not there when the graph has none', () => {
    const ctx = recordingCtx();
    drawChartFrame(ctx, snap(), images, text, { name: '', icon: null }, 1);
    expect(ctx.texts()).not.toContain('Events');
  });
});

const T0 = 1_760_000_000;

describe('sharing from the large panel', () => {
  beforeEach(() => {
    localStorage.clear();
    resetEventStoreForTests();
    built.mockClear();
    vi.spyOn(api, 'getEventMarks').mockResolvedValue({
      items: [
        {
          id: 1,
          category_id: 1,
          title: 'Antenna',
          starts_at: T0 + 100,
          ends_at: null,
          subject_type: 'install',
        } as EventMark,
      ],
      total: 1,
    });
    vi.spyOn(api, 'getEventCategories').mockResolvedValue([
      {
        id: 1,
        colour: '#112233',
        shape: 'circle',
        shown_by_default: true,
        event_count: 1,
      } as EventCategory,
    ]);
  });

  const share = async () => {
    render(
      <I18nProvider>
        <ZoomableChart
          title="Signal"
          full={[T0, T0 + 400]}
          minSpan={60}
          marks={{ graph: 'snmp', subject: INSTALL }}
        >
          {() => <div />}
        </ZoomableChart>
      </I18nProvider>
    );
    await screen.findByTestId('event-marks-button');
    fireEvent.click(screen.getByRole('button', { name: 'Open larger' }));
    return screen.findByRole('dialog', { name: 'Signal' });
  };

  it('takes the marks of the graph along', async () => {
    setGraphChoice('snmp', { on: true });
    const panel = await share();
    await within(panel).findByTestId('event-mark');
    fireEvent.click(within(panel).getByRole('button', { name: 'Share' }));
    await waitFor(() => expect(built.mock.lastCall?.[0]).toBeTruthy());
    const shared = built.mock.lastCall![0] as ChartSnapshot;
    expect(shared.marks!.flags).toMatchObject([{ x: 0.25, label: 'Antenna' }]);
  });

  it('takes none while they are switched off', async () => {
    const panel = await share();
    fireEvent.click(within(panel).getByRole('button', { name: 'Share' }));
    await waitFor(() => expect(built.mock.lastCall?.[0]).toBeTruthy());
    expect((built.mock.lastCall![0] as ChartSnapshot).marks).toBeUndefined();
  });

  it('gives the new nodes image no clock or time range, as before event marks', async () => {
    vi.spyOn(api, 'getNewNodes').mockResolvedValue({
      window: '30d',
      bucket: 'day',
      timezone: 'UTC',
      total: 2,
      buckets: [
        { start: T0, end: T0 + 86400, count: 1 },
        { start: T0 + 86400, end: T0 + 2 * 86400, count: 1 },
      ],
      peak: null,
    });
    render(
      <I18nProvider>
        <NewNodesSection />
      </I18nProvider>
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Open larger' }));
    const panel = await screen.findByRole('dialog');
    fireEvent.click(within(panel).getByRole('button', { name: 'Share' }));
    await waitFor(() => expect(built.mock.lastCall?.[0]).toBeTruthy());
    expect(built.mock.lastCall![1]).toBeNull();
  });
});

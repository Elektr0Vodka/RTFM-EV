import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { Line, LineChart } from 'recharts';
import { ChartPanelDialog, ExpandableChart } from '../components/charts/ChartExpand';
import { PlotStoreContext, type PlotStore } from '../components/charts/markPlot';
import { ResponsiveContainer } from '../components/charts/ResponsiveContainer';
import { MarksOverrideContext } from '../components/charts/marksContext';
import { binScale, indexScale, timeScale } from '../components/charts/markScale';
import { ZoomableBinChart } from '../components/charts/ZoomableBinChart';
import { ZoomableChart } from '../components/charts/ZoomableChart';
import { NewNodesSection } from '../components/NewNodesSection';
import { setGraphChoice } from '../eventMarks/choices';
import { resetEventStoreForTests } from '../eventMarks/store';
import { INSTALL, contactSubject, type MarkSubject } from '../eventMarks/subject';
import { I18nProvider } from '../i18n/I18nProvider';
import type { EventCategory, EventMark } from '../types';

const { captureChart } = vi.hoisted(() => ({ captureChart: vi.fn(() => null) }));
vi.mock('../share/cards/chartCapture', async (load) => ({
  ...(await load<typeof import('../share/cards/chartCapture')>()),
  captureChart,
}));

const T0 = 1_760_000_000;
const HOUR = 3600;
const NODE = 'ab'.repeat(32);
const BINS = Array.from({ length: 10 }, (_, i) => T0 + i * HOUR);

const category = (id: number, patch: Partial<EventCategory> = {}): EventCategory => ({
  id,
  builtin: null,
  name: `Category ${id}`,
  colour: 'sky',
  shape: 'circle',
  shown_by_default: true,
  hidden: false,
  event_count: 1,
  sort: id,
  ...patch,
});
const mark = (id: number, starts_at: number, patch: Partial<EventMark> = {}): EventMark =>
  ({
    id,
    category_id: 1,
    title: `Event ${id}`,
    note: null,
    starts_at,
    ends_at: null,
    subject_type: 'install',
    subject_key: null,
    subject_name: null,
    hidden: false,
    ...patch,
  }) as EventMark;

let events: EventMark[];
let categories: EventCategory[];

beforeEach(() => {
  localStorage.clear();
  resetEventStoreForTests();
  events = [];
  categories = [category(1, { builtin: 'note' })];
  vi.spyOn(api, 'getEventMarks').mockImplementation(async () => ({
    items: [...events],
    total: events.length,
  }));
  vi.spyOn(api, 'getEventCategories').mockImplementation(async () => categories);
});

const wrap = (ui: React.ReactNode) => render(<I18nProvider>{ui}</I18nProvider>);

function Chart({ subject = INSTALL }: { subject?: MarkSubject }) {
  return (
    <ZoomableChart
      title="Signal"
      full={[T0, T0 + 10 * HOUR]}
      minSpan={60}
      marks={{ graph: 'snmp', subject }}
    >
      {() => <div data-testid="chart" />}
    </ZoomableChart>
  );
}

const openPanel = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Open larger' }));
  return screen.findByRole('dialog', { name: 'Signal' });
};

describe('picking a moment from a scale', () => {
  it('gives the time itself on a time axis', () => {
    const scale = timeScale([T0, T0 + 10 * HOUR])!;
    expect(scale.pick(0.25)).toEqual({ start: T0 + 2.5 * HOUR, end: T0 + 2.5 * HOUR });
    expect(scale.pick(-1)!.start).toBe(T0);
  });

  it('gives the bin of a bar chart', () => {
    const scale = binScale({ starts: BINS }, 'band')!;
    expect(scale.pick(0.25)).toEqual({ start: T0 + 2 * HOUR, end: T0 + 3 * HOUR });
    expect(scale.pick(1)).toEqual({ start: T0 + 9 * HOUR, end: T0 + 10 * HOUR });
  });

  it('gives the nearest bin of an index axis', () => {
    const scale = indexScale([0, 9], { starts: BINS })!;
    expect(scale.pick(0.5)).toEqual({ start: T0 + 5 * HOUR, end: T0 + 6 * HOUR });
  });
});

describe('the large panel', () => {
  beforeEach(() => setGraphChoice('snmp', { on: true }));

  it('draws the marks of a zoom chart with their titles', async () => {
    events = [mark(1, T0 + HOUR, { title: 'Antenna' })];
    wrap(<Chart />);
    await screen.findByTestId('event-mark');
    const panel = await openPanel();
    const title = await within(panel).findByTestId('event-mark-title');
    expect(title).toHaveTextContent('Antenna');
  });

  it('draws the marks of a bar chart and of a chart without a zoom wrapper', async () => {
    events = [mark(1, T0 + HOUR)];
    wrap(
      <>
        <ZoomableBinChart
          title="Bars"
          items={BINS}
          timeOf={(ts) => ts}
          marks={{ graph: 'snmp', subject: INSTALL }}
        >
          {() => <div />}
        </ZoomableBinChart>
        <ExpandableChart
          title="Plain"
          timeRange={[T0, T0 + 10 * HOUR]}
          marks={{ graph: 'snmp', subject: INSTALL }}
        >
          <div />
        </ExpandableChart>
      </>
    );
    await waitFor(() => expect(screen.getAllByTestId('event-mark')).toHaveLength(2));
    for (const [index, name] of ['Bars', 'Plain'].entries()) {
      fireEvent.click(screen.getAllByRole('button', { name: 'Open larger' })[index]);
      const panel = await screen.findByRole('dialog', { name });
      expect(await within(panel).findByTestId('event-mark')).toBeInTheDocument();
      fireEvent.keyDown(panel, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
  });
});

describe('a card that says whether its graphs show marks', () => {
  it('switches them on or off against the choice of the graph', async () => {
    events = [mark(1, T0 + HOUR)];
    const { rerender } = wrap(
      <MarksOverrideContext.Provider value={true}>
        <Chart />
      </MarksOverrideContext.Provider>
    );
    expect(await screen.findByTestId('event-mark')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('event-marks-button'));
    expect(within(screen.getByTestId('event-marks-menu')).getByRole('switch')).toBeDisabled();

    act(() => setGraphChoice('snmp', { on: true }));
    rerender(
      <I18nProvider>
        <MarksOverrideContext.Provider value={false}>
          <Chart />
        </MarksOverrideContext.Provider>
      </I18nProvider>
    );
    await waitFor(() => expect(screen.queryByTestId('event-mark')).toBeNull());
  });
});

/** The pick area is 360 px wide in jsdom (no layout). */
const drag = (area: HTMLElement, from: number, to: number) => {
  fireEvent.pointerDown(area, { clientX: from, button: 0, pointerId: 1 });
  fireEvent.pointerMove(area, { clientX: to, pointerId: 1 });
  fireEvent.pointerUp(area, { clientX: to, pointerId: 1 });
};

describe('mark this moment', () => {
  const start = async () => {
    fireEvent.click(await screen.findByTestId('event-marks-button'));
    fireEvent.click(screen.getByRole('button', { name: 'Mark this moment' }));
    return screen.findByTestId('event-mark-pick');
  };

  it('opens a new event at the pressed time, about what the graph shows', async () => {
    events = [mark(1, T0 + HOUR)];
    const create = vi.spyOn(api, 'createEventMark').mockResolvedValue(mark(2, T0));
    vi.spyOn(api, 'getContacts').mockResolvedValue([]);
    wrap(<Chart subject={contactSubject(NODE)} />);
    drag(await start(), 90, 90);
    const dialog = await screen.findByTestId('event-dialog');
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Here' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][0]).toMatchObject({
      title: 'Here',
      starts_at: T0 + 2.5 * HOUR,
      ends_at: null,
      subject_type: 'contact',
      subject_key: NODE,
    });
    expect(screen.queryByTestId('event-mark-pick')).toBeNull();
  });

  it('makes a drag a period, in either direction', async () => {
    events = [mark(1, T0 + HOUR)];
    const create = vi.spyOn(api, 'createEventMark').mockResolvedValue(mark(2, T0));
    wrap(<Chart />);
    drag(await start(), 180, 90);
    const dialog = await screen.findByTestId('event-dialog');
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Storm' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0][0]).toMatchObject({
      starts_at: T0 + 2.5 * HOUR,
      ends_at: T0 + 5 * HOUR,
      subject_type: 'install',
    });
  });

  it('is given up with Escape', async () => {
    events = [mark(1, T0 + HOUR)];
    wrap(<Chart />);
    fireEvent.keyDown(await start(), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('event-mark-pick')).toBeNull());
    expect(screen.queryByTestId('event-dialog')).toBeNull();
  });

  it('is not offered in the large panel before an event exists or marks are chosen', async () => {
    categories = [category(1, { builtin: 'note', event_count: 0 })];
    wrap(<Chart />);
    const panel = await openPanel();
    await waitFor(() => expect(api.getEventCategories).toHaveBeenCalled());
    await act(async () => {});
    expect(within(panel).queryByRole('button', { name: 'Mark this moment' })).toBeNull();
  });

  it('is offered before the first event once marks are on for the graph', async () => {
    categories = [category(1, { builtin: 'note', event_count: 0 })];
    setGraphChoice('snmp', { on: true });
    wrap(<Chart />);
    const panel = await openPanel();
    fireEvent.click(await within(panel).findByRole('button', { name: 'Mark this moment' }));
    const area = await within(panel).findByTestId('event-mark-pick');
    fireEvent.keyDown(area, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('event-mark-pick')).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Signal' })).toBeInTheDocument();
  });
});

describe('the notes on a graph', () => {
  it('are asked for short', async () => {
    setGraphChoice('snmp', { on: true });
    events = [mark(1, T0 + HOUR)];
    wrap(<Chart />);
    await waitFor(() =>
      expect(api.getEventMarks).toHaveBeenCalledWith(expect.objectContaining({ noteMax: 240 }))
    );
  });
});

describe('the new-nodes bars', () => {
  it('draw an event on the bar of its day', async () => {
    const DAY = 86400;
    const buckets = Array.from({ length: 10 }, (_, i) => ({
      start: T0 + i * DAY,
      end: T0 + (i + 1) * DAY,
      count: 1,
    }));
    vi.spyOn(api, 'getNewNodes').mockResolvedValue({
      window: '30d',
      bucket: 'day',
      timezone: 'UTC',
      total: 10,
      buckets,
      peak: null,
    });
    events = [mark(1, T0 + 2 * DAY + HOUR)];
    setGraphChoice('new-nodes', { on: true });
    wrap(<NewNodesSection />);
    const flag = await screen.findByTestId('event-mark');
    // 10 bars on the fallback width of 360 px: the middle of the third.
    expect(flag.parentElement!.style.left).toBe('90px');

    // A shared image draws the marks over this area: it stops at the bars' baseline.
    fireEvent.click(screen.getByRole('button', { name: 'Open larger' }));
    const panel = await screen.findByRole('dialog');
    const height = Number(panel.querySelector('svg[viewBox]:not(.lucide)')!.getAttribute('height'));
    fireEvent.click(within(panel).getByRole('button', { name: 'Share' }));
    expect(captureChart).toHaveBeenLastCalledWith(expect.anything(), {
      left: 0,
      top: 0,
      width: 1,
      height: (height - 16) / height,
    });
  });
});

describe('a recharts chart in the large panel', () => {
  it('says where its plot is, so marks do not spread over the axis', async () => {
    let area: unknown = null;
    const store: PlotStore = {
      get: () => null,
      set: (next) => (area = next),
      subscribe: () => () => {},
    };
    wrap(
      <ChartPanelDialog open onClose={() => {}} title="Signal" zoomable={false}>
        <PlotStoreContext.Provider value={store}>
          <ResponsiveContainer width={400} height={200}>
            <LineChart width={400} height={200} data={[{ v: 1 }, { v: 2 }]}>
              <Line dataKey="v" isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </PlotStoreContext.Provider>
      </ChartPanelDialog>
    );
    await waitFor(() => expect(area).not.toBeNull());
  });
});

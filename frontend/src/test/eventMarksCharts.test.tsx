import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LineChart, Line, XAxis } from 'recharts';

import { api } from '../api';
import { ZoomableBinChart } from '../components/charts/ZoomableBinChart';
import { ZoomableChart } from '../components/charts/ZoomableChart';
import { setGraphChoice, setMarksEnabled } from '../eventMarks/choices';
import { resetEventStoreForTests } from '../eventMarks/store';
import { contactSubject, INSTALL, type MarkSubject } from '../eventMarks/subject';
import { I18nProvider } from '../i18n/I18nProvider';
import type { EventCategory, EventMark } from '../types';
import { eventMarksChanged } from '../utils/eventMarkEvents';
import { readSetting } from '../utils/sharedSettings';

const T0 = 1_760_000_000;
const NODE = 'ab'.repeat(32);
const OTHER = 'cd'.repeat(32);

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
let getEventMarks: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  localStorage.clear();
  resetEventStoreForTests();
  events = [];
  categories = [category(1), category(2, { shape: 'star' })];
  getEventMarks = vi
    .spyOn(api, 'getEventMarks')
    .mockImplementation(async () => ({ items: [...events], total: events.length }));
  vi.spyOn(api, 'getEventCategories').mockImplementation(async () => categories);
});

const HOUR = 3600;
const BINS = Array.from({ length: 10 }, (_, i) => T0 + i * HOUR);

function Chart({
  subject = INSTALL,
  graph = 'snmp',
  onDraw,
}: {
  subject?: MarkSubject;
  graph?: string;
  onDraw?: (domain: readonly number[]) => void;
}) {
  return (
    <ZoomableChart full={[T0, T0 + 10 * HOUR]} minSpan={60} marks={{ graph, subject }}>
      {({ domain }) => {
        onDraw?.(domain);
        return <div data-testid="chart" />;
      }}
    </ZoomableChart>
  );
}
const wrap = (ui: React.ReactNode) => render(<I18nProvider>{ui}</I18nProvider>);
const list = () => screen.findByRole('list', { name: 'Events on this graph' });
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));

describe('the marks control', () => {
  it('is not there and asks for no events while no event exists', async () => {
    categories = [category(1, { event_count: 0 })];
    wrap(<Chart />);
    await settle();
    expect(screen.queryByTestId('event-marks-button')).toBeNull();
    expect(getEventMarks).not.toHaveBeenCalled();
  });

  it('is off at first, and a graph without marks is drawn without the strip', async () => {
    events = [mark(1, T0 + HOUR)];
    wrap(<Chart />);
    const button = await screen.findByTestId('event-marks-button');
    expect(button).toHaveAccessibleName('Event marks (off)');
    expect(screen.queryByTestId('event-mark')).toBeNull();
    expect(getEventMarks).not.toHaveBeenCalled();
    expect(button.parentElement!.style.paddingTop).toBe('');
  });

  it('switches this kind of graph on and picks its categories', async () => {
    events = [mark(1, T0 + HOUR), mark(2, T0 + 8 * HOUR, { category_id: 2 })];
    wrap(
      <>
        <Chart />
        <Chart graph="performance" />
      </>
    );
    const [button] = await screen.findAllByTestId('event-marks-button');
    fireEvent.click(button);
    const menu = screen.getByTestId('event-marks-menu');
    fireEvent.click(within(menu).getByRole('switch'));
    await waitFor(() => expect(screen.getAllByTestId('event-mark')).toHaveLength(2));
    // Only one of the two graphs draws them.
    expect(screen.getAllByTestId('event-marks-layer')).toHaveLength(1);
    expect(button.parentElement!.style.paddingTop).toBe('20px');
    fireEvent.click(within(menu).getByRole('checkbox', { name: /Category 2/ }));
    await waitFor(() => expect(screen.getAllByTestId('event-mark')).toHaveLength(1));
    expect(JSON.parse(readSetting('event_marks', 'graphs')!)).toEqual({
      snmp: { on: true, show: null, hide: [2] },
    });
  });

  it('leaves the graph alone when the server answers with something else', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(api.getEventCategories).mockResolvedValue({} as never);
    wrap(<Chart />);
    await settle();
    expect(screen.getByTestId('chart')).toBeInTheDocument();
    expect(screen.queryByTestId('event-marks-button')).toBeNull();
    error.mockRestore();
  });

  it('keeps the buttons outside a graph that is one image to a screen reader', async () => {
    events = [mark(1, T0 + HOUR)];
    setGraphChoice('snmp', { on: true });
    wrap(
      <ZoomableChart
        full={[T0, T0 + 10 * HOUR]}
        minSpan={60}
        ariaLabel="Voltage"
        marks={{ graph: 'snmp', subject: INSTALL }}
      >
        {() => <div data-testid="chart" />}
      </ZoomableChart>
    );
    const buttons = within(await list()).getAllByRole('button');
    const image = screen.getByRole('img', { name: 'Voltage' });
    expect(image).toContainElement(screen.getByTestId('chart'));
    expect(within(image).queryAllByRole('button')).toHaveLength(0);
    expect(buttons).toHaveLength(1);
  });

  it('goes away with the master switch', async () => {
    events = [mark(1, T0 + HOUR)];
    setGraphChoice('snmp', { on: true });
    wrap(<Chart />);
    await screen.findByTestId('event-mark');
    act(() => setMarksEnabled(false));
    expect(screen.queryByTestId('event-mark')).toBeNull();
    expect(screen.queryByTestId('event-marks-button')).toBeNull();
  });
});

describe('marks on a graph', () => {
  beforeEach(() => setGraphChoice('snmp', { on: true }));

  it('draws a line for a moment, a band for a period, and one count for a crowd', async () => {
    events = [
      mark(1, T0 + HOUR),
      mark(2, T0 + 3 * HOUR, { ends_at: T0 + 5 * HOUR, category_id: 2 }),
      mark(3, T0 + 9 * HOUR),
      mark(4, T0 + 9 * HOUR + 60),
      mark(5, T0 + 9 * HOUR + 120),
    ];
    wrap(<Chart />);
    const flags = await screen.findAllByTestId('event-mark');
    expect(flags.map((f) => f.textContent)).toEqual(['', '', '3']);
    expect(screen.getAllByTestId('event-mark-band')).toHaveLength(1);
    const names = within(await list())
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(names[0]).toMatch(/^Event 1, Category 1, /);
    expect(names[2]).toMatch(/^3 events, /);
  });

  it('keeps an event about one node off the graphs of another', async () => {
    events = [mark(1, T0 + HOUR, { subject_type: 'contact', subject_key: NODE })];
    wrap(
      <>
        <section aria-label="mine">
          <Chart subject={contactSubject(NODE)} />
        </section>
        <section aria-label="other">
          <Chart subject={contactSubject(OTHER)} />
        </section>
        <section aria-label="install">
          <Chart />
        </section>
      </>
    );
    await waitFor(() => expect(screen.getAllByTestId('event-mark')).toHaveLength(2));
    const within_ = (name: string) =>
      within(screen.getByRole('region', { name })).queryAllByTestId('event-mark').length;
    expect([within_('mine'), within_('other'), within_('install')]).toEqual([1, 0, 1]);
  });

  it('makes one request for all graphs, and one more after a change', async () => {
    events = [mark(1, T0 + HOUR)];
    wrap(
      <>
        <Chart />
        <Chart />
        <Chart subject={contactSubject(NODE)} />
      </>
    );
    await waitFor(() => expect(screen.getAllByTestId('event-mark')).toHaveLength(3));
    expect(getEventMarks).toHaveBeenCalledTimes(1);
    events = [...events, mark(2, T0 + 8 * HOUR)];
    act(() => {
      eventMarksChanged();
      eventMarksChanged();
    });
    await waitFor(() => expect(screen.getAllByTestId('event-mark')).toHaveLength(6));
    expect(getEventMarks).toHaveBeenCalledTimes(2);
  });

  it('reads again for the next graph when the request after a change failed', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    events = [mark(1, T0 + HOUR)];
    const page = (more: boolean) => (
      <I18nProvider>
        <Chart />
        {more && <Chart />}
      </I18nProvider>
    );
    const { rerender } = render(page(false));
    await screen.findByTestId('event-mark');
    // Deleted, but neither of the two answers comes.
    events = [];
    getEventMarks.mockRejectedValueOnce(new Error('offline'));
    vi.mocked(api.getEventCategories).mockRejectedValueOnce(new Error('offline'));
    act(() => eventMarksChanged());
    await waitFor(() => expect(error).toHaveBeenCalledTimes(2));
    expect(screen.getAllByTestId('event-mark')).toHaveLength(1);
    const calls = vi.mocked(api.getEventCategories).mock.calls.length;
    rerender(page(true));
    await waitFor(() => expect(screen.queryByTestId('event-mark')).toBeNull());
    expect(vi.mocked(api.getEventCategories).mock.calls.length).toBe(calls + 1);
    error.mockRestore();
  });

  it('has one menu or card open at a time', async () => {
    events = [mark(1, T0 + HOUR), mark(2, T0 + 8 * HOUR)];
    wrap(
      <>
        <Chart />
        <Chart />
      </>
    );
    const [first, second] = await screen.findAllByTestId('event-marks-button');
    const press = (el: Element) => {
      fireEvent.mouseDown(el);
      fireEvent.click(el);
    };
    press(first);
    expect(first).toHaveAttribute('aria-expanded', 'true');
    press(second);
    expect(screen.getAllByTestId('event-marks-menu')).toHaveLength(1);
    expect(first).toHaveAttribute('aria-expanded', 'false');
    // A press inside keeps it, its own button closes it.
    fireEvent.mouseDown(within(screen.getByTestId('event-marks-menu')).getByRole('switch'));
    expect(screen.getByTestId('event-marks-menu')).toBeInTheDocument();
    press(second);
    expect(screen.queryByTestId('event-marks-menu')).toBeNull();
    // A tap on another mark replaces the card.
    press(first);
    const [mark1] = await screen.findAllByTestId('event-mark');
    fireEvent.mouseDown(mark1);
    fireEvent(mark1, new PointerEvent('click', { bubbles: true, pointerType: 'touch' }));
    expect(screen.queryByTestId('event-marks-menu')).toBeNull();
    expect(await screen.findAllByTestId('event-mark-card')).toHaveLength(1);
  });

  it('closes the menu when an event opens, so Escape closes the event', async () => {
    events = [mark(1, T0 + HOUR)];
    wrap(<Chart />);
    fireEvent.click(await screen.findByTestId('event-marks-button'));
    expect(screen.getByTestId('event-marks-menu')).toBeInTheDocument();
    // By keyboard: no press outside, only the focus moves.
    const entry = within(await list()).getByRole('button');
    act(() => entry.focus());
    expect(screen.queryByTestId('event-marks-menu')).toBeNull();
    fireEvent.click(entry);
    const dialog = await screen.findByTestId('event-dialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('event-dialog')).toBeNull());
  });

  it('shows title, note and time on hover, as text and never as HTML', async () => {
    const nasty = '<img src=x onerror="alert(1)">';
    events = [mark(1, T0 + HOUR, { title: nasty, note: '<b>bold</b>' })];
    const { container } = wrap(<Chart />);
    fireEvent.pointerEnter(await screen.findByTestId('event-mark'), { pointerType: 'mouse' });
    const card = await screen.findByTestId('event-mark-card');
    expect(card).toHaveTextContent(nasty);
    expect(card).toHaveTextContent('<b>bold</b>');
    expect(card.querySelector('img, b')).toBeNull();
    expect(container.querySelector('img, b')).toBeNull();
  });

  it('opens the event on a click, and first shows the card on a tap', async () => {
    events = [mark(1, T0 + HOUR)];
    wrap(<Chart />);
    const flag = await screen.findByTestId('event-mark');
    fireEvent(flag, new PointerEvent('click', { bubbles: true, pointerType: 'touch' }));
    const card = await screen.findByTestId('event-mark-card');
    fireEvent.click(within(card).getByRole('button', { name: /Event 1/ }));
    expect(await screen.findByTestId('event-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByTestId('event-dialog')).toBeNull());
    fireEvent.click(flag);
    expect(await screen.findByTestId('event-dialog')).toBeInTheDocument();
  });

  it('opens a crowd from the keyboard list and one event from its card', async () => {
    events = [mark(1, T0 + HOUR), mark(2, T0 + HOUR + 5)];
    wrap(<Chart />);
    const button = within(await list()).getByRole('button');
    act(() => button.focus());
    expect(await screen.findByTestId('event-mark-card')).toBeInTheDocument();
    fireEvent.click(button);
    const card = await screen.findByTestId('event-mark-card');
    fireEvent.click(within(card).getByRole('button', { name: /Event 2/ }));
    expect(await screen.findByDisplayValue('Event 2')).toBeInTheDocument();
    // The card is gone by then, so the focus goes back to the entry in the list.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('puts the mark on the bin that holds it', async () => {
    events = [mark(1, T0 + 2 * HOUR + 1000)];
    wrap(
      <ZoomableBinChart
        items={BINS}
        timeOf={(ts) => ts}
        marks={{ graph: 'snmp', subject: INSTALL }}
      >
        {() => <div />}
      </ZoomableBinChart>
    );
    const flag = await screen.findByTestId('event-mark');
    // 10 bins on the fallback width of 360 px: the middle of the third bin.
    expect(flag.parentElement!.style.left).toBe('90px');
  });

  it('does not change what the chart draws, and settles', async () => {
    events = [mark(1, T0 + HOUR), mark(2, T0 + 3 * HOUR, { ends_at: T0 + 5 * HOUR })];
    const domains: string[] = [];
    const chartRenders = vi.fn();
    const data = BINS.map((ts, i) => ({ ts, v: i }));
    function Drawn({ domain }: { domain: [number, number] }) {
      chartRenders();
      return (
        <LineChart width={400} height={200} data={data}>
          <XAxis dataKey="ts" type="number" domain={domain} allowDataOverflow />
          <Line dataKey="v" isAnimationActive={false} />
        </LineChart>
      );
    }
    wrap(
      <ZoomableChart
        full={[T0, T0 + 10 * HOUR]}
        minSpan={60}
        marks={{ graph: 'snmp', subject: INSTALL }}
      >
        {({ domain }) => {
          domains.push(domain.join());
          return <Drawn domain={[domain[0], domain[1]]} />;
        }}
      </ZoomableChart>
    );
    expect(await screen.findAllByTestId('event-mark')).toHaveLength(2);
    await settle();
    // Once at first, once when the button is offered; the events cost none.
    const settled = chartRenders.mock.calls.length;
    expect(settled).toBeLessThanOrEqual(3);
    fireEvent.pointerEnter(screen.getAllByTestId('event-mark')[0], { pointerType: 'mouse' });
    await screen.findByTestId('event-mark-card');
    events = [...events, mark(3, T0 + 8 * HOUR)];
    act(() => eventMarksChanged());
    await waitFor(() => expect(screen.getAllByTestId('event-mark')).toHaveLength(3));
    await settle();
    // Hovering draws no chart; new events reach it once, with the categories.
    expect(chartRenders.mock.calls.length - settled).toBeLessThanOrEqual(1);
    expect(new Set(domains)).toEqual(new Set([`${T0},${T0 + 10 * HOUR}`]));
  });
});

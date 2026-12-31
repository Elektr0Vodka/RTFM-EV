import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { EventLogView, type EventLogTab } from '../components/eventLog/EventLogView';
import { ConfirmProvider } from '../components/ui/confirm-dialog';
import { resetEventStoreForTests } from '../eventMarks/store';
import { I18nProvider } from '../i18n/I18nProvider';
import type { EventCategory, EventMark, TimelineEvent } from '../types';
import { toLocalInput } from '../lib/dashboards/timeRange';
import { eventMarksChanged } from '../utils/eventMarkEvents';

const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);

const category = (id: number, patch: Partial<EventCategory> = {}): EventCategory => ({
  id,
  builtin: null,
  name: `Own ${id}`,
  colour: 'sky',
  shape: 'circle',
  shown_by_default: true,
  hidden: false,
  event_count: 5,
  sort: id,
  ...patch,
});
const event = (id: number, ago: number, patch: Partial<TimelineEvent> = {}): TimelineEvent => ({
  id,
  category_id: 1,
  title: `Event ${id}`,
  starts_at: now() - ago * DAY,
  ends_at: null,
  ongoing: false,
  hidden: false,
  subject_type: 'install',
  subject_key: null,
  subject_name: null,
  ...patch,
});

let events: TimelineEvent[];
let categories: EventCategory[];

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  resetEventStoreForTests();
  events = [];
  categories = [
    category(1, { name: 'Antenna' }),
    category(2, { name: 'Weather', shape: 'star' }),
    category(3, { name: 'Outage', hidden: true }),
  ];
  vi.spyOn(api, 'getEventTimeline').mockImplementation(async () => ({ events: [...events] }));
  vi.spyOn(api, 'getEventCategories').mockImplementation(async () => categories);
  vi.spyOn(api, 'getEventMarks').mockResolvedValue({ items: [], total: 0 });
  vi.spyOn(api, 'getEventMark').mockImplementation(
    async (id) =>
      ({ ...events.find((e) => e.id === id)!, note: 'Seen', source: 'manual' }) as EventMark
  );
});
afterEach(() => vi.useRealTimers());

function Page({ start = 'overview' }: { start?: EventLogTab }) {
  const [tab, setTab] = useState<EventLogTab>(start);
  return (
    <I18nProvider>
      <ConfirmProvider>
        <EventLogView tab={tab} onTabChange={setTab} />
      </ConfirmProvider>
    </I18nProvider>
  );
}
const rows = () => screen.findAllByTestId('event-timeline-row');
const items = (row: HTMLElement) => within(row).getAllByTestId('event-timeline-item');
const lastQuery = () => vi.mocked(api.getEventMarks).mock.lastCall![0];

describe('Event log overview', () => {
  it('is a tab of the Event log', async () => {
    events = [event(1, 10)];
    render(<Page start="event-log" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Overview' }));
    expect(await screen.findByTestId('event-overview')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('data-state', 'active');
  });

  it('has a row per category with its count, and names the ones without events', async () => {
    events = [event(1, 60), event(2, 10), event(3, 20, { category_id: 3 })];
    render(<Page />);
    const [antenna, outage, ...more] = await rows();
    expect(more).toEqual([]);
    expect(within(antenna).getByText('Antenna')).toBeInTheDocument();
    expect(within(antenna).getByTestId('event-timeline-count')).toHaveTextContent('2');
    expect(within(outage).getByText('Outage')).toBeInTheDocument();
    expect(screen.getByText('No events in this period: Weather')).toBeInTheDocument();
    expect(screen.getByText('3 events')).toBeInTheDocument();
  });

  it('draws a category that is hidden on graphs like any other, and says so', async () => {
    events = [event(1, 10), event(2, 20, { category_id: 3 }), event(3, 60, { category_id: 3 })];
    render(<Page />);
    const [antenna, outage] = await rows();
    expect(items(outage)).toHaveLength(2);
    expect(within(outage).getByText('Hidden on graphs')).toBeInTheDocument();
    expect(within(antenna).queryByText('Hidden on graphs')).toBeNull();
    expect(screen.getByText(/also the ones you hide on graphs/)).toBeInTheDocument();
  });

  it('shows an event that is hidden on its own and names it as hidden', async () => {
    events = [event(1, 10, { hidden: true }), event(2, 50, { ends_at: now(), hidden: true })];
    render(<Page />);
    const [row] = await rows();
    const [bar, mark] = items(row);
    expect(mark).toHaveAccessibleName(/^Event 1, Antenna, .*, Hidden on graphs$/);
    expect(bar).toHaveAccessibleName(/Hidden on graphs$/);
    expect(within(bar).getByTestId('event-timeline-bar')).toHaveAttribute('data-hidden');
  });

  it('marks a bar that is still going on', async () => {
    events = [event(1, 60, { ongoing: true })];
    render(<Page />);
    const [row] = await rows();
    expect(items(row)[0]).toHaveAccessibleName(/still going on/);
    expect(within(row).getByTestId('event-timeline-bar')).toHaveAttribute('data-ongoing');
  });

  it('asks for the chosen period and remembers it', async () => {
    events = [event(1, 10)];
    const { unmount } = render(<Page />);
    await rows();
    const asked = () => vi.mocked(api.getEventTimeline).mock.lastCall![0];
    expect(asked().startTs).toBeCloseTo(now() - 90 * DAY, -1);
    fireEvent.click(screen.getByRole('button', { name: '1y' }));
    await waitFor(() => expect(asked().startTs).toBeCloseTo(now() - 365 * DAY, -1));
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    await waitFor(() => expect(asked()).toEqual({}));
    unmount();
    render(<Page />);
    expect(await screen.findByRole('button', { name: 'All' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  describe('with a custom period', () => {
    const asked = () => vi.mocked(api.getEventTimeline).mock.lastCall![0];
    const minute = (ago: number) => Math.floor((now() - ago * DAY) / 60) * 60;
    /** Types a time in a field, as the calendar button would set it. */
    const set = (label: string, at: number) => {
      const native = screen
        .getByRole('textbox', { name: label })
        .parentElement!.querySelector('input[type="datetime-local"]')!;
      fireEvent.change(native, { target: { value: toLocalInput(at) } });
    };
    const custom = () => fireEvent.click(screen.getByRole('button', { name: 'Custom' }));

    it('starts as the period on screen and asks for what is filled in', async () => {
      events = [event(1, 60), event(2, 10)];
      const { unmount } = render(<Page />);
      await rows();
      custom();
      await waitFor(() => expect(asked().endTs).toBeDefined());
      expect(Math.abs(asked().startTs! - (now() - 90 * DAY))).toBeLessThan(120);
      expect(screen.getByText('2 events')).toBeInTheDocument();

      set('From', minute(70));
      set('To', minute(50));
      await waitFor(() => expect(asked()).toEqual({ startTs: minute(70), endTs: minute(50) }));
      expect(await screen.findByText('1 event')).toBeInTheDocument();
      // Now is not on this chart.
      expect(within(screen.getByTestId('event-timeline-axis')).queryByText('now')).toBeNull();

      unmount();
      render(<Page />);
      expect(await screen.findByRole('button', { name: 'Custom' })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      expect(asked()).toEqual({ startTs: minute(70), endTs: minute(50) });
    });

    it('keeps the chart and asks nothing while the end is before the start', async () => {
      events = [event(1, 60)];
      render(<Page />);
      await rows();
      custom();
      await waitFor(() => expect(asked().endTs).toBeDefined());
      const calls = vi.mocked(api.getEventTimeline).mock.calls.length;
      set('To', minute(200));
      expect(screen.getByRole('alert')).toHaveTextContent(/the start before the end/);
      expect(await rows()).toHaveLength(1);
      expect(api.getEventTimeline).toHaveBeenCalledTimes(calls);
      fireEvent.click(screen.getByRole('button', { name: '30d' }));
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    });

    it('leads to the days of the period in the list', async () => {
      events = [event(1, 60)];
      render(<Page />);
      await rows();
      custom();
      set('From', minute(70));
      set('To', minute(50));
      await waitFor(() => expect(asked()).toEqual({ startTs: minute(70), endTs: minute(50) }));
      await waitFor(() =>
        expect(screen.getByTestId('event-timeline-axis').closest('[aria-busy]')).toHaveAttribute(
          'aria-busy',
          'false'
        )
      );
      fireEvent.click(screen.getByRole('button', { name: 'Show Antenna in the list' }));
      await waitFor(() => expect(lastQuery().categoryId).toBe(1));
      const day = (at: number) => new Date(at * 1000).setHours(0, 0, 0, 0) / 1000;
      expect(lastQuery().startTs).toBe(day(minute(70)));
      expect(toLocalInput(lastQuery().endTs!).slice(0, 10)).toBe(
        toLocalInput(minute(50)).slice(0, 10)
      );
    });
  });

  it('opens the whole event from its mark', async () => {
    events = [event(1, 10)];
    render(<Page />);
    const [row] = await rows();
    fireEvent.click(items(row)[0]);
    const dialog = await screen.findByTestId('event-dialog');
    expect(within(dialog).getByLabelText('Note')).toHaveValue('Seen');
  });

  it('shows what it is on the first tap of a finger', async () => {
    events = [event(1, 10)];
    render(<Page />);
    const [row] = await rows();
    const tap = new MouseEvent('click', { bubbles: true, detail: 1 });
    Object.defineProperty(tap, 'pointerType', { value: 'touch' });
    act(() => void items(row)[0].dispatchEvent(tap));
    const card = await screen.findByTestId('event-timeline-card');
    expect(api.getEventMark).not.toHaveBeenCalled();
    fireEvent.click(within(card).getByRole('button', { name: /Event 1/ }));
    expect(await screen.findByTestId('event-dialog')).toBeInTheDocument();
  });

  it('lists the events of a joined mark and leads to them in the list', async () => {
    events = Array.from({ length: 30 }, (_, i) =>
      event(i + 1, 10 - i / 1000, { category_id: 3, hidden: i === 0 })
    );
    render(<Page />);
    const [row] = await rows();
    const [mark, ...more] = items(row);
    expect(more).toEqual([]);
    expect(mark).toHaveTextContent('30');
    expect(mark).toHaveAccessibleName(/^30 events, /);
    fireEvent.click(mark);
    const card = await screen.findByTestId('event-timeline-card');
    expect(within(card).getAllByRole('listitem')).toHaveLength(20);
    expect(within(card).getByText('and 10 more')).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Show these in the list' }));
    await waitFor(() => expect(lastQuery().categoryId).toBe(3));
    const { startTs, endTs } = lastQuery();
    expect(startTs).toBeLessThanOrEqual(events[0].starts_at);
    expect(startTs).toBeGreaterThan(events[0].starts_at - 25 * 3600);
    expect(endTs).toBeGreaterThanOrEqual(events[29].starts_at);
    // The filter is of this one visit.
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    await rows();
    fireEvent.click(screen.getByRole('tab', { name: 'Events' }));
    await waitFor(() => expect(lastQuery().categoryId).toBeUndefined());
  });

  it('leads from the name of a category to its events of the period', async () => {
    events = [event(1, 10)];
    render(<Page />);
    await rows();
    fireEvent.click(screen.getByRole('button', { name: 'Show Antenna in the list' }));
    await waitFor(() => expect(lastQuery().categoryId).toBe(1));
    expect(lastQuery().startTs).toBeLessThanOrEqual(now() - 90 * DAY);
    expect(lastQuery().endTs).toBeUndefined();
  });

  it('has one tab stop per row and arrow keys between its events', async () => {
    events = [event(1, 80), event(2, 40), event(3, 5)];
    render(<Page />);
    const [row] = await rows();
    const [first, second, third] = items(row);
    expect([first, second, third].map((b) => b.tabIndex)).toEqual([0, -1, -1]);
    act(() => first.focus());
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(second).toHaveFocus();
    fireEvent.keyDown(second, { key: 'End' });
    expect(third).toHaveFocus();
    fireEvent.keyDown(third, { key: 'ArrowRight' });
    expect(third).toHaveFocus();
    expect([first, second, third].map((b) => b.tabIndex)).toEqual([-1, -1, 0]);
    fireEvent.keyDown(third, { key: 'Home' });
    expect(first).toHaveFocus();
  });

  it('reads again when an event or a category changes', async () => {
    events = [event(1, 10)];
    render(<Page />);
    await rows();
    events = [event(1, 10), event(2, 40, { category_id: 2 })];
    categories = [category(1, { name: 'Mast' }), ...categories.slice(1)];
    act(() => eventMarksChanged());
    await waitFor(() => expect(screen.getByText('Mast')).toBeInTheDocument());
    expect(await rows()).toHaveLength(2);
  });

  it('says that the period is empty and offers the whole log', async () => {
    render(<Page />);
    expect(await screen.findByText('No events in this period.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole log' }));
    await waitFor(() => expect(vi.mocked(api.getEventTimeline).mock.lastCall![0]).toEqual({}));
  });

  it('explains itself while the log is empty', async () => {
    categories = categories.map((c) => ({ ...c, event_count: 0 }));
    render(<Page />);
    expect(await screen.findByText('No events yet')).toBeInTheDocument();
    expect(screen.queryByTestId('event-overview')).toBeNull();
  });

  it('shows why the events could not be read', async () => {
    vi.mocked(api.getEventTimeline).mockRejectedValue(new Error('No connection'));
    render(<Page />);
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
  });
});

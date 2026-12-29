import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import { api, type EventQuery } from '../api';
import { EventLogView, type EventLogTab } from '../components/eventLog/EventLogView';
import { ConfirmProvider } from '../components/ui/confirm-dialog';
import { resetEventStoreForTests } from '../eventMarks/store';
import { I18nProvider } from '../i18n/I18nProvider';
import { LIST_RAIL_QUERY } from '../map/controls/breakpoints';
import type { EventMark, EventMarkPage } from '../types';
import { eventDayMarks } from '../utils/eventDayMarks';
import { eventMarksChanged } from '../utils/eventMarkEvents';
import { setSavedListRail } from '../utils/listRailPreference';

const DAY_COUNT = 10;
const PER_DAY = 20;
/** Noon here on 1 to 10 September 2025, twenty events a day, ids 1 to 200. */
const at = (day: number, n = 0) => new Date(2025, 8, day, 12, n).getTime() / 1000;
const mark = (id: number, starts_at: number, category_id = 1): EventMark =>
  ({
    id,
    category_id,
    title: `Event ${id}`,
    note: null,
    starts_at,
    ends_at: null,
    ongoing: false,
    subject_type: 'install',
    subject_key: null,
    subject_name: null,
    hidden: false,
    source: 'manual',
    attachments: [],
  }) as unknown as EventMark;

let events: EventMark[];
let wide: boolean;
const realMatchMedia = globalThis.matchMedia;
const scrollTo = vi.fn();

function matching(params: EventQuery): EventMark[] {
  return events
    .filter((e) => params.categoryId === undefined || e.category_id === params.categoryId)
    .sort((a, b) => a.starts_at - b.starts_at || a.id - b.id);
}
const pageOf = (params: EventQuery & { limit?: number; offset?: number }): EventMarkPage => {
  const all = matching(params);
  if (params.order !== 'asc') all.reverse();
  const offset = params.offset ?? 0;
  return { items: all.slice(offset, offset + (params.limit ?? 100)), total: all.length };
};
const daysOf = (params: EventQuery) => {
  const days: { first_at: number; count: number }[] = [];
  let last = '';
  for (const e of matching(params)) {
    const day = new Date(e.starts_at * 1000).toDateString();
    if (day === last) days[days.length - 1].count++;
    else days.push({ first_at: e.starts_at, count: 1 });
    last = day;
  }
  return { days };
};

let getMarks: MockInstance<typeof api.getEventMarks>;
let getDays: MockInstance<typeof api.getEventDays>;

beforeEach(() => {
  localStorage.clear();
  resetEventStoreForTests();
  events = [];
  for (let d = 0; d < DAY_COUNT; d++) {
    for (let n = 0; n < PER_DAY; n++) events.push(mark(d * PER_DAY + n + 1, at(d + 1, n)));
  }
  getMarks = vi.spyOn(api, 'getEventMarks').mockImplementation(async (p) => pageOf(p));
  getDays = vi.spyOn(api, 'getEventDays').mockImplementation(async (p) => daysOf(p));
  vi.spyOn(api, 'getEventCategories').mockResolvedValue([]);
  wide = true;
  globalThis.matchMedia = ((query: string) => ({
    matches: query === LIST_RAIL_QUERY && wide,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof globalThis.matchMedia;
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  // Rows of 100 px, so a scroll target says which loaded row it is.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const row = this.hasAttribute('data-event-id')
      ? [...this.parentElement!.children].indexOf(this)
      : 0;
    return { top: row * 100, bottom: row * 100 + 100 } as DOMRect;
  });
  scrollTo.mockClear();
  HTMLElement.prototype.scrollTo = scrollTo;
});
afterEach(() => {
  vi.restoreAllMocks();
  globalThis.matchMedia = realMatchMedia;
});

function Page() {
  const [tab, setTab] = useState<EventLogTab>('event-log');
  return (
    <I18nProvider>
      <ConfirmProvider>
        <EventLogView tab={tab} onTabChange={setTab} />
      </ConfirmProvider>
    </I18nProvider>
  );
}

const nav = () => screen.queryByRole('navigation', { name: 'Jump to a day' });
const ticks = () => within(nav()!).getAllByRole('button');
const names = () => ticks().map((t) => t.getAttribute('aria-label')!);
const tick = (day: number) =>
  ticks().find((t) => t.getAttribute('aria-label')!.includes(`September ${day},`))!;
const titles = () =>
  screen.getAllByTestId('event-row').map((row) => Number(/Event (\d+)/.exec(row.textContent!)![1]));
const flush = () => act(async () => {});
async function show() {
  const view = render(<Page />);
  await flush();
  await flush();
  return view;
}
const click = async (element: HTMLElement) => {
  fireEvent.click(element);
  await flush();
  await flush();
};
const order = async (value: 'asc' | 'desc') => {
  fireEvent.change(screen.getByLabelText('Order'), { target: { value } });
  await flush();
  await flush();
};
/** The next answer of the list waits until it is let through. */
function holdNext() {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  getMarks.mockImplementationOnce(async (params) => {
    const page = pageOf(params);
    await held;
    return page;
  });
  return async () => {
    release();
    await flush();
    await flush();
  };
}

describe('the marks of the Event log rail', () => {
  const days = [1, 2, 3].map((d) => ({ first_at: at(d), count: d }));
  it('follow the order of the list', () => {
    expect(eventDayMarks(days, 'asc', 10).map((m) => [m.start, m.count])).toEqual([
      [0, 1],
      [1, 2],
      [3, 3],
    ]);
    expect(eventDayMarks(days, 'desc', 10).map((m) => [m.start, m.count])).toEqual([
      [0, 3],
      [3, 2],
      [5, 1],
    ]);
  });

  it('name a joined period from its first row to its last', () => {
    const many = [1, 2, 3, 4].map((d) => ({ first_at: at(d), count: 1 }));
    for (const direction of ['asc', 'desc'] as const) {
      const [first] = eventDayMarks(many, direction, 2);
      const label = first.label;
      if (label.kind !== 'range' || label.from.kind !== 'day' || label.to.kind !== 'day') {
        throw new Error(`no range: ${label.kind}`);
      }
      expect(label.from.day < label.to.day).toBe(direction === 'asc');
    }
  });
});

describe('Event log jump rail', () => {
  it('has a tick per day with its count, in both orders', async () => {
    await show();
    expect(names()).toHaveLength(DAY_COUNT);
    expect(names()[0]).toBe('Wednesday, September 10, 2025, 20 events');
    await order('asc');
    expect(names()[0]).toBe('Monday, September 1, 2025, 20 events');
  });

  it('is absent on a short list, on a narrow or touch screen and when switched off', async () => {
    events = events.slice(0, 5);
    const short = await show();
    expect(nav()).toBeNull();
    short.unmount();

    events = Array.from({ length: 100 }, (_, i) => mark(i + 1, at(1 + (i % 4), i % 60)));
    wide = false;
    getDays.mockClear();
    const narrow = await show();
    expect(nav()).toBeNull();
    expect(getDays).not.toHaveBeenCalled();
    narrow.unmount();

    wide = true;
    setSavedListRail(false);
    await show();
    expect(nav()).toBeNull();
    act(() => setSavedListRail(true));
    await flush();
    expect(nav()).not.toBeNull();
  });

  it('scrolls to a loaded day without loading', async () => {
    await show();
    getMarks.mockClear();
    await click(tick(9));
    expect(scrollTo).toHaveBeenLastCalledWith({ top: 2000, behavior: 'smooth' });
    expect(getMarks).not.toHaveBeenCalled();
  });

  it.each(['desc', 'asc'] as const)(
    'loads one page at a day that is not loaded, %s',
    async (dir) => {
      await show();
      await order(dir);
      getMarks.mockClear();
      const day = dir === 'desc' ? 3 : 8;
      await click(tick(day));
      // 7 days of 20 lie before it, and 10 rows of lead.
      expect(getMarks).toHaveBeenCalledTimes(1);
      expect(getMarks.mock.lastCall![0]).toMatchObject({ offset: 130, limit: 50, order: dir });
      expect(titles()).toHaveLength(50);
      const first = titles()[10];
      expect(first).toBe(dir === 'desc' ? 3 * PER_DAY : 7 * PER_DAY + 1);
      expect(scrollTo).toHaveBeenLastCalledWith({ top: 1000, behavior: 'auto' });

      await click(screen.getByRole('button', { name: 'Show previous' }));
      expect(getMarks.mock.lastCall![0]).toMatchObject({ offset: 80, limit: 50 });
      expect(titles()).toHaveLength(100);
      expect(titles()[60]).toBe(first);
      await click(screen.getByRole('button', { name: 'Show more' }));
      expect(getMarks.mock.lastCall![0]).toMatchObject({ offset: 180 });
      expect(titles()).toHaveLength(120);
    }
  );

  it('counts again when events were removed since the rail was built', async () => {
    await show();
    getMarks.mockClear();
    // 15 fewer on the newest day, not yet announced: the day starts above the page.
    events = events.filter((e) => e.id <= 185);
    await click(tick(3));
    expect(getMarks.mock.calls.map(([p]) => p.offset)).toEqual([130, 115]);
    expect(titles()[10]).toBe(3 * PER_DAY);
  });

  it('runs a jump again when the log changes while it loads', async () => {
    await show();
    const release = holdNext();
    fireEvent.click(tick(3));
    events = events.filter((e) => e.id !== 3 * PER_DAY);
    act(() => eventMarksChanged());
    await flush();
    await release();
    expect(titles()[10]).toBe(3 * PER_DAY - 1);
  });

  it('still shows the change when the day it was loading is gone', async () => {
    await show();
    const release = holdNext();
    fireEvent.click(tick(3));
    // Day 3 goes, and the newest event with it.
    events = events.filter((e) => (e.id <= 40 || e.id > 60) && e.id !== 200);
    act(() => eventMarksChanged());
    await flush();
    await flush();
    await release();
    expect(titles()[0]).toBe(199);
    expect(screen.getByText('179 events')).toBeInTheDocument();
  });

  it('takes the last of two jumps', async () => {
    await show();
    const release = holdNext();
    fireEvent.click(tick(2));
    await click(tick(4));
    await release();
    expect(titles()[10]).toBe(4 * PER_DAY);
  });

  it('drops a jump when a loaded day, the filter or the order is chosen', async () => {
    await show();
    let release = holdNext();
    fireEvent.click(tick(2));
    await click(tick(10));
    await release();
    expect(titles()[0]).toBe(200);

    release = holdNext();
    fireEvent.click(tick(2));
    await order('asc');
    await release();
    expect(titles()[0]).toBe(1);
  });

  it.each(['desc', 'asc'] as const)(
    'loads on from a day it jumped to, up to both ends, %s',
    async (dir) => {
      await show();
      await order(dir);
      const all = matching({}).map((e) => e.id);
      if (dir === 'desc') all.reverse();
      await click(tick(dir === 'desc' ? 3 : 8));
      expect(titles()).toEqual(all.slice(130, 180));
      getMarks.mockClear();
      const more = () => screen.queryByRole('button', { name: 'Show more' });
      const previous = () => screen.queryByRole('button', { name: 'Show previous' });
      await click(more()!);
      expect(titles()).toEqual(all.slice(130));
      expect(more()).toBeNull();
      await click(previous()!);
      await click(previous()!);
      await click(previous()!);
      expect(previous()).toBeNull();
      expect(titles()).toEqual(all);
      expect(getMarks.mock.calls.map(([p]) => [p.offset, p.limit])).toEqual([
        [180, 50],
        [80, 50],
        [30, 50],
        [0, 30],
      ]);
    }
  );

  it('keeps the top row in place when the rows above it are added', async () => {
    await show();
    await click(tick(3));
    const body = document.querySelector<HTMLElement>('[data-slot="page-body"]')!;
    let top = 40;
    Object.defineProperty(body, 'scrollTop', { get: () => top, set: (v) => (top = v) });
    const previous = () => screen.getByRole('button', { name: 'Show previous' });
    // The rows are 100 px: 50 more above, then 50, then the last 30.
    await click(previous());
    expect(top).toBe(5040);
    await click(previous());
    expect(top).toBe(10040);
    await click(previous());
    expect(top).toBe(13040);
  });

  it('shows a change when a jump that replaced its reload is dropped', async () => {
    await show();
    events = events.filter((e) => e.id !== 199);
    const reload = holdNext();
    act(() => eventMarksChanged());
    const jump = holdNext();
    fireEvent.click(tick(3));
    await click(tick(10));
    await reload();
    await jump();
    expect(titles().slice(0, 2)).toEqual([200, 198]);
  });

  it('keeps its place free while a filter leaves a short list', async () => {
    events[0] = mark(1, at(1), 2);
    vi.mocked(api.getEventCategories).mockResolvedValue([
      { id: 2, builtin: 'note', name: null, hidden: false, shape: 'circle', colour: 'sky' },
    ] as never);
    await show();
    const strip = () => document.querySelector('[data-slot="list-rail-strip"]');
    expect(strip()).not.toBeNull();
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: '2' } });
    await flush();
    await flush();
    expect(titles()).toEqual([1]);
    expect(nav()).toBeNull();
    expect(strip()).not.toBeNull();
  });
});

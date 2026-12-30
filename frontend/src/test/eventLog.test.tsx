import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { EventLogView, type EventLogTab } from '../components/eventLog/EventLogView';
import { ConfirmProvider } from '../components/ui/confirm-dialog';
import { resetEventStoreForTests } from '../eventMarks/store';
import { eventMarksChanged } from '../utils/eventMarkEvents';
import { I18nProvider } from '../i18n/I18nProvider';
import type { EventCategory, EventMark } from '../types';
import { readSetting } from '../utils/sharedSettings';

const T0 = 1_760_000_000;
const KEY = 'ab'.repeat(32);

const category = (id: number, patch: Partial<EventCategory> = {}): EventCategory => ({
  id,
  builtin: null,
  name: `Own ${id}`,
  colour: 'sky',
  shape: 'circle',
  shown_by_default: true,
  hidden: false,
  event_count: 0,
  sort: id,
  ...patch,
});
const CATEGORIES = [
  category(1, { builtin: 'firmware', name: null as unknown as string, event_count: 1 }),
  category(2, { builtin: 'note', name: null as unknown as string }),
  category(3, { event_count: 2 }),
];
const mark = (id: number, patch: Partial<EventMark> = {}): EventMark =>
  ({
    id,
    category_id: 1,
    title: `Event ${id}`,
    note: null,
    starts_at: T0,
    ends_at: null,
    subject_type: 'install',
    subject_key: null,
    subject_name: null,
    hidden: false,
    ...patch,
  }) as EventMark;

let events: EventMark[];

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  resetEventStoreForTests();
  events = [];
  vi.spyOn(api, 'getEventMarks').mockImplementation(async () => ({
    items: [...events],
    total: events.length,
  }));
  vi.spyOn(api, 'getEventCategories').mockResolvedValue(CATEGORIES);
});

function Page({ start = 'event-log' }: { start?: EventLogTab }) {
  const [tab, setTab] = useState<EventLogTab>(start);
  return (
    <I18nProvider>
      <ConfirmProvider>
        <EventLogView tab={tab} onTabChange={setTab} />
      </ConfirmProvider>
    </I18nProvider>
  );
}

describe('Event log page', () => {
  it('explains itself while empty and says nothing is recorded', async () => {
    render(<Page />);
    expect(await screen.findByText('No events yet')).toBeInTheDocument();
    expect(screen.getByText(/Nothing is recorded until you add something/)).toBeInTheDocument();
  });

  it('adds an event about the whole install', async () => {
    const create = vi.spyOn(api, 'createEventMark').mockResolvedValue(mark(1));
    render(<Page />);
    await screen.findByText('No events yet');
    fireEvent.click(screen.getAllByRole('button', { name: 'Add event' })[0]);
    const dialog = await screen.findByTestId('event-dialog');
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Save' })).toBeEnabled());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Give the event a title.');
    expect(create).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'New antenna' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).toMatchObject({
      title: 'New antenna',
      // Note, until something else is chosen.
      category_id: 2,
      ends_at: null,
      subject_type: 'install',
      subject_key: null,
      hidden: false,
    });
    await waitFor(() => expect(screen.queryByTestId('event-dialog')).toBeNull());
  });

  it('refuses an end before the start and a node event without a node', async () => {
    const update = vi.spyOn(api, 'updateEventMark').mockResolvedValue(mark(1));
    vi.spyOn(api, 'getContacts').mockResolvedValue([]);
    events = [mark(1, { ends_at: T0 + 3600 })];
    render(<Page />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Event 1' }));
    const dialog = await screen.findByTestId('event-dialog');
    fireEvent.change(within(dialog).getByLabelText('About'), { target: { value: 'contact' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Pick what the event');
    fireEvent.change(within(dialog).getByLabelText('About'), { target: { value: 'install' } });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /lasted a while/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    // Only the end changed; what was not touched is not sent.
    expect(update.mock.calls[0]).toEqual([1, { ends_at: null }]);
  });

  it('saves only what was changed, so an end filled in meanwhile stays', async () => {
    const update = vi.spyOn(api, 'updateEventMark').mockResolvedValue(mark(1));
    events = [mark(1, { note: 'Seen', ongoing: true })];
    render(<Page />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Event 1' }));
    const dialog = await screen.findByTestId('event-dialog');
    fireEvent.change(within(dialog).getByLabelText('Note'), { target: { value: 'Mine' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update.mock.calls[0]).toEqual([1, { note: 'Mine' }]);
  });

  it('asks the server for nothing when nothing changed', async () => {
    const update = vi.spyOn(api, 'updateEventMark').mockResolvedValue(mark(1));
    events = [mark(1, { note: 'Seen', ends_at: T0 + 3600 })];
    render(<Page />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Event 1' }));
    const dialog = await screen.findByTestId('event-dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByTestId('event-dialog')).toBeNull());
    expect(update).not.toHaveBeenCalled();
  });

  it('filters, and offers only events about one subject', async () => {
    events = [
      mark(1, { subject_type: 'contact', subject_key: KEY, subject_name: 'Tower <b>x</b>' }),
    ];
    render(<Page />);
    const row = await screen.findByTestId('event-row');
    // Names come from the mesh: text, never markup.
    expect(row).toHaveTextContent('Tower <b>x</b>');
    expect(row.querySelector('b')).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: /Tower/ }));
    await waitFor(() =>
      expect(vi.mocked(api.getEventMarks).mock.lastCall![0]).toMatchObject({
        subjectType: 'contact',
        subjectKey: KEY,
      })
    );
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: '3' } });
    await waitFor(() =>
      expect(vi.mocked(api.getEventMarks).mock.lastCall![0]).toMatchObject({ categoryId: 3 })
    );
    events = [];
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: '1' } });
    expect(await screen.findByText('No events match this filter.')).toBeInTheDocument();
    events = [mark(1)];
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    expect(await screen.findByTestId('event-row')).toBeInTheDocument();
  });

  it('leaves hidden categories out of the filter, unless one is chosen', async () => {
    const withHidden = [...CATEGORIES, category(4, { hidden: true })];
    const list = vi.mocked(api.getEventCategories).mockResolvedValue(withHidden);
    events = [mark(1, { category_id: 4 })];
    render(<Page />);
    // Its events still show under "All".
    await screen.findByTestId('event-row');
    const filter = screen.getByLabelText<HTMLSelectElement>('Category');
    const offered = () => [...filter.options].map((o) => o.value);
    await waitFor(() => expect(offered()).toEqual(['', '1', '2', '3']));

    // Hidden while it is the chosen one: the select keeps showing it.
    fireEvent.change(filter, { target: { value: '3' } });
    list.mockResolvedValue(withHidden.map((c) => (c.id === 3 ? { ...c, hidden: true } : c)));
    const calls = list.mock.calls.length;
    act(() => eventMarksChanged());
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(calls));
    await waitFor(() => expect(offered()).toEqual(['', '1', '2', '3']));
    expect(filter.value).toBe('3');
    fireEvent.change(filter, { target: { value: '' } });
    expect(offered()).toEqual(['', '1', '2']);
  });

  // Only a time zone with summer time tells 24 hours from a day; elsewhere this
  // checks the plain case. Run it with TZ=Europe/Amsterdam to see both.
  it.each([
    ['2026-10-25', new Date(2026, 9, 26)],
    ['2026-03-29', new Date(2026, 2, 30)],
    ['2026-12-31', new Date(2027, 0, 1)],
  ])('filters up to the end of %s, also when the clock changes', async (day, next) => {
    events = [mark(1)];
    render(<Page />);
    await screen.findByTestId('event-row');
    // The calendar's own input sits beside the text field.
    const picker = screen.getByLabelText('To').parentElement!.querySelector('input[type="date"]')!;
    fireEvent.change(picker, { target: { value: day } });
    await waitFor(() =>
      expect(vi.mocked(api.getEventMarks).mock.lastCall![0]).toMatchObject({
        endTs: next.getTime() / 1000 - 1,
      })
    );
  });

  it('hides an event, and deletes one only after a question', async () => {
    events = [mark(1)];
    const update = vi.spyOn(api, 'updateEventMark').mockResolvedValue(mark(1, { hidden: true }));
    const remove = vi.spyOn(api, 'deleteEventMark').mockResolvedValue({ status: 'ok' } as never);
    render(<Page />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hide Event 1 on graphs' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith(1, { hidden: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Event 1' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Event 1' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith(1));
  });
});

describe('categories and marks', () => {
  it('lets a built-in category change its look but not its name, and keeps it', async () => {
    const update = vi.spyOn(api, 'updateEventCategory').mockResolvedValue(CATEGORIES[0]);
    render(<Page start="categories" />);
    await screen.findByText('Firmware', { exact: false });
    expect(screen.queryByRole('button', { name: 'Delete category Firmware' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete category Own 3' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit category Firmware' }));
    expect(screen.queryByLabelText('Name')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Star' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Red' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(1, {
        colour: 'red',
        shape: 'star',
        shown_by_default: true,
        hidden: false,
      })
    );
  });

  it('adds a category', async () => {
    const create = vi.spyOn(api, 'createEventCategory').mockResolvedValue(category(9));
    render(<Page start="categories" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add category' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Weather' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Weather' }))
    );
  });

  it('starts with marks offered and on for no graph', async () => {
    render(<Page start="categories" />);
    expect(await screen.findByRole('switch', { name: 'Offer event marks' })).toBeChecked();
    const all = screen.getByRole('switch', { name: 'Show marks on every graph' });
    expect(all).not.toBeChecked();
    fireEvent.click(all);
    expect(readSetting('event_marks', 'all_graphs')).toBe('1');
  });
});

describe('a long note', () => {
  const table = '  SG1 - Channel messages               : 1448\n'.repeat(12).trimEnd();

  it('is shown whole on request, with its spaces and line breaks', async () => {
    events = [mark(1, { note: table })];
    render(<Page />);
    const note = await screen.findByTestId('event-note');
    expect(note.textContent).toBe(table);
    expect(note).toHaveClass('whitespace-pre-wrap', 'font-mono', 'line-clamp-6');
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole note' }));
    expect(note).not.toHaveClass('line-clamp-6');
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
    expect(note).toHaveClass('line-clamp-6');
  });

  it('has no button when the note is short', async () => {
    events = [mark(1, { note: 'Short <b>note</b>' })];
    render(<Page />);
    const note = await screen.findByTestId('event-note');
    expect(note.textContent).toBe('Short <b>note</b>');
    expect(note).not.toHaveClass('line-clamp-6');
    expect(screen.queryByRole('button', { name: 'Show the whole note' })).toBeNull();
  });

  it('is saved as typed from the edit dialog', async () => {
    const update = vi.spyOn(api, 'updateEventMark').mockResolvedValue(mark(1));
    vi.spyOn(api, 'getContacts').mockResolvedValue([]);
    events = [mark(1)];
    render(<Page />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Event 1' }));
    const dialog = await screen.findByTestId('event-dialog');
    const field = within(dialog).getByLabelText('Note');
    expect(field).toHaveAttribute('maxlength', '10000');
    fireEvent.change(field, { target: { value: '\n  a    b\n  c \n\n' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.lastCall![1]).toMatchObject({ note: '  a    b\n  c' });
  });
});

describe('the order of the list', () => {
  it('is newest first until another is chosen, and remembers the choice', async () => {
    events = [mark(1)];
    const first = render(<Page />);
    const order = await screen.findByLabelText('Order');
    expect(order).toHaveValue('desc');
    fireEvent.change(order, { target: { value: 'asc' } });
    await waitFor(() =>
      expect(vi.mocked(api.getEventMarks).mock.lastCall![0]).toMatchObject({ order: 'asc' })
    );
    first.unmount();
    render(<Page />);
    expect(await screen.findByLabelText('Order')).toHaveValue('asc');
  });
});

describe('categories from the event form', () => {
  it('can be added without losing what was typed or saving the event', async () => {
    vi.spyOn(api, 'getContacts').mockResolvedValue([]);
    const createCategory = vi.spyOn(api, 'createEventCategory').mockResolvedValue(category(4));
    const create = vi.spyOn(api, 'createEventMark').mockResolvedValue(mark(1));
    render(<Page />);
    await screen.findByText('No events yet');
    fireEvent.click(screen.getAllByRole('button', { name: 'Add event' })[0]);
    const dialog = await screen.findByTestId('event-dialog');
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Counts' } });
    expect(within(dialog).getByLabelText('Note')).toHaveClass('resize-y');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Manage categories' }));
    const manage = await screen.findByRole('dialog', { name: 'Categories and marks' });
    fireEvent.click(within(manage).getByRole('button', { name: 'Add category' }));
    fireEvent.change(within(manage).getByLabelText('Name'), { target: { value: 'Solar' } });
    fireEvent.click(within(manage).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(createCategory).toHaveBeenCalled());
    fireEvent.keyDown(manage, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Categories and marks' })).toBeNull()
    );
    expect(create).not.toHaveBeenCalled();
    expect(within(dialog).getByLabelText('Title')).toHaveValue('Counts');
  });
});

describe('the lines of an event', () => {
  it('are category and time, then the title, then what it is about, then the note', async () => {
    events = [mark(1, { title: 'Counts', note: 'Line', hidden: true })];
    render(<Page />);
    const row = await screen.findByTestId('event-row');
    const [meta, title, about] = Array.from(within(row).getByTestId('event-lines').children);
    const note = within(row).getByTestId('event-note');
    expect(meta).toHaveTextContent(/Firmware.*2025/);
    expect(meta).not.toHaveTextContent('Whole install');
    expect(title).toHaveTextContent('Counts');
    expect(title).toHaveTextContent('Hidden on graphs');
    expect(about).toHaveTextContent('About: Whole install');
    expect(note).toHaveTextContent('Line');
    // Under the buttons, over the whole row: lined-up columns need the width on a phone.
    expect(note.parentElement).toHaveClass('col-span-2');
    expect(note.parentElement!.parentElement).toBe(row);
  });
});

describe('the export', () => {
  const hrefs = () =>
    ['Export CSV', 'Export JSON', 'Export Markdown'].map(
      (name) => new URL(screen.getByRole('link', { name }).getAttribute('href')!, 'http://x')
    );

  it('takes every event, or what the filter shows', async () => {
    events = [mark(1)];
    render(<Page />);
    await screen.findByTestId('event-row');
    expect(screen.queryByLabelText('Export which events')).toBeNull();
    for (const url of hrefs()) {
      expect(url.searchParams.get('tz')).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
      expect(url.searchParams.get('order')).toBe('desc');
    }
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: '1' } });
    const scope = await screen.findByLabelText('Export which events');
    expect(hrefs()[0].searchParams.get('category_id')).toBeNull();
    fireEvent.change(scope, { target: { value: 'filtered' } });
    for (const url of hrefs()) expect(url.searchParams.get('category_id')).toBe('1');
  });
});

describe('the export separator and the import result', () => {
  it('writes CSV with commas in English, or with semicolons on request', async () => {
    render(<Page />);
    const sep = async () =>
      new URL(
        (await screen.findByRole('link', { name: 'Export CSV' })).getAttribute('href')!,
        'http://x'
      ).searchParams.get('sep');
    expect(await sep()).toBe('comma');
    fireEvent.change(screen.getByLabelText('CSV separator'), { target: { value: 'semicolon' } });
    expect(await sep()).toBe('semicolon');
  });

  it('starts with semicolons in Dutch', async () => {
    localStorage.setItem('locale', 'nl');
    render(<Page />);
    const link = await screen.findByRole('link', { name: 'Exporteren als CSV' });
    expect(link.getAttribute('href')).toContain('sep=semicolon');
  });

  it('says what was created, moved to Note and not read', async () => {
    vi.spyOn(api, 'importEvents').mockResolvedValue({
      added: 3,
      skipped: 0,
      categories_added: 2,
      moved_to_note: 17,
      moved_categories: ['Extra'],
      errors: ['row 1: title: empty'],
      errors_total: 25,
      zone_unused: 0,
    });
    render(<Page />);
    fireEvent.change(await screen.findByTestId('event-import-file'), {
      target: { files: [new File(['x'], 'log.json')] },
    });
    const report = await screen.findByTestId('event-import-report');
    expect(report).toHaveTextContent('Categories created: 2');
    expect(report).toHaveTextContent('17');
    expect(report).toHaveTextContent('Extra');
    expect(report).toHaveTextContent('24 more');
  });

  it('says how many rows had a time with its own offset', async () => {
    vi.spyOn(api, 'importEvents').mockResolvedValue({
      added: 2,
      skipped: 0,
      categories_added: 0,
      moved_to_note: 0,
      moved_categories: [],
      errors: [],
      errors_total: 0,
      zone_unused: 2,
    });
    render(<Page />);
    fireEvent.change(await screen.findByTestId('event-import-file'), {
      target: { files: [new File(['x'], 'log.csv')] },
    });
    expect(await screen.findByTestId('event-import-report')).toHaveTextContent(
      'Rows with a time that has its own offset or is in Unix seconds: 2. The chosen time zone was not used for those times.'
    );
  });

  describe('the zone of times without an offset', () => {
    const answer = {
      added: 1,
      skipped: 0,
      categories_added: 0,
      moved_to_note: 0,
      moved_categories: [],
      errors: [],
      errors_total: 0,
      zone_unused: 0,
    };
    const zone = () =>
      screen.findByLabelText(
        'Import: times without an offset are in'
      ) as Promise<HTMLSelectElement>;
    const sentZone = async (imported: ReturnType<typeof vi.fn>) => {
      imported.mockClear();
      fireEvent.change(screen.getByTestId('event-import-file'), {
        target: { files: [new File(['x'], 'log.csv')] },
      });
      await waitFor(() => expect(imported).toHaveBeenCalledTimes(1));
      return imported.mock.calls[0][2];
    };

    it('is UTC until the user picks another, and the choice is kept', async () => {
      const imported = vi.fn().mockResolvedValue(answer);
      vi.spyOn(api, 'importEvents').mockImplementation(imported);
      const page = render(<Page />);
      expect((await zone()).value).toBe('UTC');
      expect(await sentZone(imported)).toBe('UTC');

      fireEvent.change(await zone(), { target: { value: 'local' } });
      await waitFor(() => expect(screen.getByRole('button', { name: 'Import' })).toBeEnabled());
      expect(await sentZone(imported)).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);

      page.unmount();
      render(<Page />);
      expect((await zone()).value).toBe('local');
      fireEvent.change(await zone(), { target: { value: '+05:30' } });
      expect(await sentZone(imported)).toBe('+05:30');
    });

    it('is UTC again when what was kept is not a choice', async () => {
      localStorage.setItem('rtfm-ev-event-import-zone', 'nonsense');
      render(<Page />);
      expect((await zone()).value).toBe('UTC');
    });
  });
});

describe('the event form', () => {
  it('falls back to Note when the chosen category is deleted meanwhile', async () => {
    render(<Page />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add event' }));
    const dialog = await screen.findByTestId('event-dialog');
    const select = within(dialog).getByLabelText('Category') as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('2'));
    fireEvent.change(select, { target: { value: '3' } });
    vi.mocked(api.getEventCategories).mockResolvedValue(CATEGORIES.slice(0, 2));
    act(() => eventMarksChanged());
    await waitFor(() => expect(select.value).toBe('2'));
  });

  it('reads the whole note before a cut one can be changed', async () => {
    const whole = 'n'.repeat(500);
    events = [mark(1, { note: 'nnn\u2026', note_truncated: true })];
    vi.spyOn(api, 'getEventMark').mockResolvedValue(mark(1, { note: whole }));
    render(<Page />);
    fireEvent.click(await screen.findByRole('button', { name: /^Edit.*Event 1/ }));
    const dialog = await screen.findByTestId('event-dialog');
    await waitFor(() => expect(within(dialog).getByLabelText('Note')).toHaveValue(whole));
  });
});

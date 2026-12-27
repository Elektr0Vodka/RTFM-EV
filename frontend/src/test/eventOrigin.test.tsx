import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { EventLogView } from '../components/eventLog/EventLogView';
import { ConfirmProvider } from '../components/ui/confirm-dialog';
import { resetEventStoreForTests } from '../eventMarks/store';
import { I18nProvider } from '../i18n/I18nProvider';
import type { EventImport, EventMark, EventSource } from '../types';

const T0 = 1_760_000_000;
const mark = (id: number, source: string): EventMark =>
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
    source,
  }) as EventMark;

let imports: EventImport[];
let sources: EventSource[];

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  resetEventStoreForTests();
  imports = [
    { id: 20, imported_at: T0 + 9000, events: 3 },
    { id: 10, imported_at: T0, events: 12 },
  ];
  sources = [
    { id: 'spam_site', events: 45 } as EventSource,
    { id: 'app_update', events: 0 } as EventSource,
  ];
  const items = [mark(1, 'manual'), mark(2, 'import:10'), mark(3, 'auto:spam_site')];
  items.push(mark(4, 'auto:app_update'));
  vi.spyOn(api, 'getEventMarks').mockResolvedValue({ items, total: items.length });
  vi.spyOn(api, 'getEventCategories').mockResolvedValue([]);
  vi.spyOn(api, 'getEventImports').mockImplementation(async () => imports);
  vi.spyOn(api, 'getEventSources').mockImplementation(async () => sources);
});

const page = () =>
  render(
    <I18nProvider>
      <ConfirmProvider>
        <EventLogView tab="event-log" onTabChange={() => {}} />
      </ConfirmProvider>
    </I18nProvider>
  );
const lastQuery = () => vi.mocked(api.getEventMarks).mock.lastCall![0];
const filter = async () => {
  const select = await screen.findByLabelText('Added by');
  await waitFor(() => expect(within(select).getByText('Spam site (45)')).toBeInTheDocument());
  return select;
};

describe('where events come from', () => {
  it('is on each event that the user did not type', async () => {
    page();
    const rows = await screen.findAllByTestId('event-row');
    expect(rows[0]).not.toHaveTextContent(/Imported|Spam site|Found by the app/);
    expect(rows[1]).toHaveTextContent('Imported');
    expect(rows[2]).toHaveTextContent('Spam site');
    expect(rows[3]).toHaveTextContent('Found by the app');
  });

  it('filters the list, on what still has events', async () => {
    page();
    const select = await filter();
    expect(within(select).queryByText(/App updates/)).toBeNull();
    fireEvent.change(select, { target: { value: 'manual' } });
    await waitFor(() => expect(lastQuery()).toMatchObject({ source: 'manual' }));
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    fireEvent.change(select, { target: { value: 'import' } });
    await waitFor(() => expect(lastQuery()).toMatchObject({ source: 'import' }));
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    await waitFor(() => expect(lastQuery().source).toBeUndefined());
  });

  it('removes one import after a yes, and shows the whole list again', async () => {
    const remove = vi.spyOn(api, 'removeEventImport').mockImplementation(async (id) => {
      imports = imports.filter((i) => i.id !== id);
      return { removed: 12 };
    });
    page();
    const select = await filter();
    fireEvent.change(select, { target: { value: 'import:10' } });
    await waitFor(() => expect(lastQuery()).toMatchObject({ source: 'import:10' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove this import' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('all 12 events');
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith(10));
    await waitFor(() => expect(lastQuery().source).toBeUndefined());
    await waitFor(() => expect(select.querySelector('[value="import:10"]')).toBeNull());
  });

  it('removes what the spam site added from the same place', async () => {
    const remove = vi.spyOn(api, 'removeEventSourceEvents').mockResolvedValue({ removed: 45 });
    page();
    fireEvent.change(await filter(), { target: { value: 'auto:spam_site' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Remove its events' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith('spam_site'));
  });
});

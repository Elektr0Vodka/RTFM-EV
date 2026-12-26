import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { EventSources } from '../components/eventLog/EventSources';
import { I18nProvider } from '../i18n/I18nProvider';
import type { EventSource } from '../types';

const source = (id: EventSource['id'], patch: Partial<EventSource> = {}): EventSource => ({
  id,
  enabled: false,
  history: false,
  level: null,
  events: 0,
  last_run_at: null,
  last_error: null,
  last_error_at: null,
  ...patch,
});

let sources: EventSource[];

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  sources = [
    source('radio_settings'),
    source('spam_packet_flood', { history: true, level: { multiple: 10, minimum: 300 } }),
    source('app_update', { enabled: true, events: 2, last_error: 'RuntimeError: gone' }),
  ];
  vi.spyOn(api, 'getEventSources').mockImplementation(async () => sources);
});

const update = () =>
  vi.spyOn(api, 'updateEventSource').mockImplementation(async (id) => source(id));

const page = () =>
  render(
    <I18nProvider>
      <EventSources />
    </I18nProvider>
  );

const row = async (id: string) => screen.findByTestId(`event-source-${id}`);

describe('Automatic sources', () => {
  it('says when the daily limit left events out', async () => {
    sources = [source('radio_settings', { enabled: true, capped: true }), source('app_update')];
    page();
    expect(await row('radio_settings')).toHaveTextContent(
      'The daily limit was reached: some events were not added.'
    );
    expect(await row('app_update')).not.toHaveTextContent('daily limit');
  });

  it('shows every source off unless it is on, with its failure', async () => {
    page();
    expect(within(await row('radio_settings')).getByRole('checkbox')).not.toBeChecked();
    const on = await row('app_update');
    expect(within(on).getByRole('checkbox')).toBeChecked();
    expect(within(on).getByRole('alert')).toHaveTextContent('RuntimeError: gone');
    expect(on).toHaveTextContent('2 events');
  });

  it('turns a source without history on at once, in the language of the page', async () => {
    const save = update();
    page();
    fireEvent.click(within(await row('radio_settings')).getByRole('checkbox'));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith('radio_settings', { enabled: true, lang: 'en' })
    );
  });

  it('asks how far back before turning on a source with history, and says how many', async () => {
    const save = update();
    const preview = vi.spyOn(api, 'previewEventSource').mockResolvedValue({ count: 3, items: [] });
    page();
    const item = await row('spam_packet_flood');
    fireEvent.click(within(item).getByRole('checkbox'));
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(within(item).getByRole('radio', { name: 'Also from stored data' }));
    expect(await within(item).findByText('This adds 3 events now.')).toBeInTheDocument();
    expect(preview).toHaveBeenLastCalledWith('spam_packet_flood', {
      look_back: true,
      multiple: 10,
      minimum: 300,
    });
    fireEvent.click(within(item).getByRole('button', { name: 'Turn on' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith('spam_packet_flood', {
        enabled: true,
        lang: 'en',
        look_back: true,
        multiple: 10,
        minimum: 300,
      })
    );
  });

  it('waits for the count before it can be turned on with stored data', async () => {
    let answer: (found: { count: number; items: [] }) => void = () => {};
    vi.spyOn(api, 'previewEventSource').mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    page();
    const item = await row('spam_packet_flood');
    fireEvent.click(within(item).getByRole('checkbox'));
    fireEvent.click(within(item).getByRole('radio', { name: 'Also from stored data' }));
    const turnOn = within(item).getByRole('button', { name: 'Turn on' });
    expect(turnOn).toBeDisabled();
    await waitFor(() => expect(api.previewEventSource).toHaveBeenCalled());
    answer({ count: 1, items: [] });
    await waitFor(() => expect(turnOn).toBeEnabled());
  });

  it('says when the count cannot be made', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(api, 'previewEventSource').mockRejectedValue(new Error('database is locked'));
    page();
    const item = await row('spam_packet_flood');
    fireEvent.click(within(item).getByRole('checkbox'));
    fireEvent.click(within(item).getByRole('radio', { name: 'Also from stored data' }));
    expect(await within(item).findByRole('alert')).toHaveTextContent(
      'Could not count the events: database is locked'
    );
    expect(within(item).getByRole('button', { name: 'Turn on' })).toBeDisabled();
  });

  it('lets a level field be cleared and typed again', async () => {
    page();
    const item = await row('spam_packet_flood');
    fireEvent.click(within(item).getByRole('checkbox'));
    const field = within(item).getByLabelText('And at least');
    fireEvent.change(field, { target: { value: '' } });
    expect(field).toHaveValue(null);
    fireEvent.change(field, { target: { value: '50' } });
    expect(field).toHaveValue(50);
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field);
    expect(field).toHaveValue(50);
  });

  it('turns a source off without asking', async () => {
    const save = update();
    page();
    fireEvent.click(within(await row('app_update')).getByRole('checkbox'));
    await waitFor(() => expect(save).toHaveBeenCalledWith('app_update', { enabled: false }));
  });
});

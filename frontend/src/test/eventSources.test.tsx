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

  it('turns a source off without asking', async () => {
    const save = update();
    page();
    fireEvent.click(within(await row('app_update')).getByRole('checkbox'));
    await waitFor(() => expect(save).toHaveBeenCalledWith('app_update', { enabled: false }));
  });
});

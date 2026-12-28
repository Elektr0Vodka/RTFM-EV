import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { EventSources } from '../components/eventLog/EventSources';
import { ConfirmProvider } from '../components/ui/confirm-dialog';
import { toast } from '../components/ui/sonner';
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
      <ConfirmProvider>
        <EventSources />
      </ConfirmProvider>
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

  it('has a tick box of its own for the firmware of the connected radio', async () => {
    sources = [source('own_firmware'), source('firmware', { history: true })];
    const save = update();
    page();
    expect(await row('own_firmware')).toHaveTextContent('Firmware of the connected radio');
    expect(await row('firmware')).toHaveTextContent('Firmware of repeaters');
    fireEvent.click(within(await row('own_firmware')).getByRole('checkbox'));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith('own_firmware', { enabled: true, lang: 'en' })
    );
    expect(save).toHaveBeenCalledTimes(1);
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

describe('the spam site importer', () => {
  const site = (patch: Partial<EventSource> = {}) =>
    source('spam_site', {
      site: {
        url: '',
        kinds: ['packet_flood', 'direct_flood', 'copies', 'chatter', 'new_nodes'],
        from_day: null,
      },
      ...patch,
    });
  const ADDRESS = 'https://site.example/data/data.json';

  it('is off with an empty address and cannot be switched on without one', async () => {
    sources = [site()];
    page();
    const card = await row('spam_site');
    expect(within(card).getByLabelText(/Address of the data file/)).toHaveValue('');
    expect(within(card).getByRole('checkbox', { name: /once a day/ })).toBeDisabled();
  });

  it('sends the typed address when switched on', async () => {
    sources = [site()];
    const put = update();
    page();
    const card = await row('spam_site');
    fireEvent.change(within(card).getByLabelText(/Address of the data file/), {
      target: { value: ` ${ADDRESS} ` },
    });
    fireEvent.click(within(card).getByRole('checkbox', { name: /once a day/ }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put).toHaveBeenCalledWith('spam_site', {
      enabled: true,
      lang: 'en',
      url: ADDRESS,
      kinds: ['packet_flood', 'direct_flood', 'copies', 'chatter', 'new_nodes'],
      from_day: '',
    });
  });

  it('saves a changed choice without switching anything', async () => {
    sources = [site()];
    const put = update();
    page();
    const card = await row('spam_site');
    expect(within(card).queryByRole('button', { name: 'Save' })).toBeNull();
    fireEvent.click(within(card).getByRole('checkbox', { name: 'Copy waves' }));
    fireEvent.click(within(card).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put).toHaveBeenCalledWith('spam_site', {
      url: '',
      kinds: ['packet_flood', 'direct_flood', 'chatter', 'new_nodes'],
      from_day: '',
    });
  });

  it('imports a chosen file with the choices shown', async () => {
    sources = [site()];
    const send = vi
      .spyOn(api, 'importSpamSiteData')
      .mockResolvedValue({ added: 2, updated: 0, unchanged: 1, refused: 0 });
    page();
    const card = await row('spam_site');
    const file = new File(['{"core":{}}'], 'data.json', { type: 'application/json' });
    fireEvent.change(within(card).getByTestId('spam-site-file'), { target: { files: [file] } });
    await waitFor(() => expect(send).toHaveBeenCalled());
    // The file goes as it is; the server reads it only up to its limit.
    expect(send).toHaveBeenCalledWith(file, {
      kinds: ['packet_flood', 'direct_flood', 'copies', 'chatter', 'new_nodes'],
      from_day: '',
      lang: 'en',
    });
  });

  it('says why the last download failed, in the language of the app', async () => {
    sources = [site({ enabled: true, last_error: 'spam_site:status:404' })];
    page();
    const card = await row('spam_site');
    expect(within(card).getByRole('alert')).toHaveTextContent('The site answered with status 404.');
  });

  it('shows a reason it does not know as text', async () => {
    sources = [site({ enabled: true, last_error: 'RuntimeError: <b>odd</b>' })];
    page();
    const card = await row('spam_site');
    expect(within(card).getByRole('alert')).toHaveTextContent('<b>odd</b>');
    expect(card.querySelector('b')).toBeNull();
  });

  it('tells a private network address apart from a public name', async () => {
    sources = [site()];
    page();
    expect(await row('spam_site')).toHaveTextContent('.lan or .local name');
  });

  it('says that a fetch is waiting and that the log is full', async () => {
    sources = [site({ enabled: true, last_run_at: null, full: true })];
    page();
    const card = await row('spam_site');
    expect(card).toHaveTextContent('Waiting to fetch');
    expect(card).toHaveTextContent('Delete single events or remove them all to make room');
  });

  it('does not send a file over the limit of the server', async () => {
    sources = [site()];
    const send = vi.spyOn(api, 'importSpamSiteData');
    const failed = vi.spyOn(toast, 'error');
    page();
    const file = new File([new Uint8Array(1024 * 1024 + 1)], 'data.json');
    fireEvent.change(within(await row('spam_site')).getByTestId('spam-site-file'), {
      target: { files: [file] },
    });
    await waitFor(() =>
      expect(failed).toHaveBeenCalledWith(expect.anything(), {
        description: 'The file is larger than 1 MB.',
      })
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('says where an event log file belongs', async () => {
    sources = [site()];
    const refused = Object.assign(new Error('This is an event log file'), {
      code: 'event_log_file',
    });
    vi.spyOn(api, 'importSpamSiteData').mockRejectedValue(refused);
    const failed = vi.spyOn(toast, 'error');
    page();
    const file = new File(['{}'], 'runs.json', { type: 'application/json' });
    fireEvent.change(within(await row('spam_site')).getByTestId('spam-site-file'), {
      target: { files: [file] },
    });
    await waitFor(() =>
      expect(failed).toHaveBeenCalledWith(expect.anything(), {
        description:
          "This is an Event log file, not the spam site's data.json. Go to the Events tab and choose Import below the list.",
      })
    );
  });

  it('fetches now when asked', async () => {
    sources = [site({ enabled: true, last_run_at: 100 })];
    const fetchNow = vi.spyOn(api, 'fetchSpamSiteNow').mockResolvedValue(sources[0]);
    page();
    const card = await row('spam_site');
    expect(card).not.toHaveTextContent('Waiting to fetch');
    fireEvent.click(within(card).getByRole('button', { name: 'Fetch now' }));
    await waitFor(() => expect(fetchNow).toHaveBeenCalled());
  });

  it('says why a fetch was refused', async () => {
    sources = [site({ enabled: true, last_run_at: 100 })];
    const refused = Object.assign(new Error('At most one request a minute'), { code: 'too_soon' });
    vi.spyOn(api, 'fetchSpamSiteNow').mockRejectedValue(refused);
    const failed = vi.spyOn(toast, 'error');
    page();
    fireEvent.click(within(await row('spam_site')).getByRole('button', { name: 'Fetch now' }));
    await waitFor(() =>
      expect(failed).toHaveBeenCalledWith('Could not fetch', {
        description: 'At most one request a minute. Try again shortly.',
      })
    );
  });

  it('removes the events of a source only after a yes', async () => {
    sources = [site({ events: 45 })];
    const remove = vi.spyOn(api, 'removeEventSourceEvents').mockResolvedValue({ removed: 45 });
    page();
    const card = await row('spam_site');
    fireEvent.click(within(card).getByRole('button', { name: 'Remove its events' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('45');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(within(card).getByRole('button', { name: 'Remove its events' }));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove' })
    );
    await waitFor(() => expect(remove).toHaveBeenCalledWith('spam_site'));
  });

  it('offers the same for every other automatic source', async () => {
    sources = [source('app_update', { events: 2 })];
    page();
    const card = await row('app_update');
    expect(within(card).getByRole('button', { name: 'Remove its events' })).toBeEnabled();
  });
});

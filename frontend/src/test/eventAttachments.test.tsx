import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api, ApiError } from '../api';
import { AttachmentSettings } from '../components/eventLog/AttachmentSettings';
import { fileSize, isWebAddress } from '../components/eventLog/attachments';
import { EventLogView } from '../components/eventLog/EventLogView';
import { ConfirmProvider } from '../components/ui/confirm-dialog';
import { resetEventStoreForTests } from '../eventMarks/store';
import { I18nProvider } from '../i18n/I18nProvider';
import type { EventAttachment, EventAttachmentStatus, EventCategory, EventMark } from '../types';

const SHARE = '\\\\nas\\mesh\\roof.jpg';
const PAGE = 'https://example.com/sheet.pdf';
const file = (id: number, patch: Partial<EventAttachment> = {}): EventAttachment => ({
  id,
  kind: 'file',
  name: `photo${id}.jpg`,
  size: 2_202_010,
  missing: false,
  ...patch,
});
const location = (id: number, name: string): EventAttachment => ({
  id,
  kind: 'location',
  name,
  size: null,
});
const mark = (attachments: EventAttachment[]): EventMark =>
  ({
    id: 7,
    category_id: 2,
    title: 'Antenna',
    note: 'New one',
    starts_at: 1_760_000_000,
    ends_at: null,
    subject_type: 'install',
    subject_key: null,
    subject_name: null,
    source: 'manual',
    hidden: false,
    attachments,
  }) as unknown as EventMark;
const STATUS: EventAttachmentStatus = {
  max_file_mb: 25,
  max_per_event: 3,
  delete_files: true,
  files: 1,
  bytes: 2_202_010,
  folder: '/app/data/meshcore.db.attachments',
};

let events: EventMark[];
let status: EventAttachmentStatus;

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  resetEventStoreForTests();
  events = [];
  status = STATUS;
  vi.spyOn(api, 'getEventMarks').mockImplementation(async () => ({
    items: [...events],
    total: events.length,
  }));
  vi.spyOn(api, 'getEventCategories').mockResolvedValue([
    { id: 2, builtin: 'note', colour: 'sky', shape: 'circle', hidden: false } as EventCategory,
  ]);
  vi.spyOn(api, 'getEventImports').mockResolvedValue([]);
  vi.spyOn(api, 'getEventSources').mockResolvedValue([]);
  vi.spyOn(api, 'getEventAttachmentSettings').mockImplementation(async () => status);
});

const page = () =>
  render(
    <I18nProvider>
      <ConfirmProvider>
        <EventLogView tab="event-log" onTabChange={() => undefined} />
      </ConfirmProvider>
    </I18nProvider>
  );

async function openForm() {
  fireEvent.click((await screen.findAllByRole('button', { name: 'Add event' }))[0]);
  const dialog = within(await screen.findByTestId('event-dialog'));
  await dialog.findByText(/at most 25 MB each and 3 attachments/);
  await waitFor(() => expect(dialog.getByRole('button', { name: 'Save' })).toBeEnabled());
  fireEvent.change(dialog.getByLabelText('Title'), { target: { value: 'Antenna' } });
  return dialog;
}
type Form = Awaited<ReturnType<typeof openForm>>;
const pick = (dialog: Form, ...files: File[]) =>
  fireEvent.change(dialog.getByTestId('event-attachment-file'), { target: { files } });
const saveForm = (dialog: Form) => fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
const photo = (name = 'a.jpg') => new File(['x'], name);

describe('helpers', () => {
  it('knows a web address', () => {
    expect([PAGE, 'HTTP://192.168.1.10/a b'].map(isWebAddress)).toEqual([true, true]);
    for (const other of [
      SHARE,
      'file:///C:/x',
      'javascript:alert(1)',
      ' https://x',
      'https://',
      'C:\\a',
      'example.com',
    ])
      expect(isWebAddress(other), other).toBe(false);
  });
  it('writes a size', () => {
    expect([12, 2048, 2_202_010].map(fileSize)).toEqual(['12 B', '2 KB', '2.1 MB']);
  });
});

describe('overview', () => {
  it('shows nothing extra for an event without attachments', async () => {
    events = [mark([])];
    page();
    await screen.findByText('Antenna');
    expect(screen.queryByTestId('event-attachments')).toBeNull();
  });

  it('lists them under the note; only what can open is a link', async () => {
    events = [
      mark([
        file(1),
        file(2, { missing: true }),
        location(3, PAGE),
        location(4, SHARE),
        location(5, 'javascript:alert(1)'),
      ]),
    ];
    page();
    const list = await screen.findByTestId('event-attachments');
    expect(
      screen.getByTestId('event-note').compareDocumentPosition(list) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    const links = within(list).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual([api.eventFileUrl(7, 1), PAGE]);
    for (const link of links) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link.getAttribute('rel')).toContain('noopener');
    }
    expect(within(list).getByText('File is missing')).toBeInTheDocument();
    expect(within(list).getByText('(2.1 MB)')).toBeInTheDocument();

    const write = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: write } });
    fireEvent.click(within(list).getByRole('button', { name: `Copy ${SHARE}` }));
    vi.unstubAllGlobals();
    expect(write).toHaveBeenCalledWith(SHARE);
  });

  it.each([
    [true, 'Uploaded files are deleted from the server too.'],
    [false, `Uploaded files stay on the server, in ${STATUS.folder}.`],
  ])('says before a delete what happens to the files (%s)', async (delete_files, text) => {
    status = { ...STATUS, delete_files };
    events = [mark([file(1)])];
    page();
    fireEvent.click(await screen.findByRole('button', { name: /Delete.*Antenna/ }));
    expect(await screen.findByText(text, { exact: false })).toBeInTheDocument();
  });

  it('does not talk about files when there are none', async () => {
    events = [mark([location(1, SHARE)])];
    page();
    fireEvent.click(await screen.findByRole('button', { name: /Delete.*Antenna/ }));
    expect((await screen.findByRole('alertdialog')).textContent).not.toContain('Uploaded files');
  });
});

describe('form', () => {
  it('adds both kinds after the event is stored', async () => {
    const create = vi.spyOn(api, 'createEventMark').mockResolvedValue(mark([]));
    const upload = vi.spyOn(api, 'uploadEventFile').mockResolvedValue(file(1));
    const locate = vi.spyOn(api, 'addEventLocation').mockResolvedValue(location(2, SHARE));
    page();
    const dialog = await openForm();
    const chosen = photo();
    pick(dialog, chosen);
    fireEvent.click(dialog.getByRole('button', { name: 'Add location' }));
    const field = dialog.getByLabelText('Web address or path');
    fireEvent.change(field, { target: { value: SHARE } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(dialog.getAllByText(/not saved yet/)).toHaveLength(2);
    expect(create).not.toHaveBeenCalled();

    saveForm(dialog);
    await waitFor(() => expect(screen.queryByTestId('event-dialog')).toBeNull());
    expect(create).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenCalledWith(7, chosen);
    expect(locate).toHaveBeenCalledWith(7, SHARE);
  });

  it('takes along a location that was typed but not added', async () => {
    vi.spyOn(api, 'createEventMark').mockResolvedValue(mark([]));
    const locate = vi.spyOn(api, 'addEventLocation').mockResolvedValue(location(2, PAGE));
    page();
    const dialog = await openForm();
    fireEvent.click(dialog.getByRole('button', { name: 'Add location' }));
    fireEvent.change(dialog.getByLabelText('Web address or path'), { target: { value: PAGE } });
    saveForm(dialog);
    await waitFor(() => expect(locate).toHaveBeenCalledWith(7, PAGE));
  });

  it('keeps what failed and does not add the event twice', async () => {
    const create = vi.spyOn(api, 'createEventMark').mockResolvedValue(mark([]));
    const update = vi.spyOn(api, 'updateEventMark').mockResolvedValue(mark([]));
    const upload = vi
      .spyOn(api, 'uploadEventFile')
      .mockResolvedValueOnce(file(1, { name: 'a.jpg' }))
      .mockRejectedValueOnce(new ApiError('full', 507, undefined, 'disk_full', {}))
      .mockResolvedValueOnce(file(2, { name: 'b.jpg' }));
    page();
    const dialog = await openForm();
    pick(dialog, photo('a.jpg'), photo('b.jpg'));
    saveForm(dialog);
    expect(await dialog.findByText("The server's disk is full.")).toBeInTheDocument();
    expect(dialog.getByText(/The event is saved, but not every attachment/)).toBeInTheDocument();
    expect(dialog.getByRole('link', { name: 'a.jpg' })).toBeInTheDocument();

    saveForm(dialog);
    await waitFor(() => expect(screen.queryByTestId('event-dialog')).toBeNull());
    expect(create).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls.map(([, sent]) => sent.name)).toEqual(['a.jpg', 'b.jpg', 'b.jpg']);
    for (const [id] of update.mock.calls) expect(id).toBe(7);
  });

  it('refuses what is empty, too large or too many before sending', async () => {
    page();
    const dialog = await openForm();
    const large = photo('large.bin');
    Object.defineProperty(large, 'size', { value: 25 * 1024 * 1024 + 1 });
    pick(dialog, new File([], 'empty.txt'), large);
    expect(dialog.getByText('empty.txt: The file is empty.')).toBeInTheDocument();
    expect(dialog.getByText('large.bin: Larger than 25 MB.')).toBeInTheDocument();
    pick(dialog, photo('1'), photo('2'), photo('3'), photo('4'));
    expect(dialog.getByText('An event has at most 3 attachments.')).toBeInTheDocument();
    expect(dialog.getAllByText(/not saved yet/)).toHaveLength(3);
  });

  it('removes one on Save, and not on Cancel', async () => {
    events = [mark([file(1), location(2, SHARE)])];
    const update = vi.spyOn(api, 'updateEventMark');
    const remove = vi.spyOn(api, 'removeEventAttachment').mockResolvedValue({ deleted: true });
    page();
    for (const button of ['Cancel', 'Save']) {
      fireEvent.click(await screen.findByRole('button', { name: /Edit.*Antenna/ }));
      const dialog = within(await screen.findByTestId('event-dialog'));
      fireEvent.click(dialog.getByRole('button', { name: 'Remove photo1.jpg' }));
      expect(dialog.queryByText('photo1.jpg')).toBeNull();
      expect(remove).not.toHaveBeenCalled();
      fireEvent.click(dialog.getByRole('button', { name: button }));
      await waitFor(() => expect(screen.queryByTestId('event-dialog')).toBeNull());
    }
    expect(remove.mock.calls).toEqual([[7, 1]]);
    expect(update).not.toHaveBeenCalled();
  });
});

describe('settings', () => {
  /** The field, once its first effect is done: that puts the stored number in it, and on a
   * busy machine it could still do so after the test had typed. */
  const settings = async (field: RegExp) => {
    render(
      <I18nProvider>
        <AttachmentSettings />
      </I18nProvider>
    );
    const input = await screen.findByLabelText(field);
    await act(async () => {});
    return input;
  };

  it('saves each one, within its range', async () => {
    const save = vi
      .spyOn(api, 'updateEventAttachmentSettings')
      .mockImplementation(async (s) => (status = { ...status, ...s }));
    const size = await settings(/Largest file/);
    expect(screen.getByText(/1 uploaded file, 2.1 MB/)).toBeInTheDocument();
    fireEvent.change(size, { target: { value: '5000' } });
    fireEvent.blur(size);
    await waitFor(() => expect(size).toHaveValue(1000));
    fireEvent.change(size, { target: { value: '' } });
    fireEvent.blur(size);
    expect(size).toHaveValue(1000);
    fireEvent.click(screen.getByRole('switch', { name: /Delete uploaded files/ }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls.map(([s]) => s)).toEqual([
      { max_file_mb: 1000, max_per_event: 3, delete_files: true },
      { max_file_mb: 1000, max_per_event: 3, delete_files: false },
    ]);
  });

  it('goes back to the stored number when saving fails', async () => {
    vi.spyOn(api, 'updateEventAttachmentSettings').mockRejectedValue(new Error('no'));
    const count = await settings(/Attachments on one event/);
    fireEvent.change(count, { target: { value: '50' } });
    fireEvent.keyDown(count, { key: 'Enter' });
    await waitFor(() => expect(count).toHaveValue(3));
  });
});

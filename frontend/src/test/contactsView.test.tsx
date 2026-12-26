import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ContactsView } from '../components/contacts/ContactsView';
import { api } from '../api';
import { downloadBlob } from '../utils/download';
import type { AppSettings, Contact } from '../types';
import { applyTheme } from '../utils/theme';
import { confirmMock } from './confirmMock';
import { requestBlockedView } from '../utils/blockedViewNavigation';

vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));
vi.mock('../api', () => ({
  api: {
    bulkSetFavorite: vi.fn(),
    bulkSetRadioPolicy: vi.fn(),
    bulkDeleteContacts: vi.fn(),
    updateContactAnnotations: vi.fn(),
    resolveContactNames: vi.fn(),
  },
}));
vi.mock('../utils/download', () => ({ downloadBlob: vi.fn() }));
// jsdom has no layout, so the real virtualizer mounts no rows: render them all.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count, estimateSize }: { count: number; estimateSize: () => number }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * estimateSize(),
        size: estimateSize(),
      })),
    getTotalSize: () => count * estimateSize(),
    measure: () => {},
  }),
}));
vi.mock('../components/ui/sonner', () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const KEY_A = 'aa'.repeat(32);
const KEY_B = 'bb'.repeat(32);
const KEY_C = 'cc'.repeat(32);

const contact = (over: Partial<Contact>): Contact => ({
  public_key: KEY_A,
  name: 'Alice',
  type: 1,
  flags: 0,
  direct_path: null,
  direct_path_len: -1,
  direct_path_hash_mode: 0,
  last_advert: null,
  lat: null,
  lon: null,
  last_seen: null,
  on_radio: false,
  favorite: false,
  radio_policy: 'auto',
  last_contacted: null,
  last_read_at: null,
  first_seen: null,
  ...over,
});

const contacts: Contact[] = [
  contact({ public_key: KEY_A, name: 'Alice', nickname: 'Mum', last_seen: 300 }),
  contact({ public_key: KEY_B, name: 'Bob', type: 2, last_seen: 200 }),
  contact({ public_key: KEY_C, name: 'Carol', type: 3, last_seen: 100 }),
];

const settings = {
  blocked_keys: [],
  blocked_names: [],
  contact_groups: [{ id: 'g1', name: 'Family', contact_keys: [KEY_C], channel_keys: [] }],
} as unknown as AppSettings;

function setup(over: Partial<AppSettings> = {}) {
  const props = {
    contacts,
    appSettings: { ...settings, ...over } as AppSettings,
    onSaveAppSettings: vi.fn().mockResolvedValue(undefined),
    onToggleBlockedKey: vi.fn(),
    onToggleBlockedName: vi.fn(),
    onVisibilityPolicyChanged: vi.fn(),
    onContactsDeleted: vi.fn(),
    onRefreshContacts: vi.fn().mockResolvedValue(undefined),
    onOpenContact: vi.fn(),
    onAddContact: vi.fn(),
    onImportLink: vi.fn(),
  };
  render(<ContactsView {...props} />);
  return props;
}

const rowNames = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('button')[0].textContent);

const select = (name: string) =>
  fireEvent.click(screen.getByRole('checkbox', { name: `Select ${name}` }));

beforeEach(() => {
  vi.clearAllMocks();
  confirmMock.mockReset().mockResolvedValue(true);
});

describe('ContactsView', () => {
  it('draws 60 px rows under an MCEU theme and follows a theme change', () => {
    const rowHeights = () =>
      screen
        .getAllByRole('row')
        .slice(1)
        .map((row) => row.parentElement?.style.height);
    setup();
    expect(rowHeights()).toEqual(['40px', '40px', '40px']);
    act(() => applyTheme('mceu-light'));
    expect(rowHeights()).toEqual(['60px', '60px', '60px']);
    act(() => applyTheme('original'));
    expect(rowHeights()).toEqual(['40px', '40px', '40px']);
  });

  it('lists contacts with the nickname first and the advertised name under it', () => {
    setup();
    expect(rowNames()).toEqual(['Mum', 'Bob', 'Carol']);
    expect(screen.getByText('Advertises as Alice')).toBeInTheDocument();
  });

  it('searches the advertised name and sorts on a column header', () => {
    setup();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'alice' } });
    expect(rowNames()).toEqual(['Mum']);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Name' }));
    expect(rowNames()).toEqual(['Bob', 'Carol', 'Mum']);
    fireEvent.click(screen.getByRole('button', { name: 'Name' }));
    expect(rowNames()).toEqual(['Mum', 'Carol', 'Bob']);
  });

  it('filters by type and group', () => {
    setup();
    fireEvent.change(screen.getByRole('combobox', { name: 'Type' }), { target: { value: '2' } });
    expect(rowNames()).toEqual(['Bob']);
    fireEvent.change(screen.getByRole('combobox', { name: 'Type' }), { target: { value: 'all' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Group' }), { target: { value: 'g1' } });
    expect(rowNames()).toEqual(['Carol']);
  });

  it('selects and clears a range with shift-click, in the order shown', () => {
    setup();
    const box = (name: string) => screen.getByRole('checkbox', { name: `Select ${name}` });
    // Shown order: Mum, Bob, Carol.
    fireEvent.click(box('Mum'));
    fireEvent.click(box('Carol'), { shiftKey: true });
    for (const name of ['Mum', 'Bob', 'Carol']) expect(box(name)).toBeChecked();

    // Backwards, from the box clicked last.
    fireEvent.click(box('Bob'), { shiftKey: true });
    expect(box('Mum')).toBeChecked();
    expect(box('Bob')).not.toBeChecked();
    expect(box('Carol')).not.toBeChecked();

    // Without shift only that row changes.
    fireEvent.click(box('Carol'));
    expect(box('Bob')).not.toBeChecked();
    expect(box('Carol')).toBeChecked();
  });

  it('opens the contact info page from a row', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Bob' }));
    expect(props.onOpenContact).toHaveBeenCalledWith(KEY_B);
  });

  it('favorites the selection after a confirm that names the radio list', async () => {
    vi.mocked(api.bulkSetFavorite).mockResolvedValue({ updated: [KEY_A, KEY_B], failed: [] });
    const props = setup();
    select('Mum');
    select('Bob');
    fireEvent.click(screen.getByRole('button', { name: 'Favorite' }));
    await waitFor(() => expect(api.bulkSetFavorite).toHaveBeenCalledWith([KEY_A, KEY_B], true));
    expect(String(confirmMock.mock.calls[0][0].description)).toMatch(/radio's contact list/);
    await waitFor(() => expect(props.onRefreshContacts).toHaveBeenCalled());
  });

  it('does nothing when the favorite confirm is declined', async () => {
    confirmMock.mockResolvedValue(false);
    setup();
    select('Bob');
    fireEvent.click(screen.getByRole('button', { name: 'Favorite' }));
    await waitFor(() => expect(confirmMock).toHaveBeenCalled());
    expect(api.bulkSetFavorite).not.toHaveBeenCalled();
  });

  it('sets the radio policy and lists the keys that failed', async () => {
    vi.mocked(api.bulkSetRadioPolicy).mockResolvedValue({
      updated: [KEY_A],
      failed: [{ public_key: KEY_B, error: 'Contact not found' }],
    });
    setup();
    select('Mum');
    select('Bob');
    fireEvent.change(screen.getByRole('combobox', { name: 'Radio residency...' }), {
      target: { value: 'excluded' },
    });
    await waitFor(() =>
      expect(api.bulkSetRadioPolicy).toHaveBeenCalledWith([KEY_A, KEY_B], 'excluded')
    );
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('1 of 2 failed');
    expect(alert).toHaveTextContent('Bob: Contact not found');
  });

  it('blocks and unblocks through one settings save', async () => {
    const props = setup();
    select('Bob');
    fireEvent.click(screen.getByRole('button', { name: 'Block' }));
    await waitFor(() =>
      expect(props.onSaveAppSettings).toHaveBeenCalledWith({ blocked_keys: [KEY_B] })
    );
    expect(props.onVisibilityPolicyChanged).toHaveBeenCalled();
  });

  it('adds the selection to a group', async () => {
    const props = setup();
    select('Mum');
    fireEvent.change(screen.getByRole('combobox', { name: 'Add to group...' }), {
      target: { value: 'g1' },
    });
    await waitFor(() =>
      expect(props.onSaveAppSettings).toHaveBeenCalledWith({
        contact_groups: [
          { id: 'g1', name: 'Family', contact_keys: [KEY_C, KEY_A], channel_keys: [] },
        ],
      })
    );
  });

  it('deletes in chunks and reports radio removals that failed', async () => {
    vi.mocked(api.bulkDeleteContacts).mockResolvedValue({
      deleted: 2,
      radio_deleted: 1,
      radio_failed: 1,
      radio_failures: [{ public_key: KEY_C, error: 'No response from radio' }],
      scope: 'contact',
      messages_deleted: false,
    });
    const props = setup();
    select('Bob');
    select('Carol');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(api.bulkDeleteContacts).toHaveBeenCalledWith([KEY_B, KEY_C], {
        scope: 'contact',
        messages: false,
      })
    );
    expect(confirmMock.mock.calls[0][0].destructive).toBe(true);
    expect(props.onContactsDeleted).toHaveBeenCalledWith([KEY_B, KEY_C]);
    expect(await screen.findByRole('alert')).toHaveTextContent('Carol: No response from radio');
  });

  it('exports the selection as CSV and everything shown as JSON', async () => {
    setup();
    select('Bob');
    fireEvent.click(screen.getByRole('button', { name: 'CSV' }));
    const [csvBlob, csvName] = vi.mocked(downloadBlob).mock.calls[0];
    expect(csvName).toMatch(/^contacts_\d{8}_\d{6}\.csv$/);
    const csv = await (csvBlob as Blob).text();
    expect(csv.trimEnd().split('\r\n')).toHaveLength(2);
    expect(csv).toContain(KEY_B);

    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    fireEvent.click(screen.getByRole('button', { name: 'JSON' }));
    const [jsonBlob, jsonName] = vi.mocked(downloadBlob).mock.calls[1];
    expect(jsonName).toMatch(/\.json$/);
    const parsed = JSON.parse(await (jsonBlob as Blob).text());
    expect(parsed.count).toBe(3);
    expect(parsed.contacts[0]).toMatchObject({ public_key: KEY_A, name: 'Alice', nickname: 'Mum' });
  });

  it('renames a contact and clears the nickname again', async () => {
    vi.mocked(api.updateContactAnnotations).mockResolvedValue({ status: 'ok', public_key: KEY_B });
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Rename Bob' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Local name' }), {
      target: { value: '  Hilltop  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.updateContactAnnotations).toHaveBeenCalledWith(KEY_B, { nickname: 'Hilltop' })
    );
    expect(props.onRefreshContacts).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Rename Mum' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use advertised name' }));
    await waitFor(() =>
      expect(api.updateContactAnnotations).toHaveBeenCalledWith(KEY_A, { nickname: null })
    );
  });
});

describe('ContactsView blocked view', () => {
  const blockedToggle = () => screen.getByRole('button', { name: /^Blocked \(/ });
  // Bob is blocked by key, Carol by name, and 'Ghost' matches no contact.
  const blocks = { blocked_keys: [KEY_B], blocked_names: ['Carol', 'Ghost'] };

  it('counts blocked contacts and lists only those, saying why', () => {
    setup(blocks);
    expect(blockedToggle()).toHaveTextContent('Blocked (2)');
    expect(blockedToggle()).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(blockedToggle());

    expect(blockedToggle()).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Mum' })).toBeNull();
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    const bob = rows.find((r) => within(r).queryByRole('button', { name: 'Bob' }))!;
    expect(within(bob).getByText('Key')).toBeInTheDocument();
    const carol = rows.find((r) => within(r).queryByRole('button', { name: 'Carol' }))!;
    expect(within(carol).getByText('Name')).toBeInTheDocument();

    fireEvent.click(blockedToggle());
    expect(screen.getByRole('button', { name: 'Mum' })).toBeInTheDocument();
  });

  // The toggles flip one entry on the server; a whole-list save built from
  // state that is not refreshed yet would put the first unblock back.
  it('unblocks a key with the single-entry toggle, not a list save', async () => {
    const props = setup(blocks);
    fireEvent.click(blockedToggle());
    fireEvent.click(screen.getByRole('button', { name: 'Unblock Bob' }));
    await waitFor(() => expect(props.onToggleBlockedKey).toHaveBeenCalledWith(KEY_B));
    expect(props.onToggleBlockedName).not.toHaveBeenCalled();
    expect(props.onSaveAppSettings).not.toHaveBeenCalled();
    expect(blockedToggle()).toHaveFocus();
  });

  it('unblocks a name, and both entries when a contact has both', async () => {
    const byName = setup(blocks);
    fireEvent.click(blockedToggle());
    fireEvent.click(screen.getByRole('button', { name: 'Unblock Carol' }));
    await waitFor(() => expect(byName.onToggleBlockedName).toHaveBeenCalledWith('Carol'));
    expect(byName.onToggleBlockedKey).not.toHaveBeenCalled();
    cleanup();

    const both = setup({ blocked_keys: [KEY_C], blocked_names: ['Carol'] });
    fireEvent.click(blockedToggle());
    expect(screen.getByText('Key and name')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Unblock Carol' }));
    await waitFor(() => expect(both.onToggleBlockedName).toHaveBeenCalledWith('Carol'));
    expect(both.onToggleBlockedKey).toHaveBeenCalledWith(KEY_C);
  });

  it('opens on the blocked view when asked to, also while it is already open', () => {
    requestBlockedView();
    setup(blocks);
    expect(blockedToggle()).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(blockedToggle());
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'alice' } });

    act(() => requestBlockedView());

    // Other filters go: the list is the one the count names.
    expect(blockedToggle()).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('row').slice(1)).toHaveLength(2);
  });

  it('points at the blocked list for entries that match no contact', () => {
    setup(blocks);
    expect(screen.queryByText(/matches no contact/)).toBeNull();
    fireEvent.click(blockedToggle());
    expect(screen.getByText('1 blocked name or key matches no contact.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show blocked list' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Ghost')).toBeInTheDocument();
  });

  it('says when nothing is blocked', () => {
    setup();
    expect(blockedToggle()).toHaveTextContent('Blocked (0)');
    fireEvent.click(blockedToggle());
    expect(screen.getByText('No contacts are blocked.')).toBeInTheDocument();
  });
});

describe('ContactsView group editing', () => {
  const groups = [
    { id: 'g1', name: 'Family', contact_keys: [KEY_C], channel_keys: [] },
    { id: 'g2', name: 'Repeaters', contact_keys: [KEY_B], channel_keys: ['CH'] },
  ];
  const openDialog = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Edit groups' }));
    return screen.getByRole('dialog');
  };
  const startRename = (name: string, value: string) => {
    const dialog = openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: `Rename group ${name}` }));
    const input = within(dialog).getByRole('textbox', { name: `Rename group ${name}` });
    fireEvent.change(input, { target: { value } });
    return { dialog, input };
  };

  it('renames a group, trimmed, and keeps its members', async () => {
    const props = setup({ contact_groups: groups });
    const { input } = startRename('Family', '  Relatives ');
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() =>
      expect(props.onSaveAppSettings).toHaveBeenCalledWith({
        contact_groups: [{ ...groups[0], name: 'Relatives' }, groups[1]],
      })
    );
    expect(confirmMock).not.toHaveBeenCalled();
  });

  it('refuses an empty name', () => {
    const props = setup({ contact_groups: groups });
    const { dialog, input } = startRename('Family', '   ');
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(within(dialog).getByText('Enter a group name.')).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(props.onSaveAppSettings).not.toHaveBeenCalled();
  });

  it('leaves the name on Escape and keeps the dialog open', () => {
    const props = setup({ contact_groups: groups });
    const { dialog, input } = startRename('Family', 'Something');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    expect(props.onSaveAppSettings).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('button', { name: 'Rename group Family' })).toHaveFocus();
  });

  it('merges into a group of that name only after a yes', async () => {
    confirmMock.mockResolvedValue(false);
    const props = setup({ contact_groups: groups });
    const { dialog, input } = startRename('Family', 'repeaters');
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(confirmMock).toHaveBeenCalled());
    expect(String(confirmMock.mock.calls[0][0].description)).toContain('Repeaters');
    expect(props.onSaveAppSettings).not.toHaveBeenCalled();

    confirmMock.mockResolvedValue(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rename group Family' }));
    const again = within(dialog).getByRole('textbox', { name: 'Rename group Family' });
    fireEvent.change(again, { target: { value: 'repeaters' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(props.onSaveAppSettings).toHaveBeenCalledWith({
        contact_groups: [{ ...groups[1], contact_keys: [KEY_B, KEY_C] }],
      })
    );
  });

  it('removes a group after a confirm and deletes no contact', async () => {
    const props = setup({ contact_groups: groups });
    const dialog = openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete group Family' }));
    await waitFor(() =>
      expect(props.onSaveAppSettings).toHaveBeenCalledWith({ contact_groups: [groups[1]] })
    );
    expect(confirmMock).toHaveBeenCalled();
    expect(props.onContactsDeleted).not.toHaveBeenCalled();
    expect(api.bulkDeleteContacts).not.toHaveBeenCalled();
  });
});

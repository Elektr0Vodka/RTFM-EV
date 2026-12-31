// Characterisation tests for ChannelRegistryView, written before its helpers,
// rows, edit modal and add dialog moved into components/channelRegistry/.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ChannelRegistryView from '../components/ChannelRegistryView';
import type { RegistryChannel } from '../lib/channelManager';

const STORAGE_KEY = 'meshcore-channel-registry';

const base: RegistryChannel = {
  channel: '#placeholder',
  category: '',
  subcategory: '',
  region: '',
  language: [],
  status: 'active',
  verified: false,
  recommended: false,
  alias_of: null,
  notes: '',
  tags: [],
  scopes: [],
  country: '',
  firstSeen: null,
  lastHeard: null,
  added: '2024-01-01',
  packets: 0,
  source: 'manual',
};

const store: Record<string, string> = {};

beforeEach(() => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation((k) => store[k] ?? null);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation((k, v) => {
    store[k] = v as string;
  });
  store[STORAGE_KEY] = JSON.stringify([
    { ...base, channel: '#bravo', lastHeard: '2024-03-01T10:00:00Z', notes: 'second' },
    { ...base, channel: '#alpha', lastHeard: '2024-02-01T10:00:00Z' },
    { ...base, channel: '#charlie', lastHeard: '2024-04-01T10:00:00Z', tags: ['ops'] },
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const k of Object.keys(store)) delete store[k];
});

function rowNames() {
  return screen
    .getAllByRole('checkbox', { name: /^Select #/ })
    .map((el) => el.getAttribute('aria-label')!.replace('Select ', ''));
}

function stored(): RegistryChannel[] {
  return JSON.parse(store[STORAGE_KEY]);
}

describe('ChannelRegistryView (characterisation)', () => {
  it('lists channels newest heard first and sorts by a clicked column', () => {
    render(<ChannelRegistryView channels={[]} />);
    expect(rowNames()).toEqual(['#charlie', '#bravo', '#alpha']);

    fireEvent.click(screen.getByRole('button', { name: 'Channel' }));
    expect(rowNames()).toEqual(['#alpha', '#bravo', '#charlie']);
    fireEvent.click(screen.getByRole('button', { name: 'Channel' }));
    expect(rowNames()).toEqual(['#charlie', '#bravo', '#alpha']);
  });

  it('filters rows by the search text, including notes and tags', () => {
    render(<ChannelRegistryView channels={[]} />);
    const search = screen.getByRole('textbox', { name: 'Search channels, tags, notes...' });
    fireEvent.change(search, { target: { value: 'second' } });
    expect(rowNames()).toEqual(['#bravo']);
    fireEvent.change(search, { target: { value: 'ops' } });
    expect(rowNames()).toEqual(['#charlie']);
  });

  it('add dialog requires a name, then stores the new channel', () => {
    render(<ChannelRegistryView channels={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    const dialog = screen.getByRole('dialog', { name: 'Add channel' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add channel' }));
    expect(within(dialog).getByText('Channel name is required.')).toBeInTheDocument();

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Channel name *' }), {
      target: { value: '#delta' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Notes' }), {
      target: { value: 'new one' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add channel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(rowNames()).toContain('#delta');
    expect(stored().find((e) => e.channel === '#delta')?.notes).toBe('new one');
  });

  it('add dialog keeps typed text when closed with Escape, and clears it on Cancel', () => {
    render(<ChannelRegistryView channels={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    let dialog = screen.getByRole('dialog', { name: 'Add channel' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Channel name *' }), {
      target: { value: '#echo' },
    });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    dialog = screen.getByRole('dialog', { name: 'Add channel' });
    expect(within(dialog).getByRole('textbox', { name: 'Channel name *' })).toHaveValue('#echo');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    dialog = screen.getByRole('dialog', { name: 'Add channel' });
    expect(within(dialog).getByRole('textbox', { name: 'Channel name *' })).toHaveValue('');
  });

  it('lists two channels that differ only in capitals, and exports each with its own key', async () => {
    store[STORAGE_KEY] = JSON.stringify([{ ...base, channel: '#test', notes: 'mine' }]);
    const saved: Blob[] = [];
    URL.createObjectURL = (blob) => {
      saved.push(blob as Blob);
      return 'blob:x';
    };
    URL.revokeObjectURL = () => {};
    const channels = [
      { name: '#test', key: 'AA', is_hashtag: true },
      { name: '#Test', key: 'BB', is_hashtag: true },
    ] as never;
    render(<ChannelRegistryView channels={channels} />);
    expect(rowNames().sort()).toEqual(['#Test', '#test']);
    expect(stored().find((e) => e.channel === '#test')?.notes).toBe('mine');

    fireEvent.click(screen.getByRole('button', { name: 'Export (A)' }));
    const rows = JSON.parse(await saved[0].text());
    const byName = Object.fromEntries(
      rows.map((r: { channel: string; channel_hash: string }) => [r.channel, r.channel_hash])
    );
    expect(byName).toEqual({ '#test': 'AA', '#Test': 'BB' });
  });

  it('edit modal saves changed notes to the registry', async () => {
    render(<ChannelRegistryView channels={[]} editChannelKey={undefined} />);
    const row = screen.getByRole('checkbox', { name: 'Select #alpha' }).parentElement!;
    const rowEl = row.closest('.grid') as HTMLElement;
    fireEvent.click(within(rowEl).getByRole('button', { name: /Edit/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Notes' }), {
      target: { value: 'edited' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(stored().find((e) => e.channel === '#alpha')?.notes).toBe('edited');
  });
});

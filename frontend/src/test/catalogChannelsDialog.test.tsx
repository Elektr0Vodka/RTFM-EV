import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CatalogChannel } from '../types';
import type { RegistryChannel } from '../lib/channelManager';

const mocks = vi.hoisted(() => ({
  api: {
    getCatalogCountries: vi.fn(),
    getCatalogChannels: vi.fn(),
    getCatalogMccl: vi.fn(),
    createChannel: vi.fn(),
  },
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, api: mocks.api };
});

import { CatalogChannelsDialog } from '../components/CatalogChannelsDialog';
import ChannelRegistryView from '../components/ChannelRegistryView';
import { addFromCatalog } from '../lib/channelManager';

const KEY_AMS = 'A'.repeat(32);
const KEY_PUBLIC = '8B3387E9C5CDEA6AC9E5EDBAA115CD72';
const KEY_PRIV = 'C'.repeat(32);

const NL: CatalogChannel[] = [
  { name: '#amsterdam', description: 'Amsterdam city', key: KEY_AMS, hashtag: true },
  { name: 'public', description: 'public', key: KEY_PUBLIC, hashtag: false },
  { name: 'private-team', description: 'Team channel', key: KEY_PRIV, hashtag: false },
];

function catalogResponses(channels: CatalogChannel[] = NL) {
  mocks.api.getCatalogCountries.mockResolvedValue({
    countries: [
      { code: 'ad', count: 0 },
      { code: 'nl', count: channels.length },
      { code: 'de', count: 1 },
    ],
    generated_at: '2026-11-28T17:14:51Z',
    license: 'CC0-1.0',
    source_url: 'https://example.test/channels-by-country.json',
  });
  mocks.api.getCatalogChannels.mockResolvedValue({
    country: 'nl',
    channels,
    skipped: 2,
    generated_at: '2026-11-28T17:14:51Z',
    license: 'CC0-1.0',
    source_url: 'https://example.test/channels-by-country.json',
  });
}

async function pickCountry(code: string) {
  const select = await screen.findByRole('combobox', { name: /country/i });
  await waitFor(() => expect(select).not.toBeDisabled());
  fireEvent.change(select, { target: { value: code } });
}

beforeEach(() => {
  vi.clearAllMocks();
  catalogResponses();
});

describe('addFromCatalog', () => {
  it('keeps hashtag and keyed names apart and never overwrites', () => {
    const existing = [{ channel: '#amsterdam', notes: 'mine' } as RegistryChannel];
    const { result, added } = addFromCatalog(
      [
        { name: '#amsterdam', description: 'Amsterdam city', hashtag: true },
        { name: '#utrecht', description: 'utrecht', hashtag: true },
        { name: 'private-team', description: 'Team channel', hashtag: false },
      ],
      'Netherlands',
      existing
    );
    expect(added).toBe(2);
    const byName = new Map(result.map((e) => [e.channel, e]));
    expect(byName.get('#amsterdam')?.notes).toBe('mine');
    // A description that only repeats the name is not copied into notes.
    expect(byName.get('#utrecht')?.notes).toBe('');
    expect(byName.get('#utrecht')?.country).toBe('Netherlands');
    expect(byName.get('#utrecht')?.source).toBe('imported');
    // Keyed channels keep their bare name, like radio-seeded "Public".
    expect(byName.get('private-team')?.notes).toBe('Team channel');
    expect(byName.has('#private-team')).toBe(false);
  });
});

describe('CatalogChannelsDialog', () => {
  it('lists only countries with channels and marks entries already present', async () => {
    render(
      <CatalogChannelsDialog
        onClose={vi.fn()}
        registryNames={new Set(['#amsterdam'])}
        channelKeys={new Set([KEY_PUBLIC])}
        onAddToRegistry={vi.fn()}
      />
    );
    const select = await screen.findByRole('combobox', { name: /country/i });
    await waitFor(() => expect(select.querySelectorAll('option')).toHaveLength(3));
    expect(select.querySelector('option[value="ad"]')).toBeNull();

    await pickCountry('nl');
    expect(await screen.findByText('#amsterdam')).toBeInTheDocument();
    expect(mocks.api.getCatalogChannels).toHaveBeenCalledWith('nl');
    expect(screen.getByText('In registry')).toBeInTheDocument();
    expect(screen.getByText('In channels')).toBeInTheDocument();
    expect(screen.getByText(/2 catalog entries were left out/)).toBeInTheDocument();
    // Already in the registry and no channel-list action: nothing left to do.
    const amsterdamBox = screen
      .getByText('#amsterdam')
      .closest('label')
      ?.querySelector('input') as HTMLInputElement;
    expect(amsterdamBox).toBeDisabled();
  });

  it('searches name and description, then adds the ticked entries', async () => {
    const onAdd = vi.fn();
    const onClose = vi.fn();
    render(
      <CatalogChannelsDialog
        onClose={onClose}
        registryNames={new Set()}
        channelKeys={new Set()}
        onAddToRegistry={onAdd}
      />
    );
    await pickCountry('nl');
    await screen.findByText('#amsterdam');

    fireEvent.change(screen.getByRole('textbox', { name: /search/i }), {
      target: { value: 'team' },
    });
    expect(screen.queryByText('#amsterdam')).toBeNull();
    const row = screen.getByText('private-team').closest('label') as HTMLElement;
    fireEvent.click(row.querySelector('input') as HTMLInputElement);

    fireEvent.click(screen.getByRole('button', { name: 'Add to registry (1)' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onAdd).toHaveBeenCalledWith([NL[2]], 'nl');
  });

  it('pages long lists', async () => {
    const many: CatalogChannel[] = Array.from({ length: 250 }, (_, i) => ({
      name: `#ch${String(i).padStart(3, '0')}`,
      description: `ch${String(i).padStart(3, '0')}`,
      key: KEY_AMS,
      hashtag: true,
    }));
    catalogResponses(many);
    render(
      <CatalogChannelsDialog
        onClose={vi.fn()}
        registryNames={new Set()}
        channelKeys={new Set()}
        onAddToRegistry={vi.fn()}
      />
    );
    await pickCountry('nl');
    await screen.findByText('#ch000');
    expect(screen.queryByText('#ch100')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show more (150 left)' }));
    expect(screen.getByText('#ch100')).toBeInTheDocument();
    expect(screen.queryByText('#ch200')).toBeNull();
  });

  it('loads the MCCL masterlist without a country', async () => {
    mocks.api.getCatalogMccl.mockResolvedValue({
      channels: [
        { name: '#utrecht', description: '', key: KEY_AMS, hashtag: true },
        { name: 'public', description: '', key: KEY_PUBLIC, hashtag: false },
      ],
      skipped: 1,
      source_url: 'https://example.test/channel-rainbow.json',
    });
    const onAdd = vi.fn();
    render(
      <CatalogChannelsDialog
        onClose={vi.fn()}
        registryNames={new Set()}
        channelKeys={new Set()}
        onAddToRegistry={onAdd}
      />
    );
    await screen.findByRole('combobox', { name: /country/i });
    fireEvent.change(screen.getByRole('combobox', { name: /source/i }), {
      target: { value: 'mccl' },
    });
    expect(await screen.findByText('#utrecht')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /country/i })).toBeNull();
    expect(screen.getByRole('link', { name: 'MCCL' })).toHaveAttribute(
      'href',
      'https://github.com/Elektr0Vodka/MCCL'
    );
    expect(screen.getByText(/1 catalog entry was left out/)).toBeInTheDocument();
    const row = screen.getByText('#utrecht').closest('label') as HTMLElement;
    fireEvent.click(row.querySelector('input') as HTMLInputElement);
    fireEvent.click(screen.getByRole('button', { name: 'Add to registry (1)' }));
    await waitFor(() =>
      expect(onAdd).toHaveBeenCalledWith([expect.objectContaining({ name: '#utrecht' })], '')
    );
  });

  it('marks only the channel with exactly that name as present', async () => {
    mocks.api.getCatalogMccl.mockResolvedValue({
      channels: [
        { name: '#test', description: '', key: KEY_AMS, hashtag: true },
        { name: '#Test', description: '', key: 'AB'.repeat(16), hashtag: true },
        { name: 'public', description: '', key: KEY_PUBLIC, hashtag: false },
      ],
      skipped: 0,
      source_url: 'https://example.test/channel-rainbow.json',
    });
    render(
      <CatalogChannelsDialog
        onClose={vi.fn()}
        registryNames={new Set(['#Test', 'Public'])}
        channelKeys={new Set()}
        onAddToRegistry={vi.fn()}
      />
    );
    await screen.findByRole('combobox', { name: /country/i });
    fireEvent.change(screen.getByRole('combobox', { name: /source/i }), {
      target: { value: 'mccl' },
    });
    await screen.findByText('#test');
    const box = (name: string) =>
      screen.getByText(name).closest('label')?.querySelector('input') as HTMLInputElement;
    expect(box('#test')).toBeEnabled();
    expect(box('#Test')).toBeDisabled();
    // MCCL writes the built-in channel in lowercase.
    expect(box('public')).toBeDisabled();
  });

  it('shows the backend error', async () => {
    mocks.api.getCatalogCountries.mockRejectedValue(new Error('Could not reach catalog: boom'));
    render(
      <CatalogChannelsDialog
        onClose={vi.fn()}
        registryNames={new Set()}
        channelKeys={new Set()}
        onAddToRegistry={vi.fn()}
      />
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach catalog: boom');
  });
});

describe('ChannelRegistryView catalog flow', () => {
  const store: Record<string, string> = {};

  beforeEach(() => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation((k) => store[k] ?? null);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((k, v) => {
      store[k] = v as string;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const k of Object.keys(store)) delete store[k];
  });

  it('adds to the registry and creates channels through the existing paths', async () => {
    mocks.api.createChannel.mockResolvedValue({});
    const onAddToChannels = vi.fn().mockResolvedValue(undefined);
    render(<ChannelRegistryView onAddToChannels={onAddToChannels} />);

    fireEvent.click(screen.getByRole('button', { name: /from catalog/i }));
    await pickCountry('nl');
    await screen.findByText('#amsterdam');
    for (const name of ['#amsterdam', 'private-team']) {
      const row = screen.getByText(name).closest('label') as HTMLElement;
      fireEvent.click(row.querySelector('input') as HTMLInputElement);
    }
    fireEvent.click(screen.getByRole('button', { name: 'Add to registry and channels (2)' }));

    await waitFor(() => expect(onAddToChannels).toHaveBeenCalledWith(['#amsterdam']));
    expect(mocks.api.createChannel).toHaveBeenCalledWith('private-team', KEY_PRIV);
    const saved = JSON.parse(store['meshcore-channel-registry']) as RegistryChannel[];
    expect(saved.map((e) => e.channel).sort()).toEqual(['#amsterdam', 'private-team']);
    expect(saved.every((e) => e.country === 'Netherlands')).toBe(true);
  });
});

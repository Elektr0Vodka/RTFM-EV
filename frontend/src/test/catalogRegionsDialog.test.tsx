import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CatalogRegion } from '../types';

const mocks = vi.hoisted(() => ({
  api: {
    getCatalogRegionCountries: vi.fn(),
    getCatalogRegions: vi.fn(),
  },
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, api: mocks.api };
});

import { CatalogRegionsDialog, regionRows } from '../components/CatalogRegionsDialog';

const NL: CatalogRegion = {
  code: 'nl',
  name: 'Netherlands',
  regions: [
    { code: 'nl-ams', name: 'ams', regions: [] },
    {
      code: 'nl-nh',
      name: 'Noord-Holland',
      regions: [
        { code: 'nl-nh-ams', name: 'ams', regions: [] },
        { code: 'nl-nh-hlm', name: 'hlm', regions: [] },
      ],
    },
  ],
};

function catalogResponses() {
  mocks.api.getCatalogRegionCountries.mockResolvedValue({
    countries: [
      { code: 'ad', name: 'Andorra', count: 1 },
      { code: 'nl', name: 'Netherlands', count: 5 },
      { code: 'sco', name: 'Scotland', count: 1 },
    ],
    generated_at: '2026-12-04T03:47:24Z',
    source_url: 'https://example.test/index.json',
  });
  mocks.api.getCatalogRegions.mockResolvedValue({
    country: 'nl',
    tree: NL,
    count: 5,
    skipped: 1,
    generated_at: '2026-12-04T03:47:24Z',
    source_url: 'https://example.test/index.json',
  });
}

async function pickCountry(code: string) {
  const select = await screen.findByRole('combobox', { name: /country/i });
  await waitFor(() => expect(select).not.toBeDisabled());
  fireEvent.change(select, { target: { value: code } });
  await screen.findByText('nl');
}

function renderDialog(known: string[] = [], onAdd = vi.fn().mockResolvedValue(undefined)) {
  const onClose = vi.fn();
  render(<CatalogRegionsDialog onClose={onClose} knownRegions={new Set(known)} onAdd={onAdd} />);
  return { onAdd, onClose };
}

function rowCheckbox(code: string) {
  const label = screen.getByText(code).closest('label');
  if (!label) throw new Error(`no row for ${code}`);
  return within(label).getByRole('checkbox');
}

beforeEach(() => {
  vi.clearAllMocks();
  catalogResponses();
});

describe('regionRows', () => {
  it('shows only expanded branches without a search', () => {
    expect(regionRows(NL, '', new Set(['nl'])).map((r) => r.node.code)).toEqual([
      'nl',
      'nl-ams',
      'nl-nh',
    ]);
  });

  it('keeps matches and their ancestors when searching', () => {
    const rows = regionRows(NL, 'HLM', new Set());
    expect(rows.map((r) => [r.node.code, r.match])).toEqual([
      ['nl', false],
      ['nl-nh', false],
      ['nl-nh-hlm', true],
    ]);
  });
});

describe('CatalogRegionsDialog', () => {
  it('lists countries with catalog names for non-ISO roots and loads a tree', async () => {
    renderDialog();
    const select = await screen.findByRole('combobox', { name: /country/i });
    await waitFor(() => expect(select).not.toBeDisabled());
    expect(screen.getByRole('option', { name: 'Scotland (1)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Netherlands (5)' })).toBeInTheDocument();

    await pickCountry('nl');
    expect(mocks.api.getCatalogRegions).toHaveBeenCalledWith('nl');
    // Root open, provinces closed: nl-nh-ams is not shown until expanded.
    expect(screen.getByText('nl-nh')).toBeInTheDocument();
    expect(screen.getByText('Noord-Holland')).toBeInTheDocument();
    expect(screen.queryByText('nl-nh-ams')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /nl-nh/ }));
    expect(screen.getByText('nl-nh-ams')).toBeInTheDocument();
    expect(screen.getByText(/1 catalog entry was left out/)).toBeInTheDocument();
  });

  it('marks codes already in known_regions and does not let them be ticked', async () => {
    renderDialog(['nl-ams']);
    await pickCountry('nl');
    expect(rowCheckbox('nl-ams')).toBeDisabled();
    expect(within(screen.getByText('nl-ams').closest('label')!).getByText('Known')).toBeTruthy();
    expect(rowCheckbox('nl-nh')).not.toBeDisabled();
  });

  it('searches the whole tree and adds the ticked codes', async () => {
    const { onAdd, onClose } = renderDialog(['nl-ams']);
    await pickCountry('nl');

    fireEvent.change(screen.getByRole('textbox', { name: /search/i }), {
      target: { value: 'ams' },
    });
    expect(screen.getByText('nl-nh-ams')).toBeInTheDocument();
    expect(screen.queryByText('nl-nh-hlm')).not.toBeInTheDocument();

    // "Select all shown" ticks matches only (nl-nh-ams); nl-ams is known.
    fireEvent.click(screen.getByRole('checkbox', { name: /select all shown \(1\)/i }));
    fireEvent.change(screen.getByRole('textbox', { name: /search/i }), {
      target: { value: '' },
    });
    fireEvent.click(rowCheckbox('nl'));

    const add = screen.getByRole('button', { name: /add to known regions \(2\)/i });
    fireEvent.click(add);
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith(['nl', 'nl-nh-ams']));
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps the dialog open and shows the error when adding fails', async () => {
    const { onClose } = renderDialog([], vi.fn().mockRejectedValue(new Error('save failed')));
    await pickCountry('nl');
    fireEvent.click(rowCheckbox('nl-nh'));
    fireEvent.click(screen.getByRole('button', { name: /add to known regions \(1\)/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('save failed');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows the upstream error when the catalog cannot be loaded', async () => {
    mocks.api.getCatalogRegionCountries.mockRejectedValue(new Error('Could not reach catalog'));
    renderDialog();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach catalog');
  });
});

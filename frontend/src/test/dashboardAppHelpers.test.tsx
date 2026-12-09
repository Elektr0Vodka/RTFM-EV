import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Contact } from '../types';

const mocks = vi.hoisted(() => ({
  api: { getContacts: vi.fn() },
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, api: mocks.api };
});

import { cardWindow } from '../components/dashboards/cards/app/cardWindow';
import { parseNodeRef } from '../components/dashboards/cards/app/nodeRef';
import { fetchAllContacts } from '../components/dashboards/cards/app/appData';
import { NodePicker } from '../components/dashboards/cards/app/NodePicker';
import { UnknownNodeNotice } from '../components/dashboards/cards/app/UnknownNodeNotice';

const KEY_A = 'AB'.repeat(32);
const KEY_B = 'cd'.repeat(32);

beforeEach(() => {
  mocks.api.getContacts.mockReset();
});

describe('cardWindow', () => {
  it('follows the dashboard window', () => {
    const w = cardWindow({ window: '3h', start: null, end: null }, null);
    expect(w.key).toBe('3h');
    expect(w.refreshMs).toBeUndefined();
    const r = w.resolve()!;
    expect(r.endTs - r.startTs).toBe(10800);
  });

  it('lets the card override win', () => {
    const w = cardWindow({ window: '24h', start: null, end: null }, '1h');
    expect(w.key).toBe('1h');
    expect(w.refreshMs).toBe(30000);
    const r = w.resolve()!;
    expect(r.endTs - r.startTs).toBe(3600);
  });

  it('uses the exact custom range', () => {
    const w = cardWindow({ window: 'custom', start: 100, end: 200 }, null);
    expect(w.key).toBe('custom:100-200');
    expect(w.resolve()).toEqual({ startTs: 100, endTs: 200 });
  });

  it('resolves the 1y window the dashboard header offers', () => {
    const w = cardWindow({ window: '1y', start: null, end: null }, null);
    const r = w.resolve()!;
    expect(r.endTs - r.startTs).toBe(365 * 24 * 60 * 60);
  });

  it('ignores an override that is not a known window', () => {
    const w = cardWindow({ window: '6h', start: null, end: null }, 'custom');
    expect(w.key).toBe('6h');
  });
});

describe('parseNodeRef', () => {
  it('round-trips a valid ref, lowercased', () => {
    expect(parseNodeRef({ public_key: KEY_A, name_hint: 'Repeater X' })).toEqual({
      public_key: KEY_A.toLowerCase(),
      name_hint: 'Repeater X',
    });
  });

  it('rejects bad input and defaults the hint', () => {
    expect(parseNodeRef(null)).toBeNull();
    expect(parseNodeRef('abc')).toBeNull();
    expect(parseNodeRef({ public_key: 'xyz' })).toBeNull();
    expect(parseNodeRef({ public_key: KEY_B })).toEqual({ public_key: KEY_B, name_hint: '' });
  });
});

describe('fetchAllContacts', () => {
  it('pages until a short page', async () => {
    const page = (n: number, from: number) =>
      Array.from({ length: n }, (_, i) => ({ public_key: String(from + i) }) as Contact);
    mocks.api.getContacts.mockResolvedValueOnce(page(1000, 0)).mockResolvedValueOnce(page(3, 1000));
    const all = await fetchAllContacts(new AbortController().signal);
    expect(all).toHaveLength(1003);
    expect(mocks.api.getContacts).toHaveBeenNthCalledWith(1, 1000, 0);
    expect(mocks.api.getContacts).toHaveBeenNthCalledWith(2, 1000, 1000);
  });
});

describe('NodePicker', () => {
  const nodes = [
    { public_key: KEY_A.toLowerCase(), name: 'Repeater X' },
    { public_key: KEY_B, name: 'Base' },
  ];

  it('filters by name and by key prefix', () => {
    const onChange = vi.fn();
    render(<NodePicker nodes={nodes} value={null} onChange={onChange} />);
    const filter = screen.getByRole('searchbox');
    fireEvent.change(filter, { target: { value: 'rep' } });
    const nodeOptions = () =>
      screen.getAllByRole('option').filter((o) => !(o as HTMLOptionElement).disabled);
    expect(nodeOptions()).toHaveLength(1);
    fireEvent.change(filter, { target: { value: 'cdcd' } });
    const options = nodeOptions();
    expect(options).toHaveLength(1);
    expect(options[0].textContent).toContain('Base');
  });

  it('selects no node when the current key is not in the list', () => {
    render(<NodePicker nodes={[nodes[0]]} value={'ef'.repeat(32)} onChange={vi.fn()} />);
    const list = screen.getByRole('listbox') as HTMLSelectElement;
    expect(list.value).toBe('');
    expect(screen.getByRole('option', { name: 'Repeater X (abababab)' })).not.toHaveAttribute(
      'selected'
    );
    expect(
      (screen.getByRole('option', { name: 'Repeater X (abababab)' }) as HTMLOptionElement).selected
    ).toBe(false);
  });

  it('reports the chosen node as a ref with its name as hint', () => {
    const onChange = vi.fn();
    render(<NodePicker nodes={nodes} value={null} onChange={onChange} />);
    fireEvent.change(screen.getByRole('listbox'), {
      target: { value: KEY_A.toLowerCase() },
    });
    expect(onChange).toHaveBeenCalledWith({
      public_key: KEY_A.toLowerCase(),
      name_hint: 'Repeater X',
    });
  });
});

describe('UnknownNodeNotice', () => {
  it('shows the notice and the name hint', () => {
    render(<UnknownNodeNotice hint="Repeater X" editing={false} />);
    expect(screen.getByText('Node not known on this install')).toBeInTheDocument();
    expect(screen.getByText(/Repeater X/)).toBeInTheDocument();
  });
});

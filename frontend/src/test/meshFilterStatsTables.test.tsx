import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Contact } from '../types';
import type { FilterStatsReport } from '../utils/filterStatsReport';

const { downloadText } = vi.hoisted(() => ({ downloadText: vi.fn() }));
vi.mock('../utils/filterStatsReport', async (importOriginal) => {
  const original = await importOriginal<typeof import('../utils/filterStatsReport')>();
  return { ...original, downloadText };
});

import { MeshFilterStatsTables } from '../components/MeshFilterStatsTables';

const NOW = Math.floor(Date.now() / 1000);
const counts = { messages: 10, spam: 2, malformed: 0, duplicate: 1, bot_now: 0, flagged: 3 };

function sender(name: string, over: Record<string, unknown> = {}) {
  return {
    ...counts,
    name,
    public_key: null,
    bot_flagged: 0,
    bot_lists: [],
    channels: 1,
    first_seen: NOW - 5000,
    last_seen: NOW - 120,
    ...over,
  };
}

function report(over: Partial<FilterStatsReport> = {}): FilterStatsReport {
  return {
    window: { start_ts: NOW - 3600, end_ts: NOW, bucket_seconds: 300, channel: null },
    totals: {} as FilterStatsReport['totals'],
    series: [],
    senders: [
      sender('Alice', { flagged: 5, public_key: 'aa'.repeat(32) }),
      sender('Bob', { flagged: 9, bot_lists: ['Known bots'], bot_flagged: 2 }),
      sender('Carol', { flagged: 1 }),
    ],
    senders_truncated: false,
    channels: [
      { ...counts, key: 'k1', name: 'Public', public: true, protected: true },
      { ...counts, key: 'k2', name: 'Chatter', public: false, protected: false },
    ],
    sources: [
      { ...counts, hop: 'DIRECT', last_seen: NOW - 60 },
      { ...counts, hop: 'AB', flagged: 7, last_seen: NOW - 90 },
      { ...counts, hop: 'ZZ', flagged: 2, last_seen: NOW - 90 },
    ],
    sources_truncated: false,
    filters: {} as FilterStatsReport['filters'],
    policy_rules: [],
    spam_guard_enabled: true,
    bot_lists_enabled: true,
    app_version: 'x',
    ...over,
  } as FilterStatsReport;
}

const repeater = { public_key: 'ab'.repeat(32), name: 'Hill', type: 2 } as Contact;

function renderTables(over: Partial<React.ComponentProps<typeof MeshFilterStatsTables>> = {}) {
  const props: React.ComponentProps<typeof MeshFilterStatsTables> = {
    report: report(),
    contacts: [repeater],
    pageSize: 25,
    onPageSizeChange: vi.fn(),
    scrambled: false,
    onOpenNode: vi.fn(),
    onNavigateToMap: vi.fn(),
    onAddToBotList: vi.fn(),
    ...over,
  };
  render(<MeshFilterStatsTables {...props} />);
  return props;
}

function firstColumn() {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0].textContent);
}

beforeEach(() => downloadText.mockReset());

describe('MeshFilterStatsTables', () => {
  it('lists senders with the most flagged first and marks the sorted column', () => {
    renderTables();
    const names = firstColumn();
    expect(names[0]).toMatch(/^Bob/);
    expect(names[1]).toMatch(/^Alice/);
    expect(names[2]).toMatch(/^Carol/);
    expect(screen.getByRole('columnheader', { name: /Flagged/ })).toHaveAttribute(
      'aria-sort',
      'descending'
    );
  });

  it('sorts by another column on click and reverses on a second click', () => {
    renderTables();
    const nameHeader = within(screen.getAllByRole('columnheader')[0]).getByRole('button');
    fireEvent.click(nameHeader);
    expect(firstColumn()[0]).toMatch(/^Alice/);
    fireEvent.click(within(screen.getAllByRole('columnheader')[0]).getByRole('button'));
    expect(firstColumn()[0]).toMatch(/^Carol/);
  });

  it('opens a sender with a known key, and adds an unlisted one to a bot list', () => {
    const props = renderTables();
    fireEvent.click(screen.getByRole('button', { name: 'Alice' }));
    expect(props.onOpenNode).toHaveBeenCalledWith('aa'.repeat(32), 'Alice');
    const carolRow = screen.getByText('Carol').closest('tr') as HTMLElement;
    fireEvent.click(within(carolRow).getByRole('button'));
    expect(props.onAddToBotList).toHaveBeenCalledWith(expect.objectContaining({ name: 'Carol' }));
    // A sender already on a list offers no second add.
    const bobRow = screen.getByText('Bob').closest('tr') as HTMLElement;
    expect(within(bobRow).queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows no actions on sender names while scrambled', () => {
    renderTables({ scrambled: true });
    expect(screen.queryByRole('button', { name: 'Alice' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /bot list/i })).not.toBeInTheDocument();
  });

  it('says so when a table has no rows', () => {
    renderTables({ report: report({ senders: [] }) });
    expect(screen.queryByTestId('filter-stats-table')).not.toBeInTheDocument();
    expect(screen.getByText(/no rows|Nothing/i)).toBeInTheDocument();
  });

  it('pages the rows and moves with the buttons', () => {
    renderTables({ pageSize: 2 });
    expect(firstColumn()).toHaveLength(2);
    expect(screen.getByText(/1 \/ 2|1 of 2|Page 1/)).toBeInTheDocument();
    const next = screen.getByRole('button', { name: /next/i });
    const prev = screen.getByRole('button', { name: /prev/i });
    expect(prev).toBeDisabled();
    fireEvent.click(next);
    expect(firstColumn()).toHaveLength(1);
    expect(next).toBeDisabled();
  });

  it('shows every row when the page size is "all"', () => {
    renderTables({ pageSize: 0 });
    expect(firstColumn()).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /next/i })).not.toBeInTheDocument();
  });

  it('reports a new page size from the selector', () => {
    const props = renderTables();
    fireEvent.change(screen.getByRole('combobox', { name: /per page|page size|rows/i }), {
      target: { value: '50' },
    });
    expect(props.onPageSizeChange).toHaveBeenCalledWith(50);
  });

  it('hides the page size selector when nothing can change it', () => {
    renderTables({ onPageSizeChange: undefined });
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('switches to channels and can narrow them to the protected ones', () => {
    renderTables();
    fireEvent.click(screen.getByRole('button', { name: 'Channels' }));
    expect(
      firstColumn()
        .map((c) => c?.replace(/protected/i, ''))
        .sort()
    ).toEqual(['Chatter', 'Public']);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(firstColumn()).toHaveLength(1);
    expect(firstColumn()[0]).toMatch(/^Public/);
  });

  it('shows sources: direct, a named repeater with a map button, and a bare hop', () => {
    const props = renderTables();
    fireEvent.click(screen.getByRole('button', { name: 'Source repeaters' }));
    const hill = screen.getByRole('button', { name: 'Hill' });
    fireEvent.click(hill);
    expect(props.onOpenNode).toHaveBeenCalledWith(repeater.public_key, 'Hill');
    fireEvent.click(screen.getByRole('button', { name: /map/i }));
    expect(props.onNavigateToMap).toHaveBeenCalledWith(repeater.public_key);
    expect(screen.getByText('ZZ')).toBeInTheDocument();
    expect(screen.getByText('Heard directly')).toBeInTheDocument();
  });

  it('notes that a table was cut off by the server', () => {
    renderTables({ report: report({ senders_truncated: true }) });
    expect(screen.getByText(/3/, { selector: 'div.border-t' })).toBeInTheDocument();
  });

  it('downloads the shown table as CSV', () => {
    renderTables();
    fireEvent.click(screen.getByRole('button', { name: /csv/i }));
    expect(downloadText).toHaveBeenCalledTimes(1);
    const [filename, , mime] = downloadText.mock.calls[0];
    expect(filename).toMatch(/senders.*\.csv$/);
    expect(mime).toBe('text/csv');
  });
});

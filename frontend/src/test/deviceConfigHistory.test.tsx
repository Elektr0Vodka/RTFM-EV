import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RepeaterConfigHistoryPane } from '../components/repeater/RepeaterConfigHistoryPane';
import { buildConfigHistory, formatConfigValue } from '../utils/deviceConfigHistory';
import type { DeviceConfigHistoryEntry } from '../types';

const { repeaterConfigHistory } = vi.hoisted(() => ({ repeaterConfigHistory: vi.fn() }));

vi.mock('../api', () => ({ api: { repeaterConfigHistory } }));

const KEY = 'ab'.repeat(32);

const ENTRIES: DeviceConfigHistoryEntry[] = [
  { kind: 'radio_settings', timestamp: 300, data: { tx_power: '22', radio: '869.525,250,11,5' } },
  { kind: 'node_info', timestamp: 200, data: { name: 'R1-new', lat: '52.1', lon: '4.3' } },
  { kind: 'node_info', timestamp: 100, data: { name: 'R1', lat: '52.1', lon: '4.3' } },
  { kind: 'radio_settings', timestamp: 50, data: { tx_power: '20', radio: '869.525,250,11,5' } },
];

describe('buildConfigHistory', () => {
  it('groups by kind in dashboard order and diffs against the previous snapshot', () => {
    const history = buildConfigHistory(ENTRIES);
    expect(history.map((h) => h.kind)).toEqual(['node_info', 'radio_settings']);

    const [newest, oldest] = history[0].snapshots;
    expect(newest.timestamp).toBe(200);
    expect(newest.changes).toEqual([{ field: 'name', before: 'R1', after: 'R1-new' }]);
    expect(oldest.changes).toBeNull();

    expect(history[1].snapshots[0].changes).toEqual([
      { field: 'tx_power', before: '20', after: '22' },
    ]);
  });

  it('compares nested values and fields present on one side only', () => {
    const history = buildConfigHistory([
      { kind: 'regions', timestamp: 2, data: { regions: [{ name: 'nl' }, { name: 'be' }] } },
      { kind: 'regions', timestamp: 1, data: { regions: [{ name: 'nl' }], truncated: false } },
    ]);
    const changes = history[0].snapshots[0].changes ?? [];
    expect(changes.map((c) => c.field).sort()).toEqual(['regions', 'truncated']);
  });

  it('formats empty, scalar and structured values', () => {
    expect(formatConfigValue(null)).toBe('-');
    expect(formatConfigValue('')).toBe('-');
    expect(formatConfigValue(20)).toBe('20');
    expect(formatConfigValue([{ name: 'nl' }])).toBe('[{"name":"nl"}]');
  });
});

describe('RepeaterConfigHistoryPane', () => {
  beforeEach(() => {
    repeaterConfigHistory.mockReset();
  });

  it('shows each pane kind with its changes and the first stored snapshot', async () => {
    repeaterConfigHistory.mockResolvedValue(ENTRIES);
    render(<RepeaterConfigHistoryPane publicKey={KEY} />);

    const nodeInfo = await screen.findByTestId('config-history-node_info');
    expect(repeaterConfigHistory).toHaveBeenCalledWith(KEY);
    expect(within(nodeInfo).getByText('Node info')).toBeInTheDocument();
    expect(
      within(nodeInfo)
        .getAllByText('R1')
        .some((el) => el.classList.contains('line-through'))
    ).toBe(true);
    expect(within(nodeInfo).getByText('R1-new')).toBeInTheDocument();
    expect(within(nodeInfo).getByText(/First stored snapshot/)).toBeInTheDocument();
    expect(screen.getByTestId('config-history-radio_settings')).toHaveTextContent('Radio settings');
  });

  describe('regions and ACL in words', () => {
    const region = (name: string, depth: number, home = false, flood = true) => ({
      name,
      depth,
      is_home: home,
      flood_allowed: flood,
    });
    const rows = async (kind: 'regions' | 'acl', ...lists: unknown[][]) => {
      repeaterConfigHistory.mockResolvedValue(
        lists.map((list, i) => ({ kind, timestamp: 100 - i, data: { [kind]: list } }))
      );
      render(<RepeaterConfigHistoryPane publicKey={KEY} />);
      const block = await screen.findByTestId(`config-history-${kind}`);
      expect(block.textContent).not.toMatch(/[{}[\]"]/);
      return [...block.querySelectorAll('ul ul')].map((list) =>
        [...list.children].map((li) => li.textContent)
      );
    };

    it('names the regions that came with a change, and what changed for another', async () => {
      const [change, first] = await rows(
        'regions',
        [region('*', 0), region('nl', 1, true), region('nl-nh', 1), region('be', 1, false, false)],
        [region('*', 0, true)]
      );
      expect(change).toEqual([
        '∗ (all regions) Home · Flood → Flood',
        'Added nl Home · Flood',
        'Added nl-nh Flood',
        'Added be Blocked',
      ]);
      expect(first).toEqual(['∗ (all regions) Home · Flood']);
    });

    it('names what is gone and what moved, and leaves out what stayed', async () => {
      const [change] = await rows(
        'regions',
        [region('*', 0), region('nl', 1), region('nl-nh', 2)],
        [region('*', 0), region('nl', 1), region('nl-nh', 1), region('be', 1)]
      );
      expect(change).toEqual([
        'nl-nh Flood · under ∗ (all regions) → Flood · under nl',
        'Removed be Flood',
      ]);
    });

    it('says so when only the order is different', async () => {
      const [change] = await rows(
        'regions',
        [region('nl', 0), region('be', 0)],
        [region('be', 0), region('nl', 0)]
      );
      expect(change).toEqual(['Only the order changed']);
    });

    it('shows the permission of an ACL entry', async () => {
      const [change] = await rows(
        'acl',
        [{ pubkey_prefix: 'bb', permission: 3 }],
        [{ pubkey_prefix: 'bb', permission: 1 }]
      );
      expect(change).toEqual(['bb Read-only → Admin']);
    });
  });

  it('explains when nothing is stored yet', async () => {
    repeaterConfigHistory.mockResolvedValue([]);
    render(<RepeaterConfigHistoryPane publicKey={KEY} />);
    expect(await screen.findByText(/No snapshots stored yet/)).toBeInTheDocument();
  });

  it('collapses long histories behind "Show all"', async () => {
    repeaterConfigHistory.mockResolvedValue(
      Array.from({ length: 7 }, (_, i) => ({
        kind: 'advert_intervals' as const,
        timestamp: 100 + i,
        data: { advert_interval: String(i), flood_advert_interval: '3' },
      }))
    );
    render(<RepeaterConfigHistoryPane publicKey={KEY} />);

    const block = await screen.findByTestId('config-history-advert_intervals');
    expect(within(block).getAllByRole('listitem')).toHaveLength(5);
    fireEvent.click(within(block).getByRole('button', { name: 'Show all (7)' }));
    await waitFor(() => expect(within(block).getAllByRole('listitem')).toHaveLength(7));
  });

  it('reads through a custom loader and shows room ACL snapshots last', async () => {
    const loadHistory = vi.fn().mockResolvedValue([
      { kind: 'acl', timestamp: 20, data: { acl: [{ pubkey_prefix: 'bb', permission: 3 }] } },
      { kind: 'acl', timestamp: 10, data: { acl: [{ pubkey_prefix: 'bb', permission: 1 }] } },
    ]);
    render(
      <RepeaterConfigHistoryPane
        publicKey={KEY}
        loadHistory={loadHistory}
        noteKey="room_config_history_note"
      />
    );

    const acl = await screen.findByTestId('config-history-acl');
    expect(loadHistory).toHaveBeenCalledWith(KEY);
    expect(repeaterConfigHistory).not.toHaveBeenCalled();
    expect(within(acl).getByText('ACL')).toBeInTheDocument();
    expect(screen.getByText(/nothing is sent to the room server/)).toBeInTheDocument();
    const kinds = buildConfigHistory([...ENTRIES, { kind: 'acl', timestamp: 1, data: {} }]).map(
      (h) => h.kind
    );
    expect(kinds[kinds.length - 1]).toBe('acl');
  });

  it('re-reads when the reload key changes', async () => {
    repeaterConfigHistory.mockResolvedValue([]);
    const { rerender } = render(<RepeaterConfigHistoryPane publicKey={KEY} reloadKey="0" />);
    await waitFor(() => expect(repeaterConfigHistory).toHaveBeenCalledTimes(1));
    rerender(<RepeaterConfigHistoryPane publicKey={KEY} reloadKey="1" />);
    await waitFor(() => expect(repeaterConfigHistory).toHaveBeenCalledTimes(2));
  });
});

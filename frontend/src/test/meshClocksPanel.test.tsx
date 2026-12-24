import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MeshClocksPanel,
  type ClockReport,
  type ClockReportNode,
} from '../components/MeshClocksPanel';
import { SYNC_PAUSE_MS } from '../components/ClockSyncDialog';
import { clockBins } from '../utils/clockOffset';

const { getClockReport, repeaterLogin, sendRepeaterCommand } = vi.hoisted(() => ({
  getClockReport: vi.fn(),
  repeaterLogin: vi.fn(),
  sendRepeaterCommand: vi.fn(),
}));

vi.mock('../api', () => ({
  api: { getClockReport, repeaterLogin, sendRepeaterCommand },
  isAbortError: () => false,
}));

const key = (byte: string) => byte.repeat(32);
const NOW = 1_800_000_000;

function node(overrides: Partial<ClockReportNode>): ClockReportNode {
  return {
    public_key: key('00'),
    name: 'Node',
    type: 2,
    offset_seconds: 0,
    last_advert: NOW - 60,
    state: 'in_sync',
    clock_never_set: false,
    tracked: false,
    auto_sync: false,
    ...overrides,
  };
}

const NODES: ClockReportNode[] = [
  node({ public_key: key('a1'), name: 'Mine OK', tracked: true, auto_sync: true }),
  node({
    public_key: key('a2'),
    name: 'Mine Slow',
    tracked: true,
    offset_seconds: -600,
    state: 'behind',
  }),
  node({
    public_key: key('a3'),
    name: 'Mine Silent',
    tracked: true,
    offset_seconds: null,
    last_advert: null,
    state: null,
  }),
  node({
    public_key: key('a4'),
    name: 'Mine Fast',
    tracked: true,
    offset_seconds: 900,
    state: 'ahead',
  }),
  node({ public_key: key('b1'), name: 'Alpha', offset_seconds: 300, state: 'ahead' }),
  node({
    public_key: key('b2'),
    name: 'Bravo Chat',
    type: 1,
    offset_seconds: -90_000,
    state: 'behind',
  }),
  node({ public_key: key('b3'), name: 'Charlie' }),
];

const REPORT: ClockReport = {
  start_ts: NOW - 7 * 86400,
  in_sync_seconds: 120,
  host_clock: 'ok',
  nodes: NODES,
};

async function renderPanel(report: ClockReport = REPORT) {
  getClockReport.mockResolvedValue(report);
  const onOpenNode = vi.fn();
  render(<MeshClocksPanel refreshKey={0} onOpenNode={onOpenNode} />);
  await screen.findByTestId('mesh-clocks-panel');
  return { onOpenNode };
}

const names = (testId: string) =>
  within(screen.getByTestId(testId))
    .getAllByTestId('clock-node-name')
    .map((el) => el.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe('clockBins', () => {
  it('puts each offset in its bar, symmetric around in sync', () => {
    const bins = clockBins([0, 120, -120, 121, -121, 301, -90_000, 90_000]);

    expect(bins.map((b) => b.count)).toEqual([1, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, 0, 0, 1]);
    expect(bins.map((b) => b.state)).toEqual([
      ...Array(6).fill('behind'),
      ...Array(3).fill('in_sync'),
      ...Array(6).fill('ahead'),
    ]);
  });
});

describe('MeshClocksPanel', () => {
  it('counts nodes with a reading per state', async () => {
    await renderPanel();

    expect(screen.getByTestId('clock-tile-total')).toHaveTextContent('6');
    expect(screen.getByTestId('clock-tile-in_sync')).toHaveTextContent('2');
    expect(screen.getByTestId('clock-tile-behind')).toHaveTextContent('2');
    expect(screen.getByTestId('clock-tile-ahead')).toHaveTextContent('2');
  });

  it('always lists tracked repeaters, and other nodes only when out of sync', async () => {
    await renderPanel();

    expect(names('clock-tracked-table')).toEqual([
      'Mine OK',
      'Mine Slow',
      'Mine Silent',
      'Mine Fast',
    ]);
    // Largest offset first.
    expect(names('clock-others-table')).toEqual(['Bravo Chat', 'Alpha']);
  });

  it('filters the other nodes to repeaters and sorts by column', async () => {
    await renderPanel();
    const table = screen.getByTestId('clock-others-table');

    fireEvent.click(within(table).getByRole('columnheader', { name: /node/i }));
    expect(names('clock-others-table')).toEqual(['Alpha', 'Bravo Chat']);

    fireEvent.click(screen.getByRole('button', { name: 'Repeaters only' }));
    expect(names('clock-others-table')).toEqual(['Alpha']);
  });

  it('opens the contact page from a row', async () => {
    const { onOpenNode } = await renderPanel();

    fireEvent.click(screen.getByText('Alpha'));

    expect(onOpenNode).toHaveBeenCalledWith(key('b1'), 'Alpha');
  });
});

describe('Sync clocks', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    repeaterLogin.mockResolvedValue({ status: 'ok', authenticated: true });
    sendRepeaterCommand.mockResolvedValue({ command: 'time', response: 'OK - clock set' });
  });
  afterEach(() => vi.useRealTimers());

  const openDialog = async () => {
    await renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Sync clocks...' }));
    return screen.getByRole('dialog');
  };

  it('sends nothing until confirmed, and nothing when cancelled', async () => {
    const dialog = await openDialog();

    expect(dialog).toHaveTextContent(/logs in to each repeater over the mesh in turn/i);
    // Behind, and without a reading. In sync and ahead are left alone.
    expect(dialog).toHaveTextContent('Mine Slow');
    expect(dialog).toHaveTextContent('Mine Silent');
    expect(dialog).not.toHaveTextContent('Mine OK');
    expect(dialog).not.toHaveTextContent('Mine Fast');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(repeaterLogin).not.toHaveBeenCalled();
    expect(sendRepeaterCommand).not.toHaveBeenCalled();
  });

  it('logs in and sets one repeater at a time, with a pause between them', async () => {
    localStorage.setItem(
      `remoteterm-server-password:repeater:${key('a2')}`,
      JSON.stringify({ password: 'pw' })
    );
    const dialog = await openDialog();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Sync repeaters (2)' }));
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(repeaterLogin.mock.calls).toEqual([[key('a2'), 'pw']]);
    expect(sendRepeaterCommand).toHaveBeenCalledTimes(1);
    expect(sendRepeaterCommand.mock.calls[0][0]).toBe(key('a2'));
    expect(sendRepeaterCommand.mock.calls[0][1]).toMatch(/^time \d+$/);

    await act(() => vi.advanceTimersByTimeAsync(SYNC_PAUSE_MS));

    expect(repeaterLogin.mock.calls[1]).toEqual([key('a3'), '']);
    expect(sendRepeaterCommand).toHaveBeenCalledTimes(2);
    expect(within(dialog).getAllByText(/Clock set/)).toHaveLength(2);
  });

  it('shows the result per node: no login, refused and failed', async () => {
    repeaterLogin.mockResolvedValueOnce({ status: 'timeout', authenticated: false });
    sendRepeaterCommand.mockResolvedValue({
      command: 'time',
      response: '(ERR: clock cannot go backwards)',
    });
    const dialog = await openDialog();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Sync repeaters (2)' }));
    await act(() => vi.advanceTimersByTimeAsync(SYNC_PAUSE_MS));

    expect(dialog).toHaveTextContent('Not sent: login was not confirmed');
    expect(dialog).toHaveTextContent('Not set: (ERR: clock cannot go backwards)');
    expect(sendRepeaterCommand).toHaveBeenCalledTimes(1);
  });

  it('stops after the current repeater', async () => {
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sync repeaters (2)' }));
    await act(() => vi.advanceTimersByTimeAsync(0));

    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop' }));
    await act(() => vi.advanceTimersByTimeAsync(SYNC_PAUSE_MS * 2));

    expect(repeaterLogin).toHaveBeenCalledTimes(1);
  });

  it('warns when the mesh disagrees with the server clock', async () => {
    await renderPanel({ ...REPORT, host_clock: 'disagrees' });
    fireEvent.click(screen.getByRole('button', { name: 'Sync clocks...' }));

    expect(screen.getByRole('dialog')).toHaveTextContent(/disagree with this server's clock/i);
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AntennaTestRunDetail, AntennaTestRunSummary, Contact, RadioConfig } from '../types';
import { CONTACT_TYPE_REPEATER } from '../types';
import { confirmMock } from './confirmMock';

vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

const { toast } = vi.hoisted(() => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../components/ui/sonner', () => ({ toast, Toaster: () => null }));

const api = vi.hoisted(() => ({
  getRepeaterAdvertPaths: vi.fn(),
  listAntennaTests: vi.fn(),
  getAntennaTest: vi.fn(),
  saveAntennaTest: vi.fn(),
  deleteAntennaTest: vi.fn(),
  requestTrace: vi.fn(),
}));
vi.mock('../api', () => ({ api }));

import { AntennaTestPanel } from '../components/antennaTest/AntennaTestPanel';

const DIRECT = 'aa'.repeat(32);
const FAR = 'bb'.repeat(32);

function repeater(publicKey: string, name: string): Contact {
  return {
    public_key: publicKey,
    name,
    type: CONTACT_TYPE_REPEATER,
    lat: null,
    lon: null,
  } as Contact;
}

const config = { public_key: 'ff'.repeat(32), name: 'Base Radio', lat: 0, lon: 0 } as RadioConfig;

function summary(id: number, antenna: string): AntennaTestRunSummary {
  return {
    id,
    antenna,
    notes: '',
    radio_public_key: config.public_key,
    radio_name: 'Base Radio',
    traces_per_node: 3,
    started_at: 1_700_000_000 + id,
    finished_at: 1_700_000_100 + id,
    summary: {
      nodes: 2,
      nodes_replied: 1,
      attempts: 6,
      replies: 3,
      reply_rate: 0.5,
      remote_snr_avg: 6,
      local_snr_avg: -1.5,
    },
  } as AntennaTestRunSummary;
}

function detail(id: number, antenna: string): AntennaTestRunDetail {
  return {
    ...summary(id, antenna),
    nodes: [
      {
        public_key: DIRECT,
        name: 'Direct Relay',
        distance_km: null,
        attempts: 3,
        replies: 3,
        reply_rate: 1,
        remote_snr: { avg: 6, min: 6, max: 6 },
        local_snr: { avg: -1.5, min: -1.5, max: -1.5 },
      },
    ],
  } as AntennaTestRunDetail;
}

function renderPanel(cfg: RadioConfig | null = config) {
  return render(
    <AntennaTestPanel
      config={cfg}
      contacts={[repeater(DIRECT, 'Direct Relay'), repeater(FAR, 'Far Relay')]}
    />
  );
}

const path = (len: number) => ({
  path: '',
  path_len: len,
  next_hop: null,
  first_seen: 1,
  last_seen: 2,
  heard_count: 1,
});

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  toast.error.mockReset();
  toast.success.mockReset();
  confirmMock.mockReset().mockResolvedValue(true);
  api.getRepeaterAdvertPaths.mockResolvedValue([
    { public_key: DIRECT, paths: [path(0)] },
    { public_key: FAR, paths: [path(2)] },
  ]);
  api.listAntennaTests.mockResolvedValue([]);
});

describe('AntennaTestPanel', () => {
  it('lists the known repeaters with their hop count and pre-selects the direct one', async () => {
    renderPanel();
    expect(await screen.findByText('Nodes (1 selected)')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Direct Relay/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Far Relay/ })).not.toBeChecked();
    expect(screen.getByText('No runs saved yet.')).toBeInTheDocument();
  });

  it('changes the selection with the quick buttons and by hand, and updates the estimate', async () => {
    renderPanel();
    await screen.findByText('Nodes (1 selected)');
    fireEvent.click(screen.getByRole('checkbox', { name: /Far Relay/ }));
    expect(screen.getByText('Nodes (2 selected)')).toBeInTheDocument();
    expect(screen.getByText(/6 traces, at most about/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByText('Nodes (0 selected)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start test' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Select direct-heard' }));
    expect(screen.getByText('Nodes (1 selected)')).toBeInTheDocument();
  });

  it('filters the nodes by name and says when none match', async () => {
    renderPanel();
    await screen.findByText('Nodes (1 selected)');
    const search = screen.getByRole('textbox', { name: 'Search nodes' });
    fireEvent.change(search, { target: { value: 'far' } });
    expect(screen.queryByRole('checkbox', { name: /Direct Relay/ })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Far Relay/ })).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'nothing' } });
    expect(screen.getByText('No nodes match this search.')).toBeInTheDocument();
  });

  it('says so when no repeater is known', async () => {
    api.getRepeaterAdvertPaths.mockResolvedValue([]);
    render(<AntennaTestPanel config={config} contacts={[]} />);
    expect(await screen.findByText('No repeaters or room servers known yet.')).toBeInTheDocument();
  });

  it('cannot start without a radio and explains why', async () => {
    renderPanel(null);
    await screen.findByText('Connect a radio to run a test.');
    expect(screen.getByRole('button', { name: 'Start test' })).toBeDisabled();
  });

  it('asks for an antenna name before it uses the radio', async () => {
    renderPanel();
    await screen.findByText('Nodes (1 selected)');
    fireEvent.click(screen.getByRole('button', { name: 'Start test' }));
    expect(toast.error).toHaveBeenCalledWith('Enter the antenna name first.');
    expect(api.requestTrace).not.toHaveBeenCalled();
  });

  it('keeps the trace and gap fields inside their limits', async () => {
    renderPanel();
    await screen.findByText('Nodes (1 selected)');
    const traces = screen.getByLabelText(/Traces per node/i);
    fireEvent.change(traces, { target: { value: '99' } });
    expect(traces).toHaveValue(10);
    fireEvent.change(traces, { target: { value: '0' } });
    expect(traces).toHaveValue(1);
    const gap = screen.getByLabelText(/Pause between/i);
    fireEvent.change(gap, { target: { value: '500' } });
    expect(gap).toHaveValue(60);
  });

  it('lists saved runs and opens the report of one, then closes it', async () => {
    api.listAntennaTests.mockResolvedValue([summary(2, 'Yagi'), summary(1, 'Whip')]);
    api.getAntennaTest.mockResolvedValue(detail(2, 'Yagi'));
    renderPanel();
    expect(await screen.findByText('Yagi')).toBeInTheDocument();
    expect(screen.getByText('Whip')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open the report for Yagi' }));
    expect(await screen.findByLabelText('Report: Yagi')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByLabelText('Report: Yagi')).not.toBeInTheDocument());
  });

  it('shows a comparison once two runs are ticked', async () => {
    api.listAntennaTests.mockResolvedValue([summary(2, 'Yagi'), summary(1, 'Whip')]);
    api.getAntennaTest.mockImplementation(async (id: number) =>
      detail(id, id === 2 ? 'Yagi' : 'Whip')
    );
    renderPanel();
    await screen.findByText('Yagi');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Compare Yagi' }));
    expect(screen.queryByText('Comparison')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Compare Whip' }));
    expect(await screen.findByText('Comparison')).toBeInTheDocument();
    expect(api.getAntennaTest).toHaveBeenCalledTimes(2);
  });

  it('reports a report that cannot be loaded', async () => {
    api.listAntennaTests.mockResolvedValue([summary(2, 'Yagi')]);
    api.getAntennaTest.mockRejectedValue(new Error('gone'));
    renderPanel();
    await screen.findByText('Yagi');
    fireEvent.click(screen.getByRole('button', { name: 'Open the report for Yagi' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(String(toast.error.mock.calls[0][0])).toContain('gone');
  });

  it('deletes a run after confirmation and reloads the list', async () => {
    api.listAntennaTests.mockResolvedValueOnce([summary(2, 'Yagi')]).mockResolvedValueOnce([]);
    api.deleteAntennaTest.mockResolvedValue(undefined);
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete the run for Yagi' }));
    await waitFor(() => expect(api.deleteAntennaTest).toHaveBeenCalledWith(2));
    expect(confirmMock).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Delete the run for Yagi?', destructive: true })
    );
    expect(await screen.findByText('No runs saved yet.')).toBeInTheDocument();
  });

  it('keeps the run when the delete is not confirmed', async () => {
    confirmMock.mockResolvedValue(false);
    api.listAntennaTests.mockResolvedValue([summary(2, 'Yagi')]);
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete the run for Yagi' }));
    await waitFor(() => expect(confirmMock).toHaveBeenCalled());
    expect(api.deleteAntennaTest).not.toHaveBeenCalled();
    expect(screen.getByText('Yagi')).toBeInTheDocument();
  });

  it('tells the user when the history cannot be loaded', async () => {
    api.listAntennaTests.mockRejectedValue(new Error('offline'));
    renderPanel();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(String(toast.error.mock.calls[0][0])).toContain('offline');
  });
});

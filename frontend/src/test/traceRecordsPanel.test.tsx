import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { TracePane } from '../components/TracePane';
import { ConfirmProvider } from '../components/ui/confirm-dialog';
import type {
  CompletedTrace,
  CompletedTraceHop,
  Contact,
  TraceRecord,
  TraceRecordBoard,
  TraceRecords,
} from '../types';

vi.mock('../components/TraceRouteMap', () => ({
  TraceRouteMap: ({
    nodes,
    contacts,
    config,
  }: {
    nodes: unknown[];
    contacts: unknown[];
    config: unknown;
  }) => (
    <div data-testid="map">
      {nodes.length} {contacts.length} {JSON.stringify(config)}
    </div>
  ),
}));

const KEYS = ['aa', 'bb', 'cc'].map((byte) => byte.repeat(32));

function hop(index: number, name: string, snr = 5): CompletedTraceHop {
  return { public_key: KEYS[index], hash: null, name, snr, lat: 52 + index / 10, lon: 5 };
}

function trace(id: number, hops: CompletedTraceHop[]): CompletedTrace {
  return {
    id,
    completed_at: Date.UTC(2024, 5, 15, 12) / 1000,
    source: 'path',
    radio_public_key: 'ff'.repeat(32),
    radio_name: 'Base',
    radio_lat: 52,
    radio_lon: 5.1,
    hop_hash_bytes: 4,
    hops,
    home_snr: -7.5,
  };
}

const walk = trace(1, [hop(0, 'Alpha'), hop(1, 'Bravo', 2.5), hop(2, 'Charlie')]);

function record(board: TraceRecordBoard, value: number, extra: Partial<TraceRecord> = {}) {
  return { board, value, trace: walk, leg: null, hop: null, ...extra };
}

const RECORDS: TraceRecords = {
  trace_count: 42,
  unplaced_count: 3,
  repeated_link_count: 1,
  records: [
    record('longest_distance', 184.2),
    record('farthest_node', 71.5, { hop: 1 }),
    record('longest_leg', 48.9, { leg: 1 }),
    record('most_hops', 3),
    record('weakest_link', -7.5, { leg: 3 }),
    record('largest_loop', 412.3),
  ],
};

const onRunTracePath = vi.fn();

async function openRecords(records: TraceRecords, contacts: Contact[] = []) {
  vi.spyOn(api, 'getTraceRecords').mockResolvedValue(records);
  render(
    <ConfirmProvider>
      <TracePane contacts={contacts} config={null} onRunTracePath={onRunTracePath} />
    </ConfirmProvider>
  );
  const tab = screen.getByRole('tab', { name: 'Records' });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
  await screen.findByText('Trace records');
}

function chips(card: HTMLElement) {
  return within(within(card).getByRole('list'))
    .getAllByRole('listitem')
    .map((item) => item.textContent);
}

describe('Trace page, Records tab', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    onRunTracePath.mockReset();
    localStorage.clear();
  });

  it('shows one card per board with value, unit, hops and note', async () => {
    await openRecords(RECORDS);
    const card = (name: string) => screen.getByRole('listitem', { name });
    await screen.findByText('42 traces scored');

    const distance = card('Longest distance');
    expect(distance).toHaveTextContent('184.2');
    expect(distance).toHaveTextContent('km round trip');
    expect(distance).toHaveTextContent('3 hops out and back');
    expect(chips(distance)).toEqual(['Base', 'Alpha', 'Bravo', 'Charlie', 'Base']);

    // Only the way out to that node.
    expect(chips(card('Farthest node'))).toEqual(['Base', 'Alpha', 'Bravo']);

    const leg = card('Longest single leg');
    expect(chips(leg)).toEqual(['Alpha', 'Bravo']);
    expect(leg).toHaveTextContent('SNR +2.5 dB on that leg');

    expect(card('Most hops')).toHaveTextContent('No link used twice in the same direction');

    const weakest = card('Weakest link that still worked');
    expect(weakest).toHaveTextContent('-7.5');
    expect(chips(weakest)).toEqual(['Charlie', 'Base']);
    expect(weakest).toHaveTextContent('Leg 4 of 4');

    expect(card('Largest loop')).toHaveTextContent('412');
    expect(card('Largest loop')).toHaveTextContent('km² enclosed');
  });

  it('says that nothing is sent, what is left out, and offers no way to send', async () => {
    const requestTrace = vi.spyOn(api, 'requestTrace');
    await openRecords(RECORDS);
    await screen.findByText('42 traces scored');
    expect(screen.getByText(/nothing is sent from this tab/)).toBeInTheDocument();
    expect(screen.getByText(/need a known position.*3 traces are left out/)).toBeInTheDocument();
    expect(screen.getByText(/Antenna test traces.*count too/)).toBeInTheDocument();

    // The path tab stays mounted but hidden; everything else is this tab.
    const panel = screen.getByText('Trace records').closest('section')!;
    for (const button of within(panel).getAllByRole('button')) {
      expect(button).toHaveAccessibleName(/^(Show on map|Delete the trace behind)/);
      fireEvent.click(button);
    }
    expect(onRunTracePath).not.toHaveBeenCalled();
    expect(requestTrace).not.toHaveBeenCalled();
  });

  it('marks a board without a record and folds a long walk', async () => {
    const long = trace(
      2,
      Array.from({ length: 9 }, (_, i) => ({
        ...hop(0, `Hop ${i + 1}`),
        public_key: null,
        hash: `0${i}`,
      }))
    );
    await openRecords({ ...RECORDS, records: [record('most_hops', 9, { trace: long })] });
    const most = await screen.findByRole('listitem', { name: 'Most hops' });
    expect(screen.getByRole('listitem', { name: 'Farthest node' })).toHaveTextContent(
      'No trace qualifies yet.'
    );
    expect(chips(most)).toEqual(['Base', '00', '01', '02', '...', '08', 'Base']);
    fireEvent.click(within(most).getByRole('button', { name: 'Show 5 more hops' }));
    expect(chips(most)).toHaveLength(11);
  });

  it('draws the trace at the positions it was scored with', async () => {
    await openRecords(RECORDS);
    fireEvent.click(await screen.findByRole('button', { name: 'Show on map: Largest loop' }));
    expect(await screen.findByTestId('map')).toHaveTextContent('5 3 {"lat":52,"lon":5.1}');
  });

  it('prefers the name the contact has now', async () => {
    const contact = { public_key: KEYS[0], name: 'Alpha', nickname: 'Church tower', type: 2 };
    await openRecords(RECORDS, [contact as Contact]);
    const card = await screen.findByRole('listitem', { name: 'Longest distance' });
    expect(chips(card)[1]).toContain('Church tower');
  });

  it('deletes a trace after a question and reads the records again', async () => {
    const remove = vi.spyOn(api, 'deleteCompletedTrace').mockResolvedValue({ deleted: true });
    await openRecords(RECORDS);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete the trace behind: Most hops' })
    );
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' })
    );
    await waitFor(() => expect(remove).toHaveBeenCalledWith(1));
    await waitFor(() => expect(api.getTraceRecords).toHaveBeenCalledTimes(2));
  });

  it('explains an empty tab', async () => {
    await openRecords({ trace_count: 0, unplaced_count: 0, repeated_link_count: 0, records: [] });
    expect(await screen.findByText('No completed traces stored yet.')).toBeInTheDocument();
    expect(screen.queryByText('Longest distance')).not.toBeInTheDocument();
  });

  it('shows a load error', async () => {
    vi.spyOn(api, 'getTraceRecords').mockRejectedValue(new Error('boom'));
    render(<TracePane contacts={[]} config={null} onRunTracePath={onRunTracePath} />);
    const tab = screen.getByRole('tab', { name: 'Records' });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    expect(await screen.findByText('Could not load the trace records: boom')).toBeInTheDocument();
  });
});

import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('../api', () => ({ apiFetch }));

import { MeshRequestsPanel, type RequestTrafficResponse } from '../components/MeshRequestsPanel';

const window1h = { key: '1h', label: '1h', hours: 1, autoRefresh: false };

function respond(body: RequestTrafficResponse | null, status = 200) {
  apiFetch.mockResolvedValue({ ok: status === 200, status, json: async () => body });
}

const data: RequestTrafficResponse = {
  start_ts: 1_700_000_000,
  end_ts: 1_700_003_600,
  totals: { requests: 7, anon_requests: 2, responses: 4, flood_requests: 5, direct_requests: 2 },
  series: [
    { bucket_ts: 1_700_000_000, flood: 3, direct: 1, responses: 2 },
    { bucket_ts: 1_700_001_800, flood: 2, direct: 1, responses: 2 },
  ],
  pairs: [
    { src_hash: 'ab', dest_hash: 'cd', requests: 5, flood: 4, direct: 1, last_ts: 1_700_003_000 },
  ],
};

beforeEach(() => {
  apiFetch.mockReset();
});

describe('MeshRequestsPanel', () => {
  it('asks for the selected window and shows totals and the busiest pairs', async () => {
    respond(data);
    const onLoading = vi.fn();
    render(
      <MeshRequestsPanel selectedWindow={window1h} refreshKey={0} onLoadingChange={onLoading} />
    );

    expect(apiFetch.mock.calls[0][0]).toMatch(
      /^\/packets\/request-traffic\?start_ts=\d+&end_ts=\d+$/
    );
    const [, start, end] = /start_ts=(\d+)&end_ts=(\d+)/.exec(apiFetch.mock.calls[0][0])!;
    expect(Number(end) - Number(start)).toBe(3600);

    expect(await screen.findByText('7')).toBeInTheDocument();
    expect(screen.getByText('ab → cd')).toBeInTheDocument();
    await waitFor(() => expect(onLoading).toHaveBeenLastCalledWith(false));
  });

  it('shows the error from a failed request', async () => {
    respond(null, 500);
    render(<MeshRequestsPanel selectedWindow={window1h} refreshKey={0} />);
    expect(await screen.findByText('HTTP 500')).toBeInTheDocument();
  });

  it('fetches again when the refresh key changes', async () => {
    respond(data);
    const { rerender } = render(<MeshRequestsPanel selectedWindow={window1h} refreshKey={0} />);
    await screen.findByText('7');
    rerender(<MeshRequestsPanel selectedWindow={window1h} refreshKey={1} />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
  });
});

import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DatabaseUpdateBanner } from '../components/DatabaseUpdateBanner';
import { clearDatabaseUpdate } from '../stores/databaseUpdateStore';
import { useWebSocket } from '../useWebSocket';

class MockWebSocket {
  static OPEN = 1;
  static latest: MockWebSocket;
  readyState = 1;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() {
    MockWebSocket.latest = this;
  }
  close(): void {}
  send(): void {}
}

const migrating = {
  status: 'migrating',
  radio_connected: false,
  migration: { current_version: 189, target_version: 191, running: 190, step: 1, total: 2 },
};

function answer(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200 });
}

describe('database update notice', () => {
  const fetchMock = vi.fn<() => Promise<Response>>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('WebSocket', MockWebSocket);
    vi.stubGlobal('fetch', fetchMock);
    clearDatabaseUpdate();
    render(<DatabaseUpdateBanner />);
    renderHook(() => useWebSocket({}));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('appears when the WebSocket is refused during a migration and goes when it opens', async () => {
    expect(screen.queryByRole('status')).toBeNull();
    fetchMock.mockResolvedValue(answer(migrating));
    act(() => MockWebSocket.latest.onclose?.());
    expect(await screen.findByRole('status')).toHaveTextContent(/step 1 of 2/);

    act(() => MockWebSocket.latest.onopen?.());
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('stays away when the server is stopped or healthy', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    act(() => MockWebSocket.latest.onclose?.());
    fetchMock.mockResolvedValueOnce(answer({ status: 'ok' }));
    act(() => MockWebSocket.latest.onclose?.());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('ignores an answer that arrives after the WebSocket opened', async () => {
    let resolve: (response: Response) => void = () => {};
    fetchMock.mockReturnValue(new Promise((done) => (resolve = done)));
    act(() => MockWebSocket.latest.onclose?.());
    act(() => MockWebSocket.latest.onopen?.());
    await act(async () => resolve(answer(migrating)));
    expect(screen.queryByRole('status')).toBeNull();
  });
});

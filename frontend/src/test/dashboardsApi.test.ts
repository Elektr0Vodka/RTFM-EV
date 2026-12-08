import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { DashboardDoc } from '../types';

let mockFetch: ReturnType<typeof vi.fn>;
const originalFetch = global.fetch;

const doc: DashboardDoc = {
  format: 'rtfm-ev-dashboard',
  version: 1,
  time_range: { window: '1h', start: null, end: null },
  cards: [{ id: 'c1', type: 'core.note', x: 0, y: 0, w: 4, h: 3, config: { text: 'hi' } }],
};

beforeEach(() => {
  mockFetch = vi
    .fn()
    .mockImplementation(() =>
      Promise.resolve(
        new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
      )
    );
  global.fetch = mockFetch as unknown as typeof fetch;
});

afterEach(() => {
  global.fetch = originalFetch;
});

function call(index = 0): { url: string; method: string; body: unknown } {
  const [url, init] = mockFetch.mock.calls[index] as [string, RequestInit | undefined];
  return {
    url: String(url),
    method: init?.method ?? 'GET',
    body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
  };
}

describe('dashboards api', () => {
  it('lists dashboards', async () => {
    await api.listDashboards();
    expect(call()).toMatchObject({ method: 'GET', body: undefined });
    expect(call().url).toMatch(/\/api\/dashboards$/);
  });

  it('gets one dashboard with an encoded id', async () => {
    await api.getDashboard('a b');
    expect(call()).toMatchObject({ method: 'GET' });
    expect(call().url).toMatch(/\/api\/dashboards\/a%20b$/);
  });

  it('creates a dashboard with and without a doc', async () => {
    await api.createDashboard('Shack');
    await api.createDashboard('Copy', doc);
    expect(call(0)).toMatchObject({ method: 'POST', body: { name: 'Shack' } });
    expect(call(0).url).toMatch(/\/api\/dashboards$/);
    expect(call(1)).toMatchObject({ method: 'POST', body: { name: 'Copy', doc } });
  });

  it('saves name and doc with PUT', async () => {
    await api.saveDashboard('a b', 'X', doc);
    expect(call()).toMatchObject({ method: 'PUT', body: { name: 'X', doc } });
    expect(call().url).toMatch(/\/api\/dashboards\/a%20b$/);
  });

  it('orders dashboards', async () => {
    await api.orderDashboards(['my-node', 'x']);
    expect(call()).toMatchObject({ method: 'PUT', body: { ids: ['my-node', 'x'] } });
    expect(call().url).toMatch(/\/api\/dashboards\/order$/);
  });

  it('deletes a dashboard', async () => {
    await api.deleteDashboard('x/y');
    expect(call()).toMatchObject({ method: 'DELETE', body: undefined });
    expect(call().url).toMatch(/\/api\/dashboards\/x%2Fy$/);
  });

  it('resets a dashboard', async () => {
    await api.resetDashboard('my-node');
    expect(call()).toMatchObject({ method: 'POST', body: undefined });
    expect(call().url).toMatch(/\/api\/dashboards\/my-node\/reset$/);
  });
});

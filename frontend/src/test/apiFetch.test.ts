import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '../api';
import { authNavigation, resetAuthRedirectForTests } from '../utils/authRedirect';

function mockFetch(response: Response) {
  const fn = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', fn);
  return fn;
}

function spyOnNavigation() {
  sessionStorage.clear();
  localStorage.clear();
  resetAuthRedirectForTests();
  vi.spyOn(authNavigation, 'assign').mockImplementation(() => {});
  return vi.spyOn(authNavigation, 'reload').mockImplementation(() => {});
}

describe('apiFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('puts the API base in front of the path and passes no init when none is given', async () => {
    const fn = mockFetch(new Response('{}'));
    await apiFetch('/packets/prefix-collisions');
    expect(fn.mock.calls[0]).toEqual(['./api/packets/prefix-collisions']);
  });

  it('passes the init through unchanged (method, body, signal)', async () => {
    const fn = mockFetch(new Response('{}'));
    const controller = new AbortController();
    const init = { method: 'DELETE', signal: controller.signal };
    await apiFetch('/wordlists/3', init);
    expect(fn.mock.calls[0]).toEqual(['./api/wordlists/3', init]);
  });

  it('returns a failed response as it is, body still readable', async () => {
    mockFetch(new Response('{"detail":"nope"}', { status: 500 }));
    const res = await apiFetch('/health');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ detail: 'nope' });
  });

  it('reloads on a 401 and still returns the response with its body', async () => {
    const reload = spyOnNavigation();
    mockFetch(new Response('<html>login</html>', { status: 401 }));
    const res = await apiFetch('/health');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(await res.text()).toBe('<html>login</html>');
  });

  it('does not reload on a 403 the backend sent itself', async () => {
    const reload = spyOnNavigation();
    mockFetch(new Response('{"detail":"Private key export is disabled"}', { status: 403 }));
    await apiFetch('/health');
    expect(reload).not.toHaveBeenCalled();
  });
});

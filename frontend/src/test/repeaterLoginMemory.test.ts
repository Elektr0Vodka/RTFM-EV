import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  resetRepeaterDashboardCacheForTests,
  useRepeaterDashboard,
} from '../hooks/useRepeaterDashboard';
import { resetConnectedRadioKeyForTests, setConnectedRadioKey } from '../utils/repeaterLoginMemory';
import type { Conversation } from '../types';

vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  api: { repeaterLogin: vi.fn(), repeaterStatus: vi.fn(), repeaterAcl: vi.fn() },
}));

vi.mock('../components/ui/sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

const { api: rawApi } = await import('../api');
const mockApi = rawApi as unknown as Record<string, Mock>;

const STORAGE_KEY = 'remoteterm-repeater-logins';
const RADIO_A = '11'.repeat(32);
const RADIO_B = '22'.repeat(32);
const REPEATER = 'aa'.repeat(32);

const conversation = (id: string): Conversation => ({ type: 'contact', id, name: 'Repeater' });

const OK = { status: 'ok', authenticated: true, message: null };
const UNCONFIRMED = { status: 'timeout', authenticated: false, message: 'No reply' };

/** What a page reload does: module memory is gone, sessionStorage stays. */
function reload() {
  resetRepeaterDashboardCacheForTests();
  resetConnectedRadioKeyForTests();
}

function open(radio: string | null = RADIO_A, repeater = REPEATER) {
  const hook = renderHook(() => useRepeaterDashboard(conversation(repeater)));
  if (radio) act(() => setConnectedRadioKey(radio));
  return hook;
}

async function logIn(response: object = OK, repeater = REPEATER) {
  mockApi.repeaterLogin.mockResolvedValueOnce(response);
  const hook = open(RADIO_A, repeater);
  await act(async () => {
    await hook.result.current.login('secret');
  });
  return hook;
}

describe('repeater login survives a reload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    reload();
  });
  afterEach(() => vi.restoreAllMocks());

  it('restores a confirmed login, with empty panes and nothing sent', async () => {
    (await logIn()).unmount();
    reload();
    vi.clearAllMocks();

    const { result } = open();

    expect(result.current.loggedIn).toBe(true);
    expect(result.current.lastLoginAttempt?.outcome).toBe('confirmed');
    expect(result.current.paneData.status).toBeNull();
    expect(result.current.consoleHistory).toEqual([]);
    expect(Object.values(mockApi).some((fn) => fn.mock.calls.length > 0)).toBe(false);
  });

  it('restores when the radio identity is already known at mount', async () => {
    (await logIn()).unmount();
    reload();
    setConnectedRadioKey(RADIO_A);

    const { result } = renderHook(() => useRepeaterDashboard(conversation(REPEATER)));

    expect(result.current.loggedIn).toBe(true);
  });

  it('stores only the public keys, never the password', async () => {
    await logIn();

    expect(JSON.parse(sessionStorage.getItem(STORAGE_KEY)!)).toEqual({
      radio: RADIO_A,
      repeaters: [REPEATER],
    });
  });

  it('does not restore before the radio identity is known', async () => {
    (await logIn()).unmount();
    reload();

    expect(open(null).result.current.loggedIn).toBe(false);
  });

  it('does not restore for another radio identity, and forgets', async () => {
    (await logIn()).unmount();
    reload();

    expect(open(RADIO_B).result.current.loggedIn).toBe(false);
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('drops an open dashboard and its cache when the radio identity changes', async () => {
    const hook = await logIn();

    act(() => setConnectedRadioKey(RADIO_B));

    expect(hook.result.current.loggedIn).toBe(false);
    act(() => setConnectedRadioKey(RADIO_A));
    hook.unmount();
    expect(open().result.current.loggedIn).toBe(false);
  });

  it('logging in again from the dashboard shows the form and forgets', async () => {
    const hook = await logIn();

    act(() => hook.result.current.showLogin());

    expect(hook.result.current.loggedIn).toBe(false);
    hook.unmount();
    reload();
    expect(open().result.current.loggedIn).toBe(false);
  });

  it('forgets on an unconfirmed login', async () => {
    (await logIn()).unmount();
    reload();
    const hook = open();
    mockApi.repeaterLogin.mockResolvedValueOnce(UNCONFIRMED);
    await act(async () => {
      await hook.result.current.login('secret');
    });
    hook.unmount();
    reload();

    expect(open().result.current.loggedIn).toBe(false);
  });

  it('forgets on a failed login request', async () => {
    (await logIn()).unmount();
    reload();
    const hook = open();
    mockApi.repeaterLogin.mockRejectedValueOnce(new Error('Network error'));
    await act(async () => {
      await hook.result.current.login('secret');
    });
    hook.unmount();
    reload();

    expect(open().result.current.loggedIn).toBe(false);
  });

  it('remembers once a later request proves an unconfirmed login', async () => {
    const hook = await logIn(UNCONFIRMED);
    mockApi.repeaterAcl.mockResolvedValueOnce({ acl: [] });
    await act(async () => {
      await hook.result.current.refreshPane('acl');
    });
    hook.unmount();
    reload();

    expect(open().result.current.loggedIn).toBe(true);
  });

  it('keeps at most 20 repeaters, dropping the oldest', async () => {
    const keys = Array.from({ length: 21 }, (_, i) => i.toString(16).padStart(2, '0').repeat(32));
    for (const key of keys) (await logIn(OK, key)).unmount();

    const stored = JSON.parse(sessionStorage.getItem(STORAGE_KEY)!).repeaters;
    expect(stored).toEqual(keys.slice(1));
  });

  it('still works when storage throws', async () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error('SecurityError');
      });
    }

    const hook = await logIn();

    expect(hook.result.current.loggedIn).toBe(true);
    act(() => hook.result.current.showLogin());
    expect(hook.result.current.loggedIn).toBe(false);
  });
});

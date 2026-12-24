import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { RoomServerPanel, resetRoomCacheForTests } from '../components/RoomServerPanel';
import { resetRememberedServerPasswordsForTests } from '../hooks/useRememberedServerPassword';
import type { Contact } from '../types';

vi.mock('../api', () => ({
  api: {
    roomLogin: vi.fn(),
    roomStatus: vi.fn(),
    roomAcl: vi.fn(),
    roomLppTelemetry: vi.fn(),
    roomConfigHistory: vi.fn(),
    roomClock: vi.fn(),
    sendRepeaterCommand: vi.fn(),
  },
}));

vi.mock('../components/ui/sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  }),
}));

const { api: _rawApi } = await import('../api');
const mockApi = _rawApi as unknown as Record<string, Mock>;
const { toast } = await import('../components/ui/sonner');
const mockToast = toast as unknown as Record<string, Mock>;

const roomContact: Contact = {
  public_key: 'aa'.repeat(32),
  name: 'Ops Board',
  type: 3,
  flags: 0,
  direct_path: null,
  direct_path_len: -1,
  direct_path_hash_mode: 0,
  last_advert: null,
  lat: null,
  lon: null,
  last_seen: null,
  on_radio: false,
  favorite: false,
  radio_policy: 'auto',
  last_contacted: null,
  last_read_at: null,
  first_seen: null,
};

const clockOk = {
  behind: false,
  newest_post_timestamp: 1_800_000_000,
  advert_timestamp: 1_800_000_000,
  advert_heard_at: 1_800_000_100,
};
const clockBehind = { ...clockOk, behind: true, advert_timestamp: 1_767_225_600 };

describe('RoomServerPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    resetRoomCacheForTests();
    resetRememberedServerPasswordsForTests();
    mockApi.roomClock.mockResolvedValue(clockOk);
  });

  async function openRoom() {
    mockApi.roomLogin.mockResolvedValue({ status: 'ok', authenticated: true, message: null });
    const view = render(<RoomServerPanel contact={roomContact} />);
    fireEvent.click(screen.getByText('Login with Existing Access / Guest'));
    await screen.findByText('Sync now');
    return view;
  }

  const noticeTitle = "This room's clock went back";

  it('shows the clock notice without sending anything', async () => {
    mockApi.roomClock.mockResolvedValue(clockBehind);
    await openRoom();

    expect(await screen.findByText(noticeTitle)).toBeInTheDocument();
    expect(
      screen.getByText('Resync sends one login over the mesh.', { exact: false })
    ).toBeInTheDocument();
    // Only the login the user clicked: detection never logs in or resyncs.
    expect(mockApi.roomLogin).toHaveBeenCalledTimes(1);
    expect(mockApi.roomLogin).toHaveBeenCalledWith(roomContact.public_key, '');
  });

  it('shows no notice when the clock is fine', async () => {
    await openRoom();

    await waitFor(() => expect(mockApi.roomClock).toHaveBeenCalled());
    expect(screen.queryByText(noticeTitle)).not.toBeInTheDocument();
  });

  it('resyncs from the notice after a second click, then reads the state again', async () => {
    mockApi.roomClock.mockResolvedValue(clockBehind);
    await openRoom();
    await screen.findByText(noticeTitle);
    mockApi.roomClock.mockResolvedValue(clockOk);

    fireEvent.click(screen.getByRole('button', { name: 'Resync history' }));
    expect(mockApi.roomLogin).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Click again to resync' }));

    await waitFor(() =>
      expect(mockApi.roomLogin).toHaveBeenLastCalledWith(roomContact.public_key, '', true)
    );
    await waitFor(() => expect(screen.queryByText(noticeTitle)).not.toBeInTheDocument());
  });

  it('keeps a dismissed notice away until the condition changes', async () => {
    mockApi.roomClock.mockResolvedValue(clockBehind);
    const first = await openRoom();
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(noticeTitle)).not.toBeInTheDocument();
    first.unmount();

    const second = render(<RoomServerPanel contact={roomContact} />);
    await waitFor(() => expect(mockApi.roomClock).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(noticeTitle)).not.toBeInTheDocument();
    second.unmount();

    mockApi.roomClock.mockResolvedValue({ ...clockBehind, newest_post_timestamp: 1_800_000_500 });
    render(<RoomServerPanel contact={roomContact} />);
    expect(await screen.findByText(noticeTitle)).toBeInTheDocument();
  });

  const storageKey = `remoteterm-server-password:room:${roomContact.public_key}`;

  it('auto-logs in on open when a password is remembered', async () => {
    localStorage.setItem(storageKey, JSON.stringify({ password: 'remembered-pw' }));
    mockApi.roomLogin.mockResolvedValue({ status: 'ok', authenticated: true, message: null });

    render(<RoomServerPanel contact={roomContact} autoLogin />);

    await waitFor(() => {
      expect(mockApi.roomLogin).toHaveBeenCalledWith(roomContact.public_key, 'remembered-pw');
    });
    await waitFor(() => {
      expect(screen.getByText('Show tools')).toBeInTheDocument();
    });
    // No manual click was needed and it fires exactly once.
    expect(mockApi.roomLogin).toHaveBeenCalledTimes(1);
  });

  it('does not retry auto-login after a failure', async () => {
    localStorage.setItem(storageKey, JSON.stringify({ password: 'remembered-pw' }));
    mockApi.roomLogin.mockRejectedValue(new Error('room server down'));

    render(<RoomServerPanel contact={roomContact} autoLogin />);

    await waitFor(() => {
      expect(mockApi.roomLogin).toHaveBeenCalledTimes(1);
    });
    // Give any stray effect a chance to (wrongly) re-fire.
    await new Promise((r) => setTimeout(r, 50));
    expect(mockApi.roomLogin).toHaveBeenCalledTimes(1);
  });

  it('does not auto-login outside the room conversation (no autoLogin prop)', async () => {
    // The contact info page mounts the same panel. Merely looking at a room's
    // details must not put a login on air.
    localStorage.setItem(storageKey, JSON.stringify({ password: 'remembered-pw' }));

    render(<RoomServerPanel contact={roomContact} />);

    await waitFor(() => {
      expect(screen.getByText('Login with Existing Access / Guest')).toBeInTheDocument();
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(mockApi.roomLogin).not.toHaveBeenCalled();
  });

  it('does not auto-login when no password is remembered', async () => {
    render(<RoomServerPanel contact={roomContact} autoLogin />);

    // The login form is shown and no login request goes out on its own.
    await waitFor(() => {
      expect(screen.getByText('Login with Existing Access / Guest')).toBeInTheDocument();
    });
    expect(mockApi.roomLogin).not.toHaveBeenCalled();
  });

  it('remembers a password only once the room confirmed the login', async () => {
    localStorage.setItem(storageKey, JSON.stringify({ password: 'good-pw' }));
    mockApi.roomLogin.mockResolvedValueOnce({
      status: 'timeout',
      authenticated: false,
      message: 'not confirmed',
    });

    render(<RoomServerPanel contact={roomContact} />);
    const input = await screen.findByDisplayValue('good-pw');
    fireEvent.change(input, { target: { value: 'typo-pw' } });
    fireEvent.submit(input.closest('form')!);

    await waitFor(() => expect(mockApi.roomLogin).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 20));
    // The rejected attempt did not replace the remembered password.
    expect(JSON.parse(localStorage.getItem(storageKey) ?? '{}')).toEqual({ password: 'good-pw' });
  });

  it('Sync Now re-issues the login once authenticated', async () => {
    mockApi.roomLogin.mockResolvedValue({ status: 'ok', authenticated: true, message: null });

    render(<RoomServerPanel contact={roomContact} />);

    fireEvent.click(screen.getByText('Login with Existing Access / Guest'));

    await waitFor(() => {
      expect(screen.getByText('Sync now')).toBeInTheDocument();
    });

    const before = mockApi.roomLogin.mock.calls.length;
    fireEvent.click(screen.getByText('Sync now'));

    await waitFor(() => {
      expect(mockApi.roomLogin.mock.calls.length).toBe(before + 1);
    });
  });

  it('keeps room controls available when login is not confirmed', async () => {
    mockApi.roomLogin.mockResolvedValueOnce({
      status: 'timeout',
      authenticated: false,
      message:
        "No login confirmation was heard from the room server. You're free to try sending messages; try logging in again if authenticated actions fail.",
    });
    const onAuthenticatedChange = vi.fn();

    render(<RoomServerPanel contact={roomContact} onAuthenticatedChange={onAuthenticatedChange} />);

    fireEvent.click(screen.getByText('Login with Existing Access / Guest'));

    await waitFor(() => {
      expect(screen.getByText('Show tools')).toBeInTheDocument();
    });
    expect(screen.getByText('Show tools')).toBeInTheDocument();
    expect(screen.getByText('Retry existing-access login')).toBeInTheDocument();
    expect(mockToast.warning).toHaveBeenCalledWith("Couldn't confirm room login", {
      description:
        "No login confirmation was heard from the room server. You're free to try sending messages; try logging in again if authenticated actions fail.",
    });
    expect(onAuthenticatedChange).toHaveBeenLastCalledWith(true);
  });

  it('retains the last password for one-click retry after unlocking the panel', async () => {
    mockApi.roomLogin
      .mockResolvedValueOnce({
        status: 'timeout',
        authenticated: false,
        message: 'No reply heard',
      })
      .mockResolvedValueOnce({
        status: 'ok',
        authenticated: true,
        message: null,
      });

    render(<RoomServerPanel contact={roomContact} />);

    fireEvent.change(screen.getByLabelText('Repeater password'), {
      target: { value: 'secret-room-password' },
    });
    fireEvent.click(screen.getByText('Login with Password'));

    await waitFor(() => {
      expect(screen.getByText('Retry password login')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Retry password login'));

    await waitFor(() => {
      expect(mockApi.roomLogin).toHaveBeenNthCalledWith(
        1,
        roomContact.public_key,
        'secret-room-password'
      );
      expect(mockApi.roomLogin).toHaveBeenNthCalledWith(
        2,
        roomContact.public_key,
        'secret-room-password'
      );
    });
  });

  it('shows only a success toast after a confirmed login', async () => {
    mockApi.roomLogin.mockResolvedValueOnce({
      status: 'ok',
      authenticated: true,
      message: null,
    });

    render(<RoomServerPanel contact={roomContact} />);

    fireEvent.click(screen.getByText('Login with Existing Access / Guest'));

    await waitFor(() => {
      expect(screen.getByText('Show tools')).toBeInTheDocument();
    });

    expect(screen.queryByText('Login confirmed by the room server.')).not.toBeInTheDocument();
    expect(screen.queryByText('Retry password login')).not.toBeInTheDocument();
    expect(screen.queryByText('Retry existing-access login')).not.toBeInTheDocument();
    expect(mockToast.success).toHaveBeenCalledWith('Login confirmed by the room server.');
  });

  it('shows the stored ACL history once the tools are open', async () => {
    mockApi.roomLogin.mockResolvedValueOnce({ status: 'ok', authenticated: true, message: null });
    mockApi.roomConfigHistory.mockResolvedValue([
      { kind: 'acl', timestamp: 100, data: { acl: [{ pubkey_prefix: 'bb', permission: 3 }] } },
    ]);

    render(<RoomServerPanel contact={roomContact} />);
    fireEvent.click(screen.getByText('Login with Existing Access / Guest'));
    fireEvent.click(await screen.findByText('Show tools'));

    expect(await screen.findByTestId('config-history-acl')).toBeInTheDocument();
    expect(mockApi.roomConfigHistory).toHaveBeenCalledWith(roomContact.public_key);
  });

  async function openTools() {
    mockApi.roomLogin.mockResolvedValue({ status: 'ok', authenticated: true, message: null });
    mockApi.roomConfigHistory.mockResolvedValue([]);
    render(<RoomServerPanel contact={roomContact} />);
    fireEvent.click(screen.getByText('Login with Existing Access / Guest'));
    fireEvent.click(await screen.findByText('Show tools'));
    return screen.findByRole('button', { name: 'Resync history' });
  }

  it('Resync history asks for a second click before it sends anything', async () => {
    const button = await openTools();
    const loginsBefore = mockApi.roomLogin.mock.calls.length;

    fireEvent.click(button);

    expect(screen.getByRole('button', { name: 'Click again to resync' })).toBeInTheDocument();
    expect(mockApi.roomLogin.mock.calls.length).toBe(loginsBefore);
  });

  it('Resync history logs in with the resync flag on the second click', async () => {
    const button = await openTools();

    fireEvent.click(button);
    fireEvent.click(screen.getByRole('button', { name: 'Click again to resync' }));

    await waitFor(() => {
      expect(mockApi.roomLogin).toHaveBeenLastCalledWith(roomContact.public_key, '', true);
    });
    await waitFor(() => {
      expect(mockToast.success).toHaveBeenCalledWith(
        'Asked the room for its stored posts. Missing ones arrive over the next minutes.'
      );
    });
    // Back to the resting label, ready for another deliberate use.
    expect(await screen.findByRole('button', { name: 'Resync history' })).toBeEnabled();
  });

  it('a normal login and Sync Now never send the resync flag', async () => {
    await openTools();

    fireEvent.click(screen.getByText('Sync now'));

    await waitFor(() => expect(mockApi.roomLogin.mock.calls.length).toBeGreaterThanOrEqual(2));
    for (const call of mockApi.roomLogin.mock.calls) {
      expect(call).toHaveLength(2);
    }
  });

  it('explains what Resync history costs', async () => {
    await openTools();

    expect(screen.getByText(/uses the airtime of all those posts/)).toBeInTheDocument();
  });
});

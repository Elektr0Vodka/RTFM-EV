import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ContactKeepRoute } from '../components/ContactKeepRoute';
import type { Contact } from '../types';
import { formatTime } from '../utils/messageParser';

const { setContactKeepRoute, forgetContactRoute, toastMock } = vi.hoisted(() => ({
  setContactKeepRoute: vi.fn(),
  forgetContactRoute: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('../api', () => ({ api: { setContactKeepRoute, forgetContactRoute } }));
vi.mock('../components/ui/sonner', () => ({ toast: toastMock }));

const KEY = 'ab'.repeat(32);

function contact(extra: Partial<Contact> = {}): Contact {
  return {
    public_key: KEY,
    name: 'Alice',
    type: 1,
    flags: 0,
    direct_path: null,
    direct_path_len: -1,
    direct_path_hash_mode: -1,
    last_advert: null,
    lat: null,
    lon: null,
    last_seen: null,
    on_radio: true,
    favorite: false,
    radio_policy: 'auto',
    last_contacted: null,
    last_read_at: null,
    first_seen: null,
    ...extra,
  } as Contact;
}

const OVERRIDE = {
  route_override_path: '3f2aa1c4',
  route_override_len: 2,
  route_override_hash_mode: 1,
};
const LEARNED = { direct_path: '77', direct_path_len: 1, direct_path_hash_mode: 0 };

describe('ContactKeepRoute', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setContactKeepRoute.mockResolvedValue(contact());
    forgetContactRoute.mockResolvedValue(contact());
  });

  it('shows nothing for a contact without a route', () => {
    render(<ContactKeepRoute contact={contact()} />);
    expect(screen.queryByTestId('contact-keep-route')).not.toBeInTheDocument();
  });

  it('turns keep on for an override', async () => {
    render(<ContactKeepRoute contact={contact(OVERRIDE)} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Keep this route' }));
    expect(setContactKeepRoute).toHaveBeenCalledWith(KEY, true);
  });

  it('turns keep off again', async () => {
    render(<ContactKeepRoute contact={contact({ ...OVERRIDE, route_keep: true })} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Keep this route' }));
    expect(setContactKeepRoute).toHaveBeenCalledWith(KEY, false);
  });

  it('asks for an override when the route is only learned', () => {
    render(<ContactKeepRoute contact={contact(LEARNED)} />);
    expect(screen.getByRole('checkbox', { name: 'Keep this route' })).toBeDisabled();
    expect(screen.getByText(/Set a routing override first/)).toBeInTheDocument();
    // Nothing recorded where it came from, so it does not guess.
    expect(screen.getByText('Route came from: unknown.')).toBeInTheDocument();
  });

  it('shows when the route was replaced, written back, and where it came from', () => {
    render(
      <ContactKeepRoute
        contact={contact({
          ...OVERRIDE,
          ...LEARNED,
          route_keep: true,
          route_override_set_at: 1_700_000_000,
          route_replaced_at: 1_700_100_000,
          route_written_back_at: 1_700_200_000,
          direct_path_source: 'reply',
          direct_path_updated_at: 1_700_100_000,
        })}
      />
    );
    const box = screen.getByTestId('contact-keep-route');
    expect(box).toHaveTextContent(
      `The radio replaced it with a new route at ${formatTime(1_700_100_000)}.`
    );
    expect(box).toHaveTextContent(`Written back at ${formatTime(1_700_200_000)}.`);
    expect(box).toHaveTextContent(`Route came from: set by you, ${formatTime(1_700_000_000)}.`);
    expect(box).toHaveTextContent(
      `Learned route came from: a reply from this contact, ${formatTime(1_700_100_000)}.`
    );
  });

  it('forgets the route', async () => {
    render(<ContactKeepRoute contact={contact(LEARNED)} />);
    await userEvent.click(screen.getByRole('button', { name: 'Forget route' }));
    expect(forgetContactRoute).toHaveBeenCalledWith(KEY);
    await waitFor(() => expect(toastMock.success).toHaveBeenCalled());
  });

  it('reports a refused forget', async () => {
    forgetContactRoute.mockRejectedValue(new Error('Radio not connected'));
    render(<ContactKeepRoute contact={contact(OVERRIDE)} />);
    await userEvent.click(screen.getByRole('button', { name: 'Forget route' }));
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith('Could not change the route', {
        description: 'Radio not connected',
      })
    );
    expect(toastMock.success).not.toHaveBeenCalled();
  });
});

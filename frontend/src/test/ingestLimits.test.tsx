import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ContactAdvertClockNotice } from '../components/ContactAdvertClockNotice';
import { MeshIngestLimits } from '../components/MeshIngestLimits';
import type { Contact, IngestLimits } from '../types';

const { resetContactAdvertClock, getIngestLimits, toastMock } = vi.hoisted(() => ({
  resetContactAdvertClock: vi.fn(),
  getIngestLimits: vi.fn(),
  toastMock: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('../api', () => ({ api: { resetContactAdvertClock, getIngestLimits } }));
vi.mock('../components/ui/sonner', () => ({ toast: toastMock }));

const KEY = 'cd'.repeat(32);

function contact(extra: Partial<Contact> = {}): Contact {
  return {
    public_key: KEY,
    name: 'Hilltop',
    type: 2,
    flags: 0,
    direct_path: null,
    direct_path_len: -1,
    direct_path_hash_mode: -1,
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
    ...extra,
  } as Contact;
}

function limits(extra: Partial<IngestLimits> = {}): IngestLimits {
  return {
    new_contacts_last_hour: 12,
    new_contacts_per_hour_limit: 500,
    new_contacts_skipped: 3,
    new_contacts_skipped_last_hour: 1,
    older_adverts_ignored: 4,
    repeated_adverts_ignored: 6,
    route_updates_ignored: 2,
    auto_scans_run: 7,
    auto_scans_paused: 0,
    auto_scan_waiting: 5,
    auto_scan_paused_now: false,
    counting_since: 1_750_000_000,
    ...extra,
  };
}

describe('ContactAdvertClockNotice', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetContactAdvertClock.mockResolvedValue(contact());
  });

  it('shows nothing while no advert was left out', () => {
    render(<ContactAdvertClockNotice contact={contact({ advert_timestamp: 1_750_000_000 })} />);
    expect(screen.queryByTestId('contact-advert-clock-notice')).not.toBeInTheDocument();
  });

  it('says that adverts are left out and how many', () => {
    render(
      <ContactAdvertClockNotice
        contact={contact({
          advert_timestamp: 1_750_000_000,
          advert_stale_at: 1_750_100_000,
          advert_stale_timestamp: 1_715_000_000,
          advert_stale_count: 9,
        })}
      />
    );
    const notice = screen.getByTestId('contact-advert-clock-notice');
    expect(notice).toHaveTextContent('Adverts from this node are being left out');
    expect(notice).toHaveTextContent('Left out: 9');
    // Both years are shown: the older time and the newer one it is compared with.
    expect(notice).toHaveTextContent('2024');
    expect(notice).toHaveTextContent('2025');
  });

  it('clears the stored time on request', async () => {
    render(
      <ContactAdvertClockNotice
        contact={contact({
          advert_timestamp: 1_750_000_000,
          advert_stale_at: 1_750_100_000,
          advert_stale_timestamp: 1_715_000_000,
          advert_stale_count: 1,
        })}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: 'Accept its adverts again' }));
    expect(resetContactAdvertClock).toHaveBeenCalledWith(KEY);
    await waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledWith('Stored advert time cleared')
    );
  });

  it('reports a failure', async () => {
    resetContactAdvertClock.mockRejectedValue(new Error('offline'));
    render(
      <ContactAdvertClockNotice
        contact={contact({
          advert_timestamp: 10,
          advert_stale_at: 30,
          advert_stale_timestamp: 5,
          advert_stale_count: 1,
        })}
      />
    );
    await userEvent.click(screen.getByRole('button', { name: 'Accept its adverts again' }));
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith('Could not clear the stored advert time', {
        description: 'offline',
      })
    );
  });
});

describe('MeshIngestLimits', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the counters against the limit', async () => {
    getIngestLimits.mockResolvedValue(limits());
    render(<MeshIngestLimits />);
    const panel = await screen.findByTestId('mesh-ingest-limits');
    expect(panel).toHaveTextContent('Reception limits');
    expect(panel).toHaveTextContent('New contacts, last hour');
    expect(panel).toHaveTextContent('limit 500 per hour');
    expect(panel).toHaveTextContent('1 in the last hour');
    expect(panel).toHaveTextContent('4 older, 6 repeated');
    expect(panel).toHaveTextContent('5 waiting');
    expect(panel).toHaveTextContent('7 searches run');
  });

  it('says when there is no limit and when the search is paused', async () => {
    getIngestLimits.mockResolvedValue(
      limits({ new_contacts_per_hour_limit: 0, auto_scan_paused_now: true })
    );
    render(<MeshIngestLimits />);
    const panel = await screen.findByTestId('mesh-ingest-limits');
    expect(panel).toHaveTextContent('no limit set');
    expect(panel).toHaveTextContent('paused: many new contacts');
  });

  it('shows nothing when the counters cannot be read', async () => {
    getIngestLimits.mockRejectedValue(new Error('offline'));
    render(<MeshIngestLimits />);
    await waitFor(() => expect(getIngestLimits).toHaveBeenCalled());
    expect(screen.queryByTestId('mesh-ingest-limits')).not.toBeInTheDocument();
  });
});

// Characterisation tests for contact info sections that contactInfoPane.test.tsx
// does not cover (telemetry, nearest repeaters, message stats), written before
// ContactInfoBody.tsx was split into components/contactInfo/.
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach, beforeAll } from 'vitest';

import { ContactInfoPane } from '../components/ContactInfoPane';
import type { Contact, ContactAnalytics } from '../types';

// The component loads ContactInfoBody lazily (it brings maplibre/recharts).
// Load it once here, under the hook's own timeout: the first test to render it
// would otherwise spend its own time on the module, which under the full
// parallel suite ran past the test timeout.
beforeAll(async () => {
  await import('../components/ContactInfoBody');
}, 60_000);

const { getContactAnalytics, contactTelemetryHistory, updateContactAnnotations } = vi.hoisted(
  () => ({
    getContactAnalytics: vi.fn(),
    contactTelemetryHistory: vi.fn(),
    updateContactAnnotations: vi.fn(),
  })
);

vi.mock('../api', () => ({
  api: {
    getContactAnalytics,
    contactTelemetryHistory,
    updateContactAnnotations,
    contactLocationHistory: vi.fn().mockResolvedValue([]),
    getNodeLoops: vi.fn().mockResolvedValue({
      kinds: { loop: 0, probable: 0, possible: 0 },
      last_seen: null,
      packets: [],
    }),
    getNodeScopeAudit: vi.fn().mockResolvedValue({
      known_regions: 0,
      audit: { status: 'unknown', declared: [], observed: [], copies: 0 },
    }),
    getTeamBeacons: vi
      .fn()
      .mockResolvedValue({ beacons: [], waypoints: [], scanned: 0, truncated: false }),
    getTrackers: vi
      .fn()
      .mockResolvedValue({ positions: [], objects: [], truncated: false, counts: {} }),
    contactRouteSuggestions: vi.fn().mockResolvedValue({ suggestions: [] }),
    getSnmpConfig: vi.fn().mockResolvedValue(null),
    fleetAssetForKey: vi.fn().mockResolvedValue(null),
    getNodeWatch: vi.fn().mockResolvedValue(null),
    listPartialResolutions: vi.fn().mockResolvedValue([]),
    resolveContactName: vi.fn().mockResolvedValue({
      status: 'resolved',
      name: 'Dir Node',
      source: 'external_map',
      cached: false,
    }),
    deletePartialResolution: vi.fn().mockResolvedValue({ deleted: true }),
  },
  isAbortError: () => false,
}));

vi.mock('../components/ui/sheet', () => ({
  Sheet: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SheetContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SheetHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SheetTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SheetDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('../components/ContactAvatar', () => ({
  ContactAvatar: () => <div data-testid="contact-avatar" />,
}));

vi.mock('../components/ui/sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
  },
}));

function createContact(overrides: Partial<Contact> = {}): Contact {
  return {
    public_key: 'AA'.repeat(32),
    name: 'Alice',
    type: 1,
    flags: 0,
    direct_path: null,
    direct_path_len: 0,
    direct_path_hash_mode: 0,
    last_advert: null,
    lat: null,
    lon: null,
    last_seen: 1700000000,
    on_radio: false,
    favorite: false,
    radio_policy: 'auto',
    last_contacted: null,
    last_read_at: null,
    first_seen: 1699990000,
    ...overrides,
  };
}

function createAnalytics(
  contact: Contact | null,
  overrides: Partial<ContactAnalytics> = {}
): ContactAnalytics {
  return {
    lookup_type: contact ? 'contact' : 'name',
    name: contact?.name ?? 'Mystery',
    contact,
    name_first_seen_at: null,
    name_history: [],
    dm_message_count: 0,
    channel_message_count: 0,
    includes_direct_messages: Boolean(contact),
    most_active_rooms: [],
    advert_paths: [],
    path_scores: [],
    advert_frequency: null,
    nearest_repeaters: [],
    hourly_activity: Array.from({ length: 24 }, (_, index) => ({
      bucket_start: 1_700_000_000 + index * 3600,
      last_24h_count: 0,
      last_week_average: 0,
      all_time_average: 0,
    })),
    weekly_activity: Array.from({ length: 26 }, (_, index) => ({
      bucket_start: 1_700_000_000 + index * 604800,
      message_count: 0,
    })),
    ...overrides,
  };
}

const baseProps = {
  fromChannel: false,
  onClose: () => {},
  contacts: [] as Contact[],
  config: null,
  onToggleFavorite: () => {},
  onSearchMessagesByKey: vi.fn(),
  onSearchMessagesByName: vi.fn(),
};

describe('ContactInfoBody sections (characterisation)', () => {
  beforeEach(() => {
    getContactAnalytics.mockReset();
    contactTelemetryHistory.mockReset();
    contactTelemetryHistory.mockResolvedValue([]);
  });

  it('shows the latest telemetry sensors, GPS and the history count', async () => {
    const contact = createContact({ type: 2, name: 'Rep' });
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));
    contactTelemetryHistory.mockResolvedValue([
      {
        timestamp: 1_700_000_000,
        data: { lpp_sensors: [{ channel: 1, type_name: 'temperature', value: 20.5 }] },
      },
      {
        timestamp: 1_700_000_600,
        data: {
          lpp_sensors: [
            { channel: 1, type_name: 'temperature', value: 21.25 },
            {
              channel: 2,
              type_name: 'gps',
              value: { latitude: 52.1, longitude: 5.2, altitude: 3 },
            },
          ],
        },
      },
    ]);

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    expect(await screen.findByText('History (2 samples)')).toBeInTheDocument();
    expect(screen.getByText('Telemetry')).toBeInTheDocument();
    expect(screen.getByText(/^GPS: /)).toBeInTheDocument();
    expect(screen.getByText(/^Fetched /)).toBeInTheDocument();
    expect(document.body.textContent).toContain('21.25');
  });

  it('says telemetry was not fetched yet without history', async () => {
    const contact = createContact({ type: 2, name: 'Rep' });
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    expect(await screen.findByText('Not yet fetched')).toBeInTheDocument();
  });

  it('lists the nearest recently heard repeaters by distance', async () => {
    const now = Math.floor(Date.now() / 1000);
    const contact = createContact({ type: 2, name: 'Home', lat: 52.0, lon: 5.0 });
    const near = createContact({
      public_key: 'BB'.repeat(32),
      name: 'Near',
      type: 2,
      lat: 52.01,
      lon: 5.0,
      last_seen: now,
    });
    const far = createContact({
      public_key: 'CC'.repeat(32),
      name: 'Far',
      type: 2,
      lat: 52.5,
      lon: 5.0,
      last_seen: now,
    });
    const stale = createContact({
      public_key: 'DD'.repeat(32),
      name: 'Stale',
      type: 2,
      lat: 52.02,
      lon: 5.0,
      last_seen: now - 30 * 86400,
      last_advert: null,
    });
    const client = createContact({
      public_key: 'EE'.repeat(32),
      name: 'Client',
      type: 1,
      lat: 52.0,
      lon: 5.0,
      last_seen: now,
    });
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(
      <ContactInfoPane
        {...baseProps}
        contacts={[contact, near, far, stale, client]}
        contactKey={contact.public_key}
      />
    );

    const label = await screen.findByText('Nearest Repeaters - Geo (last 7 days)');
    const list = label.nextElementSibling as HTMLElement;
    const names = Array.from(list.children).map((row) => row.firstElementChild?.textContent);
    expect(names).toEqual(['Near', 'Far']);
  });

  it('shows message counts for a companion', async () => {
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(
      createAnalytics(contact, { dm_message_count: 7, channel_message_count: 3 })
    );

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    const dm = await screen.findByText('Direct messages');
    expect(dm.nextElementSibling).toHaveTextContent('7');
    expect(screen.getByText('Channel messages').nextElementSibling).toHaveTextContent('3');
  });
});

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, beforeEach, beforeAll } from 'vitest';

import { ContactInfoPane } from '../components/ContactInfoPane';
import { api } from '../api';
import { toast } from '../components/ui/sonner';
import type { Contact, ContactAnalytics, ContactGroup, RadioConfig } from '../types';

// The component loads ContactInfoBody lazily (it brings maplibre/recharts).
// Load it once here, under the hook's own timeout: the first test to render it
// would otherwise spend its own time on the module, which under the full
// parallel suite ran past the test timeout.
beforeAll(async () => {
  await import('../components/ContactInfoBody');
}, 60_000);

const { getContactAnalytics, contactTelemetryHistory, updateContactAnnotations, getSpamGuard } =
  vi.hoisted(() => ({
    getSpamGuard: vi.fn(),
    getContactAnalytics: vi.fn(),
    contactTelemetryHistory: vi.fn(),
    updateContactAnnotations: vi.fn(),
  }));

vi.mock('../api', () => ({
  api: {
    getContactAnalytics,
    contactTelemetryHistory,
    updateContactAnnotations,
    getSpamGuard,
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

describe('ContactInfoPane', () => {
  beforeEach(() => {
    getContactAnalytics.mockReset();
    contactTelemetryHistory.mockReset();
    contactTelemetryHistory.mockResolvedValue([]);
    updateContactAnnotations.mockReset();
    updateContactAnnotations.mockResolvedValue({ status: 'ok', public_key: 'AA'.repeat(32) });
    baseProps.onSearchMessagesByKey = vi.fn();
    baseProps.onSearchMessagesByName = vi.fn();
    getSpamGuard.mockReset();
    getSpamGuard.mockResolvedValue({
      enabled: false,
      settings: { channels: [] },
      block_list: [],
      messages: [],
    });
  });

  it('offers a Spam Guard block for a repeater and loads it for no one else', async () => {
    const person = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(person));
    const { unmount } = render(<ContactInfoPane {...baseProps} contactKey={person.public_key} />);
    await screen.findByLabelText('Notes');
    expect(screen.queryByRole('button', { name: /in Spam Guard/ })).toBeNull();
    expect(getSpamGuard).not.toHaveBeenCalled();
    unmount();

    const node = createContact({ name: 'Hilltop', type: 2 });
    getContactAnalytics.mockResolvedValue(createAnalytics(node));
    render(<ContactInfoPane {...baseProps} contacts={[node]} contactKey={node.public_key} />);
    const card = await screen.findByTestId('contact-spam-repeater');
    expect(card).toHaveTextContent('Spam Guard is switched off');
    expect(getSpamGuard).toHaveBeenCalled();
  });

  it('saves notes via the annotations endpoint', async () => {
    const user = userEvent.setup();
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    const box = await screen.findByLabelText('Notes');
    // Type via userEvent so its awaited actions flush the annotations re-seed
    // effect (which resets local notes from the freshly-loaded contact) before
    // and independently of the typed value. With fireEvent that effect could
    // flush as a deferred passive effect between change and click, clobbering
    // the typed notes back to '' and saving null under CI load (#104).
    await user.clear(box);
    await user.type(box, 'field note');
    // Guard: confirm the typed value is committed and has not been re-seeded
    // away before triggering the save.
    await waitFor(() => expect(box).toHaveValue('field note'));
    await user.click(screen.getByRole('button', { name: 'Save notes' }));

    await waitFor(() =>
      expect(updateContactAnnotations).toHaveBeenCalledWith(contact.public_key, {
        notes: 'field note',
      })
    );
  });

  it('shows how far a node clock is off, from its adverts', async () => {
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(
      createAnalytics(contact, {
        clock: { offset_seconds: -7500, measured_at: 1_700_000_000, state: 'behind' },
      })
    );

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    const value = await screen.findByText('2h5m behind');
    expect(value).toHaveClass('text-warning');
    expect(value).toHaveAttribute('title', expect.stringContaining('advert heard'));
    expect(screen.getByText('Clock')).toBeInTheDocument();
  });

  it('shows a clock that runs ahead, and one that is in sync without a warning', async () => {
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(
      createAnalytics(contact, {
        clock: { offset_seconds: 90000, measured_at: 1_700_000_000, state: 'ahead' },
      })
    );
    const { unmount } = render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);
    expect(await screen.findByText('1d1h ahead')).toHaveClass('text-warning');
    unmount();

    getContactAnalytics.mockResolvedValue(
      createAnalytics(contact, {
        clock: { offset_seconds: -4, measured_at: 1_700_000_000, state: 'in_sync' },
      })
    );
    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);
    expect(await screen.findByText('In sync')).not.toHaveClass('text-warning');
  });

  it('shows no clock row without a reading', async () => {
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    await screen.findByLabelText('Notes');
    expect(screen.queryByText('Clock')).not.toBeInTheDocument();
  });

  it('shows the auto-detected power source and saves an override', async () => {
    const user = userEvent.setup();
    const contact = createContact({ name: 'DTIS | NL AMS | 1018WS' });
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    const select = await screen.findByLabelText('Power source');
    expect(select).toHaveValue('');
    expect(
      screen.getByRole('option', { name: 'Auto (from name): Solar + battery' })
    ).toBeInTheDocument();

    await user.selectOptions(select, 'mains');
    await waitFor(() =>
      expect(updateContactAnnotations).toHaveBeenCalledWith(contact.public_key, {
        power_source: 'mains',
      })
    );

    await user.selectOptions(select, '');
    await waitFor(() =>
      expect(updateContactAnnotations).toHaveBeenLastCalledWith(contact.public_key, {
        power_source: null,
      })
    );
  });

  it('saves and clears a vessel type', async () => {
    const user = userEvent.setup();
    const contact = createContact({ name: 'Boat' });
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    const select = await screen.findByLabelText('Vessel type');
    expect(select).toHaveValue('');

    await user.selectOptions(select, 'sailing');
    await waitFor(() =>
      expect(updateContactAnnotations).toHaveBeenCalledWith(contact.public_key, {
        vessel_type: 'sailing',
      })
    );

    await user.selectOptions(select, '');
    await waitFor(() =>
      expect(updateContactAnnotations).toHaveBeenLastCalledWith(contact.public_key, {
        vessel_type: null,
      })
    );
  });

  it('lists stored positions from the location history, newest first', async () => {
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));
    vi.mocked(api.contactLocationHistory).mockResolvedValueOnce([
      { lat: 52.3821, lon: 6.6611, first_seen: 1_700_000_500, last_seen: 1_700_000_900 },
      { lat: 52.1, lon: 4.3, first_seen: 1_700_000_000, last_seen: 1_700_000_100 },
    ]);

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    const section = await screen.findByTestId('contact-positions');
    expect(api.contactLocationHistory).toHaveBeenCalledWith(contact.public_key);
    expect(section).toHaveTextContent('Positions');
    const text = section.textContent ?? '';
    expect(text.indexOf('52.3821, 6.6611')).toBeGreaterThan(-1);
    expect(text.indexOf('52.3821, 6.6611')).toBeLessThan(text.indexOf('52.1000, 4.3000'));
  });

  it('offers the Reach forecast on a contact with a position, and hides it without one', async () => {
    const located = createContact({ lat: 52.3821, lon: 6.6611 });
    getContactAnalytics.mockResolvedValue(createAnalytics(located));
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    const { unmount } = render(<ContactInfoPane {...baseProps} contactKey={located.public_key} />);
    const button = await screen.findByTestId('contact-reach-forecast');
    button.click();
    expect(openSpy).toHaveBeenCalledTimes(1);
    const url = String(openSpy.mock.calls[0][0]);
    expect(url).toContain('?reach=1,52.3821,6.6611,');
    expect(url.endsWith('#map')).toBe(true);
    openSpy.mockRestore();
    unmount();

    const unlocated = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(unlocated));
    render(<ContactInfoPane {...baseProps} contactKey={unlocated.public_key} />);
    await screen.findByLabelText('Notes');
    expect(screen.queryByTestId('contact-reach-forecast')).not.toBeInTheDocument();
  });

  it('shows no Positions section without stored positions', async () => {
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    await screen.findByLabelText('Notes');
    expect(screen.queryByTestId('contact-positions')).not.toBeInTheDocument();
  });

  const radio2Byte = {
    public_key: 'CC'.repeat(32),
    name: 'Me',
    lat: 0,
    lon: 0,
    path_hash_mode: 1,
    path_hash_mode_supported: true,
  } as RadioConfig;
  const advertPath = (path: string) => ({
    path,
    path_len: 1,
    next_hop: path,
    first_seen: 1_700_000_000,
    last_seen: 1_700_000_100,
    heard_count: 1,
  });
  const narrowMarker = () => screen.queryByRole('img', { name: /byte path hashes/ });

  it('marks a node whose adverts use fewer hash bytes than our radio', async () => {
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(
      createAnalytics(contact, { advert_paths: [advertPath('ab')] })
    );
    render(<ContactInfoPane {...baseProps} config={radio2Byte} contactKey={contact.public_key} />);
    await screen.findByLabelText('Notes');
    expect(screen.getByText('Hop width')).toBeInTheDocument();
    expect(narrowMarker()).toBeInTheDocument();
  });

  it.each([
    ['as wide as ours', [advertPath('abcd')], radio2Byte],
    ['unknown', [], radio2Byte],
    ['not comparable, ours unreadable', [advertPath('ab')], null],
  ])('gives no marker when the width is %s', async (_case, paths, config) => {
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(contact, { advert_paths: paths }));
    render(<ContactInfoPane {...baseProps} config={config} contactKey={contact.public_key} />);
    await screen.findByLabelText('Notes');
    expect(narrowMarker()).not.toBeInTheDocument();
  });

  const routed = (mode: number) =>
    createContact({
      direct_path: 'aa'.repeat(mode + 1),
      direct_path_len: 1,
      direct_path_hash_mode: mode,
    });
  const renderRow = async (contact: Contact, paths: ReturnType<typeof advertPath>[]) => {
    getContactAnalytics.mockResolvedValue(createAnalytics(contact, { advert_paths: paths }));
    render(<ContactInfoPane {...baseProps} config={radio2Byte} contactKey={contact.public_key} />);
    await screen.findByLabelText('Notes');
    return screen.getByText('Hop width').parentElement!;
  };

  it('names both widths when route and adverts differ, and marks the narrow adverts', async () => {
    const row = await renderRow(routed(2), [advertPath('ab')]);
    expect(row).toHaveTextContent('route: 3-byte, adverts: 1-byte');
    expect(narrowMarker()).toBeInTheDocument();
  });

  it('names both widths without a marker when only the route is narrower', async () => {
    const row = await renderRow(routed(0), [advertPath('abcdef')]);
    expect(row).toHaveTextContent('route: 1-byte, adverts: 3-byte');
    expect(narrowMarker()).not.toBeInTheDocument();
  });

  it.each([
    ['route and adverts agree', routed(1), [advertPath('abcd')]],
    ['only the route is known', routed(1), []],
    ['only the adverts are known', createContact({ direct_path_len: -1 }), [advertPath('abcd')]],
    ['the route is direct, so it has no hop IDs', createContact(), [advertPath('abcd')]],
  ])('shows one width when %s', async (_case, contact, paths) => {
    const row = await renderRow(contact, paths);
    expect(row).toHaveTextContent('2-byte IDs');
    expect(row).not.toHaveTextContent('route:');
  });

  it('asks for route suggestions for companions only', async () => {
    const companion = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(companion));
    const { unmount } = render(
      <ContactInfoPane {...baseProps} contactKey={companion.public_key} />
    );
    await screen.findByLabelText('Notes');
    // The section fetches from its own mount effect, which can flush after Notes appears.
    await waitFor(() =>
      expect(api.contactRouteSuggestions).toHaveBeenCalledWith(companion.public_key)
    );
    unmount();

    vi.mocked(api.contactRouteSuggestions).mockClear();
    const repeater = createContact({ public_key: 'BB'.repeat(32), type: 2 });
    getContactAnalytics.mockResolvedValue(createAnalytics(repeater));
    render(
      <ContactInfoPane {...baseProps} contacts={[repeater]} contactKey={repeater.public_key} />
    );
    await screen.findByLabelText('Notes');
    expect(api.contactRouteSuggestions).not.toHaveBeenCalled();
  });

  it('offers analyzer name resolution for an unnamed full-key contact and applies the answer', async () => {
    const user = userEvent.setup();
    const contact = createContact({ name: '', last_advert: null });
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    const button = await screen.findByRole('button', { name: 'Resolve name from analyzer' });
    await user.click(button);

    await waitFor(() => expect(api.resolveContactName).toHaveBeenCalledWith(contact.public_key));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Name resolved from external_map: Dir Node')
    );
  });

  it('does not offer name resolution for a named contact', async () => {
    const contact = createContact({ name: 'Alice' });
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    await screen.findByLabelText('Notes');
    expect(
      screen.queryByRole('button', { name: 'Resolve name from analyzer' })
    ).not.toBeInTheDocument();
  });
  it("offers the radio's own key as owner and saves it", async () => {
    const user = userEvent.setup();
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));
    const ownKey = 'CD'.repeat(32);

    render(
      <ContactInfoPane
        {...baseProps}
        config={{ public_key: ownKey } as RadioConfig}
        contactKey={contact.public_key}
      />
    );

    await screen.findByLabelText('Notes');
    await user.click(screen.getByRole('button', { name: "Use my radio's key" }));
    await screen.findByText('Your radio (listed under Owned in the sidebar)');
    await user.click(screen.getByRole('button', { name: 'Save owner' }));

    await waitFor(() =>
      expect(updateContactAnnotations).toHaveBeenCalledWith(contact.public_key, {
        owner_key: ownKey.toLowerCase(),
      })
    );
  });
  it('lists owned nodes (reverse owner link)', async () => {
    const owner = createContact({ public_key: 'AA'.repeat(32), name: 'Companion' });
    const owned = createContact({
      public_key: 'BB'.repeat(32),
      name: 'MyRepeater',
      owner_key: owner.public_key,
    });
    getContactAnalytics.mockResolvedValue(createAnalytics(owner));

    render(
      <ContactInfoPane {...baseProps} contactKey={owner.public_key} contacts={[owner, owned]} />
    );

    expect(await screen.findByText('MyRepeater')).toBeInTheDocument();
  });

  it('shows hop width when contact has a stored path hash mode', async () => {
    const contact = createContact({ direct_path_hash_mode: 1, direct_path_len: 1 });
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    await screen.findByText(contact.public_key);
    await waitFor(() => {
      expect(screen.getByText('Hop width')).toBeInTheDocument();
      expect(screen.getByText('2-byte IDs')).toBeInTheDocument();
    });
  });

  it('shows a "Look up on analyzer" action for a full-key contact and opens the site', async () => {
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    render(
      <ContactInfoPane
        {...baseProps}
        contactKey={contact.public_key}
        analyzerSites={[
          { name: 'mc-radar', node_url_template: 'https://mc-radar.woodwar.com/node/{pubkey}' },
        ]}
      />
    );

    const button = await screen.findByText('Look up on mc-radar');
    button.click();
    expect(openSpy).toHaveBeenCalledWith(
      `https://mc-radar.woodwar.com/node/${contact.public_key}`,
      '_blank',
      'noopener,noreferrer'
    );
    openSpy.mockRestore();
  });

  it('offers a triangulator link-out with the node prefix, without analyzer sites', async () => {
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    const button = await screen.findByText('Triangulate on triangulator.dutchmeshcore.nl');
    button.click();
    expect(openSpy).toHaveBeenCalledWith(
      `https://triangulator.dutchmeshcore.nl/?prefixes=${contact.public_key.slice(0, 6).toLowerCase()}`,
      '_blank',
      'noopener,noreferrer'
    );
    openSpy.mockRestore();
  });

  it('hides the analyzer lookup for a prefix-only contact', async () => {
    const contact = createContact({ public_key: 'aa'.repeat(6) }); // 12 hex = prefix only
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(
      <ContactInfoPane
        {...baseProps}
        contactKey={contact.public_key}
        analyzerSites={[
          { name: 'mc-radar', node_url_template: 'https://mc-radar.woodwar.com/node/{pubkey}' },
        ]}
      />
    );

    await screen.findByText(contact.public_key);
    expect(screen.queryByText('Look up on mc-radar')).not.toBeInTheDocument();
  });

  it('hides the analyzer lookup when no sites are configured', async () => {
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    await screen.findByText(contact.public_key);
    expect(screen.queryByText(/Look up on/)).not.toBeInTheDocument();
  });

  it('does not show hop width for flood-routed contacts', async () => {
    const contact = createContact({ direct_path_len: -1, direct_path_hash_mode: -1 });
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    await screen.findByText('Alice');
    await waitFor(() => {
      expect(screen.queryByText('Hop width')).not.toBeInTheDocument();
      expect(screen.getByText('Flood')).toBeInTheDocument();
    });
  });

  it('shows forced routing override and learned route separately', async () => {
    const contact = createContact({
      direct_path_len: 1,
      direct_path_hash_mode: 0,
      route_override_path: 'ae92f13e',
      route_override_len: 2,
      route_override_hash_mode: 1,
    });
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    await screen.findByText('Alice');
    await waitFor(() => {
      expect(screen.getByText('Routing')).toBeInTheDocument();
      expect(screen.getByText('(forced)')).toBeInTheDocument();
      expect(screen.getByText('Learned route')).toBeInTheDocument();
      expect(screen.getByText('1 hop')).toBeInTheDocument();
    });
  });

  it('loads name-only channel stats and most active channels', async () => {
    getContactAnalytics.mockResolvedValue(
      createAnalytics(null, {
        lookup_type: 'name',
        name: 'Mystery',
        name_first_seen_at: 1_699_999_000,
        channel_message_count: 4,
        most_active_rooms: [
          {
            channel_key: 'ab'.repeat(16),
            channel_name: '#ops',
            message_count: 3,
          },
        ],
        hourly_activity: Array.from({ length: 24 }, (_, index) => ({
          bucket_start: 1_700_000_000 + index * 3600,
          last_24h_count: index === 23 ? 2 : 0,
          last_week_average: index === 23 ? 1.5 : 0,
          all_time_average: index === 23 ? 1.2 : 0,
        })),
        weekly_activity: Array.from({ length: 26 }, (_, index) => ({
          bucket_start: 1_700_000_000 + index * 604800,
          message_count: index === 25 ? 4 : 0,
        })),
      })
    );

    render(<ContactInfoPane {...baseProps} contactKey="name:Mystery" fromChannel />);

    await screen.findByText('Mystery');
    await waitFor(() => {
      expect(getContactAnalytics).toHaveBeenCalledWith(
        { name: 'Mystery' },
        expect.any(AbortSignal)
      );
      expect(screen.getByText('Messages')).toBeInTheDocument();
      expect(screen.getByText('Channel messages')).toBeInTheDocument();
      expect(screen.getByText('4', { selector: 'p' })).toBeInTheDocument();
      expect(screen.getByText('Name first in use')).toBeInTheDocument();
      expect(screen.getByText('Messages per hour')).toBeInTheDocument();
      expect(screen.getByText('Messages per week')).toBeInTheDocument();
      expect(screen.getByText('Most active channels')).toBeInTheDocument();
      expect(screen.getByText('#ops')).toBeInTheDocument();
      expect(
        screen.getByText(/Name-only analytics include channel messages only/i)
      ).toBeInTheDocument();
      expect(screen.getByText(/same sender name/i)).toBeInTheDocument();
      expect(screen.getByText("Search user's messages by name")).toBeInTheDocument();
    });
  });

  it('fires the name search callback from the name-only pane', async () => {
    getContactAnalytics.mockResolvedValue(
      createAnalytics(null, { lookup_type: 'name', name: 'Mystery' })
    );

    render(<ContactInfoPane {...baseProps} contactKey="name:Mystery" fromChannel />);

    const button = await screen.findByRole('button', { name: "Search user's messages by name" });
    button.click();

    expect(baseProps.onSearchMessagesByName).toHaveBeenCalledWith('Mystery');
  });

  it('shows alias note in the channel attribution warning for keyed contacts', async () => {
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(
      createAnalytics(contact, {
        name_history: [
          { name: 'Alice', first_seen: 1000, last_seen: 2000 },
          { name: 'AliceOld', first_seen: 900, last_seen: 999 },
        ],
      })
    );

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} fromChannel />);

    await screen.findByText(contact.public_key);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Also known as' })).toBeInTheDocument();
      expect(
        screen.getByText(
          /may include messages previously attributed under names shown in Also Known As/i
        )
      ).toBeInTheDocument();
      expect(screen.getByText("Search user's messages by key")).toBeInTheDocument();
    });
  });

  it('fires the key search callback from the keyed pane', async () => {
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    const button = await screen.findByRole('button', { name: "Search user's messages by key" });
    button.click();

    expect(baseProps.onSearchMessagesByKey).toHaveBeenCalledWith(contact.public_key);
  });
});

describe('ContactInfoPane group membership (plan 28 item 1.16)', () => {
  beforeEach(() => {
    getContactAnalytics.mockReset();
  });

  it('lists existing groups and toggles this contact into one', async () => {
    const user = userEvent.setup();
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));
    const groups: ContactGroup[] = [
      { id: 'grp-1', name: 'Field Team', contact_keys: [], channel_keys: [] },
    ];
    const onUpdateContactGroups = vi.fn();

    render(
      <ContactInfoPane
        {...baseProps}
        contactKey={contact.public_key}
        contactGroups={groups}
        onUpdateContactGroups={onUpdateContactGroups}
      />
    );

    const checkbox = await screen.findByRole('checkbox', { name: 'Field Team' });
    expect(checkbox).not.toBeChecked();
    await user.click(checkbox);

    expect(onUpdateContactGroups).toHaveBeenCalledWith([
      expect.objectContaining({
        id: 'grp-1',
        contact_keys: [contact.public_key.toLowerCase()],
      }),
    ]);
  });

  it('shows an already-grouped contact as checked and removes it on uncheck', async () => {
    const user = userEvent.setup();
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));
    const groups: ContactGroup[] = [
      {
        id: 'grp-1',
        name: 'Field Team',
        contact_keys: [contact.public_key.toLowerCase()],
        channel_keys: [],
      },
    ];
    const onUpdateContactGroups = vi.fn();

    render(
      <ContactInfoPane
        {...baseProps}
        contactKey={contact.public_key}
        contactGroups={groups}
        onUpdateContactGroups={onUpdateContactGroups}
      />
    );

    const checkbox = await screen.findByRole('checkbox', { name: 'Field Team' });
    expect(checkbox).toBeChecked();
    await user.click(checkbox);

    expect(onUpdateContactGroups).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'grp-1', contact_keys: [] }),
    ]);
  });

  it('creates a new group and adds this contact to it in one step', async () => {
    const user = userEvent.setup();
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));
    const onUpdateContactGroups = vi.fn();

    render(
      <ContactInfoPane
        {...baseProps}
        contactKey={contact.public_key}
        contactGroups={[]}
        onUpdateContactGroups={onUpdateContactGroups}
      />
    );

    const input = await screen.findByPlaceholderText('New group name');
    await user.type(input, 'Night Shift');
    await user.click(screen.getByRole('button', { name: 'Create & add' }));

    expect(onUpdateContactGroups).toHaveBeenCalledWith([
      expect.objectContaining({
        name: 'Night Shift',
        contact_keys: [contact.public_key.toLowerCase()],
      }),
    ]);
  });

  it('hides the Groups section when contactGroups is not supplied', async () => {
    const contact = createContact();
    getContactAnalytics.mockResolvedValue(createAnalytics(contact));

    render(<ContactInfoPane {...baseProps} contactKey={contact.public_key} />);

    await screen.findByText(contact.public_key);
    expect(screen.queryByText('Groups')).not.toBeInTheDocument();
  });
});

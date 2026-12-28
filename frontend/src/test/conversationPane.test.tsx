import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ConversationPane } from '../components/ConversationPane';
import type { Channel, Contact, Conversation, HealthStatus, Message, RadioConfig } from '../types';
import type { RawPacketStatsSessionState } from '../utils/rawPacketStats';

const mocks = vi.hoisted(() => ({
  messageList: vi.fn(() => <div data-testid="message-list" />),
}));

vi.mock('../components/ChatHeader', () => ({
  ChatHeader: () => <div data-testid="chat-header" />,
}));

vi.mock('../components/MessageList', () => ({
  MessageList: mocks.messageList,
}));

vi.mock('../components/MessageInput', () => ({
  MessageInput: React.forwardRef((_props, ref) => {
    React.useImperativeHandle(ref, () => ({ appendText: vi.fn() }));
    const [draft, setDraft] = React.useState('');
    return (
      <input
        data-testid="message-input"
        aria-label="Message draft"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
    );
  }),
}));

vi.mock('../components/RawPacketList', () => ({
  RawPacketList: () => <div data-testid="raw-packet-list" />,
}));

vi.mock('../components/RepeaterDashboard', () => ({
  RepeaterDashboard: ({ notice }: { notice?: React.ReactNode }) => (
    <div data-testid="repeater-dashboard">{notice}</div>
  ),
}));

vi.mock('../components/ContactInfoView', () => ({
  ContactInfoView: ({ publicKey }: { publicKey: string }) => (
    <div data-testid="contact-info-view" data-public-key={publicKey} />
  ),
}));

// useIsMobile reads window.matchMedia. The standalone repeater/room dashboards
// only render on mobile now (desktop converges to ContactInfoView), so the
// suite defaults to a mobile viewport and opts specific tests into desktop.
function setViewport(isMobile: boolean) {
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: isMobile,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

// Stands in for the real panel's per-room login cache, which outlives a remount.
const authenticatedRooms = new Set<string>();

vi.mock('../components/repeater/SensorDashboardBody', () => ({
  SensorDashboardBody: () => <div data-testid="sensor-dashboard-body" />,
}));

vi.mock('../components/RoomServerPanel', () => ({
  RoomServerPanel: ({
    contact,
    onAuthenticatedChange,
  }: {
    contact: Contact;
    onAuthenticatedChange?: (value: boolean) => void;
  }) => {
    // Mirrors the real panel: login state is read once, when the component mounts.
    const [mountedFor] = React.useState(contact.public_key);
    // Also like the real panel: the cached login is restored on mount and
    // reported to the parent from an effect.
    const [authenticated, setAuthenticated] = React.useState(() =>
      authenticatedRooms.has(contact.public_key)
    );
    React.useEffect(() => {
      onAuthenticatedChange?.(authenticated);
    }, [authenticated, onAuthenticatedChange]);
    return (
      <div>
        <div data-testid="room-server-panel" data-mounted-for={mountedFor} />
        <button
          type="button"
          onClick={() => {
            authenticatedRooms.add(contact.public_key);
            setAuthenticated(true);
          }}
        >
          Authenticate room
        </button>
      </div>
    );
  },
}));

vi.mock('../components/ChannelUnreadSummaryBanner', () => ({
  ChannelUnreadSummaryBanner: ({ after }: { after: number }) => (
    <div data-testid="unread-summary-banner" data-after={after} />
  ),
}));

vi.mock('../components/MapView', () => ({
  MapView: () => <div data-testid="map-view" />,
}));

vi.mock('../components/VisualizerView', () => ({
  VisualizerView: () => <div data-testid="visualizer-view" />,
}));

vi.mock('../components/TracePane', () => ({
  TracePane: () => <div data-testid="trace-pane" />,
}));

const config: RadioConfig = {
  public_key: 'aa'.repeat(32),
  name: 'Radio',
  lat: 1,
  lon: 2,
  tx_power: 17,
  max_tx_power: 22,
  radio: { freq: 910.525, bw: 62.5, sf: 7, cr: 5 },
  path_hash_mode: 0,
  path_hash_mode_supported: true,
};

const health: HealthStatus = {
  status: 'ok',
  radio_connected: true,
  radio_initializing: false,
  connection_info: 'serial',
  database_size_mb: 1,
  oldest_undecrypted_timestamp: null,
  fanout_statuses: {},
};

const channel: Channel = {
  key: '8B3387E9C5CDEA6AC9E5EDBAA115CD72',
  name: 'Public',
  is_hashtag: false,
  on_radio: false,
  last_read_at: null,
  favorite: false,
  muted: false,
};

const message: Message = {
  id: 1,
  type: 'CHAN',
  conversation_key: channel.key,
  text: 'hello',
  sender_timestamp: 1700000000,
  received_at: 1700000001,
  paths: null,
  txt_type: 0,
  signature: null,
  sender_key: null,
  outgoing: false,
  acked: 0,
  sender_name: null,
};

const rawPacketStatsSession: RawPacketStatsSessionState = {
  sessionStartedAt: 1_700_000_000_000,
  totalObservedPackets: 0,
  trimmedObservationCount: 0,
  observations: [],
};

function createProps(overrides: Partial<React.ComponentProps<typeof ConversationPane>> = {}) {
  return {
    activeConversation: null as Conversation | null,
    contacts: [] as Contact[],
    channels: [channel],
    rawPackets: [],
    rawPacketStatsSession,
    config,
    health,
    notificationsSupported: true,
    notificationsEnabled: false,
    notificationsPermission: 'granted' as const,
    messages: [message],
    messagesLoading: false,
    loadingOlder: false,
    hasOlderMessages: false,
    unreadMarkerMessageId: undefined,
    targetMessageId: null,
    hasNewerMessages: false,
    loadingNewer: false,
    messageInputRef: { current: null },
    onTrace: vi.fn(async () => {}),
    onRunTracePath: vi.fn(async () => ({ path_len: 0, timeout_seconds: 5, nodes: [] })),
    onPathDiscovery: vi.fn(async () => {
      throw new Error('unused');
    }),
    onToggleFavorite: vi.fn(async () => {}),
    onToggleMute: vi.fn(async () => {}),
    onDeleteContact: vi.fn(async () => {}),
    onDeleteChannel: vi.fn(async () => {}),
    onSetChannelFloodScopeOverride: vi.fn(async () => true),
    onSetContactFloodScopeOverride: vi.fn(async () => true),
    onSelectConversation: vi.fn(),
    onOpenContactInfo: vi.fn(),
    onOpenChannelInfo: vi.fn(),
    onSenderClick: vi.fn(),
    onLoadOlder: vi.fn(async () => {}),
    onResendChannelMessage: vi.fn(async () => {}),
    onTargetReached: vi.fn(),
    onLoadNewer: vi.fn(async () => {}),
    onLoadAround: vi.fn(async () => true),
    onJumpToBottom: vi.fn(),
    onDismissUnreadMarker: vi.fn(),
    onSendMessage: vi.fn(async () => {}),
    onToggleNotifications: vi.fn(),
    trackedTelemetryRepeaters: [],
    onToggleTrackedTelemetry: vi.fn(async () => {}),
    ...overrides,
  };
}

describe('ConversationPane', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authenticatedRooms.clear();
    mocks.messageList.mockImplementation(() => <div data-testid="message-list" />);
    // Standalone dashboards render on mobile; desktop convergence tests opt out.
    setViewport(true);
  });

  it('clears the previous conversation draft when switching conversations', () => {
    const firstConversation: Conversation = {
      type: 'channel',
      id: channel.key,
      name: channel.name,
    };
    const secondConversation: Conversation = {
      type: 'channel',
      id: '11'.repeat(16),
      name: 'Operations',
    };
    const { rerender } = render(
      <ConversationPane {...createProps({ activeConversation: firstConversation })} />
    );

    fireEvent.change(screen.getByLabelText('Message draft'), {
      target: { value: 'message intended for Public' },
    });
    expect(screen.getByLabelText('Message draft')).toHaveValue('message intended for Public');

    rerender(<ConversationPane {...createProps({ activeConversation: secondConversation })} />);

    expect(screen.getByLabelText('Message draft')).toHaveValue('');
  });

  it('shows the unread summary banner for a channel without colliding keys', () => {
    // The message list is keyed by the conversation id. A sibling with the same
    // key breaks reconciliation: React mounts it again on every render (one
    // summary request each time) and leaves a stale copy in the DOM.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const conversation: Conversation = { type: 'channel', id: channel.key, name: channel.name };
      const { rerender } = render(
        <ConversationPane
          {...createProps({ activeConversation: conversation, unreadSummaryAfter: 1700000000 })}
        />
      );
      rerender(
        <ConversationPane
          {...createProps({ activeConversation: conversation, unreadSummaryAfter: 1700000000 })}
        />
      );

      expect(screen.getAllByTestId('unread-summary-banner')).toHaveLength(1);
      const sameKey = consoleError.mock.calls.filter((call) =>
        String(call[0]).includes('two children with the same key')
      );
      expect(sameKey).toHaveLength(0);
    } finally {
      consoleError.mockRestore();
    }
  });

  it('shows no unread summary banner when no boundary is supplied', () => {
    render(
      <ConversationPane
        {...createProps({
          activeConversation: { type: 'channel', id: channel.key, name: channel.name },
        })}
      />
    );

    expect(screen.queryByTestId('unread-summary-banner')).toBeNull();
  });

  it('renders the empty state when no conversation is active', () => {
    render(<ConversationPane {...createProps()} />);

    expect(screen.getByText('Select a conversation or start a new one')).toBeInTheDocument();
  });

  it.each([true, false])(
    'keeps the chat for sensor contacts and adds the sensor dashboard panel (mobile=%s)',
    async (mobile) => {
      setViewport(mobile);
      render(
        <ConversationPane
          {...createProps({
            activeConversation: { type: 'contact', id: '5e'.repeat(32), name: 'Garden sensor' },
            contacts: [
              {
                public_key: '5e'.repeat(32),
                name: 'Garden sensor',
                type: 4,
                flags: 0,
                direct_path: null,
                direct_path_len: 0,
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
              },
            ],
          })}
        />
      );

      // Sensor alerts arrive as plain DMs: the message list must stay.
      expect(await screen.findByTestId('message-list')).toBeInTheDocument();
      expect(screen.queryByTestId('repeater-dashboard')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Sensor login & dashboard/ })).toBeInTheDocument();
    }
  );

  it('renders repeater dashboard instead of chat chrome for repeater contacts', async () => {
    render(
      <ConversationPane
        {...createProps({
          activeConversation: {
            type: 'contact',
            id: 'bb'.repeat(32),
            name: 'Repeater',
          },
          contacts: [
            {
              public_key: 'bb'.repeat(32),
              name: 'Repeater',
              type: 2,
              flags: 0,
              direct_path: null,
              direct_path_len: 0,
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
            },
          ],
        })}
      />
    );

    expect(await screen.findByTestId('repeater-dashboard')).toBeInTheDocument();
    expect(screen.queryByTestId('message-list')).not.toBeInTheDocument();
  });

  it('converges a desktop repeater contact onto the full-page contact info view', async () => {
    setViewport(false);
    render(
      <ConversationPane
        {...createProps({
          activeConversation: { type: 'contact', id: 'bb'.repeat(32), name: 'Repeater' },
          contacts: [
            {
              public_key: 'bb'.repeat(32),
              name: 'Repeater',
              type: 2,
              flags: 0,
              direct_path: null,
              direct_path_len: 0,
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
            },
          ],
        })}
      />
    );

    expect(await screen.findByTestId('contact-info-view')).toBeInTheDocument();
    expect(screen.queryByTestId('repeater-dashboard')).not.toBeInTheDocument();
  });

  it('renders the full-page contact info view for the contact-info route', async () => {
    render(
      <ConversationPane
        {...createProps({
          activeConversation: { type: 'contact-info', id: 'ee'.repeat(32), name: 'Alice' },
        })}
      />
    );

    const view = await screen.findByTestId('contact-info-view');
    expect(view).toHaveAttribute('data-public-key', 'ee'.repeat(32));
    expect(screen.queryByTestId('message-list')).not.toBeInTheDocument();
  });

  it('renders chat chrome for normal channel conversations', async () => {
    render(
      <ConversationPane
        {...createProps({
          activeConversation: {
            type: 'channel',
            id: channel.key,
            name: channel.name,
          },
        })}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('chat-header')).toBeInTheDocument();
      expect(screen.getByTestId('message-list')).toBeInTheDocument();
      expect(screen.getByTestId('message-input')).toBeInTheDocument();
    });
  });

  it('renders the trace tool pane for trace conversations', () => {
    render(
      <ConversationPane
        {...createProps({
          activeConversation: {
            type: 'trace',
            id: 'trace',
            name: 'Trace',
          },
        })}
      />
    );

    expect(screen.getByTestId('trace-pane')).toBeInTheDocument();
    expect(screen.queryByTestId('message-list')).not.toBeInTheDocument();
  });

  it('gates room chat behind room login controls until authenticated', async () => {
    render(
      <ConversationPane
        {...createProps({
          activeConversation: {
            type: 'contact',
            id: 'cc'.repeat(32),
            name: 'Ops Board',
          },
          contacts: [
            {
              public_key: 'cc'.repeat(32),
              name: 'Ops Board',
              type: 3,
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
            },
          ],
        })}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('room-server-panel')).toBeInTheDocument();
      expect(screen.getByTestId('chat-header')).toBeInTheDocument();
    });

    expect(screen.queryByTestId('message-list')).not.toBeInTheDocument();
    expect(screen.queryByTestId('message-input')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Authenticate room' }));

    await waitFor(() => {
      expect(screen.getByTestId('message-list')).toBeInTheDocument();
      expect(screen.getByTestId('message-input')).toBeInTheDocument();
    });
  });

  it('keeps a desktop room contact on the chat view, not the full-page contact info', async () => {
    // Regression: PR #151 diverted rooms to the full-page contact-info view on
    // desktop, which has no message composer or favorite star. A room is a group
    // chat and must render the chat path (login panel + composer) on desktop too.
    setViewport(false);
    render(
      <ConversationPane
        {...createProps({
          activeConversation: {
            type: 'contact',
            id: 'cc'.repeat(32),
            name: 'Ops Board',
          },
          contacts: [
            {
              public_key: 'cc'.repeat(32),
              name: 'Ops Board',
              type: 3,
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
            },
          ],
        })}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('room-server-panel')).toBeInTheDocument();
      expect(screen.getByTestId('chat-header')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('contact-info-view')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Authenticate room' }));

    await waitFor(() => {
      expect(screen.getByTestId('message-input')).toBeInTheDocument();
    });
  });

  it('remounts the room panel when switching between room servers', async () => {
    const roomA = 'cc'.repeat(32);
    const roomB = 'dd'.repeat(32);
    const contacts: Contact[] = [
      {
        public_key: roomA,
        name: 'Ops Board',
        type: 3,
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
      },
      {
        public_key: roomB,
        name: 'Field Board',
        type: 3,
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
      },
    ];

    const { rerender } = render(
      <ConversationPane
        {...createProps({
          activeConversation: { type: 'contact', id: roomA, name: 'Ops Board' },
          contacts,
        })}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('room-server-panel')).toHaveAttribute('data-mounted-for', roomA);
    });

    rerender(
      <ConversationPane
        {...createProps({
          activeConversation: { type: 'contact', id: roomB, name: 'Field Board' },
          contacts,
        })}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('room-server-panel')).toHaveAttribute('data-mounted-for', roomB);
    });
  });

  it('shows the room chat again when returning to a room that is logged in', async () => {
    // The parent reset its login gate from an effect keyed on the conversation.
    // That effect runs after the remounted panel has reported its cached login,
    // so the chat stayed hidden until a page reload.
    const room = 'cc'.repeat(32);
    const contacts: Contact[] = [
      {
        public_key: room,
        name: 'Ops Board',
        type: 3,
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
      },
    ];
    const roomConversation = { type: 'contact', id: room, name: 'Ops Board' } as const;

    const { rerender } = render(
      <ConversationPane {...createProps({ activeConversation: roomConversation, contacts })} />
    );
    await waitFor(() => expect(screen.getByTestId('room-server-panel')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Authenticate room' }));
    await waitFor(() => expect(screen.getByTestId('message-input')).toBeInTheDocument());

    rerender(
      <ConversationPane
        {...createProps({
          activeConversation: { type: 'channel', id: 'AA'.repeat(16), name: 'Public' },
          contacts,
        })}
      />
    );
    await waitFor(() => expect(screen.queryByTestId('room-server-panel')).not.toBeInTheDocument());

    rerender(
      <ConversationPane {...createProps({ activeConversation: roomConversation, contacts })} />
    );
    await waitFor(() => expect(screen.getByTestId('room-server-panel')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId('message-input')).toBeInTheDocument());
  });

  it('does not give the room panel and message list the same React key', async () => {
    // Regression: RoomServerPanel was keyed by the contact's public_key and the
    // sibling MessageList by activeConversation.id, which for a room is that same
    // public_key. Two siblings sharing a key breaks reconciliation and orphans a
    // stale panel in the DOM on every re-render (login, stats fetch, new message).
    // React warns about duplicate sibling keys, so assert it never fires here.
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const room = 'cc'.repeat(32);
    const contacts: Contact[] = [
      {
        public_key: room,
        name: 'Ops Board',
        type: 3,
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
      },
    ];

    render(
      <ConversationPane
        {...createProps({
          activeConversation: { type: 'contact', id: room, name: 'Ops Board' },
          contacts,
        })}
      />
    );

    await waitFor(() => expect(screen.getByTestId('room-server-panel')).toBeInTheDocument());

    // Authenticate so the RoomServerPanel and MessageList render as siblings, the
    // exact arrangement where the duplicate key would collide.
    fireEvent.click(screen.getByRole('button', { name: 'Authenticate room' }));
    await waitFor(() => expect(screen.getByTestId('message-list')).toBeInTheDocument());

    const duplicateKeyWarning = errorSpy.mock.calls.find((args) =>
      args.some((arg) => typeof arg === 'string' && arg.includes('same key'))
    );
    expect(
      duplicateKeyWarning,
      `React warned about a duplicate sibling key: ${JSON.stringify(duplicateKeyWarning)}`
    ).toBeUndefined();
    expect(screen.getAllByTestId('room-server-panel')).toHaveLength(1);

    errorSpy.mockRestore();
  });

  it('passes unread marker props to MessageList only for channel conversations', async () => {
    render(
      <ConversationPane
        {...createProps({
          activeConversation: {
            type: 'channel',
            id: channel.key,
            name: channel.name,
          },
          unreadMarkerMessageId: 4242,
        })}
      />
    );

    await waitFor(() => {
      expect(mocks.messageList).toHaveBeenCalled();
    });

    const channelCallArgs = mocks.messageList.mock.calls[
      mocks.messageList.mock.calls.length - 1
    ] as unknown[] | undefined;
    const channelCall = channelCallArgs?.[0] as Record<string, unknown> | undefined;
    expect(channelCall?.unreadMarkerMessageId).toBe(4242);
    expect(channelCall?.onDismissUnreadMarker).toBeTypeOf('function');

    render(
      <ConversationPane
        {...createProps({
          activeConversation: {
            type: 'contact',
            id: 'cc'.repeat(32),
            name: 'Alice',
          },
          unreadMarkerMessageId: 4242,
        })}
      />
    );

    const contactCallArgs = mocks.messageList.mock.calls[
      mocks.messageList.mock.calls.length - 1
    ] as unknown[] | undefined;
    const contactCall = contactCallArgs?.[0] as Record<string, unknown> | undefined;
    expect(contactCall?.unreadMarkerLastReadAt).toBeUndefined();
    expect(contactCall?.onDismissUnreadMarker).toBeUndefined();
  });

  it('shows a warning but keeps input for full-key contacts without an advert', async () => {
    render(
      <ConversationPane
        {...createProps({
          activeConversation: {
            type: 'contact',
            id: 'cc'.repeat(32),
            name: '[unknown sender]',
          },
          contacts: [
            {
              public_key: 'cc'.repeat(32),
              name: null,
              type: 0,
              flags: 0,
              direct_path: null,
              direct_path_len: -1,
              direct_path_hash_mode: -1,
              last_advert: null,
              lat: null,
              lon: null,
              last_seen: 1700000000,
              on_radio: false,
              favorite: false,
              radio_policy: 'auto',
              last_contacted: 1700000000,
              last_read_at: null,
              first_seen: 1700000000,
            },
          ],
        })}
      />
    );

    expect(screen.getByText(/profile details.*haven't arrived yet/i)).toBeInTheDocument();
    expect(screen.getByTestId('message-input')).toBeInTheDocument();
  });

  it('hides input and shows a read-only warning for prefix-only contacts', async () => {
    render(
      <ConversationPane
        {...createProps({
          activeConversation: {
            type: 'contact',
            id: 'abc123def456',
            name: 'abc123def456',
          },
          contacts: [
            {
              public_key: 'abc123def456',
              name: null,
              type: 0,
              flags: 0,
              direct_path: null,
              direct_path_len: -1,
              direct_path_hash_mode: -1,
              last_advert: null,
              lat: null,
              lon: null,
              last_seen: 1700000000,
              on_radio: false,
              favorite: false,
              radio_policy: 'auto',
              last_contacted: 1700000000,
              last_read_at: null,
              first_seen: 1700000000,
            },
          ],
        })}
      />
    );

    expect(
      screen.getByText(/Sending is disabled until their identity is confirmed/i)
    ).toBeInTheDocument();
    expect(screen.queryByTestId('message-input')).not.toBeInTheDocument();
  });

  it.each([
    ['companion chat', 1, 'message-list'],
    ['repeater page on a phone', 2, 'repeater-dashboard'],
  ])('says on a blocked %s that it is blocked, with Unblock', async (_label, type, pane) => {
    const publicKey = 'ab'.repeat(32);
    const contact = { public_key: publicKey, name: 'Noisy', type } as Contact;
    const onToggleBlockedKey = vi.fn();
    const props = createProps({
      activeConversation: { type: 'contact', id: publicKey, name: 'Noisy' },
      contacts: [contact],
      blockedKeys: [publicKey],
      contactInfoViewProps: { onToggleBlockedKey },
    });
    render(<ConversationPane {...props} />);

    expect(await screen.findByTestId(pane)).toBeInTheDocument();
    expect(screen.getByTestId('contact-blocked-notice')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Unblock' }));
    expect(onToggleBlockedKey).toHaveBeenCalledWith(publicKey);
  });
});

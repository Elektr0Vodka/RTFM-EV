/**
 * Render counts across the real App tree for the live events that arrive on a
 * busy mesh. Each heavy component below is wrapped in a counter that keeps its
 * memo/forwardRef shape, so a memo boundary that an unstable prop defeats shows
 * up here as extra renders.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { writeFileSync } from 'node:fs';
import { Profiler } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const counts: Record<string, number> = {};
  const MEMO = Symbol.for('react.memo');
  const FORWARD_REF = Symbol.for('react.forward_ref');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function counted(name: string, Comp: any): Promise<any> {
    const React = await import('react');
    const bump = () => {
      counts[name] = (counts[name] ?? 0) + 1;
    };
    if (Comp.$$typeof === MEMO) {
      const { appendFileSync } = await import('node:fs');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const compare = (prev: any, next: any) => {
        if (Comp.compare) return Comp.compare(prev, next);
        const changed = Object.keys({ ...prev, ...next }).filter(
          (k) => !Object.is(prev[k], next[k])
        );
        // Set WHY_RENDER to a file path to list the props that broke a memo boundary.
        const why = process.env.WHY_RENDER;
        if (changed.length > 0 && why) appendFileSync(why, `${name} ${changed.join(',')}\n`);
        return changed.length === 0;
      };
      return React.memo(await counted(name, Comp.type), compare);
    }
    if (Comp.$$typeof === FORWARD_REF) {
      const renderFn = Comp.render;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return React.forwardRef((props: any, ref: any) => {
        bump();
        return renderFn(props, ref);
      });
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const Wrapped = (props: any) => {
      bump();
      return Comp(props);
    };
    return Wrapped;
  }
  const bootOrder: string[] = [];
  return { counts, counted, bootOrder, ws: { handlers: null as null | Record<string, unknown> } };
});

vi.mock('../useWebSocket', () => ({
  useWebSocket: (handlers: Record<string, unknown>) => {
    mocks.ws.handlers = handlers;
  },
}));
vi.mock('../components/Sidebar', async (orig) => {
  const m = await orig<typeof import('../components/Sidebar')>();
  return { ...m, Sidebar: await mocks.counted('Sidebar', m.Sidebar) };
});
vi.mock('../components/sidebar/RailToolGroups', async (orig) => {
  const m = await orig<typeof import('../components/sidebar/RailToolGroups')>();
  return { ...m, RailToolGroups: await mocks.counted('RailToolGroups', m.RailToolGroups) };
});
vi.mock('../components/StatusBar', async (orig) => {
  const m = await orig<typeof import('../components/StatusBar')>();
  return { ...m, StatusBar: await mocks.counted('StatusBar', m.StatusBar) };
});
vi.mock('../components/ChatHeader', async (orig) => {
  const m = await orig<typeof import('../components/ChatHeader')>();
  return { ...m, ChatHeader: await mocks.counted('ChatHeader', m.ChatHeader) };
});
vi.mock('../components/ConversationPane', async (orig) => {
  const m = await orig<typeof import('../components/ConversationPane')>();
  return { ...m, ConversationPane: await mocks.counted('ConversationPane', m.ConversationPane) };
});
vi.mock('../components/MessageList', async (orig) => {
  const m = await orig<typeof import('../components/MessageList')>();
  return { ...m, MessageList: await mocks.counted('MessageList', m.MessageList) };
});
vi.mock('../components/MessageInput', async (orig) => {
  const m = await orig<typeof import('../components/MessageInput')>();
  return { ...m, MessageInput: await mocks.counted('MessageInput', m.MessageInput) };
});
vi.mock('../components/chatlist/ChatListColumn', async (orig) => {
  const m = await orig<typeof import('../components/chatlist/ChatListColumn')>();
  return { ...m, ChatListColumn: await mocks.counted('ChatListColumn', m.ChatListColumn) };
});
vi.mock('../components/chatlist/ChatListRow', async (orig) => {
  const m = await orig<typeof import('../components/chatlist/ChatListRow')>();
  return { ...m, ChatListRow: await mocks.counted('ChatListRow', m.ChatListRow) };
});
// jsdom has no layout: mount the first rows of the chat list the way a screen would.
vi.mock('@tanstack/react-virtual', async (orig) => {
  const m = await orig<typeof import('@tanstack/react-virtual')>();
  const latest = new WeakMap<object, Parameters<typeof m.useVirtualizer>[0]>();
  const useVirtualizer = (opts: Parameters<typeof m.useVirtualizer>[0]) => {
    const real = m.useVirtualizer(opts);
    if (!opts.getItemKey) return real;
    // Patch the instance (it is stable across renders, like the real one).
    latest.set(real, opts);
    real.getVirtualItems = Object.assign(
      () => {
        const o = latest.get(real)!;
        return Array.from({ length: Math.min(o.count, 30) }, (_, index) => ({
          index,
          key: o.getItemKey!(index),
          start: index * 58,
          end: (index + 1) * 58,
          size: 58,
          lane: 0,
        }));
      },
      { updateDeps: real.getVirtualItems.updateDeps }
    );
    return real;
  };
  return { ...m, useVirtualizer };
});
vi.mock('../components/MessageRowActions', async (orig) => {
  const m = await orig<typeof import('../components/MessageRowActions')>();
  return { ...m, MessageRowActions: await mocks.counted('Row', m.MessageRowActions) };
});

const CHANNEL_A = 'A'.repeat(32);
const CHANNEL_B = 'B'.repeat(32);
const CONTACT_COUNT = 2000;
const now = 1_765_000_000;

function contact(i: number) {
  return {
    public_key: i.toString(16).padStart(4, '0').repeat(16),
    name: `Node ${i}`,
    type: 1,
    flags: 0,
    direct_path: null,
    direct_path_len: -1,
    direct_path_hash_mode: 0,
    last_advert: now - i,
    lat: null,
    lon: null,
    last_seen: now - i,
    on_radio: false,
    favorite: false,
    radio_policy: 'auto',
    last_contacted: null,
    last_read_at: null,
    first_seen: now - 10_000,
  };
}
const contacts = Array.from({ length: CONTACT_COUNT }, (_, i) => contact(i));

function channel(key: string, name: string) {
  return {
    key,
    name,
    is_hashtag: false,
    on_radio: false,
    last_read_at: null,
    favorite: false,
    muted: false,
  };
}

let nextId = 1;
function message(channelKey: string, senderIndex: number, text: string) {
  const id = nextId++;
  return {
    id,
    type: 'CHAN' as const,
    conversation_key: channelKey,
    text: `Node ${senderIndex}: ${text}`,
    sender_timestamp: now + id,
    received_at: now + id,
    paths: [{ path: '', received_at: now + id }],
    txt_type: 0,
    signature: null,
    sender_key: null,
    outgoing: false,
    acked: 0,
    sender_name: `Node ${senderIndex}`,
  };
}
// Short enough that new messages land inside the rendered window in jsdom.
const history = Array.from({ length: 8 }, (_, i) => message(CHANNEL_A, i % 10, `hello ${i}`));

function health(tick: number) {
  return {
    status: 'ok',
    radio_connected: true,
    radio_initializing: false,
    connection_info: 'scratch',
    radio_device_info: null,
    radio_stats: { battery_mv: 4000 + tick, uptime_secs: 100 + tick },
    database_size_mb: 1,
    oldest_undecrypted_timestamp: null,
    fanout_statuses: {},
  };
}

vi.mock('../api', () => {
  const known: Record<string, unknown> = {
    getRadioConfig: async () => ({
      public_key: 'ff'.repeat(32),
      name: 'Me',
      lat: 0,
      lon: 0,
      tx_power: 17,
      max_tx_power: 22,
      radio: { freq: 869.6, bw: 62.5, sf: 8, cr: 8 },
      path_hash_mode: 0,
      path_hash_mode_supported: false,
    }),
    getSettings: async () => ({
      max_radio_contacts: 200,
      last_message_times: {},
      known_regions: [],
      blocked_keys: [],
      blocked_names: [],
    }),
    getChannels: async () => [channel(CHANNEL_A, 'Alpha'), channel(CHANNEL_B, 'Bravo')],
    getContacts: async (limit = 1000, offset = 0) => {
      mocks.bootOrder.push('contacts');
      return contacts.slice(offset, offset + limit);
    },
    getUnreads: async () => ({
      counts: {},
      mentions: {},
      last_message_times: {},
      last_read_ats: {},
      first_unread_ids: {},
    }),
    getMessages: async () => history,
    getUndecryptedPacketCount: async () => ({ count: 0 }),
    getRecentPackets: async () => {
      mocks.bootOrder.push('recent-packets');
      return [];
    },
    getHealth: async () => health(0),
  };
  const api = new Proxy(known, {
    get: (target, key: string) => target[key] ?? (async () => []),
  });
  return { api };
});

import { App } from '../App';
import { CHAT_LIST_COLUMN_QUERY } from '../map/controls/breakpoints';
import { setSavedChatListMode } from '../utils/chatListPreference';

interface Sample {
  counts: Record<string, number>;
  commits: number;
  ms: number;
}
const profile = { commits: 0, ms: 0 };
const results: Record<string, Sample> = {};

async function measure(name: string, run: () => Promise<void> | void) {
  for (const key of Object.keys(mocks.counts)) delete mocks.counts[key];
  profile.commits = 0;
  profile.ms = 0;
  await run();
  results[name] = { counts: { ...mocks.counts }, commits: profile.commits, ms: profile.ms };
}

function handler<T extends (...args: never[]) => unknown>(name: string): T {
  return mocks.ws.handlers![name] as T;
}

describe('render counts per live event', () => {
  beforeAll(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('[]', { headers: { 'content-type': 'application/json' } }))
    );
    window.location.hash = `#channel/${CHANNEL_A}/Alpha`;
    // A desktop wide enough for the chat list column (the default setting).
    const original = window.matchMedia;
    vi.stubGlobal('matchMedia', (query: string) => {
      const result = original(query);
      return query === CHAT_LIST_COLUMN_QUERY ? { ...result, matches: true } : result;
    });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    // Set RENDER_COUNTS_OUT to a file path to keep the numbers of a run.
    const out = process.env.RENDER_COUNTS_OUT;
    if (out) writeFileSync(out, JSON.stringify(results, null, 1));
  });

  it('counts renders', async () => {
    render(
      <Profiler
        id="app"
        onRender={(_id, _phase, actual) => {
          profile.commits += 1;
          profile.ms += actual;
        }}
      >
        <App />
      </Profiler>
    );
    await screen.findByText('hello 0', {}, { timeout: 20_000 });
    await act(async () => {
      handler<(h: unknown) => void>('onHealth')(health(0));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 200));
    });

    await measure('a1 raw packets x20', async () => {
      for (let i = 0; i < 20; i++) {
        await act(async () => {
          handler<(p: unknown) => void>('onRawPacket')({
            id: 9000 + i,
            observation_id: 9000 + i,
            timestamp: now + i,
            data: 'aabb',
            payload_type: 'ADVERT',
            snr: 5,
            rssi: -90,
            decrypted: false,
            decrypted_info: null,
          });
        });
      }
    });
    await measure('a2 contact adverts x10', async () => {
      for (let i = 0; i < 10; i++) {
        await act(async () => {
          handler<(c: unknown) => void>('onContact')({
            ...contact(100 + i),
            last_seen: now + 500 + i,
            last_advert: now + 500 + i,
          });
        });
      }
    });
    await measure('b message other chat x10', async () => {
      for (let i = 0; i < 10; i++) {
        await act(async () => {
          handler<(m: unknown) => void>('onMessage')(message(CHANNEL_B, 3, `other ${i}`));
        });
      }
    });
    await measure('c message open chat x10', async () => {
      for (let i = 0; i < 10; i++) {
        await act(async () => {
          handler<(m: unknown) => void>('onMessage')(message(CHANNEL_A, 4, `open ${i}`));
        });
      }
    });
    const input = document.querySelector('main textarea') as HTMLTextAreaElement;
    await measure('d typing x20', async () => {
      for (let i = 1; i <= 20; i++) {
        await act(async () => {
          fireEvent.change(input, { target: { value: 'x'.repeat(i) } });
        });
      }
    });
    await measure('e health x10', async () => {
      for (let i = 1; i <= 10; i++) {
        await act(async () => {
          handler<(h: unknown) => void>('onHealth')(health(i));
        });
      }
    });
    // "Separate column, only with chats": the same boundaries hold with the
    // column on screen and while it is hidden on a tool page.
    await act(async () => setSavedChatListMode('column-chats'));
    await measure('f chats-only: message other chat x10', async () => {
      for (let i = 0; i < 10; i++) {
        await act(async () => {
          handler<(m: unknown) => void>('onMessage')(message(CHANNEL_B, 3, `more ${i}`));
        });
      }
    });
    await act(async () => {
      window.history.pushState(null, '', '#raw');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(screen.getByTestId('chat-list-column').closest('[inert]')).not.toBeNull();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 200));
    });
    await measure('g chats-only hidden: message x10', async () => {
      for (let i = 0; i < 10; i++) {
        await act(async () => {
          handler<(m: unknown) => void>('onMessage')(message(CHANNEL_B, 3, `hidden ${i}`));
        });
      }
    });
    await measure('h chats-only hidden: health x10', async () => {
      for (let i = 11; i <= 20; i++) {
        await act(async () => {
          handler<(h: unknown) => void>('onHealth')(health(i));
        });
      }
    });
    // Collapsed sidebar with group icons: live events redraw the sidebar, not the
    // group icons, and a flyout redraws neither the sidebar nor the page.
    const main = document.querySelector('main');
    await act(async () => {
      fireEvent.keyDown(document.body, { key: '[' });
    });
    await measure('i rail groups: message other chat x10', async () => {
      for (let i = 0; i < 10; i++) {
        await act(async () => {
          handler<(m: unknown) => void>('onMessage')(message(CHANNEL_B, 3, `rail ${i}`));
        });
      }
    });
    await measure('j rail groups: open and close a flyout', async () => {
      const map = screen.getByRole('button', { name: 'Map' });
      await act(async () => {
        fireEvent.click(map);
      });
      expect(screen.getByRole('menu', { name: 'Map' })).toBeInTheDocument();
      await act(async () => {
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
      });
    });
    expect(screen.queryByRole('menu', { name: 'Map' })).toBeNull();
    expect(document.querySelector('main')).toBe(main);
    // Boot: recent packets are not needed for the first screen and load after the contacts.
    expect(mocks.bootOrder.lastIndexOf('contacts')).toBeLessThan(
      mocks.bootOrder.indexOf('recent-packets')
    );
    const counts = (name: string) => results[name].counts;
    // Raw packets live in their own store: no React work on the chat path.
    expect(results['a1 raw packets x20'].commits).toBe(0);
    // Health: the status bar only.
    expect(counts('e health x10').StatusBar).toBe(10);
    expect(counts('e health x10').Sidebar ?? 0).toBe(0);
    expect(counts('e health x10').ChatHeader ?? 0).toBe(0);
    expect(counts('e health x10').MessageList ?? 0).toBe(0);
    // A message in another chat: the sidebar (unread, order), not the open chat.
    expect(counts('b message other chat x10').Sidebar).toBe(10);
    expect(counts('b message other chat x10').MessageList ?? 0).toBe(0);
    expect(counts('b message other chat x10').StatusBar ?? 0).toBe(0);
    // A message in the open chat: the list, never the status bar or the header.
    expect(counts('c message open chat x10').MessageList).toBeGreaterThan(0);
    // ...and per message only the new row, not every visible one.
    expect(counts('c message open chat x10').Row).toBeLessThanOrEqual(10);
    expect(counts('c message open chat x10').StatusBar ?? 0).toBe(0);
    expect(counts('c message open chat x10').ChatHeader ?? 0).toBe(0);
    // Contact updates: never the status bar.
    expect(counts('a2 contact adverts x10').StatusBar ?? 0).toBe(0);
    // The chat list column: a message redraws the column and the rows that
    // changed or moved, not every row on screen; health and typing never.
    expect(screen.getByTestId('chat-list-column')).toBeInTheDocument();
    for (const name of [
      'f chats-only: message other chat x10',
      'g chats-only hidden: message x10',
    ]) {
      expect(counts(name).Sidebar, name).toBe(10);
      expect(counts(name).ChatListColumn ?? 0, name).toBeLessThanOrEqual(20);
      expect(counts(name).ChatListRow ?? 0, name).toBeLessThanOrEqual(10);
      expect(counts(name).StatusBar ?? 0, name).toBe(0);
      expect(counts(name).MessageList ?? 0, name).toBe(0);
    }
    expect(counts('h chats-only hidden: health x10').Sidebar ?? 0).toBe(0);
    expect(counts('h chats-only hidden: health x10').ChatListColumn ?? 0).toBe(0);
    expect(counts('i rail groups: message other chat x10').Sidebar).toBe(10);
    expect(counts('i rail groups: message other chat x10').RailToolGroups ?? 0).toBe(0);
    for (const name of ['Sidebar', 'RailToolGroups', 'ConversationPane', 'StatusBar']) {
      expect(counts('j rail groups: open and close a flyout')[name] ?? 0, name).toBe(0);
    }
    // (The column itself may render twice for an event: once for its props
    // and once when the virtualizer re-reads the reordered rows.)
    expect(counts('b message other chat x10').ChatListColumn).toBeLessThanOrEqual(20);
    // One row per message: the conversation it belongs to.
    expect(counts('b message other chat x10').ChatListRow).toBeLessThanOrEqual(10);
    expect(counts('c message open chat x10').ChatListRow).toBeLessThanOrEqual(10);
    // An advert redraws the row of that contact only, also when the order moves.
    expect(counts('a2 contact adverts x10').ChatListRow).toBeLessThanOrEqual(10);
    expect(counts('e health x10').ChatListColumn ?? 0).toBe(0);
    expect(counts('d typing x20').ChatListColumn ?? 0).toBe(0);
    // Typing stays inside the composer.
    expect(counts('d typing x20').Sidebar ?? 0).toBe(0);
    expect(counts('d typing x20').MessageList ?? 0).toBe(0);
  }, 60_000);
});

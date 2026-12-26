/**
 * "Add as contact" and "Reply" are the only things a user can do with what only an
 * observer heard. On every page that has one: not there with its switch off, there with it
 * on, and the switch of the other changes nothing. The lists of controls in
 * viewpointPages.test.tsx and viewpointChat.test.tsx are with both off.
 */
import type { ComponentProps } from 'react';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConversationPane } from '../components/ConversationPane';
import { ConfirmProvider } from '../components/ui/confirm-dialog';
import { ViewpointMap } from '../components/viewpoint/ViewpointMap';
import { ViewpointNodes } from '../components/viewpoint/ViewpointNodes';
import {
  OWN_SOURCE,
  applyViewpointOverview,
  resetViewpointStore,
  setMergedSource,
  setViewpoint,
} from '../stores/viewpointStore';
import type { Channel, Contact, RadioConfig } from '../types';
import { SHED, lanNode, lanOverview } from './viewpointFixtures';

/** The map without a map: a press on it lands on the node that is said here. */
let pressed = '';
let press: () => void = () => {};
vi.mock('../map/MapSurface', async () => {
  const { useEffect } = await import('react');
  return {
    MapSurface: ({ onReady }: { onReady: (map: unknown) => void }) => {
      useEffect(() => {
        const at = { point: { x: 1, y: 1 } };
        onReady({
          on: (event: string, handler: unknown) => {
            if (event === 'click') press = () => (handler as (e: typeof at) => void)(at);
          },
          queryRenderedFeatures: () => [{ properties: { id: pressed } }],
          getCanvas: () => ({ style: {} }),
        });
      }, [onReady]);
      return null;
    },
  };
});
vi.mock('../map/layers/viewpointLayer', async (original) => ({
  ...(await original<object>()),
  drawViewpoint: () => {},
}));

const NOW = Math.floor(Date.now() / 1000);
const ROOM = 'AA'.repeat(16);
const HILL = 'b1'.repeat(32); // also in our own contacts
const LAKE = 'c4'.repeat(32); // only the observer heard it
const HOME = 'e5'.repeat(32); // our own radio, heard by the observer
const BEFORE = 'f6'.repeat(32); // our own radio, while it is not connected
const contact = { public_key: HILL, name: 'Hill', type: 2, lat: 52.1, lon: 5.2 } as Contact;
const config = { public_key: HOME, name: 'Home', lat: 52, lon: 5 } as RadioConfig;

function answer(path: string): unknown {
  const lan = { data_source: 'lan_observer', more: false, filling: false };
  if (path === '/lan-observers/nodes') {
    const nodes = [HILL, LAKE, HOME, BEFORE].map((key) =>
      lanNode(key, { observer: SHED, last_seen: NOW })
    );
    return { ...lan, nodes };
  }
  if (path === '/lan-observers/links') return { ...lan, links: [] };
  if (path === '/lan-observers/messages') {
    const heard = { data_source: 'lan_observer', observer: SHED, received_at: NOW };
    const message = {
      ...{ data_source: 'lan_observer', hash: '1'.repeat(64), channel_key: ROOM, sender: 'Eve' },
      ...{ text: 'hello', sent_at: NOW, received_at: NOW, own_radio: false },
      reports: [{ ...heard, hops: 1, snr: 1, rssi: -90 }],
    };
    return { ...lan, messages: [message] };
  }
  if (path === '/links' || path === '/messages') return [];
  throw new Error(`No answer for ${path}`);
}

const within24h = { home: { mode: 'auto', lat: null, lon: null, zoom: null } } as const;
const chat = {
  activeConversation: { type: 'channel', id: ROOM, name: '#room' },
  ...{ contacts: [], messages: [], config, health: { radio_connected: true } },
  channels: [{ key: ROOM, name: '#room' } as Channel],
  ...{ onSendMessage: async () => {}, onSelectConversation: () => {} },
} as unknown as ComponentProps<typeof ConversationPane>;

/** What an action would be at is on the page. */
const drawn = {
  list: () => screen.findAllByTestId('viewpoint-node'),
  map: () => screen.findByRole('region', { name: 'Details' }),
  chat: () => screen.findByTestId('viewpoint-message', {}, { timeout: 5000 }),
};
const pages = {
  list: async () => {
    render(
      <ConfirmProvider>
        <ViewpointNodes contacts={[contact]} config={config} onOpenLinkWalk={() => {}} />
      </ConfirmProvider>
    );
    await drawn.list();
  },
  map: async () => {
    render(
      <ConfirmProvider>
        <ViewpointMap
          contacts={[contact]}
          config={config}
          {...within24h}
          onOpenLinkWalk={() => {}}
        />
      </ConfirmProvider>
    );
    await screen.findByText(/^Nodes: 4/);
    pressed = LAKE;
    act(() => press());
    await drawn.map();
  },
  chat: async () => {
    render(
      <ConfirmProvider>
        <ConversationPane {...chat} />
      </ConfirmProvider>
    );
    await drawn.chat();
  },
};

const offered = () =>
  screen
    .queryAllByRole('button')
    .map((button) => button.textContent)
    .filter((name) => name === 'Add as contact' || name === 'Reply');
const allow = (add_contacts: boolean, reply: boolean) =>
  act(() =>
    applyViewpointOverview({
      ...lanOverview({ add_contacts, reply }),
      own_keys: [BEFORE],
    })
  );

beforeEach(() => {
  localStorage.clear();
  resetViewpointStore();
  applyViewpointOverview(lanOverview());
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const path = new URL(input, 'http://app.test/').pathname.replace(/^\/api/, '');
      return new Response(JSON.stringify(answer(path)), {
        headers: { 'Content-Type': 'application/json' },
      });
    })
  );
});
afterEach(() => {
  cleanup();
  resetViewpointStore();
  vi.unstubAllGlobals();
});

describe.each([
  ['one observer', { kind: 'observer', key: SHED }],
  ['Merged', { kind: 'merged' }],
] as const)('through %s', (_name, view) => {
  it.each([
    ['list', 'Add as contact'],
    ['map', 'Add as contact'],
    ['chat', 'Reply'],
  ] as const)('%s: "%s" follows its own switch', async (page, action) => {
    setViewpoint(view);
    await pages[page]();
    expect(offered()).toEqual([]);
    const adds = action === 'Add as contact';
    // The settings are read again, and with them the page: wait for what it shows.
    const shows = (wanted: string[]) =>
      waitFor(async () => {
        await drawn[page]();
        expect(offered()).toEqual(wanted); // once: at the node only the observer heard
      });
    allow(!adds, adds); // the other one
    await shows([]);
    allow(adds, !adds);
    await shows([action]);
    allow(false, false);
    await shows([]);
  });
});

it.each([
  ['one observer', { kind: 'observer', key: SHED }],
  ['Merged', { kind: 'merged' }],
  ['Merged without our own radio', { kind: 'merged' }],
] as const)('through %s: never for a contact or our own radio', async (name, view) => {
  allow(true, true);
  if (name === 'Merged without our own radio') setMergedSource(OWN_SOURCE, false);
  setViewpoint(view);
  await pages.list();
  const rows = screen.getAllByTestId('viewpoint-node');
  expect(rows).toHaveLength(4);
  const having = rows.filter((row) =>
    within(row).queryByRole('button', { name: 'Add as contact' })
  );
  expect(having.map((row) => row.textContent?.includes(LAKE.slice(0, 12)))).toEqual([true]);
  cleanup();
  await pages.map();
  for (const key of [HILL, HOME, BEFORE, LAKE]) {
    pressed = key;
    act(() => press());
    expect(await drawn.map()).toHaveTextContent(key.slice(0, 12));
    expect(offered()).toEqual(key === LAKE ? ['Add as contact'] : []);
  }
});

/**
 * Channels and message search through an observer and in Merged. A stranger wrote what an
 * observer heard, and our own radio may not have it: it is shown as plain text, nothing
 * is looked up for it, and what a user may do with it is off until they turn it on.
 */
import type { ComponentProps } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConversationPane } from '../components/ConversationPane';
import { ConfirmProvider } from '../components/ui/confirm-dialog';
import { Toaster } from '../components/ui/sonner';
import { AddNodeButton } from '../components/viewpoint/AddNodeButton';
import { ViewpointSearch } from '../components/viewpoint/ViewpointSearch';
import {
  OWN_SOURCE,
  applyViewpointOverview,
  resetViewpointStore,
  setMergedSource,
  setViewpoint,
  type Viewpoint,
} from '../stores/viewpointStore';
import type { Channel, Contact, LanMessage, Message, RadioConfig } from '../types';
import { emitLanPacketsEvent } from '../utils/lanObserverEvents';
import { blockedSender, type ViewpointMessage } from '../utils/viewpointChat';
import type { ViewpointNode } from '../utils/viewpointMesh';
import { ATTIC, SHED, lanNode, lanOverview } from './viewpointFixtures';

const NOW = Math.floor(Date.now() / 1000);
const ROOM = 'AA'.repeat(16);
const channel = { key: ROOM, name: '#room' } as Channel;
const NODE = 'c4'.repeat(32);

/** Everything the regular chat would make something of. */
const BAIT =
  'https://example.org/a.png ![x](https://example.org/b.png) @[Home] #newroom ' +
  '52.0907, 5.1214 <img src=https://example.org/c.png> **bold** g:abc123 ' +
  `${'ab'.repeat(32)} geo:52.1,5.1 meshcore://contact/add?name=x`;

function lanMessage(n: number, changes: Partial<LanMessage> = {}): LanMessage {
  const received_at = changes.received_at ?? NOW - n * 10;
  return {
    data_source: 'lan_observer',
    hash: n.toString(16).padStart(64, '0'),
    channel_key: ROOM,
    sender: 'Eve',
    text: `theirs ${n}`,
    sent_at: received_at,
    received_at,
    own_radio: false,
    reports: [SHED].map((observer) => ({
      data_source: 'lan_observer',
      observer,
      received_at,
      hops: 3,
      snr: -4.25,
      rssi: -110,
    })),
    ...changes,
  };
}

const ownMessage = (id: number, changes: Partial<Message> = {}): Message =>
  ({
    id,
    type: 'CHAN',
    conversation_key: ROOM,
    text: `Bob: ours ${id}`,
    sender_timestamp: NOW - id * 10,
    received_at: NOW - id * 10,
    sender_name: 'Bob',
    outgoing: false,
    ...changes,
  }) as Message;

interface Call {
  method: string;
  path: string;
  params: URLSearchParams;
  body: unknown;
}
let calls: Call[];
let theirs: LanMessage[];
let ours: Message[];
/** The switches as the server has them. */
let stored: { add_contacts?: boolean; reply?: boolean };
let refuse: Response | null;

function answer({ method, path, params }: Call): unknown {
  const limit = Number(params.get('limit'));
  if (path === '/lan-observers/messages') {
    const before = params.get('before_ts');
    const found = theirs.filter(
      (m) =>
        m.reports.some(({ observer }) => params.getAll('observer').includes(observer)) &&
        !(params.get('extra') === 'true' && m.own_radio) &&
        (before === null || m.received_at < Number(before))
    );
    return {
      data_source: 'lan_observer',
      messages: found.slice(0, limit),
      more: found.length > limit,
      filling: false,
    };
  }
  if (path === '/messages') {
    const before = params.get('before');
    return ours.filter((m) => before === null || m.received_at < Number(before)).slice(0, limit);
  }
  if (path === '/lan-observers/add-contact' && method === 'POST') {
    if (refuse) return refuse;
    return { public_key: NODE };
  }
  if (path === '/lan-observers') return lanOverview(stored);
  throw new Error(`No answer for ${method} ${path}`);
}

const sent = vi.fn(async () => {});

function chat(changes: Partial<ComponentProps<typeof ConversationPane>> = {}) {
  const props = {
    activeConversation: { type: 'channel', id: ROOM, name: '#room' },
    contacts: [],
    channels: [channel],
    messages: [],
    config: { public_key: 'e5'.repeat(32), name: 'Home' } as RadioConfig,
    health: { radio_connected: true },
    onSendMessage: sent,
    onSelectConversation: () => {},
    linkifyUrls: true,
    showUrlPreviews: true,
    parseCoordinates: true,
    parsePubkeys: true,
    autoAddMentionedChannels: true,
    translateEnabled: true,
    ...changes,
  } as unknown as ComponentProps<typeof ConversationPane>;
  return (
    <ConfirmProvider>
      <ConversationPane {...props} />
    </ConfirmProvider>
  );
}

const rows = () => screen.queryAllByTestId('viewpoint-message');
const texts = () => rows().map((row) => row.querySelector('p')!.textContent);
const loaded = () => screen.findAllByTestId('viewpoint-message', {}, { timeout: 5000 });
const asked = (path: string) => calls.filter((call) => call.path === path);
const box = () => screen.getByRole<HTMLTextAreaElement>('textbox');
const allow = (actions: { add_contacts?: boolean; reply?: boolean }) => {
  stored = actions;
  act(() => applyViewpointOverview(lanOverview(actions)));
};

beforeEach(() => {
  stored = {};
  refuse = null;
  localStorage.clear();
  resetViewpointStore();
  applyViewpointOverview(lanOverview());
  calls = [];
  theirs = [lanMessage(1), lanMessage(3)];
  ours = [ownMessage(2)];
  sent.mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://app.test/');
      const call = {
        method: init?.method ?? 'GET',
        path: url.pathname.replace(/^\/api/, ''),
        params: url.searchParams,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      };
      calls.push(call);
      const found = answer(call);
      if (found instanceof Response) return found;
      return new Response(JSON.stringify(found), {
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

const views: [string, Viewpoint][] = [
  ['one observer', { kind: 'observer', key: SHED }],
  ['Merged', { kind: 'merged' }],
];

/** What may be on these pages, by name. One that is not listed: decide first. */
const CONTROLS = {
  // The box is for the user's own words, and Emoji puts one in it.
  chat: ['Emoji picker', 'Send', '#room'],
  search: ['Words to search for', 'Open channel'],
};
const controls = (root: HTMLElement) =>
  [
    ...root.querySelectorAll<HTMLElement>(
      'button, a, input, select, textarea, [role="button"], [role="link"], [tabindex]'
    ),
  ].map((el) => el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder'));

describe.each(views)('what a stranger wrote, through %s', (_name, view) => {
  const READS = ['/lan-observers/messages', '/messages'];

  function isPlain(container: HTMLElement) {
    const list = screen.getByRole('list', { name: /^(Messages)?$/ });
    expect(list).toHaveTextContent(BAIT.replace(/\s+/g, ' '));
    // Nothing the browser loads, follows or draws by itself.
    const tags = [...list.querySelectorAll('*')].map((el) => el.tagName.toLowerCase());
    expect(new Set(tags)).toEqual(
      new Set(tags.filter((tag) => /^(li|div|p|span|button)$/.test(tag)))
    );
    expect(container.querySelector('img, iframe, video, audio, picture, object')).toBeNull();
    expect(calls.map(({ method }) => method)).toEqual(calls.map(() => 'GET'));
    expect(calls.filter(({ path }) => !READS.includes(path))).toEqual([]);
  }

  it('is plain text in a channel', async () => {
    theirs = [lanMessage(1, { text: BAIT, sender: '<b>Eve</b>' })];
    ours = [];
    setViewpoint(view);
    const { container } = render(chat());
    await loaded();
    isPlain(container);
    const found = controls(container).filter((name) => !name?.startsWith('Message #room'));
    expect(found.filter((name) => !CONTROLS.chat.some((known) => name === known))).toEqual([]);
  });

  it('is plain text in the search', async () => {
    theirs = [lanMessage(1, { text: BAIT })];
    ours = [];
    setViewpoint(view);
    const { container } = render(
      <ViewpointSearch channels={[channel]} contacts={[]} onOpenChannel={() => {}} />
    );
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'example' } });
    await loaded();
    isPlain(container);
    expect(controls(container).filter((name) => !CONTROLS.search.includes(name!))).toEqual([]);
  });
});

describe('a channel', () => {
  it('shows only what one observer heard', async () => {
    theirs = [lanMessage(1), lanMessage(2, { own_radio: true })];
    setViewpoint({ kind: 'observer', key: SHED });
    render(chat());
    await loaded();
    expect(texts()).toEqual(['theirs 2', 'theirs 1']); // the newest at the bottom
    expect(rows()[1]).toHaveTextContent('not heard by your radio');
    expect(rows()[0]).not.toHaveTextContent('not heard by your radio');
    expect(rows()[1]).toHaveTextContent('Heard by: Shed (relays: 3, SNR -4.3 dB)');
    const { params } = asked('/lan-observers/messages')[0];
    expect(params.getAll('observer')).toEqual([SHED]);
    expect(params.get('extra')).toBe('false');
    expect(params.get('channel')).toBe(ROOM);
    expect(asked('/messages')).toEqual([]);
  });

  it('puts ours in between in Merged, in the order of time', async () => {
    setViewpoint({ kind: 'merged' });
    render(chat());
    await loaded();
    expect(texts()).toEqual(['theirs 3', 'ours 2', 'theirs 1']);
    const { params } = asked('/lan-observers/messages')[0];
    expect(params.getAll('observer')).toEqual([ATTIC, SHED]);
    expect(params.get('extra')).toBe('true');
    expect(asked('/messages')[0].params.get('conversation_key')).toBe(ROOM);
  });

  it('leaves ours out when our own radio does not take part', async () => {
    act(() => setMergedSource(OWN_SOURCE, false));
    setViewpoint({ kind: 'merged' });
    render(chat());
    await loaded();
    expect(texts()).toEqual(['theirs 3', 'theirs 1']);
    expect(asked('/messages')).toEqual([]);
  });

  it('hides blocked names, and of our own what the chat hides', async () => {
    theirs = [lanMessage(1), lanMessage(4, { sender: 'Mallory' })];
    ours = [ownMessage(2, { spam: true }), ownMessage(3)];
    setViewpoint({ kind: 'merged' });
    render(chat({ blockedNames: ['Mallory'], spamGuardEnabled: true, hideSpam: true }));
    await loaded();
    expect(texts()).toEqual(['ours 3', 'theirs 1']);
  });

  it('asks again for a new channel message of this observer, and for one of ours', async () => {
    setViewpoint({ kind: 'merged' });
    const { rerender } = render(chat());
    await loaded();
    const heard = (data: string, public_key: string) =>
      act(() => emitLanPacketsEvent({ receptions: [{ data, public_key } as never], more: 0 }));
    heard('0500', SHED); // an acknowledgement
    heard('1500', 'f0'.repeat(32));
    expect(asked('/lan-observers/messages')).toHaveLength(1);
    theirs = [lanMessage(0), ...theirs];
    heard('1500', SHED);
    await waitFor(() => expect(texts()).toContain('theirs 0'));
    ours = [ownMessage(9, { received_at: NOW + 1 }), ...ours];
    rerender(chat({ messages: ours }));
    await waitFor(() => expect(texts()).toContain('ours 9'));
  });

  it('loads older ones, without a hole between the two', async () => {
    theirs = Array.from({ length: 150 }, (_, n) => lanMessage(n, { received_at: NOW - n }));
    ours = [ownMessage(1), ownMessage(2, { received_at: NOW - 5000 })];
    setViewpoint({ kind: 'merged' });
    render(chat());
    await loaded();
    // Theirs go on for longer: ours of long ago waits for them.
    expect(rows()).toHaveLength(101);
    expect(texts()).not.toContain('ours 2');
    fireEvent.click(screen.getByRole('button', { name: 'Older messages' }));
    await waitFor(() => expect(rows()).toHaveLength(152));
    expect(texts()[0]).toBe('ours 2');
    expect(new Set(texts()).size).toBe(152);
    expect(screen.queryByRole('button', { name: 'Older messages' })).not.toBeInTheDocument();
  });

  it('sends what the user writes over their own radio, and no more', async () => {
    setViewpoint({ kind: 'observer', key: SHED });
    render(chat());
    await loaded();
    expect(screen.getByText(/goes out over your own radio. It shows here only/)).toBeVisible();
    fireEvent.change(box(), { target: { value: 'my own words' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    expect(sent).toHaveBeenCalledWith('my own words');
  });

  it('is the regular chat again after "Back to My radio"', async () => {
    setViewpoint({ kind: 'merged' });
    render(chat());
    await loaded();
    act(() => setViewpoint({ kind: 'own' }));
    expect(rows()).toEqual([]);
    expect(document.body.textContent).not.toMatch(/theirs|Eve/);
  });

  it('is still not there for a direct chat', async () => {
    const { supportsViewpoints } = await import('../navigation/pageRegistry');
    expect(supportsViewpoints('contact')).toBe(false);
    expect(supportsViewpoints('channel')).toBe(true);
    expect(supportsViewpoints('search')).toBe(true);
  });
});

describe('the search', () => {
  it('asks both sides for the words, and opens the channel', async () => {
    const open = vi.fn();
    setViewpoint({ kind: 'merged' });
    render(<ViewpointSearch channels={[channel]} contacts={[]} onOpenChannel={open} />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' h' } });
    await new Promise((done) => setTimeout(done, 400));
    expect(calls).toEqual([]); // too short
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' ours ' } });
    await loaded();
    expect(texts()).toEqual(['theirs 1', 'ours 2', 'theirs 3']);
    for (const path of ['/messages', '/lan-observers/messages']) {
      expect(asked(path)[0].params.get('q')).toBe('ours');
      expect(asked(path)[0].params.has('channel')).toBe(false);
    }
    fireEvent.click(within(rows()[0]).getByRole('button', { name: 'Open channel' }));
    expect(open).toHaveBeenCalledWith(channel);
  });
});

/** Every kind of thing a user may do with what only an observer heard. */
describe('actions the user may allow', () => {
  const node: ViewpointNode = {
    data_source: 'lan_observer',
    node_key: NODE,
    name: 'Lake',
    role: 2,
    lat: 52.3,
    lon: 5.3,
    heard_at: NOW,
    own: false,
    reports: [lanNode(NODE)],
  };
  const addButton = (changes: Partial<ViewpointNode> = {}, ours: string[] = []) =>
    render(
      <ConfirmProvider>
        <AddNodeButton node={{ ...node, ...changes }} ours={new Set(ours)} />
        <Toaster />
      </ConfirmProvider>
    );

  it('offers none of them by default, nor one for the other', async () => {
    setViewpoint({ kind: 'merged' });
    addButton();
    render(chat());
    await loaded();
    expect(screen.queryByRole('button', { name: /Add as contact|Reply/ })).toBeNull();
    allow({ reply: true });
    expect(screen.queryByRole('button', { name: 'Add as contact' })).toBeNull();
    allow({ add_contacts: true });
    expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Add as contact' })).toBeInTheDocument();
  });

  it('adds a node after asking, without its position', async () => {
    allow({ add_contacts: true });
    addButton();
    const add = () => fireEvent.click(screen.getByRole('button', { name: 'Add as contact' }));
    add();
    let dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Add Lake as contact?');
    for (const said of [
      /not in your contacts; an observer/,
      /integrations that pass contacts on get it/,
      /phone apps and AI clients can read it/,
      /onto your radio, for example when you message, pin or favourite it/,
      /host repeater counts it as a contact/,
    ]) {
      expect(dialog).toHaveTextContent(said);
    }
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(calls).toEqual([]);
    add();
    dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add as contact' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/lan-observers/add-contact' });
    expect(calls[0].body).toEqual({ public_key: NODE, name: 'Lake', type: 2 });
  });

  it('has nothing to add for a contact, whatever the viewpoint says', () => {
    allow({ add_contacts: true });
    addButton({ own: false }, [NODE]);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('saves the name as the question shows it', async () => {
    allow({ add_contacts: true });
    addButton({ name: 'La\u202eke\n!reboot' });
    fireEvent.click(screen.getByRole('button', { name: 'Add as contact' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Add Lake!reboot as contact?');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add as contact' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].body).toMatchObject({ name: 'Lake!reboot' });
  });

  it('says why the server refused, and reads the switches again', async () => {
    allow({ add_contacts: true });
    addButton();
    stored = {}; // turned off in another browser
    refuse = new Response(JSON.stringify({ detail: 'x', code: 'switched_off', params: {} }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add as contact' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add as contact' }));
    expect(await screen.findByText(/turned off on the LAN Observers page/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Add as contact' })).toBeNull()
    );
  });

  it.each(['add', 'reply'] as const)('%s: a held Enter does not answer', async (kind) => {
    theirs = [lanMessage(1)];
    ours = [];
    allow({ add_contacts: true, reply: true });
    setViewpoint({ kind: 'observer', key: SHED });
    if (kind === 'add') addButton();
    else {
      render(chat());
      await loaded();
    }
    const name = kind === 'add' ? 'Add as contact' : 'Reply';
    fireEvent.click(screen.getByRole('button', { name }));
    const dialog = await screen.findByRole('alertdialog');
    const [cancel, confirm] = within(dialog).getAllByRole('button');
    expect(cancel).toHaveTextContent('Cancel');
    await waitFor(() => expect(cancel).toHaveFocus());
    // A browser presses the button for each keydown that is not stopped.
    for (const button of [cancel, confirm]) {
      expect(fireEvent.keyDown(button, { key: 'Enter', repeat: true })).toBe(false);
      expect(fireEvent.keyDown(button, { key: ' ', repeat: true })).toBe(false);
      expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true);
    }
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(calls.every(({ method }) => method === 'GET')).toBe(true);
  });

  it('starts a reply after asking: the name in the box, and nothing sent', async () => {
    theirs = [lanMessage(1, { text: 'their secret words' })];
    ours = [];
    allow({ reply: true });
    setViewpoint({ kind: 'merged' });
    render(chat());
    await loaded();
    const reply = () => fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    reply();
    let dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(/not among those of your own radio/);
    expect(dialog).toHaveTextContent('and nothing else: @[Eve] The sender chose that name.');
    expect(dialog).toHaveTextContent(/also to integrations that take your own messages/);
    expect(dialog).not.toHaveTextContent('their secret words');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(box().value).toBe('');
    reply();
    dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reply' }));
    await waitFor(() => expect(box().value).toBe('@[Eve] '));
    expect(sent).not.toHaveBeenCalled();
    expect(calls.every(({ method }) => method === 'GET')).toBe(true);
  });

  it('asks nothing for a message our own radio has', async () => {
    theirs = [];
    allow({ reply: true });
    setViewpoint({ kind: 'merged' });
    render(chat());
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    await waitFor(() => expect(box().value).toBe('@[Bob] '));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('puts exactly what the question shows in the box', async () => {
    theirs = [lanMessage(1, { sender: 'Bob\u202e\u200b www.evil.example' })];
    ours = [];
    allow({ reply: true });
    setViewpoint({ kind: 'merged' });
    render(chat());
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('nothing else: @[Bob www.evil.example] The sender');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reply' }));
    await waitFor(() => expect(box().value).toBe('@[Bob www.evil.example] '));
  });

  it.each(['Bob\n!reboot now', 'Bob\u2028x', 'Bob\tx', 'Bob\u0085x', '\u200b', null])(
    'offers no reply to the name %j',
    async (sender) => {
      theirs = [lanMessage(1, { sender })];
      ours = [];
      allow({ reply: true });
      setViewpoint({ kind: 'merged' });
      render(chat());
      await loaded();
      expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull();
    }
  );

  it('starts no reply once another browser turned it off', async () => {
    theirs = [lanMessage(1)];
    ours = [];
    allow({ reply: true });
    setViewpoint({ kind: 'merged' });
    render(chat());
    await loaded();
    stored = {};
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(box().value).toBe('');
  });
});

describe('who the user blocked', () => {
  const EVE = 'e1'.repeat(32);
  const people = [
    { public_key: EVE, name: 'Eve' },
    { public_key: 'b2'.repeat(32), name: 'Bob' },
  ] as Contact[];

  it.each([
    ['in a channel', false],
    ['in the search', true],
  ])('is not there %s, by name or by key', async (_where, search) => {
    theirs = [
      lanMessage(1),
      lanMessage(2, { sender: 'E\u200bve' }),
      lanMessage(3, { sender: 'Dan' }),
      lanMessage(4, { sender: 'Kim' }),
    ];
    ours = [
      ownMessage(5, { sender_key: EVE, sender_name: 'Old', text: 'Old: ours 5' }),
      ownMessage(6),
    ];
    setViewpoint({ kind: 'merged' });
    const lists = { contacts: people, blockedKeys: [EVE], blockedNames: ['Dan'] };
    render(
      search ? (
        <ViewpointSearch channels={[channel]} onOpenChannel={() => {}} {...lists} />
      ) : (
        chat(lists)
      )
    );
    if (search) fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ours' } });
    await loaded();
    expect(texts().sort()).toEqual(['ours 6', 'theirs 4']);
  });

  it('goes by the name only when all contacts of that name are blocked', () => {
    const of = (sender: string, own: Partial<Message> | null = null) =>
      ({ sender, own }) as ViewpointMessage;
    const twins = [...people, { public_key: 'f3'.repeat(32), name: 'Eve' } as Contact];
    expect(blockedSender([], [EVE.toUpperCase()], people)(of('Eve'))).toBe(true);
    expect(blockedSender([], [EVE], twins)(of('Eve'))).toBe(false);
    expect(blockedSender([], [EVE], twins)(of('Eve', { sender_key: EVE }))).toBe(true);
    expect(blockedSender([], [EVE], people)(of('Eve', { outgoing: true }))).toBe(false);
    expect(blockedSender(undefined, undefined, people)(of('Eve'))).toBe(false);
  });
});

it('a search looks again once for many new packets, a channel at every one', async () => {
  setViewpoint({ kind: 'observer', key: SHED });
  render(<ViewpointSearch channels={[channel]} contacts={[]} onOpenChannel={() => {}} />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'theirs' } });
  await loaded();
  expect(asked('/lan-observers/messages')).toHaveLength(1);
  vi.useFakeTimers();
  try {
    const packet = () => act(() => emitLanPacketsEvent({ receptions: [], more: 1 }));
    for (let i = 0; i < 5; i++) packet();
    await act(() => vi.advanceTimersByTimeAsync(9_000));
    expect(asked('/lan-observers/messages')).toHaveLength(1);
    await act(() => vi.advanceTimersByTimeAsync(1_500));
    expect(asked('/lan-observers/messages')).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
});

it('a search leaves out a channel the user no longer has', async () => {
  setViewpoint({ kind: 'observer', key: SHED });
  const view = (channels: Channel[]) => (
    <ViewpointSearch channels={channels} contacts={[]} onOpenChannel={() => {}} />
  );
  const { rerender } = render(view([channel]));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'theirs' } });
  await loaded();
  rerender(view([]));
  expect(rows()).toEqual([]);
});

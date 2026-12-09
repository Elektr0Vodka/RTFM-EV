import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Channel, Contact, MeshDeckColumn, MeshDeckState, Message } from '../types';

const mockGetMeshDeck = vi.fn<(...args: unknown[]) => Promise<MeshDeckState>>();
const mockSaveMeshDeck = vi.fn<(state: MeshDeckState) => Promise<MeshDeckState>>();
const mockGetMessages = vi.fn<(...args: unknown[]) => Promise<Message[]>>();

vi.mock('../api', () => ({
  api: {
    getMeshDeck: (...args: unknown[]) => mockGetMeshDeck(...args),
    saveMeshDeck: (state: MeshDeckState) => mockSaveMeshDeck(state),
    getMessages: (...args: unknown[]) => mockGetMessages(...args),
  },
  isAbortError: (err: unknown) => err instanceof DOMException && err.name === 'AbortError',
}));

import { MeshDeckView } from '../components/meshdeck/MeshDeckView';
import { emitLiveMessageEvent } from '../utils/messageEvents';

const CHAN = 'AB'.repeat(16);
const OTHER_CHAN = 'CD'.repeat(16);
const PUB = 'ef'.repeat(32);

const channels: Channel[] = [
  {
    key: CHAN,
    name: '#dmc',
    is_hashtag: true,
    on_radio: true,
    last_read_at: null,
    favorite: false,
    muted: false,
    flood_scope_override: 'Netherlands',
  },
  {
    key: OTHER_CHAN,
    name: 'Public',
    is_hashtag: false,
    on_radio: true,
    last_read_at: null,
    favorite: false,
    muted: false,
  },
] as Channel[];

const contacts = [{ public_key: PUB, name: 'Carol', type: 1, last_contacted: 5 }] as Contact[];

function msg(overrides: Partial<Message> = {}): Message {
  return {
    id: 1,
    type: 'CHAN',
    conversation_key: CHAN,
    text: 'Bob: hello mesh',
    sender_timestamp: 1700000000,
    received_at: 1700000000,
    paths: [{ path: 'aabb', received_at: 1700000000, path_len: 2 }],
    txt_type: 0,
    signature: null,
    sender_key: null,
    outgoing: false,
    acked: 0,
    sender_name: 'Bob',
    ...overrides,
  };
}

const deck: MeshDeckColumn[] = [
  {
    id: 'chan',
    kind: 'channel',
    key: CHAN,
    keyword: null,
    filter: { sender: '', hide: [] },
    sort: 'newest',
  },
  {
    id: 'kw',
    kind: 'keyword',
    key: null,
    keyword: 'cornmeister',
    filter: { sender: '', hide: [] },
    sort: 'newest',
  },
  {
    id: 'dm',
    kind: 'contact',
    key: PUB,
    keyword: null,
    filter: { sender: '', hide: [] },
    sort: 'newest',
  },
];

function historyFor(params: { type?: string; conversation_key?: string; q?: string }): Message[] {
  if (params.q === 'cornmeister') {
    return [
      msg({
        id: 20,
        conversation_key: OTHER_CHAN,
        text: 'Al: see cornmeister.nl',
        sender_name: 'Al',
      }),
    ];
  }
  if (params.type === 'PRIV') {
    return [
      msg({ id: 30, type: 'PRIV', conversation_key: PUB, text: 'hi there', sender_name: null }),
    ];
  }
  if (params.type === 'CHAN') return [msg({ id: 10 })];
  return [];
}

function columnByTitle(title: string): HTMLElement {
  return screen.getByRole('region', { name: `Column ${title}` });
}

function lastSaved(): MeshDeckState {
  const calls = mockSaveMeshDeck.mock.calls;
  return calls[calls.length - 1][0];
}

const originalMatchMedia = globalThis.matchMedia;

describe('MeshDeckView', () => {
  beforeEach(() => {
    mockGetMeshDeck.mockReset();
    mockSaveMeshDeck.mockReset();
    mockGetMessages.mockReset();
    mockGetMeshDeck.mockResolvedValue({ columns: deck });
    mockSaveMeshDeck.mockImplementation(async (state) => state);
    mockGetMessages.mockImplementation(async (params) =>
      historyFor(params as { type?: string; conversation_key?: string; q?: string })
    );
  });

  afterEach(() => {
    globalThis.matchMedia = originalMatchMedia;
  });

  function renderDeck(onNavigateToMessage = vi.fn()) {
    render(
      <MeshDeckView
        channels={channels}
        contacts={contacts}
        radioName="MyNode"
        onNavigateToMessage={onNavigateToMessage}
      />
    );
    return onNavigateToMessage;
  }

  it('loads every column with a bounded history query and shows titles', async () => {
    renderDeck();
    expect(await screen.findByText('hello mesh')).toBeInTheDocument();
    expect(await screen.findByText('hi there')).toBeInTheDocument();
    expect(await screen.findByText(/see/)).toBeInTheDocument();

    const params = mockGetMessages.mock.calls.map((call) => call[0]);
    expect(params).toContainEqual({ type: 'CHAN', conversation_key: CHAN, limit: 50 });
    expect(params).toContainEqual({ type: 'PRIV', conversation_key: PUB, limit: 50 });
    expect(params).toContainEqual({ q: 'cornmeister', limit: 50 });

    expect(within(columnByTitle('#dmc')).getByText('Netherlands')).toBeInTheDocument();
    expect(within(columnByTitle('“cornmeister”')).getByText('The whole mesh')).toBeInTheDocument();
    // A keyword column names the conversation on each card.
    expect(within(columnByTitle('“cornmeister”')).getByText('Public')).toBeInTheDocument();
    expect(within(columnByTitle('Carol')).getByText('Direct message')).toBeInTheDocument();
  });

  it('adds a live message only to the columns it matches', async () => {
    renderDeck();
    await screen.findByText('hello mesh');
    act(() => {
      emitLiveMessageEvent({
        kind: 'message',
        message: msg({ id: 40, text: 'Bob: cornmeister rocks', received_at: 1700000100 }),
      });
    });
    expect(within(columnByTitle('#dmc')).getByText(/rocks/)).toBeInTheDocument();
    expect(within(columnByTitle('“cornmeister”')).getByText(/rocks/)).toBeInTheDocument();
    expect(within(columnByTitle('Carol')).queryByText(/rocks/)).toBeNull();
  });

  it('refills a column after a reconnect with what it missed', async () => {
    renderDeck();
    await screen.findByText('hello mesh');
    const column = columnByTitle('#dmc');
    const before = mockGetMessages.mock.calls.length;
    // Message 42 arrived while the socket was down; 10 is still there.
    mockGetMessages.mockImplementation(async (params) => {
      const p = params as { type?: string };
      if (p.type === 'CHAN') {
        return [msg({ id: 42, text: 'Bob: missed it', received_at: 1700000300 }), msg({ id: 10 })];
      }
      return historyFor(params as { type?: string });
    });
    act(() => emitLiveMessageEvent({ kind: 'reconnected' }));
    expect(await within(column).findByText('missed it')).toBeInTheDocument();
    expect(within(column).getByText('hello mesh')).toBeInTheDocument();
    expect(mockGetMessages.mock.calls.length).toBeGreaterThan(before);
    expect(mockGetMessages.mock.calls[mockGetMessages.mock.calls.length - 1][0]).not.toHaveProperty(
      'before'
    );
  });

  it('holds what a reconnect refill found behind the pill while scrolled away', async () => {
    renderDeck();
    await screen.findByText('hello mesh');
    const column = columnByTitle('#dmc');
    const scroller = within(column).getByTestId('meshdeck-column-scroll');
    scroller.scrollTo = vi.fn();
    scroller.scrollTop = 300;
    fireEvent.scroll(scroller);
    mockGetMessages.mockImplementation(async (params) => {
      const p = params as { type?: string };
      if (p.type === 'CHAN') {
        return [msg({ id: 43, text: 'Bob: while away', received_at: 1700000400 }), msg({ id: 10 })];
      }
      return historyFor(params as { type?: string });
    });
    act(() => emitLiveMessageEvent({ kind: 'reconnected' }));
    const pill = await within(column).findByTestId('meshdeck-new-pill');
    expect(pill).toHaveTextContent('1 new');
    expect(within(column).queryByText('while away')).toBeNull();
    expect(within(column).getByText('hello mesh')).toBeInTheDocument();
  });

  it('holds new messages behind an "N new" pill while scrolled away', async () => {
    renderDeck();
    await screen.findByText('hello mesh');
    const column = columnByTitle('#dmc');
    const scroller = within(column).getByTestId('meshdeck-column-scroll');
    scroller.scrollTo = vi.fn();
    scroller.scrollTop = 300;
    fireEvent.scroll(scroller);

    act(() => {
      emitLiveMessageEvent({
        kind: 'message',
        message: msg({ id: 41, text: 'Bob: later news', received_at: 1700000200 }),
      });
    });
    expect(within(column).queryByText('later news')).toBeNull();
    const pill = within(column).getByTestId('meshdeck-new-pill');
    expect(pill).toHaveTextContent('1 new');

    fireEvent.click(pill);
    expect(within(column).getByText('later news')).toBeInTheDocument();
    expect(within(column).queryByTestId('meshdeck-new-pill')).toBeNull();
  });

  it('updates the heard count and drops deleted messages', async () => {
    renderDeck();
    await screen.findByText('hello mesh');
    const column = columnByTitle('#dmc');
    act(() => {
      emitLiveMessageEvent({
        kind: 'acked',
        messageId: 10,
        ackCount: 0,
        paths: [
          { path: 'aa', received_at: 1, path_len: 1 },
          { path: 'bb', received_at: 2, path_len: 1 },
          { path: 'cc', received_at: 3, path_len: 1 },
        ],
      });
    });
    expect(within(column).getByLabelText('Heard 3 times')).toBeInTheDocument();
    act(() => emitLiveMessageEvent({ kind: 'deleted', messageId: 10 }));
    expect(within(column).queryByText('hello mesh')).toBeNull();
  });

  it('opens the conversation when a card is clicked', async () => {
    const onNavigate = renderDeck();
    fireEvent.click(await screen.findByText('hello mesh'));
    expect(onNavigate).toHaveBeenCalledWith({
      id: 10,
      type: 'CHAN',
      conversation_key: CHAN,
      conversation_name: '#dmc',
    });
  });

  it('filters a column by sender and saves the filter', async () => {
    renderDeck();
    await screen.findByText('hello mesh');
    const column = columnByTitle('#dmc');
    fireEvent.click(within(column).getByRole('button', { name: 'Column filter' }));
    fireEvent.change(within(column).getByPlaceholderText('Name contains...'), {
      target: { value: 'alice' },
    });
    expect(within(column).queryByText('hello mesh')).toBeNull();
    await waitFor(() => expect(mockSaveMeshDeck).toHaveBeenCalled(), { timeout: 2000 });
    const saved = lastSaved();
    expect(saved.columns[0].filter.sender).toBe('alice');
  });

  it('moves and removes columns from the menu and saves the order', async () => {
    renderDeck();
    await screen.findByText('hello mesh');
    fireEvent.click(within(columnByTitle('#dmc')).getByRole('button', { name: 'Column options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move right' }));
    await waitFor(() => expect(mockSaveMeshDeck).toHaveBeenCalled(), { timeout: 2000 });
    expect(lastSaved().columns.map((c) => c.id)).toEqual(['kw', 'chan', 'dm']);

    fireEvent.click(within(columnByTitle('Carol')).getByRole('button', { name: 'Column options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove column' }));
    await waitFor(() => expect(lastSaved().columns.map((c) => c.id)).toEqual(['kw', 'chan']), {
      timeout: 2000,
    });
    expect(screen.queryByRole('region', { name: 'Column Carol' })).toBeNull();
  });

  it('adds a keyword column narrowed to one channel', async () => {
    mockGetMeshDeck.mockResolvedValue({ columns: [] });
    renderDeck();
    expect(await screen.findByText(/No columns yet/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /Add a column/ })[0]);
    fireEvent.click(screen.getByRole('radio', { name: 'Keyword' }));
    fireEvent.change(screen.getByLabelText('Word or phrase'), { target: { value: '  repeater ' } });
    fireEvent.change(screen.getByLabelText('Where'), { target: { value: CHAN } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() => expect(mockSaveMeshDeck).toHaveBeenCalled(), { timeout: 2000 });
    const [added] = lastSaved().columns;
    expect(added).toMatchObject({ kind: 'keyword', key: CHAN, keyword: 'repeater' });
    expect(await screen.findByRole('region', { name: 'Column “repeater”' })).toBeInTheDocument();
    expect(mockGetMessages).toHaveBeenCalledWith(
      { type: 'CHAN', conversation_key: CHAN, q: 'repeater', limit: 50 },
      expect.anything()
    );
  });

  it('orders a column oldest first and puts live messages at the bottom', async () => {
    mockGetMessages.mockImplementation(async (params) =>
      (params as { type?: string }).type === 'CHAN'
        ? [msg({ id: 12, text: 'Bob: newer', received_at: 1700000050 }), msg({ id: 10 })]
        : []
    );
    renderDeck();
    await screen.findByText('newer');
    const column = columnByTitle('#dmc');
    fireEvent.click(within(column).getByRole('button', { name: 'Column options' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Oldest first' }));
    await waitFor(() => expect(lastSaved().columns[0].sort).toBe('oldest'), { timeout: 2000 });

    const texts = () =>
      within(column)
        .getAllByTestId('meshdeck-card')
        .map((card) => card.textContent ?? '');
    expect(texts()[0]).toContain('hello mesh');
    act(() => {
      emitLiveMessageEvent({
        kind: 'message',
        message: msg({ id: 13, text: 'Bob: newest', received_at: 1700000099 }),
      });
    });
    const after = texts();
    expect(after[after.length - 1]).toContain('newest');
  });

  it('orders a column by heard count and takes live messages in place', async () => {
    const path = { path: 'aa', received_at: 1, path_len: 1 };
    mockGetMessages.mockImplementation(async (params) =>
      (params as { type?: string }).type === 'CHAN'
        ? [
            msg({ id: 12, text: 'Bob: once', received_at: 1700000050, paths: [path] }),
            msg({ id: 10, text: 'Bob: thrice', paths: [path, path, path] }),
          ]
        : []
    );
    mockGetMeshDeck.mockResolvedValue({ columns: [{ ...deck[0], sort: 'heard' }] });
    renderDeck();
    await screen.findByText('thrice');
    const column = columnByTitle('#dmc');
    const scroller = within(column).getByTestId('meshdeck-column-scroll');
    scroller.scrollTop = 300;
    fireEvent.scroll(scroller);
    act(() => {
      emitLiveMessageEvent({
        kind: 'message',
        message: msg({ id: 13, text: 'Bob: twice', received_at: 1700000099, paths: [path, path] }),
      });
    });
    expect(within(column).queryByTestId('meshdeck-new-pill')).toBeNull();
    expect(
      within(column)
        .getAllByTestId('meshdeck-card')
        .map((card) =>
          (card.textContent ?? '').includes('thrice')
            ? 'thrice'
            : (card.textContent ?? '').includes('twice')
              ? 'twice'
              : 'once'
        )
    ).toEqual(['thrice', 'twice', 'once']);
  });

  it('sorts the columns by name from the header', async () => {
    renderDeck();
    await screen.findByText('hello mesh');
    fireEvent.click(screen.getByRole('button', { name: 'Sort columns' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'By name' }));
    await waitFor(() => expect(mockSaveMeshDeck).toHaveBeenCalled(), { timeout: 2000 });
    // "#dmc", "Carol", "cornmeister" (quotes ignored), case-insensitive.
    expect(lastSaved().columns.map((c) => c.id)).toEqual(['chan', 'dm', 'kw']);
  });

  it('shows one column at a time with a switcher on a phone', async () => {
    globalThis.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof globalThis.matchMedia;
    renderDeck();
    await screen.findByText('hello mesh');
    expect(screen.getAllByTestId('meshdeck-column')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Show column'), { target: { value: 'dm' } });
    expect(await screen.findByText('hi there')).toBeInTheDocument();
    expect(screen.queryByText('hello mesh')).toBeNull();
  });
});

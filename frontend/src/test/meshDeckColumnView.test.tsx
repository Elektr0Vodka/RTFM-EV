import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Channel, Contact, MeshDeckColumn, Message } from '../types';

const getMessages = vi.fn<(...args: unknown[]) => Promise<Message[]>>();
vi.mock('../api', () => ({
  api: { getMessages: (...args: unknown[]) => getMessages(...args) },
  isAbortError: (err: unknown) => err instanceof DOMException && err.name === 'AbortError',
}));

import {
  MeshDeckColumnView,
  MESHDECK_DRAG_TYPE,
  type MeshDeckColumnViewProps,
} from '../components/meshdeck/MeshDeckColumnView';
import { emitLiveMessageEvent } from '../utils/messageEvents';

const CHAN = 'AB'.repeat(16);
const channels = [
  {
    key: CHAN,
    name: '#dmc',
    is_hashtag: true,
    on_radio: true,
    last_read_at: null,
    favorite: false,
    muted: false,
  },
] as Channel[];

function msg(id: number, over: Partial<Message> = {}): Message {
  return {
    id,
    type: 'CHAN',
    conversation_key: CHAN,
    text: `Bob: message ${id}`,
    sender_timestamp: 1700000000 + id,
    received_at: 1700000000 + id,
    paths: [],
    txt_type: 0,
    signature: null,
    sender_key: null,
    outgoing: false,
    acked: 0,
    sender_name: 'Bob',
    ...over,
  } as Message;
}

const column: MeshDeckColumn = {
  id: 'c1',
  kind: 'channel',
  key: CHAN,
  keyword: null,
  filter: { sender: '', hide: [] },
  sort: 'newest',
};

function renderColumn(over: Partial<MeshDeckColumnViewProps> = {}) {
  const props: MeshDeckColumnViewProps = {
    column,
    index: 1,
    count: 3,
    channels,
    contacts: [] as Contact[],
    spamGuardEnabled: true,
    isBot: () => false,
    onChange: vi.fn(),
    onRemove: vi.fn(),
    onMove: vi.fn(),
    onOpen: vi.fn(),
    ...over,
  };
  render(<MeshDeckColumnView {...props} />);
  return props;
}

beforeEach(() => {
  getMessages.mockReset().mockResolvedValue([]);
});

describe('MeshDeckColumnView', () => {
  it('is a named region with the channel as title, and loads its history', async () => {
    getMessages.mockResolvedValue([msg(1)]);
    renderColumn();
    const region = screen.getByRole('region', { name: 'Column #dmc' });
    expect(within(region).getByRole('heading', { name: '#dmc' })).toBeInTheDocument();
    expect(await within(region).findByText('message 1')).toBeInTheDocument();
    expect(getMessages.mock.calls[0][0]).toMatchObject({ limit: 50 });
  });

  it('shows a loading note, then an empty state when nothing came', async () => {
    renderColumn();
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(await screen.findByText('No messages yet.')).toBeInTheDocument();
  });

  it('has its own empty text for a keyword column', async () => {
    renderColumn({
      column: { ...column, id: 'k', kind: 'keyword', key: null, keyword: 'mesh' },
    });
    expect(await screen.findByText('No messages with this keyword yet.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '“mesh”' })).toBeInTheDocument();
    expect(screen.getByText('The whole mesh')).toBeInTheDocument();
  });

  it('shows the error of a failed load as an alert instead of the empty text', async () => {
    getMessages.mockRejectedValue(new Error('server said no'));
    renderColumn();
    expect(await screen.findByRole('alert')).toHaveTextContent('server said no');
    expect(screen.queryByText('No messages yet.')).not.toBeInTheDocument();
  });

  it('offers Load older after a full page and asks for the page before the last row', async () => {
    const page = Array.from({ length: 50 }, (_, i) => msg(100 - i));
    getMessages.mockResolvedValueOnce(page).mockResolvedValueOnce([msg(5)]);
    renderColumn();
    fireEvent.click(await screen.findByRole('button', { name: 'Load older' }));
    await waitFor(() => expect(getMessages).toHaveBeenCalledTimes(2));
    expect(getMessages.mock.calls[1][0]).toMatchObject({
      before: page[49].received_at,
      before_id: page[49].id,
    });
    expect(await screen.findByText('message 5')).toBeInTheDocument();
    // A short page ends the history.
    expect(screen.queryByRole('button', { name: 'Load older' })).not.toBeInTheDocument();
  });

  it('offers no Load older after a short page', async () => {
    getMessages.mockResolvedValue([msg(1)]);
    renderColumn();
    await screen.findByText('message 1');
    expect(screen.queryByRole('button', { name: 'Load older' })).not.toBeInTheDocument();
  });

  it('adds a live message for its channel and ignores one for another', async () => {
    getMessages.mockResolvedValue([msg(1)]);
    renderColumn();
    await screen.findByText('message 1');
    act(() => emitLiveMessageEvent({ kind: 'message', message: msg(2) }));
    expect(await screen.findByText('message 2')).toBeInTheDocument();
    act(() =>
      emitLiveMessageEvent({
        kind: 'message',
        message: msg(3, { conversation_key: 'CD'.repeat(16) }),
      })
    );
    expect(screen.queryByText('message 3')).not.toBeInTheDocument();
  });

  it('hides bots when that filter is on', async () => {
    getMessages.mockResolvedValue([
      msg(1),
      msg(2, { sender_name: 'RoboBot', text: 'RoboBot: beep' }),
    ]);
    renderColumn({
      column: { ...column, filter: { sender: '', hide: ['bots'] } },
      isBot: (m) => m.sender_name === 'RoboBot',
    });
    await screen.findByText('message 1');
    expect(screen.queryByText('beep')).not.toBeInTheDocument();
  });

  it('writes filter edits back through onChange', async () => {
    const props = renderColumn();
    await screen.findByText('No messages yet.');
    fireEvent.click(screen.getByRole('button', { name: 'Column filter' }));
    fireEvent.change(screen.getByPlaceholderText('Name contains...'), {
      target: { value: 'ali' },
    });
    expect(props.onChange).toHaveBeenLastCalledWith({
      ...column,
      filter: { sender: 'ali', hide: [] },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /bots/i }));
    expect(props.onChange).toHaveBeenLastCalledWith({
      ...column,
      filter: { sender: '', hide: ['bots'] },
    });
  });

  it('offers the spam and duplicate switches only while Spam Guard is on', async () => {
    renderColumn({ spamGuardEnabled: false });
    await screen.findByText('No messages yet.');
    fireEvent.click(screen.getByRole('button', { name: 'Column filter' }));
    const labels = within(screen.getByRole('group', { name: /Hide/ })).getAllByRole('checkbox');
    expect(labels.length).toBeGreaterThan(0);
    expect(screen.queryByRole('checkbox', { name: /spam/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /duplicates/i })).not.toBeInTheDocument();
  });

  it('changes the order from the menu and marks the current one', async () => {
    const props = renderColumn();
    await screen.findByText('No messages yet.');
    fireEvent.click(screen.getByRole('button', { name: 'Column options' }));
    const newest = screen.getByRole('menuitemradio', { name: /Newest/ });
    expect(newest).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Oldest/ }));
    expect(props.onChange).toHaveBeenCalledWith({ ...column, sort: 'oldest' });
  });

  it('moves and removes the column from the menu', async () => {
    const props = renderColumn();
    await screen.findByText('No messages yet.');
    fireEvent.click(screen.getByRole('button', { name: 'Column options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move left' }));
    expect(props.onMove).toHaveBeenCalledWith('c1', 0);
    fireEvent.click(screen.getByRole('button', { name: 'Column options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove column' }));
    expect(props.onRemove).toHaveBeenCalledWith('c1');
  });

  it('cannot move past either end', async () => {
    renderColumn({ index: 0, count: 1 });
    await screen.findByText('No messages yet.');
    fireEvent.click(screen.getByRole('button', { name: 'Column options' }));
    expect(screen.getByRole('menuitem', { name: 'Move left' })).toBeDisabled();
    expect(screen.getByRole('menuitem', { name: 'Move right' })).toBeDisabled();
  });

  it('takes a dropped column to its own place', async () => {
    const props = renderColumn({ index: 2 });
    await screen.findByText('No messages yet.');
    const region = screen.getByRole('region', { name: 'Column #dmc' });
    const dataTransfer = {
      types: [MESHDECK_DRAG_TYPE],
      getData: (type: string) => (type === MESHDECK_DRAG_TYPE ? 'other' : ''),
      dropEffect: '',
    };
    fireEvent.dragOver(region, { dataTransfer });
    fireEvent.drop(region, { dataTransfer });
    expect(props.onMove).toHaveBeenCalledWith('other', 2);
  });

  it('opens a message with the name of its conversation', async () => {
    getMessages.mockResolvedValue([msg(1)]);
    const props = renderColumn();
    fireEvent.click(await screen.findByText('message 1'));
    expect(props.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), '#dmc');
  });

  it('reports the newest message time for column sorting', async () => {
    getMessages.mockResolvedValue([msg(7), msg(3)]);
    const onLatest = vi.fn();
    renderColumn({ onLatest });
    await screen.findByText('message 7');
    // Reported by an effect, which can run after the text is on screen.
    await waitFor(() => expect(onLatest).toHaveBeenLastCalledWith('c1', 1700000007));
  });
});

/**
 * MessageList reuses a rendered row while its inputs are unchanged. These cases
 * prove that everything a row shows still updates: a new message, a delivery
 * change, a contact's nickname and the unread divider.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rowRenders: 0 }));
vi.mock('../components/MessageRowActions', async (orig) => {
  const m = await orig<typeof import('../components/MessageRowActions')>();
  const Counted = (props: Parameters<typeof m.MessageRowActions>[0]) => {
    mocks.rowRenders += 1;
    return m.MessageRowActions(props);
  };
  return { ...m, MessageRowActions: Counted };
});

import { MessageList } from '../components/MessageList';
import type { Contact, Message } from '../types';

const KEY = 'ab'.repeat(32);

function dm(id: number, overrides: Partial<Message> = {}): Message {
  return {
    id,
    type: 'PRIV',
    conversation_key: KEY,
    text: `message ${id}`,
    sender_timestamp: 1700000000 + id,
    received_at: 1700000000 + id,
    paths: null,
    txt_type: 0,
    signature: null,
    sender_key: null,
    outgoing: false,
    acked: 0,
    sender_name: null,
    ...overrides,
  };
}

function contact(overrides: Partial<Contact> = {}): Contact {
  return {
    public_key: KEY,
    name: 'Alice',
    type: 1,
    flags: 0,
    direct_path: null,
    direct_path_len: -1,
    direct_path_hash_mode: 0,
    last_advert: 1700000000,
    lat: null,
    lon: null,
    last_seen: 1700000000,
    on_radio: false,
    favorite: false,
    radio_policy: 'auto',
    last_contacted: null,
    last_read_at: null,
    first_seen: 1700000000,
    ...overrides,
  } as Contact;
}

const noop = () => {};

describe('MessageList row reuse', () => {
  it('renders only the new row when a message arrives', () => {
    const contacts = [contact()];
    const messages = [dm(1), dm(2), dm(3)];
    const { rerender } = render(
      <MessageList
        messages={messages}
        contacts={contacts}
        loading={false}
        onReactToMessage={noop}
      />
    );
    expect(screen.getByText('message 3')).toBeInTheDocument();
    mocks.rowRenders = 0;
    rerender(
      <MessageList
        messages={[...messages, dm(4)]}
        contacts={contacts}
        loading={false}
        onReactToMessage={noop}
      />
    );
    expect(screen.getByText('message 4')).toBeInTheDocument();
    expect(mocks.rowRenders).toBe(1);
  });

  it('updates a row whose delivery state changes', () => {
    const contacts = [contact()];
    const first = dm(1);
    const sent = dm(5, { outgoing: true, acked: 0 });
    const { rerender, container } = render(
      <MessageList messages={[first, sent]} contacts={contacts} loading={false} />
    );
    expect(container.querySelector('.msg-ack')).toBeNull();
    mocks.rowRenders = 0;
    rerender(
      <MessageList messages={[first, { ...sent, acked: 2 }]} contacts={contacts} loading={false} />
    );
    expect(container.querySelector('.msg-ack')?.textContent).toContain('✓2');
    expect(mocks.rowRenders).toBe(1);
  });

  it('shows a new nickname on rows already on screen', () => {
    const messages = [dm(1), dm(2)];
    const { rerender } = render(
      <MessageList messages={messages} contacts={[contact()]} loading={false} />
    );
    expect(screen.getAllByText('Alice').length).toBeGreaterThan(0);
    rerender(
      <MessageList messages={messages} contacts={[contact({ nickname: 'Ally' })]} loading={false} />
    );
    expect(screen.getAllByText('Ally').length).toBeGreaterThan(0);
    expect(screen.queryByText('Alice')).toBeNull();
  });

  it('moves the unread divider when the marker changes', () => {
    const contacts = [contact()];
    const messages = [dm(1), dm(2), dm(3)];
    const { rerender } = render(
      <MessageList
        messages={messages}
        contacts={contacts}
        loading={false}
        unreadMarkerMessageId={2}
        onDismissUnreadMarker={noop}
      />
    );
    const divider = () => screen.getByText('Unread messages').closest('[data-index]');
    expect(divider()?.getAttribute('data-index')).toBe('1');
    rerender(
      <MessageList
        messages={messages}
        contacts={contacts}
        loading={false}
        unreadMarkerMessageId={3}
        onDismissUnreadMarker={noop}
      />
    );
    expect(divider()?.getAttribute('data-index')).toBe('2');
  });
});

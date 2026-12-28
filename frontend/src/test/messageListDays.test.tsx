/**
 * The day separators of the chat: one above the first shown message of each
 * calendar day, in every layout.
 */
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MessageList } from '../components/MessageList';
import { MessageLayoutProvider, type MessageLayout } from '../contexts/MessageLayoutContext';
import type { Message } from '../types';
import { formatDateTime } from '../utils/dateTimeFormat';

const NOW = new Date(2026, 11, 28, 15, 0, 0);

/** Unix seconds of a local time, so the test does not depend on the time zone. */
function at(year: number, month: number, day: number, hour = 12, minute = 0): number {
  return new Date(year, month - 1, day, hour, minute).getTime() / 1000;
}

function msg(id: number, receivedAt: number, overrides: Partial<Message> = {}): Message {
  return {
    id,
    type: 'CHAN',
    conversation_key: 'chan1',
    text: `Alice: message ${id}`,
    sender_timestamp: receivedAt,
    received_at: receivedAt,
    paths: null,
    txt_type: 0,
    signature: null,
    sender_key: null,
    outgoing: false,
    acked: 0,
    sender_name: 'Alice',
    ...overrides,
  };
}

const days = () => screen.queryAllByTestId('chat-day-separator').map((el) => el.textContent);
const longDay = (seconds: number, year = false) =>
  formatDateTime(seconds * 1000, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(year ? { year: 'numeric' } : {}),
  });

describe('MessageList day separators', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows one separator per day, above the first message of that day', () => {
    const old = at(2026, 12, 20);
    render(
      <MessageList
        messages={[
          msg(1, old),
          msg(2, at(2026, 12, 27, 0, 0)),
          msg(3, at(2026, 12, 27, 23, 59)),
          msg(4, at(2026, 12, 28, 0, 0)),
          msg(5, at(2026, 12, 28, 14)),
        ]}
        contacts={[]}
        loading={false}
      />
    );
    expect(days()).toEqual([longDay(old), 'Yesterday', 'Today']);
    const rowOf = (el: Element) => el.closest('[data-index]')?.getAttribute('data-index');
    expect(screen.getAllByTestId('chat-day-separator').map(rowOf)).toEqual(['0', '1', '3']);
  });

  it('names the year only for a day in another year', () => {
    const lastYear = at(2025, 12, 28);
    const thisYear = at(2026, 1, 2);
    render(
      <MessageList messages={[msg(1, lastYear), msg(2, thisYear)]} contacts={[]} loading={false} />
    );
    expect(days()).toEqual([longDay(lastYear, true), longDay(thisYear)]);
  });

  it.each<MessageLayout>(['bubbles', 'lines', 'cards'])('shows them in the %s layout', (layout) => {
    render(
      <MessageLayoutProvider value={layout}>
        <MessageList
          messages={[msg(1, at(2026, 12, 27)), msg(2, at(2026, 12, 28))]}
          contacts={[]}
          loading={false}
        />
      </MessageLayoutProvider>
    );
    expect(days()).toEqual(['Yesterday', 'Today']);
  });

  it('shows the sender again under a separator', () => {
    render(
      <MessageList
        messages={[
          msg(1, at(2026, 12, 27, 23, 58)),
          msg(2, at(2026, 12, 27, 23, 59)),
          msg(3, at(2026, 12, 28, 0, 1)),
        ]}
        contacts={[]}
        loading={false}
      />
    );
    expect(screen.getAllByText('Alice')).toHaveLength(2);
  });

  it('shows one above a remote command row', () => {
    render(
      <MessageList
        messages={[
          msg(1, at(2026, 12, 28, 9), {
            type: 'PRIV',
            text: 'ver',
            txt_type: 3,
            sender_name: null,
          }),
        ]}
        contacts={[]}
        loading={false}
      />
    );
    expect(days()).toEqual(['Today']);
  });

  it('keeps the day above the unread divider', () => {
    render(
      <MessageList
        messages={[msg(1, at(2026, 12, 27)), msg(2, at(2026, 12, 28))]}
        contacts={[]}
        loading={false}
        unreadMarkerMessageId={2}
      />
    );
    const today = screen.getByText('Today');
    const unread = screen.getByText('Unread messages');
    expect(today.compareDocumentPosition(unread) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('moves a separator when an older message of that day arrives above it', () => {
    const second = msg(2, at(2026, 12, 28, 10));
    const { rerender } = render(<MessageList messages={[second]} contacts={[]} loading={false} />);
    rerender(
      <MessageList messages={[msg(1, at(2026, 12, 28, 9)), second]} contacts={[]} loading={false} />
    );
    expect(days()).toEqual(['Today']);
    expect(screen.getByTestId('chat-day-separator').closest('[data-index]')).toHaveAttribute(
      'data-index',
      '0'
    );
  });

  it('survives the change from loading to messages', () => {
    const { rerender } = render(<MessageList messages={[]} contacts={[]} loading />);
    rerender(
      <MessageList messages={[msg(1, at(2026, 12, 28, 9))]} contacts={[]} loading={false} />
    );
    expect(days()).toEqual(['Today']);
  });

  it('turns Today into Yesterday at midnight without a new message', () => {
    vi.setSystemTime(new Date(2026, 11, 28, 23, 58, 0));
    render(<MessageList messages={[msg(1, at(2026, 12, 28, 9))]} contacts={[]} loading={false} />);
    expect(days()).toEqual(['Today']);
    act(() => {
      vi.advanceTimersByTime(3 * 60_000);
    });
    expect(days()).toEqual(['Yesterday']);
  });
});

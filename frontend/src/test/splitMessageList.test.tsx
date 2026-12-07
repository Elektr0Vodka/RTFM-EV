import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MessageList } from '../components/MessageList';
import type { Message } from '../types';
import { setSavedSplitGrouping } from '../utils/splitMessages';

function createMessage(overrides: Partial<Message> = {}): Message {
  return {
    id: 1,
    type: 'CHAN',
    conversation_key: 'C3B889530D4F02DB5662EA13C417F530',
    text: 'Alice: hello world',
    sender_timestamp: 1700000000,
    received_at: 1700000001,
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

const series = [
  createMessage({ id: 1, text: 'Alice: (1/3) the first part', received_at: 1700000001 }),
  createMessage({ id: 2, text: 'Alice: (2/3) the second part', received_at: 1700000005 }),
  createMessage({ id: 3, text: 'Alice: (3/3) the third part', received_at: 1700000009 }),
];

describe('split message grouping in the message list', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
      writable: true,
    });
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('shows the parts as one message with the markers removed', () => {
    render(<MessageList messages={series} contacts={[]} loading={false} />);
    expect(screen.getByText('the first part the second part the third part')).toBeInTheDocument();
    expect(screen.queryByText(/\(2\/3\)/)).not.toBeInTheDocument();
    expect(screen.getByTestId('split-group-toggle')).toHaveTextContent('3 parts');
  });

  it('expands to the original parts, each with its own actions', () => {
    const onReply = vi.fn();
    render(
      <MessageList messages={series} contacts={[]} loading={false} onReplyToMessage={onReply} />
    );
    const toggle = screen.getByTestId('split-group-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const parts = screen.getAllByTestId('split-group-part');
    expect(parts).toHaveLength(3);
    expect(within(parts[1]).getByText('(2/3) the second part')).toBeInTheDocument();
    expect(within(parts[1]).getByText('Part 2/3')).toBeInTheDocument();
    fireEvent.click(within(parts[1]).getByRole('button', { name: 'Reply' }));
    expect(onReply).toHaveBeenCalledWith(series[1]);
  });

  it('shows a missing part as missing', () => {
    render(<MessageList messages={[series[0], series[2]]} contacts={[]} loading={false} />);
    expect(screen.getByText('the first part … the third part')).toBeInTheDocument();
    const toggle = screen.getByTestId('split-group-toggle');
    expect(toggle).toHaveTextContent('2 of 3 received');
    fireEvent.click(toggle);
    expect(screen.getByText('Part 2/3 not received')).toBeInTheDocument();
  });

  it('leaves a normal message with "1/2" in it alone', () => {
    render(
      <MessageList
        messages={[
          createMessage({ id: 1, text: 'Alice: meet on 1/2 at noon', received_at: 1700000001 }),
          createMessage({ id: 2, text: 'Alice: score 2/2 today', received_at: 1700000002 }),
        ]}
        contacts={[]}
        loading={false}
      />
    );
    expect(screen.getByText('meet on 1/2 at noon')).toBeInTheDocument();
    expect(screen.getByText('score 2/2 today')).toBeInTheDocument();
    expect(screen.queryByTestId('split-group-toggle')).not.toBeInTheDocument();
  });

  it('shows every part as received when the setting is off', () => {
    setSavedSplitGrouping(false);
    render(<MessageList messages={series} contacts={[]} loading={false} />);
    expect(screen.getByText('(1/3) the first part')).toBeInTheDocument();
    expect(screen.getByText('(3/3) the third part')).toBeInTheDocument();
    expect(screen.queryByTestId('split-group-toggle')).not.toBeInTheDocument();
  });

  it('follows the setting while open', () => {
    render(<MessageList messages={series} contacts={[]} loading={false} />);
    expect(screen.getByTestId('split-group-toggle')).toBeInTheDocument();
    act(() => setSavedSplitGrouping(false));
    expect(screen.queryByTestId('split-group-toggle')).not.toBeInTheDocument();
  });
});

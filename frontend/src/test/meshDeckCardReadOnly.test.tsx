import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MeshDeckCard } from '../components/meshdeck/MeshDeckCard';
import type { Message } from '../types';

const CHAN = 'AB'.repeat(16);

function msg(): Message {
  return {
    id: 1,
    type: 'CHAN',
    conversation_key: CHAN,
    text: 'Bob: hello mesh',
    sender_timestamp: 1700000000,
    received_at: 1700000000,
    paths: [],
    txt_type: 0,
    signature: null,
    sender_key: null,
    outgoing: false,
    acked: 0,
    sender_name: 'Bob',
  };
}

describe('MeshDeckCard', () => {
  it('renders without onOpen as a plain block', () => {
    render(
      <MeshDeckCard
        message={msg()}
        senderName="Bob"
        conversationName={null}
        channels={[]}
        contacts={[]}
      />
    );
    expect(screen.getByText('hello mesh')).toBeInTheDocument();
    const card = screen.getByTestId('meshdeck-card');
    expect(card).not.toHaveAttribute('role');
    expect(card).not.toHaveAttribute('tabindex');
  });

  it('still opens with onOpen', () => {
    const onOpen = vi.fn();
    const message = msg();
    render(
      <MeshDeckCard
        message={message}
        senderName="Bob"
        conversationName={null}
        channels={[]}
        contacts={[]}
        onOpen={onOpen}
      />
    );
    const card = screen.getByTestId('meshdeck-card');
    expect(card).toHaveAttribute('role', 'button');
    fireEvent.click(card);
    expect(onOpen).toHaveBeenCalledWith(message);
  });
});

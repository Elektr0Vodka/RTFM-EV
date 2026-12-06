import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MessageList } from '../components/MessageList';
import type { Message } from '../types';

const KEY = '03a107bff3ce10be1d70dd18e74bc09967e4d6309ba50d5f1ddc8664125531b8';

function createMessage(overrides: Partial<Message> = {}): Message {
  return {
    id: 1,
    type: 'CHAN',
    conversation_key: '000102030405060708090A0B0C0D0E0F',
    text: 'Alice: signed message',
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

function renderOne(overrides: Partial<Message>) {
  return render(
    <MessageList messages={[createMessage(overrides)]} contacts={[]} loading={false} />
  );
}

describe('Verified senders badge', () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
      writable: true,
    });
  });

  it('shows the key fingerprint for a valid signature without naming the sender', () => {
    renderOne({ signature_status: 'valid', signer_key: KEY });
    const badge = screen.getByTestId('signature-badge');
    expect(badge).toHaveAttribute('data-status', 'valid');
    const title = badge.getAttribute('title') ?? '';
    expect(title).toContain('03a107bff3ce10be');
    expect(title).toContain('proves a key, not who owns a name');
    expect(badge).toHaveAccessibleName(title);
  });

  it('shows invalid softly, in the same muted style as unverifiable', () => {
    const { unmount } = renderOne({ signature_status: 'invalid' });
    const invalid = screen.getByTestId('signature-badge');
    expect(invalid).toHaveClass('text-muted-foreground');
    expect(invalid.getAttribute('title')).toMatch(/^Signed, but/);
    expect(invalid.getAttribute('title')).not.toMatch(/forg|fake|spoof|danger/i);
    unmount();
    renderOne({ signature_status: 'unverifiable' });
    const unverifiable = screen.getByTestId('signature-badge');
    expect(unverifiable).toHaveClass('text-muted-foreground');
    expect(unverifiable).toHaveAttribute('data-status', 'unverifiable');
  });

  it('shows nothing for unsigned, plain or outgoing messages', () => {
    const { unmount } = renderOne({ signature_status: 'unsigned' });
    expect(screen.queryByTestId('signature-badge')).not.toBeInTheDocument();
    unmount();
    const second = renderOne({ signature_status: null });
    expect(screen.queryByTestId('signature-badge')).not.toBeInTheDocument();
    second.unmount();
    renderOne({ signature_status: 'valid', signer_key: KEY, outgoing: true });
    expect(screen.queryByTestId('signature-badge')).not.toBeInTheDocument();
  });
});

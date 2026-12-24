import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DmOutboxItem } from '../types';

const mockGetDmOutbox = vi.fn<() => Promise<DmOutboxItem[]>>();
const mockCancel = vi.fn<(id: number) => Promise<{ status: string }>>();
const mockSendNow = vi.fn<(id: number) => Promise<DmOutboxItem>>();

vi.mock('../api', () => ({
  api: {
    getDmOutbox: () => mockGetDmOutbox(),
    cancelDmOutbox: (id: number) => mockCancel(id),
    sendDmOutboxNow: (id: number) => mockSendNow(id),
  },
}));

vi.mock('../components/ui/sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { DmOutboxStrip } from '../components/DmOutbox';
import { MessageInput } from '../components/MessageInput';
import { toast } from '../components/ui/sonner';
import { setDmOutboxItems } from '../stores/dmOutboxStore';
import { parseWsEvent } from '../wsEvents';
import { outboxStateText, toDateTimeLocalValue } from '../utils/dmOutboxText';

const ALICE = 'a11ce0' + '0'.repeat(58);
const BOB = 'b0b000' + '1'.repeat(58);
const NOW_MS = new Date(2026, 11, 24, 18, 0, 0).getTime();
const NOW = Math.floor(NOW_MS / 1000);

function item(overrides: Partial<DmOutboxItem> = {}): DmOutboxItem {
  return {
    id: 1,
    contact_key: ALICE,
    contact_name: 'Alice',
    text: 'Are you there yet?',
    smaz: false,
    mode: 'when_heard',
    send_at: null,
    state: 'waiting',
    attempt_count: 0,
    max_attempts: 5,
    next_attempt_at: null,
    forced: false,
    last_attempt_at: null,
    last_error: null,
    message_id: null,
    created_at: NOW,
    ...overrides,
  };
}

// Without a provider `t` gives the English text.
const t = (key: string, params?: Record<string, unknown>) => {
  const table: Record<string, string> = {
    dm_outbox_state_when_heard: 'when heard again',
    dm_outbox_state_at: 'at {time}',
    dm_outbox_state_retry: 'try {n} of {max}',
    dm_outbox_state_retry_in: 'try {n} of {max}, next in {wait}',
    dm_outbox_state_retry_earliest: 'try {n} of {max}, in {wait} at the earliest',
    dm_outbox_state_sending: 'sending, try {n} of {max}',
    dm_outbox_state_failed: 'failed after {n} tries',
    dm_outbox_state_now: 'sending now',
    dm_outbox_wait_minutes: '{n} min',
    dm_outbox_wait_under_minute: 'under a minute',
  };
  return (table[key] ?? key).replace(/\{(\w+)\}/g, (_m, name) => String(params?.[name]));
};

beforeEach(() => {
  vi.clearAllMocks();
  mockGetDmOutbox.mockResolvedValue([]);
  act(() => setDmOutboxItems([]));
});

describe('outboxStateText', () => {
  it('says what a fresh message waits for', () => {
    expect(outboxStateText(item(), NOW_MS, t)).toBe('when heard again');
    const atTime = outboxStateText(item({ mode: 'at_time', send_at: NOW + 1800 }), NOW_MS, t);
    expect(atTime).toMatch(/^at .*30/);
  });

  it('shows the try number and the wait after a failed try', () => {
    const text = outboxStateText(
      item({
        mode: 'at_time',
        send_at: NOW - 600,
        attempt_count: 1,
        next_attempt_at: NOW + 4 * 60,
      }),
      NOW_MS,
      t
    );
    expect(text).toMatch(/ · try 2 of 5, next in 4 min$/);
    expect(outboxStateText(item({ attempt_count: 2, next_attempt_at: NOW + 30 }), NOW_MS, t)).toBe(
      'when heard again · try 3 of 5, in under a minute at the earliest'
    );
    expect(outboxStateText(item({ attempt_count: 2, next_attempt_at: NOW - 30 }), NOW_MS, t)).toBe(
      'when heard again · try 3 of 5'
    );
  });

  it('covers sending, failed and send now', () => {
    expect(outboxStateText(item({ state: 'sending', attempt_count: 2 }), NOW_MS, t)).toBe(
      'sending, try 2 of 5'
    );
    expect(outboxStateText(item({ state: 'failed', attempt_count: 5 }), NOW_MS, t)).toBe(
      'failed after 5 tries'
    );
    expect(outboxStateText(item({ forced: true }), NOW_MS, t)).toBe('sending now');
  });
});

describe('dm_outbox WS event', () => {
  it('is a known event', () => {
    const parsed = parseWsEvent(JSON.stringify({ type: 'dm_outbox', data: { items: [item()] } }));
    expect(parsed.type).toBe('dm_outbox');
  });
});

describe('Send later control in the composer', () => {
  const onSend = vi.fn().mockResolvedValue(undefined);
  const onSendLater = vi.fn().mockResolvedValue(undefined);

  function renderComposer(withSendLater = true) {
    return render(
      <MessageInput
        onSend={onSend}
        disabled={false}
        conversationType="contact"
        placeholder="Message Alice..."
        contactName="Alice"
        onSendLater={withSendLater ? onSendLater : undefined}
      />
    );
  }

  function type(text: string) {
    fireEvent.change(screen.getByPlaceholderText('Message Alice...'), { target: { value: text } });
  }

  it('is not shown without a send-later handler (channels)', () => {
    renderComposer(false);
    expect(screen.queryByRole('button', { name: 'Send later' })).toBeNull();
  });

  it('queues the text until the contact is heard again and clears the box', async () => {
    renderComposer();
    type('  see you at eight  ');
    fireEvent.click(screen.getByRole('button', { name: 'Send later' }));
    fireEvent.click(screen.getByRole('button', { name: 'When Alice is heard again' }));

    await waitFor(() =>
      expect(onSendLater).toHaveBeenCalledWith('see you at eight', 'when_heard', null, false)
    );
    expect(onSend).not.toHaveBeenCalled();
    await waitFor(() =>
      expect((screen.getByPlaceholderText('Message Alice...') as HTMLTextAreaElement).value).toBe(
        ''
      )
    );
    expect(toast.success).toHaveBeenCalled();
  });

  it('queues the text for a set time', async () => {
    renderComposer();
    type('later');
    fireEvent.click(screen.getByRole('button', { name: 'Send later' }));
    fireEvent.click(screen.getByRole('button', { name: 'At a set time...' }));

    const when = new Date(Date.now() + 2 * 3_600_000);
    when.setSeconds(0, 0);
    fireEvent.change(screen.getByLabelText('Send at'), {
      target: { value: toDateTimeLocalValue(when) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Queue' }));

    await waitFor(() =>
      expect(onSendLater).toHaveBeenCalledWith(
        'later',
        'at_time',
        Math.floor(when.getTime() / 1000),
        false
      )
    );
  });

  it('refuses a time in the past', () => {
    renderComposer();
    type('later');
    fireEvent.click(screen.getByRole('button', { name: 'Send later' }));
    fireEvent.click(screen.getByRole('button', { name: 'At a set time...' }));
    fireEvent.change(screen.getByLabelText('Send at'), {
      target: { value: toDateTimeLocalValue(new Date(Date.now() - 3_600_000)) },
    });

    expect(screen.getByText('Pick a time in the future.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Queue' }) as HTMLButtonElement).disabled).toBe(
      true
    );
  });

  it('offers nothing to queue while the box is empty', () => {
    renderComposer();
    fireEvent.click(screen.getByRole('button', { name: 'Send later' }));
    expect(
      (screen.getByRole('button', { name: 'When Alice is heard again' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(screen.getByText('Type a message first.')).toBeTruthy();
  });

  it('keeps the text when queueing fails', async () => {
    onSendLater.mockRejectedValueOnce(new Error('Contact not found'));
    renderComposer();
    type('keep me');
    fireEvent.click(screen.getByRole('button', { name: 'Send later' }));
    fireEvent.click(screen.getByRole('button', { name: 'When Alice is heard again' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect((screen.getByPlaceholderText('Message Alice...') as HTMLTextAreaElement).value).toBe(
      'keep me'
    );
  });
});

describe('DmOutboxStrip', () => {
  it('renders nothing without waiting messages for the contact', async () => {
    mockGetDmOutbox.mockResolvedValue([item({ contact_key: BOB, contact_name: 'Bob' })]);
    const { container } = render(<DmOutboxStrip contactKey={ALICE} contactName="Alice" />);
    await waitFor(() => expect(mockGetDmOutbox).toHaveBeenCalled());
    expect(container.querySelector('[data-testid="dm-outbox-strip"]')).toBeNull();
  });

  it('lists the waiting messages of the contact with their state', async () => {
    mockGetDmOutbox.mockResolvedValue([
      item(),
      item({ id: 2, text: 'second', state: 'sending', attempt_count: 1 }),
      item({ id: 3, contact_key: BOB, contact_name: 'Bob', text: 'for bob' }),
    ]);
    render(<DmOutboxStrip contactKey={ALICE.toUpperCase()} contactName="Alice" />);

    expect(await screen.findByText('Are you there yet?')).toBeTruthy();
    expect(screen.getByText('2 waiting for Alice')).toBeTruthy();
    expect(screen.getByText('when heard again')).toBeTruthy();
    expect(screen.getByText('sending, try 1 of 5')).toBeTruthy();
    expect(screen.queryByText('for bob')).toBeNull();

    // The whole outbox shows the other contact's message too.
    fireEvent.click(screen.getByRole('button', { name: 'Whole outbox (3)' }));
    expect(await screen.findByText('for bob')).toBeTruthy();
  });

  it('follows the WS list', async () => {
    render(<DmOutboxStrip contactKey={ALICE} contactName="Alice" />);
    await waitFor(() => expect(mockGetDmOutbox).toHaveBeenCalled());
    act(() => setDmOutboxItems([item()]));
    expect(screen.getByText('Are you there yet?')).toBeTruthy();
    act(() => setDmOutboxItems([]));
    expect(screen.queryByText('Are you there yet?')).toBeNull();
  });

  it('cancels and sends now through the API', async () => {
    mockGetDmOutbox.mockResolvedValue([item()]);
    mockCancel.mockResolvedValue({ status: 'ok' });
    mockSendNow.mockResolvedValue(item({ forced: true }));
    render(<DmOutboxStrip contactKey={ALICE} contactName="Alice" />);
    await screen.findByText('Are you there yet?');

    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    await waitFor(() => expect(mockSendNow).toHaveBeenCalledWith(1));

    await waitFor(() =>
      expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(
        false
      )
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(mockCancel).toHaveBeenCalledWith(1));
  });
});

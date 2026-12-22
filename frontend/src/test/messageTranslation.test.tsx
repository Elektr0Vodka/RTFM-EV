import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../api';
import type { Message, MessageTranslation } from '../types';

const mockTranslate = vi.fn<(id: number, target: string) => Promise<MessageTranslation>>();

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      translateMessage: (id: number, target: string) => mockTranslate(id, target),
    },
  };
});

import { MessageList } from '../components/MessageList';

const KEY = 'C3B889530D4F02DB5662EA13C417F530';

function createMessage(overrides: Partial<Message> = {}): Message {
  return {
    id: 1,
    type: 'CHAN',
    conversation_key: KEY,
    text: 'Alice: goedemorgen allemaal',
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

function translation(overrides: Partial<MessageTranslation> = {}): MessageTranslation {
  return {
    message_id: 1,
    target: 'en',
    model: 'llama3.2',
    text: 'Good morning everyone',
    same_language: false,
    created_at: 1,
    cached: false,
    ...overrides,
  };
}

async function clickTranslate() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Translate' }));
  });
}

describe('MessageList Translate', () => {
  beforeEach(() => {
    mockTranslate.mockReset();
  });

  it('offers no Translate action unless it is enabled', () => {
    render(<MessageList messages={[createMessage()]} contacts={[]} loading={false} />);
    expect(screen.queryByRole('button', { name: 'Translate' })).toBeNull();
  });

  it('offers no Translate action on a reaction', () => {
    render(
      <MessageList
        messages={[createMessage({ text: 'Alice: @[Bob]👍\nABCDEFGH' })]}
        contacts={[]}
        loading={false}
        translateEnabled
      />
    );
    expect(screen.queryByRole('button', { name: 'Translate' })).toBeNull();
  });

  it('shows the translation under the message with the model, then hides it', async () => {
    mockTranslate.mockResolvedValue(translation());
    render(
      <MessageList messages={[createMessage()]} contacts={[]} loading={false} translateEnabled />
    );

    await clickTranslate();

    expect(mockTranslate).toHaveBeenCalledWith(1, 'en');
    expect(screen.getByText('Good morning everyone')).toBeInTheDocument();
    expect(
      screen.getByText('Machine translation by llama3.2. It can be wrong.')
    ).toBeInTheDocument();
    // The original stays.
    expect(screen.getByText(/goedemorgen allemaal/)).toBeInTheDocument();

    const hideButtons = screen.getAllByRole('button', { name: 'Hide translation' });
    expect(hideButtons.length).toBeGreaterThan(0);
    fireEvent.click(hideButtons[0]);
    expect(screen.queryByTestId('message-translation')).toBeNull();
    expect(screen.getByRole('button', { name: 'Translate' })).toBeInTheDocument();
  });

  it('renders the translation as plain text, not as markup or links', async () => {
    mockTranslate.mockResolvedValue(translation({ text: 'see https://evil.example **now**' }));
    render(
      <MessageList messages={[createMessage()]} contacts={[]} loading={false} translateEnabled />
    );

    await clickTranslate();

    const block = screen.getByTestId('message-translation');
    expect(block.querySelector('a')).toBeNull();
    expect(block).toHaveTextContent('see https://evil.example **now**');
  });

  it('says so when the message is already in the UI language', async () => {
    mockTranslate.mockResolvedValue(translation({ text: '', same_language: true }));
    render(
      <MessageList messages={[createMessage()]} contacts={[]} loading={false} translateEnabled />
    );

    await clickTranslate();

    expect(screen.getByText('Already in your language.')).toBeInTheDocument();
  });

  it('names the reason when the server sends a provider error code', async () => {
    mockTranslate.mockRejectedValueOnce(new ApiError('limited', 502, undefined, 'rate_limit'));
    render(
      <MessageList messages={[createMessage()]} contacts={[]} loading={false} translateEnabled />
    );

    await clickTranslate();
    expect(screen.getByRole('alert')).toHaveTextContent('is limiting requests');
  });

  it('shows an unreachable server and retries on request', async () => {
    mockTranslate
      .mockRejectedValueOnce(new ApiError('Could not reach the Ollama server', 502))
      .mockResolvedValueOnce(translation());
    render(
      <MessageList messages={[createMessage()]} contacts={[]} loading={false} translateEnabled />
    );

    await clickTranslate();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not reach the Ollama server.');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    });
    expect(mockTranslate).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Good morning everyone')).toBeInTheDocument();
  });
});

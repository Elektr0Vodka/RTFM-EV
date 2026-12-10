import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { MessageList } from '../components/MessageList';
import { MessageLayoutProvider } from '../contexts/MessageLayoutContext';
import { CHAT_MARKUP_KEY, setSavedChatMarkup } from '../utils/chatMarkupPreference';
import type { Message } from '../types';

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
    sender_name: null,
    ...overrides,
  };
}

function rowOf(container: HTMLElement, id: number): HTMLElement {
  return container.querySelector(`[data-message-id="${id}"]`) as HTMLElement;
}

afterEach(() => {
  localStorage.removeItem(CHAT_MARKUP_KEY);
});

describe('MessageList chat markup', () => {
  it('renders bold, italic, strike, mono and colour without the markers', () => {
    const { container } = render(
      <MessageList
        messages={[
          createMessage({
            text: 'Alice: **bold** __it__ ~~gone~~ ```a**b``` [r]red[/r] snake_case',
          }),
        ]}
        contacts={[]}
        loading={false}
      />
    );
    const row = rowOf(container, 1);
    expect(row.textContent).toContain('bold it gone a**b red snake_case');
    expect(row.textContent).not.toContain('**bold**');
    expect(row.querySelector('.font-bold')?.textContent).toBe('bold');
    expect(row.querySelector('.italic')?.textContent).toBe('it');
    expect(row.querySelector('.line-through')?.textContent).toBe('gone');
    expect(row.querySelector('code')?.textContent).toBe('a**b');
    const red = row.querySelector('.chat-markup-colour');
    expect(red?.getAttribute('data-colour')).toBe('r');
    expect(red?.textContent).toBe('red');
  });

  it('keeps URLs and mentions as entities inside a span', () => {
    const { container } = render(
      <MessageList
        messages={[createMessage({ text: 'Alice: **see https://x.nl/a__b__c @[Bob]**' })]}
        contacts={[]}
        loading={false}
      />
    );
    const bold = rowOf(container, 1).querySelector('.font-bold')!;
    const link = bold.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('https://x.nl/a__b__c');
    expect(bold.textContent).toContain('@Bob');
    // The brackets are how the mention travels, not how it reads.
    expect(bold.textContent).not.toContain('@[Bob]');
  });

  it('renders a span across a line break', () => {
    const { container } = render(
      <MessageList
        messages={[createMessage({ text: 'Alice: **one\ntwo**' })]}
        contacts={[]}
        loading={false}
      />
    );
    const bold = rowOf(container, 1).querySelector('.font-bold')!;
    expect(bold.querySelector('br')).not.toBeNull();
    expect(bold.textContent).toBe('onetwo');
  });

  it('shows markers verbatim when chat formatting is off', () => {
    act(() => setSavedChatMarkup(false));
    const { container } = render(
      <MessageList
        messages={[createMessage({ text: 'Alice: **bold** [r]red[/r]' })]}
        contacts={[]}
        loading={false}
      />
    );
    const row = rowOf(container, 1);
    expect(row.textContent).toContain('**bold** [r]red[/r]');
    expect(row.querySelector('.font-bold')).toBeNull();
  });

  it('renders markup in the classic lines layout (chat popup)', () => {
    const { container } = render(
      <MessageLayoutProvider value="lines">
        <MessageList
          messages={[createMessage({ text: 'Alice: _under_' })]}
          contacts={[]}
          loading={false}
        />
      </MessageLayoutProvider>
    );
    expect(rowOf(container, 1).querySelector('.underline')?.textContent).toBe('under');
  });
});

describe('MessageList quote replies', () => {
  it('shows the matched message above the reply, newest match before it', () => {
    const { container } = render(
      <MessageList
        messages={[
          createMessage({ id: 1, text: 'Alice: Hello there friend', received_at: 1700000001 }),
          createMessage({ id: 2, text: 'Alice: Hello there **again**', received_at: 1700000002 }),
          createMessage({
            id: 3,
            text: 'Bob: @[Alice] >Hello there...\nHi back',
            received_at: 1700000003,
          }),
        ]}
        contacts={[]}
        loading={false}
      />
    );
    const row = rowOf(container, 3);
    const quote = row.querySelector('[data-testid="reply-quote"]') as HTMLElement;
    expect(quote.textContent).toContain('@Alice');
    expect(quote.textContent).toContain('Hello there again');
    expect(quote.getAttribute('role')).toBe('button');
    expect(quote.textContent).not.toContain('not found');
    expect(row.textContent).toContain('Hi back');
    expect(row.textContent).not.toContain('>Hello there...');
  });

  it('shows the fragment with a hint when the quoted message is not loaded', () => {
    render(
      <MessageList
        messages={[createMessage({ id: 5, text: 'Bob: @[Alice] >Gone message...\nreply' })]}
        contacts={[]}
        loading={false}
      />
    );
    const quote = screen.getByTestId('reply-quote');
    expect(quote.textContent).toContain('Gone message');
    expect(quote.textContent).toContain('Quoted message not found here');
    expect(quote.getAttribute('role')).toBeNull();
  });

  it('matches our own message when the quote names the radio', () => {
    const { container } = render(
      <MessageList
        messages={[
          createMessage({ id: 1, text: 'Mike: my question here', outgoing: true }),
          createMessage({
            id: 2,
            text: 'Bob: @[Mike] >my question\nanswer',
            received_at: 1700000002,
          }),
        ]}
        contacts={[]}
        loading={false}
        radioName="Mike"
      />
    );
    const quote = rowOf(container, 2).querySelector('[data-testid="reply-quote"]')!;
    expect(quote.textContent).toContain('my question here');
    expect(quote.getAttribute('role')).toBe('button');
  });

  it('leaves the quote line as text when chat formatting is off', () => {
    act(() => setSavedChatMarkup(false));
    const { container } = render(
      <MessageList
        messages={[createMessage({ id: 7, text: 'Bob: @[Alice] >Hello\nreply' })]}
        contacts={[]}
        loading={false}
      />
    );
    expect(screen.queryByTestId('reply-quote')).toBeNull();
    expect(rowOf(container, 7).textContent).toContain('>Hello');
  });
});

describe('MessageList exact reply anchor (reply_to_id)', () => {
  it('quotes the anchored message, even when a newer one matches the fragment', () => {
    const { container } = render(
      <MessageList
        messages={[
          createMessage({ id: 1, text: 'Alice: Hello there friend', received_at: 1700000001 }),
          createMessage({ id: 2, text: 'Alice: Hello there again', received_at: 1700000002 }),
          createMessage({
            id: 3,
            text: 'Bob: @[Alice] >Hello there...\nHi back',
            received_at: 1700000003,
            reply_to_id: 1,
            reply_to_text: 'Alice: Hello there friend',
          }),
        ]}
        contacts={[]}
        loading={false}
      />
    );
    const quote = rowOf(container, 3).querySelector('[data-testid="reply-quote"]') as HTMLElement;
    expect(quote.textContent).toContain('Hello there friend');
    expect(quote.getAttribute('role')).toBe('button');
  });

  it('draws an MCMP reply from the server text when the message is not loaded', () => {
    const { container } = render(
      <MessageList
        messages={[
          createMessage({
            id: 8,
            text: 'Bob: @[Alice] **sure**',
            reply_to_id: 4,
            reply_to_text: 'Alice: Coffee at __ten__?',
          }),
        ]}
        contacts={[]}
        loading={false}
      />
    );
    const row = rowOf(container, 8);
    const quote = row.querySelector('[data-testid="reply-quote"]') as HTMLElement;
    expect(quote.textContent).toContain('@Alice');
    expect(quote.textContent).toContain('Coffee at ten?');
    expect(quote.getAttribute('role')).toBe('button');
    expect(quote.textContent).not.toContain('not found');
    // The @[Alice] lead moved into the quote; the reply text renders below it.
    expect(row.querySelector('.font-bold')?.textContent).toBe('sure');
    expect(row.textContent).not.toContain('@[Alice]');
  });

  it('shows "not found" when the anchored message is gone', () => {
    render(
      <MessageList
        messages={[
          createMessage({ id: 9, text: 'Bob: @[Alice] ok', reply_to_id: 4, reply_to_text: null }),
        ]}
        contacts={[]}
        loading={false}
      />
    );
    const quote = screen.getByTestId('reply-quote');
    expect(quote.textContent).toContain('@Alice');
    expect(quote.textContent).toContain('Quoted message not found here');
    expect(quote.getAttribute('role')).toBeNull();
  });

  it('renders an older "@[Name]\n>fragment.." reply as a quote', () => {
    const { container } = render(
      <MessageList
        messages={[
          createMessage({ id: 1, text: 'Alice: instellingen - standaard' }),
          createMessage({
            id: 2,
            text: 'Bob: @[Alice]\n>instelling..\nja',
            received_at: 1700000002,
          }),
        ]}
        contacts={[]}
        loading={false}
      />
    );
    const quote = rowOf(container, 2).querySelector('[data-testid="reply-quote"]')!;
    expect(quote.textContent).toContain('instellingen - standaard');
  });
});

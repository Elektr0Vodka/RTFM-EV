import { act, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MessageList } from '../components/MessageList';
import type { Message } from '../types';

// Older messages used to load on a scroll event only, and a list that fits its
// pane never sends one (#675). jsdom has no layout, so the pane is 600 px high
// here and its content is 50 px for each row.
const scrollToIndex = vi.fn();
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({ index, key: index, start: index * 50 })),
    getTotalSize: () => count * 50,
    scrollToIndex: (index: number, options: unknown) => scrollToIndex(index, options),
    measureElement: () => {},
    measure: () => {},
    scrollRect: { width: 400, height: 600 },
  }),
}));

function message(id: number, spam = false): Message {
  return {
    id,
    type: 'CHAN',
    conversation_key: 'C3B889530D4F02DB5662EA13C417F530',
    text: `Alice: message ${id}`,
    sender_timestamp: 1700000000 + id,
    received_at: 1700000000 + id,
    paths: null,
    txt_type: 0,
    signature: null,
    sender_key: null,
    outgoing: false,
    acked: 0,
    sender_name: 'Alice',
    spam,
  } as Message;
}

/** Messages `from` up to and including `to`; `visible` says which ones are not spam. */
function range(from: number, to: number, visible: (id: number) => boolean = () => true) {
  return Array.from({ length: to - from + 1 }, (_, i) => message(from + i, !visible(from + i)));
}

const original = {
  clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight')!,
  scrollHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')!,
  scrollTop: Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')!,
};

let scrollTop = 0;

beforeEach(() => {
  scrollToIndex.mockReset();
  vi.useFakeTimers();
  scrollTop = 0;
  Object.defineProperty(Element.prototype, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: () => {},
  });
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => 600 });
  Object.defineProperty(Element.prototype, 'scrollHeight', {
    configurable: true,
    get(this: Element) {
      return Math.max(600, this.querySelectorAll('[data-message-id]').length * 50);
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(Element.prototype, 'clientHeight', original.clientHeight);
  Object.defineProperty(Element.prototype, 'scrollHeight', original.scrollHeight);
  Object.defineProperty(Element.prototype, 'scrollTop', original.scrollTop);
});

/** The list asks one task after the render, once its parent is up to date too. */
const settle = () => act(() => vi.advanceTimersByTime(1));

function list(messages: Message[], props: Partial<Parameters<typeof MessageList>[0]> = {}) {
  return (
    <MessageList
      messages={messages}
      contacts={[]}
      loading={false}
      hasOlderMessages
      spamGuardEnabled
      hideSpam
      {...props}
    />
  );
}

const pane = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('.overflow-y-auto.h-full')!;
const olderButton = () => screen.getByRole('button', { name: /for older messages/i });

describe('MessageList loading older messages when the list fits the pane', () => {
  it('asks for older messages by itself when the visible ones do not fill the pane', () => {
    const onLoadOlder = vi.fn();
    render(
      list(
        range(801, 1000, (id) => id > 995),
        { onLoadOlder }
      )
    );
    settle();
    expect(onLoadOlder).toHaveBeenCalledTimes(1);
  });

  it('asks after its parent took over that there is more to load', () => {
    // As useConversationMessages does: a guard in a ref that an effect fills in,
    // and a parent's effects run after those of its children.
    const loaded = vi.fn();
    function Parent({ more }: { more: boolean }) {
      const moreRef = useRef(false);
      useEffect(() => {
        moreRef.current = more;
      }, [more]);
      return list(range(1, 3), {
        hasOlderMessages: more,
        onLoadOlder: () => {
          if (moreRef.current) loaded();
        },
      });
    }
    render(<Parent more />);
    settle();
    expect(loaded).toHaveBeenCalledTimes(1);
  });

  it('does not ask when the list can scroll', () => {
    const onLoadOlder = vi.fn();
    render(list(range(941, 1000), { onLoadOlder }));
    settle();
    expect(onLoadOlder).not.toHaveBeenCalled();
  });

  it('does not ask while loading, without older messages, or around a jump target', () => {
    const onLoadOlder = vi.fn();
    const few = range(1, 3);
    render(list(few, { onLoadOlder, loading: true }));
    settle();
    render(list(few, { onLoadOlder, loadingOlder: true }));
    settle();
    render(list(few, { onLoadOlder, hasOlderMessages: false }));
    settle();
    render(list(few, { onLoadOlder, hasNewerMessages: true }));
    settle();
    expect(onLoadOlder).not.toHaveBeenCalled();
  });

  it('goes on until the pane is full, and stops there', () => {
    const onLoadOlder = vi.fn();
    // Every page of 200 has 5 visible messages; 13 rows are more than 600 px.
    const visible = (id: number) => id % 40 === 0;
    const { rerender } = render(list(range(1801, 2000, visible), { onLoadOlder }));
    settle();
    rerender(list(range(1601, 2000, visible), { onLoadOlder }));
    settle();
    expect(onLoadOlder).toHaveBeenCalledTimes(2);
    rerender(list(range(1401, 2000, visible), { onLoadOlder }));
    settle();
    expect(onLoadOlder).toHaveBeenCalledTimes(2);
  });

  it('stops after five pages, and a press on the line looks further', () => {
    const onLoadOlder = vi.fn();
    const none = () => false;
    let from = 9801;
    const { rerender } = render(list(range(from, 10000, none), { onLoadOlder }));
    settle();
    const page = () => {
      from -= 200;
      rerender(list(range(from, 10000, none), { onLoadOlder }));
      settle();
    };
    for (let i = 0; i < 8; i += 1) page();
    expect(onLoadOlder).toHaveBeenCalledTimes(5);

    fireEvent.click(olderButton());
    expect(onLoadOlder).toHaveBeenCalledTimes(6);
    page();
    expect(onLoadOlder).toHaveBeenCalledTimes(7);
  });

  it('does not repeat a load that brought nothing', () => {
    const onLoadOlder = vi.fn();
    const few = range(1, 3);
    const { rerender } = render(list(few, { onLoadOlder }));
    settle();
    rerender(list(few, { onLoadOlder, loadingOlder: true }));
    settle();
    rerender(list(few, { onLoadOlder }));
    settle();
    expect(onLoadOlder).toHaveBeenCalledTimes(1);
  });

  it('loads on a wheel turn up at the top, where no scroll event comes', () => {
    const onLoadOlder = vi.fn();
    const { container } = render(list(range(941, 1000), { onLoadOlder }));
    settle();
    fireEvent.wheel(pane(container), { deltaY: 100 });
    fireEvent.wheel(pane(container), { deltaY: -100, ctrlKey: true });
    expect(onLoadOlder).not.toHaveBeenCalled();

    fireEvent.wheel(pane(container), { deltaY: -100 });
    fireEvent.wheel(pane(container), { deltaY: -100 });
    // One turn of the wheel is many events: they are one request.
    expect(onLoadOlder).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(1000));
    fireEvent.wheel(pane(container), { deltaY: -100 });
    expect(onLoadOlder).toHaveBeenCalledTimes(2);
  });

  it('keeps the message that was on top in place, counted in visible rows', () => {
    const onLoadOlder = vi.fn();
    // 20 visible rows in every page of 200.
    const visible = (id: number) => id % 10 === 0;
    const { container, rerender } = render(list(range(801, 1000, visible), { onLoadOlder }));
    settle();
    fireEvent.scroll(pane(container));
    scrollToIndex.mockReset();
    rerender(list(range(601, 1000, visible), { onLoadOlder }));
    settle();
    expect(scrollToIndex).toHaveBeenCalledWith(20, { align: 'start' });
  });

  it('stays at the bottom when a list that barely scrolls gets older messages', () => {
    const { container, rerender } = render(list(range(788, 800)));
    scrollTop = 50;
    fireEvent.scroll(pane(container));
    rerender(list(range(728, 800)));
    expect(scrollToIndex).not.toHaveBeenCalledWith(expect.anything(), { align: 'start' });
    act(() => vi.advanceTimersByTime(50));
    expect(scrollToIndex).toHaveBeenLastCalledWith(72, { align: 'end' });
  });

  it('leaves the top of the list alone when a new message comes in at the end', () => {
    const { container, rerender } = render(list(range(941, 1000)));
    settle();
    fireEvent.scroll(pane(container));
    scrollToIndex.mockReset();
    rerender(list(range(941, 1001)));
    settle();
    expect(scrollToIndex).not.toHaveBeenCalled();
  });
});

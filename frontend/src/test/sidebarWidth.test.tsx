import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatListColumn } from '../components/chatlist/ChatListColumn';
import { Sidebar } from '../components/Sidebar';
import { useReportChatList } from '../utils/sidebarWidth';

const KEY = 'remoteterm-sidebar-width';

function renderSidebar(props: Partial<ComponentProps<typeof Sidebar>> = {}) {
  return render(
    <Sidebar
      contacts={[]}
      channels={[]}
      activeConversation={null}
      onSelectConversation={vi.fn()}
      onNewMessage={vi.fn()}
      lastMessageTimes={{}}
      unreadCounts={{}}
      mentions={{}}
      showCracker={false}
      crackerRunning={false}
      onToggleCracker={vi.fn()}
      onMarkAllRead={vi.fn()}
      onSaveSidebarOrder={vi.fn()}
      {...props}
    />
  );
}

const nav = () => screen.getByRole('navigation');
const handle = () => screen.getByRole('separator', { name: 'Sidebar width' });
// jsdom has no PointerEvent: a MouseEvent carries clientX.
const pointer = (type: string, clientX: number) =>
  fireEvent(handle(), new MouseEvent(type, { bubbles: true, clientX, button: 0 }));

beforeEach(() => {
  localStorage.clear();
  window.innerWidth = 1280;
});

describe('sidebar width', () => {
  it('is 240px until it is changed', () => {
    renderSidebar();
    expect(nav().style.width).toBe('240px');
    expect(handle()).toHaveAttribute('aria-valuenow', '240');
  });

  it('follows the handle, within its limits, and remembers it', () => {
    const { unmount } = renderSidebar();
    pointer('pointerdown', 240);
    pointer('pointermove', 320);
    expect(nav().style.width).toBe('320px');
    pointer('pointermove', 2000);
    expect(nav().style.width).toBe('480px');
    pointer('pointermove', 0);
    expect(nav().style.width).toBe('200px');
    pointer('pointermove', 300);
    pointer('pointerup', 300);
    pointer('pointermove', 400);
    expect(nav().style.width).toBe('300px');
    unmount();
    renderSidebar();
    expect(nav().style.width).toBe('300px');
  });

  it('can be changed with the keyboard and put back with a double click', () => {
    renderSidebar();
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    expect(nav().style.width).toBe('256px');
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(nav().style.width).toBe('224px');
    fireEvent.doubleClick(handle());
    expect(nav().style.width).toBe('240px');
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('ignores a stored value that is not a width', () => {
    localStorage.setItem(KEY, 'wide');
    renderSidebar();
    expect(nav().style.width).toBe('240px');
  });

  it('leaves the rail and the phone drawer alone', () => {
    localStorage.setItem(KEY, '400');
    const { unmount } = renderSidebar({ forceExpanded: true });
    expect(nav().style.width).toBe('');
    expect(screen.queryByRole('separator', { name: 'Sidebar width' })).toBeNull();
    unmount();
    localStorage.setItem('remoteterm-sidebar-rail-collapsed', 'true');
    renderSidebar();
    expect(nav().style.width).toBe('');
    expect(screen.queryByRole('separator', { name: 'Sidebar width' })).toBeNull();
  });

  it('leaves the conversation 520px, for dragging and keys too', () => {
    localStorage.setItem(KEY, '480');
    window.innerWidth = 768;
    renderSidebar();
    expect(nav().style.width).toBe('240px');
    expect(handle()).toHaveAttribute('aria-valuenow', '240');
    expect(handle()).toHaveAttribute('aria-valuemax', '240');
    // The first step already moves it: no dead travel from the saved 480.
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(nav().style.width).toBe('224px');
    pointer('pointerdown', 224);
    pointer('pointermove', 900);
    pointer('pointerup', 900);
    expect(localStorage.getItem(KEY)).toBe('240');
  });

  it('keeps the saved width for when the window is wide again', () => {
    localStorage.setItem(KEY, '480');
    window.innerWidth = 768;
    renderSidebar();
    window.innerWidth = 1280;
    fireEvent(window, new Event('resize'));
    expect(nav().style.width).toBe('480px');
  });

  it('goes to the narrowest with Home and the widest with End', () => {
    renderSidebar();
    fireEvent.keyDown(handle(), { key: 'End' });
    expect(nav().style.width).toBe('480px');
    fireEvent.keyDown(handle(), { key: 'Home' });
    expect(nav().style.width).toBe('200px');
  });

  it('is put back by Reset to defaults in Customize sidebar', () => {
    localStorage.setItem(KEY, '400');
    renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('eases to a new width, except while the handle is dragged', () => {
    renderSidebar();
    expect(nav()).toHaveClass('transition-[width]');
    pointer('pointerdown', 240);
    expect(nav()).not.toHaveClass('transition-[width]');
    pointer('pointerup', 240);
    expect(nav()).toHaveClass('transition-[width]');
  });

  it('gives a finger a wider handle', () => {
    renderSidebar();
    expect(handle()).toHaveClass('pointer-coarse:w-6', 'pointer-coarse:-ml-3');
  });
});

const CHAT_KEY = 'remoteterm-chat-list-width';

function ShellSays({ state }: { state: 'open' | 'folded' }) {
  useReportChatList(state);
  return null;
}

function chatList() {
  return (
    <ChatListColumn
      contacts={[]}
      channels={[]}
      activeConversation={null}
      onSelectConversation={vi.fn()}
      lastMessageTimes={{}}
      unreadCounts={{}}
      mentions={{}}
      onMarkAllRead={vi.fn()}
    />
  );
}

const column = () => screen.getByTestId('chat-list-column');
const chatHandle = () => screen.getByRole('separator', { name: 'Chat list width' });
const sidebarNav = () => screen.getByRole('navigation');

describe('chat list width', () => {
  it('is 300px until it is changed, and is remembered', () => {
    window.innerWidth = 1920; // room enough for both columns
    const { unmount } = render(chatList());
    expect(column().style.width).toBe('300px');
    fireEvent.keyDown(chatHandle(), { key: 'ArrowRight' });
    expect(column().style.width).toBe('316px');
    fireEvent(
      chatHandle(),
      new MouseEvent('pointerdown', { bubbles: true, clientX: 316, button: 0 })
    );
    fireEvent(chatHandle(), new MouseEvent('pointermove', { bubbles: true, clientX: 400 }));
    fireEvent(chatHandle(), new MouseEvent('pointerup', { bubbles: true, clientX: 400 }));
    expect(column().style.width).toBe('400px');
    unmount();
    render(chatList());
    expect(column().style.width).toBe('400px');
    fireEvent.doubleClick(chatHandle());
    expect(column().style.width).toBe('300px');
    expect(localStorage.getItem(CHAT_KEY)).toBeNull();
  });

  it('stays between 240px and 640px, with a wider handle for a finger', () => {
    window.innerWidth = 1920;
    render(chatList());
    fireEvent.keyDown(chatHandle(), { key: 'End' });
    expect(column().style.width).toBe('640px');
    fireEvent.keyDown(chatHandle(), { key: 'Home' });
    expect(column().style.width).toBe('240px');
    expect(chatHandle()).toHaveClass('pointer-coarse:w-6');
  });

  it('has no handle while folded', () => {
    localStorage.setItem('rtfm-chat-list-collapsed', 'true');
    render(chatList());
    expect(column().style.width).toBe('');
    expect(screen.queryByRole('separator', { name: 'Chat list width' })).toBeNull();
  });

  it('shrinks before the sidebar, and both come back on a wider window', () => {
    window.innerWidth = 1100; // 572px for the two
    localStorage.setItem(KEY, '320');
    localStorage.setItem(CHAT_KEY, '520');
    render(
      <>
        <Sidebar
          contacts={[]}
          channels={[]}
          activeConversation={null}
          onSelectConversation={vi.fn()}
          onNewMessage={vi.fn()}
          lastMessageTimes={{}}
          unreadCounts={{}}
          mentions={{}}
          showCracker={false}
          crackerRunning={false}
          onToggleCracker={vi.fn()}
          onMarkAllRead={vi.fn()}
          onSaveSidebarOrder={vi.fn()}
        />
        <ShellSays state="open" />
        {chatList()}
      </>
    );
    const resize = (width: number) => {
      window.innerWidth = width;
      fireEvent(window, new Event('resize'));
    };
    const shown = () => [sidebarNav().style.width, column().style.width];
    // The chat list gives way first; the limits it reports follow.
    expect(shown()).toEqual(['320px', '252px']);
    expect(chatHandle()).toHaveAttribute('aria-valuemax', '252');
    // Then the sidebar, once the chat list is at its narrowest.
    resize(1000);
    expect(shown()).toEqual(['232px', '240px']);
    expect(screen.getByRole('separator', { name: 'Sidebar width' })).toHaveAttribute(
      'aria-valuemax',
      '232'
    );
    resize(1600);
    expect(shown()).toEqual(['320px', '520px']);
  });

  it('keeps the room of a folded chat list, and leaves the rail its room', () => {
    window.innerWidth = 900; // 372px for the two
    localStorage.setItem(KEY, '480');
    const { unmount } = render(
      <>
        <ShellSays state="folded" />
        <Sidebar
          contacts={[]}
          channels={[]}
          activeConversation={null}
          onSelectConversation={vi.fn()}
          onNewMessage={vi.fn()}
          lastMessageTimes={{}}
          unreadCounts={{}}
          mentions={{}}
          showCracker={false}
          crackerRunning={false}
          onToggleCracker={vi.fn()}
          onMarkAllRead={vi.fn()}
          onSaveSidebarOrder={vi.fn()}
        />
      </>
    );
    expect(sidebarNav().style.width).toBe('316px');
    unmount();
    window.innerWidth = 1100; // 572px for the two
    localStorage.setItem(CHAT_KEY, '640');
    localStorage.setItem('remoteterm-sidebar-rail-collapsed', 'true');
    renderSidebar();
    render(chatList());
    expect(column().style.width).toBe('516px');
  });

  it('keeps the stored width when a clamped column is not moved', () => {
    window.innerWidth = 1100; // the chat list shows 332px at most here
    localStorage.setItem(CHAT_KEY, '520');
    render(chatList());
    const drag = (type: string, clientX: number) =>
      fireEvent(chatHandle(), new MouseEvent(type, { bubbles: true, clientX, button: 0 }));
    expect(column().style.width).toBe('332px');
    fireEvent.keyDown(chatHandle(), { key: 'End' });
    fireEvent.keyDown(chatHandle(), { key: 'ArrowRight' });
    drag('pointerdown', 332);
    drag('pointermove', 600);
    drag('pointerup', 600);
    expect(localStorage.getItem(CHAT_KEY)).toBe('520');
    // Dragging inwards moves from what is shown, and stores only on release.
    drag('pointerdown', 332);
    drag('pointermove', 282);
    expect(column().style.width).toBe('282px');
    expect(localStorage.getItem(CHAT_KEY)).toBe('520');
    drag('pointerup', 282);
    expect(localStorage.getItem(CHAT_KEY)).toBe('282');
  });

  it('keeps a wider conversation for the wider touch handles', () => {
    const original = window.matchMedia;
    vi.stubGlobal('matchMedia', (query: string) => ({
      ...original(query),
      matches: query === '(pointer: coarse)',
    }));
    window.innerWidth = 1100;
    localStorage.setItem(CHAT_KEY, '640');
    render(chatList());
    expect(column().style.width).toBe('316px');
    vi.unstubAllGlobals();
  });

  it('is put back by Reset to defaults in Customize sidebar', () => {
    localStorage.setItem(CHAT_KEY, '400');
    renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    expect(localStorage.getItem(CHAT_KEY)).toBeNull();
  });
});

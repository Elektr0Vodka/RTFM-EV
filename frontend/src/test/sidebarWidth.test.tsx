import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Sidebar } from '../components/Sidebar';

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

beforeEach(() => localStorage.clear());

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
});

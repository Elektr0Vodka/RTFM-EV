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

  it('keeps to 45% of the window, for dragging and keys too', () => {
    localStorage.setItem(KEY, '480');
    window.innerWidth = 768;
    renderSidebar();
    expect(nav().style.width).toBe('345px');
    expect(handle()).toHaveAttribute('aria-valuenow', '345');
    expect(handle()).toHaveAttribute('aria-valuemax', '345');
    // The first step already moves it: no dead travel from the saved 480.
    fireEvent.keyDown(handle(), { key: 'ArrowLeft' });
    expect(nav().style.width).toBe('329px');
    pointer('pointerdown', 329);
    pointer('pointermove', 900);
    expect(localStorage.getItem(KEY)).toBe('345');
    pointer('pointerup', 900);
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
    expect(handle()).toHaveClass('pointer-coarse:w-4', 'pointer-coarse:-ml-3');
  });
});

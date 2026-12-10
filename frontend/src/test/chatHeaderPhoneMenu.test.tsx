import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ChatHeader } from '../components/ChatHeader';
import { SIDEBAR_DRAWER_QUERY } from '../map/controls/breakpoints';
import { makeContactChatHeaderProps } from './helpers/chatHeaderProps';

const originalMatchMedia = globalThis.matchMedia;

function mockPhoneWidth() {
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: query === SIDEBAR_DRAWER_QUERY,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }),
  });
}

afterEach(() => {
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
});

describe('ChatHeader on phone widths', () => {
  it('keeps notifications and favorite in the row and hides the rest', () => {
    mockPhoneWidth();
    render(<ChatHeader {...makeContactChatHeaderProps()} />);

    expect(screen.getByRole('button', { name: 'Notification settings' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add to favorites' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'More actions' })).toBeInTheDocument();
    for (const name of ['Path discovery', 'Direct trace', 'Delete']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
  });

  it('runs the same action from the menu and closes it', async () => {
    mockPhoneWidth();
    const onTrace = vi.fn();
    const onDeleteContact = vi.fn();
    render(<ChatHeader {...makeContactChatHeaderProps({ onTrace, onDeleteContact })} />);

    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const menu = screen.getByTestId('chat-header-menu');
    const trace = screen.getByRole('button', { name: 'Direct trace' });
    expect(menu).toContainElement(trace);
    expect(menu.lastElementChild).toBe(screen.getByRole('button', { name: 'Delete' }));

    await userEvent.click(trace);
    expect(onTrace).toHaveBeenCalledTimes(1);
    expect(onDeleteContact).not.toHaveBeenCalled();
    expect(screen.queryByTestId('chat-header-menu')).toBeNull();
  });

  it('stays open for the share location submenu', async () => {
    mockPhoneWidth();
    render(<ChatHeader {...makeContactChatHeaderProps({ onInsertLocation: vi.fn() })} />);

    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    await userEvent.click(screen.getByRole('button', { name: 'Share location' }));
    expect(screen.getByTestId('chat-header-menu')).toContainElement(
      screen.getByRole('button', { name: 'My current GPS' })
    );
  });

  it('has no overflow menu on wider screens', () => {
    render(<ChatHeader {...makeContactChatHeaderProps()} />);

    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });
});

import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { AtlasSidebarFoot, AtlasSidebarHead } from '../components/shell/AtlasSidebar';
import { LiveDot } from '../components/shell/LiveDot';
import { CommandPalette } from '../components/CommandPalette';
import { StatusBar } from '../components/StatusBar';
import { useThemeLayout } from '../hooks/useThemeLayout';
import { COMMAND_PALETTE_OPEN_EVENT, openCommandPalette } from '../utils/commandPalette';
import { summarizeChatsUnread } from '../utils/chatsUnread';
import { getStateKey } from '../utils/conversationState';
import { applyTheme, getThemeLayout } from '../utils/theme';
import { setShowBatteryPercent } from '../utils/batteryDisplay';
import type { Channel, Contact, HealthStatus, RadioConfig } from '../types';

const health: HealthStatus = {
  status: 'degraded',
  radio_connected: false,
  radio_initializing: false,
  connection_info: null,
  database_size_mb: 1.2,
  oldest_undecrypted_timestamp: null,
  fanout_statuses: {},
};

describe('theme layout', () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  it('is atlas for the MCEU themes and classic for everything else', () => {
    expect(getThemeLayout('mceu-light')).toBe('atlas');
    expect(getThemeLayout('mceu-dark')).toBe('atlas');
    expect(getThemeLayout('original')).toBe('classic');
    expect(getThemeLayout('darkdutch')).toBe('classic');
    expect(getThemeLayout('no-such-theme')).toBe('classic');
  });

  it('useThemeLayout follows theme changes', () => {
    const { result } = renderHook(() => useThemeLayout());
    expect(result.current).toBe('classic');

    act(() => applyTheme('mceu-dark'));
    expect(result.current).toBe('atlas');

    act(() => applyTheme('original'));
    expect(result.current).toBe('classic');
  });
});

describe('AtlasSidebarHead', () => {
  it('shows the brand and the collapse button, without a search', () => {
    render(
      <AtlasSidebarHead brandName="My Mesh" railToggle={<button type="button">Fold</button>} />
    );

    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('My Mesh');
    expect(heading.parentElement).toContainElement(screen.getByRole('button', { name: 'Fold' }));
    expect(screen.queryByRole('button', { name: 'Search anything' })).not.toBeInTheDocument();
  });

  it('is as high as the top bar beside it', () => {
    render(<AtlasSidebarHead brandName="My Mesh" />);
    render(<StatusBar health={health} config={null} onSettingsClick={vi.fn()} variant="topbar" />);

    expect(screen.getByRole('heading', { level: 1 }).parentElement).toHaveClass('h-11');
    expect(screen.getByRole('banner')).toHaveClass('h-11');
  });

  it('puts the button above the logo on the rail, without the name', () => {
    render(
      <AtlasSidebarHead brandName="My Mesh" rail railToggle={<button type="button">Fold</button>} />
    );

    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('');
    expect(
      screen.getByRole('button', { name: 'Fold' }).compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
});

describe('AtlasSidebarFoot', () => {
  function renderFoot(props: Partial<Parameters<typeof AtlasSidebarFoot>[0]> = {}) {
    const handlers = {
      onSettingsClick: vi.fn(),
      onOpenChatWindow: vi.fn(),
      onOpenThemeSettings: vi.fn(),
    };
    render(<AtlasSidebarFoot form="icons" settingsMode={false} {...handlers} {...props} />);
    return handlers;
  }

  it('has a named Settings row above one row of icon buttons', () => {
    const handlers = renderFoot({ form: 'icons' });

    expect(screen.getByRole('button', { name: 'Settings' })).toHaveTextContent('Settings');
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(handlers.onSettingsClick).toHaveBeenCalledTimes(1);

    const chatWindow = screen.getByRole('button', { name: 'Chat window' });
    expect(chatWindow).toHaveTextContent('');
    fireEvent.click(chatWindow);
    expect(handlers.onOpenChatWindow).toHaveBeenCalledTimes(1);

    const theme = screen.getByRole('button', { name: 'Color scheme' });
    expect(theme).toHaveTextContent('');
    fireEvent.click(theme);
    expect(handlers.onOpenThemeSettings).toHaveBeenCalledTimes(1);

    const language = screen.getByRole('button', { name: 'Language' });
    expect(language).toHaveTextContent(/^EN$/);
    expect(theme.parentElement).toContainElement(chatWindow);
    expect(theme.parentElement).toContainElement(language);
    expect(theme.parentElement).not.toContainElement(
      screen.getByRole('button', { name: 'Settings' })
    );
  });

  it('opens the language menu upwards, across the icon row', () => {
    renderFoot({ form: 'icons' });

    fireEvent.click(screen.getByRole('button', { name: 'Language' }));

    const menu = screen.getByRole('menu');
    expect(menu).toHaveClass('bottom-full', 'inset-x-2');
    expect(menu).not.toHaveClass('mt-1');
    // The wrapper must not be the positioned one, or the menu gets the button's width.
    expect(menu.parentElement).not.toHaveClass('relative');
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Nederlands/ }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('turns the settings row into "Back" while settings are open', () => {
    renderFoot({ settingsMode: true });

    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument();
  });

  it('leaves the chat window row out when there is no handler', () => {
    renderFoot({ onOpenChatWindow: undefined });

    expect(screen.queryByRole('button', { name: 'Chat window' })).not.toBeInTheDocument();
  });

  it('keeps labelled icon buttons on the rail and drops the language row', () => {
    renderFoot({ form: 'rail' });

    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chat window' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Color scheme' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Language' })).not.toBeInTheDocument();
    expect(screen.queryByText('Settings')).not.toBeInTheDocument();
  });
});

describe('StatusBar topbar variant', () => {
  const connected: HealthStatus = {
    ...health,
    status: 'ok',
    radio_connected: true,
    radio_stats: { battery_mv: 4100 } as HealthStatus['radio_stats'],
  };
  const config = {
    name: 'My Node',
    public_key: 'AB'.repeat(32),
    path_hash_mode: 1,
  } as RadioConfig;

  it('has a search in the middle that asks for the command palette', () => {
    const onOpen = vi.fn();
    window.addEventListener(COMMAND_PALETTE_OPEN_EVENT, onOpen);
    render(<StatusBar health={health} config={null} onSettingsClick={vi.fn()} variant="topbar" />);

    const search = screen.getByRole('button', { name: 'Search anything' });
    expect(search).toHaveTextContent('Ctrl K');
    expect(screen.getByRole('banner').children[1]).toBe(search);
    fireEvent.click(search);
    expect(onOpen).toHaveBeenCalledTimes(1);

    window.removeEventListener(COMMAND_PALETTE_OPEN_EVENT, onOpen);
  });

  it('puts the radio state and battery left, traffic, sound and the node right', () => {
    setShowBatteryPercent(true);
    render(
      <StatusBar health={connected} config={config} onSettingsClick={vi.fn()} variant="topbar" />
    );

    const [left, , right] = Array.from(screen.getByRole('banner').children) as HTMLElement[];
    expect(left).toContainElement(screen.getByRole('status', { name: 'Radio OK' }));
    expect(left).toContainElement(screen.getByRole('status', { name: /battery/i }));
    expect(right).toContainElement(screen.getByRole('status', { name: /packets/i }));
    expect(right).toContainElement(screen.getByRole('button', { name: /soundscape/i }));
    expect(right).toContainElement(screen.getByText('My Node'));
    expect(right).toContainElement(screen.getByText('abab'));
  });

  it('shows the radio state and leaves the brand and app controls to the sidebar', () => {
    render(
      <StatusBar
        health={health}
        config={null}
        onSettingsClick={vi.fn()}
        onMenuClick={vi.fn()}
        onOpenChatWindow={vi.fn()}
        variant="topbar"
      />
    );

    expect(screen.getByRole('status', { name: 'Radio disconnected' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chat window' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open menu' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open theme settings' })).not.toBeInTheDocument();
  });

  it('the classic bar hands the theme button to the parent when asked to', () => {
    const onOpenThemeSettings = vi.fn();
    render(
      <StatusBar
        health={health}
        config={null}
        onSettingsClick={vi.fn()}
        onOpenThemeSettings={onOpenThemeSettings}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open theme settings' }));
    expect(onOpenThemeSettings).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('StatusBar phonebar variant', () => {
  const connected: HealthStatus = {
    ...health,
    status: 'ok',
    radio_connected: true,
    radio_stats: { battery_mv: 4100 } as HealthStatus['radio_stats'],
  };
  const config = {
    name: 'My Node',
    public_key: 'AB'.repeat(32),
    path_hash_mode: 1,
  } as RadioConfig;

  function renderBar(props: Partial<Parameters<typeof StatusBar>[0]> = {}) {
    const handlers = { onMenuClick: vi.fn(), onChatsClick: vi.fn() };
    render(
      <StatusBar
        health={connected}
        config={config}
        brandName="My Mesh"
        onSettingsClick={vi.fn()}
        onOpenChatWindow={vi.fn()}
        variant="phonebar"
        {...handlers}
        {...props}
      />
    );
    return handlers;
  }

  it('has menu and radio status left, live dot, chats and search right', () => {
    const handlers = renderBar();
    const onOpen = vi.fn();
    window.addEventListener(COMMAND_PALETTE_OPEN_EVENT, onOpen);

    const order = [
      screen.getByRole('button', { name: 'Open menu' }),
      screen.getByRole('button', { name: 'Radio OK' }),
      screen.getByRole('img', { name: /packets/i }),
      screen.getByRole('button', { name: 'Chats' }),
      screen.getByRole('button', { name: 'Search anything' }),
    ];
    order
      .slice(1)
      .forEach((el, i) =>
        expect(order[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      );
    order[0].click();
    order[3].click();
    order[4].click();
    expect(handlers.onMenuClick).toHaveBeenCalledTimes(1);
    expect(handlers.onChatsClick).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
    window.removeEventListener(COMMAND_PALETTE_OPEN_EVENT, onOpen);

    // The app controls are in the drawer.
    expect(screen.queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chat window' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('My Mesh');
  });

  it('opens status, battery, node and sound from the radio status', () => {
    renderBar();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Radio OK' }));

    const panel = within(screen.getByRole('dialog', { name: 'Radio status' }));
    expect(panel.getByText('Radio OK')).toBeInTheDocument();
    // Also with the battery left out of the status bar, which is the default.
    expect(panel.getByRole('status', { name: /battery/i })).toHaveTextContent('4100');
    expect(panel.getByText('My Node')).toBeInTheDocument();
    expect(panel.getByText('abab')).toBeInTheDocument();
    expect(panel.getByRole('button', { name: /soundscape/i })).toBeInTheDocument();
    expect(panel.queryByRole('button', { name: 'Reconnect' })).not.toBeInTheDocument();
  });

  it('offers Reconnect there when the radio is gone', async () => {
    const reconnect = vi
      .spyOn(api, 'reconnectRadio')
      .mockResolvedValue({ status: 'ok', message: 'ok', connected: false });
    renderBar({ health });

    fireEvent.click(screen.getByRole('button', { name: 'Radio disconnected' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }));
    expect(reconnect).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: 'Reconnect' })).toBeEnabled();
    reconnect.mockRestore();
  });

  it('shows the unread total on the chats and a dot on the menu', () => {
    renderBar({ chatsUnread: { count: 3, mention: false, highlight: true } });

    expect(screen.getByRole('button', { name: 'Chats, 3 unread messages' })).toHaveTextContent('3');
    expect(screen.getByTestId('phone-menu-dot')).toBeInTheDocument();
  });

  it('caps the number and shows neither without unread messages', () => {
    const { unmount } = render(
      <StatusBar
        health={connected}
        config={null}
        onSettingsClick={vi.fn()}
        onMenuClick={vi.fn()}
        onChatsClick={vi.fn()}
        chatsUnread={{ count: 120, mention: true, highlight: true }}
        variant="phonebar"
      />
    );
    expect(screen.getByTestId('phone-chats-count')).toHaveTextContent('99+');
    expect(
      screen.getByRole('button', { name: 'Chats, 120 unread messages, mentions you' })
    ).toBeInTheDocument();
    unmount();

    renderBar({ chatsUnread: { count: 0, mention: false, highlight: false } });
    expect(screen.queryByTestId('phone-chats-count')).not.toBeInTheDocument();
    expect(screen.queryByTestId('phone-menu-dot')).not.toBeInTheDocument();
  });

  it('carries the anchors of the buddy tours', () => {
    renderBar();
    const anchors = [...document.querySelectorAll('[data-buddy-anchor]')].flatMap((el) =>
      (el.getAttribute('data-buddy-anchor') ?? '').split(' ')
    );
    expect(anchors).toEqual(['nav-menu', 'status-radio', 'status-battery', 'nav-chats']);
  });
});

describe('LiveDot', () => {
  it('is an open ring while no packets come in', () => {
    render(<LiveDot />);
    expect(screen.getByRole('img', { name: /packets/i })).toHaveAttribute('data-live', 'false');
  });
});

describe('summarizeChatsUnread', () => {
  const channel = (key: string, muted = false) => ({ key, muted }) as Channel;
  const contact = (public_key: string, type = 1) => ({ public_key, type }) as Contact;

  it('leaves out muted channels and blocked contacts', () => {
    const total = summarizeChatsUnread({
      channels: [channel('AA'), channel('BB', true)],
      contacts: [contact('11'), contact('22')],
      unreadCounts: {
        [getStateKey('channel', 'AA')]: 2,
        [getStateKey('channel', 'BB')]: 5,
        [getStateKey('contact', '22')]: 7,
      },
      mentions: {},
      isContactBlocked: (c) => c.public_key === '22',
    });
    expect(total).toEqual({ count: 2, mention: false, highlight: false });
  });

  it('turns red for a direct message or a mention, not for a repeater', () => {
    const base = { channels: [channel('AA')], mentions: {}, isContactBlocked: () => false };
    const waiting = { [getStateKey('contact', '11')]: 1 };
    const highlight = (over: object) =>
      summarizeChatsUnread({ ...base, contacts: [], unreadCounts: {}, ...over }).highlight;
    expect(highlight({ contacts: [contact('11')], unreadCounts: waiting })).toBe(true);
    expect(highlight({ contacts: [contact('11', 2)], unreadCounts: waiting })).toBe(false);
    expect(highlight({ mentions: { [getStateKey('channel', 'AA')]: true } })).toBe(true);
  });
});

describe('command palette open request', () => {
  beforeEach(() => {
    // cmdk calls scrollIntoView on mount; jsdom does not implement it.
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });
  });

  it('opens when openCommandPalette() is called', () => {
    render(
      <CommandPalette
        contacts={[]}
        channels={[]}
        onSelectConversation={vi.fn()}
        onOpenSettings={vi.fn()}
        showCracker={false}
        onToggleCracker={vi.fn()}
      />
    );
    expect(screen.queryByPlaceholderText('Jump to...')).not.toBeInTheDocument();

    act(() => openCommandPalette());

    expect(screen.getByPlaceholderText('Jump to...')).toBeInTheDocument();
  });
});

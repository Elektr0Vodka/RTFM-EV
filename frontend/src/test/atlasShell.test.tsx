import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AtlasSidebarFoot, AtlasSidebarHead } from '../components/shell/AtlasSidebar';
import { AtlasTabBar } from '../components/shell/AtlasTabBar';
import { CommandPalette } from '../components/CommandPalette';
import { StatusBar } from '../components/StatusBar';
import { useThemeLayout } from '../hooks/useThemeLayout';
import { COMMAND_PALETTE_OPEN_EVENT, openCommandPalette } from '../utils/commandPalette';
import { applyTheme, getThemeLayout } from '../utils/theme';
import { setShowBatteryPercent } from '../utils/batteryDisplay';
import type { HealthStatus, RadioConfig } from '../types';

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
    render(<AtlasSidebarFoot settingsMode={false} {...handlers} {...props} />);
    return handlers;
  }

  it('has a named Settings row above one row of icon buttons on the desktop', () => {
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

  it('has named rows for settings, chat window, language and theme in the phone drawer', () => {
    const handlers = renderFoot();

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(handlers.onSettingsClick).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Chat window' }));
    expect(handlers.onOpenChatWindow).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Color scheme' }));
    expect(handlers.onOpenThemeSettings).toHaveBeenCalledTimes(1);

    expect(screen.getByRole('button', { name: 'Language' })).toHaveTextContent('English');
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
  it('keeps the brand and the radio state and drops the menu and app controls', () => {
    render(
      <StatusBar
        health={health}
        config={null}
        brandName="My Mesh"
        onSettingsClick={vi.fn()}
        onMenuClick={vi.fn()}
        onOpenChatWindow={vi.fn()}
        variant="phonebar"
      />
    );

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('My Mesh');
    expect(screen.getByRole('status', { name: 'Radio disconnected' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open menu' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Chat window' })).not.toBeInTheDocument();
  });
});

describe('AtlasTabBar', () => {
  it('has four tabs, marks the active one and reports taps', () => {
    const onSelect = vi.fn();
    render(<AtlasTabBar active="map" onSelect={onSelect} />);

    const names = screen.getAllByRole('button').map((b) => b.textContent);
    // Map and My Node carry their page names (page registry).
    expect(names).toEqual(['Chats', 'Node Map', 'My Node', 'More']);
    expect(screen.getByRole('button', { name: 'Node Map' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(screen.getByRole('button', { name: 'Chats' })).not.toHaveAttribute('aria-current');

    fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(onSelect).toHaveBeenCalledWith('more');
  });

  it('marks no tab when the page has none', () => {
    render(<AtlasTabBar active={null} onSelect={vi.fn()} />);

    for (const button of screen.getAllByRole('button')) {
      expect(button).not.toHaveAttribute('aria-current');
    }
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

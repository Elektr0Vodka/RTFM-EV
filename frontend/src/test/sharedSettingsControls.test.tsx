import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SharedSettingsHost } from '../components/SharedSettingsHost';
import { AccessibilitySettings } from '../components/settings/AccessibilitySettings';
import { BuddySettings } from '../components/settings/BuddySettings';
import { CrtEffects } from '../components/settings/CrtEffects';
import { SharedSettingsPanel } from '../components/settings/SharedSettingsPanel';
import { ThemeSelector } from '../components/settings/ThemeSelector';
import { ThisDeviceOnly } from '../components/settings/ThisDeviceOnly';
import { useAppSettings } from '../hooks/useAppSettings';
import { useSoundSettings } from '../hooks/useSharedSettings';
import { DEFAULT_SOUND_EVENTS } from '../lib/soundEvents';
import type { AppSettings, SharedSettingsPayload } from '../types';
import {
  isOwnSetting,
  receiveSharedSettings,
  resetSharedSettingsForTests,
  writeOwnSounds,
} from '../utils/sharedSettings';
import { applyTheme, followSharedLook, getSavedTheme } from '../utils/theme';

const mocks = vi.hoisted(() => ({
  updateSettings: vi.fn(),
  getSettings: vi.fn(),
  error: vi.fn(),
}));
vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return {
    ...actual,
    api: {
      ...actual.api,
      updateSettings: mocks.updateSettings,
      getSettings: mocks.getSettings,
    },
  };
});
vi.mock('../components/ui/sonner', () => ({
  toast: { success: vi.fn(), error: mocks.error },
}));

const QUESTION = 'Follow the same settings on all your devices?';
const box = (setting: string) =>
  screen.getByRole('checkbox', { name: `This device only: ${setting}` });

beforeEach(() => {
  localStorage.clear();
  resetSharedSettingsForTests();
  vi.clearAllMocks();
  mocks.updateSettings.mockImplementation(async (update) => ({
    interface_settings: update.interface_settings ?? {},
  }));
});
afterEach(() => {
  resetSharedSettingsForTests();
  delete document.documentElement.dataset.theme;
});

describe('"This device only"', () => {
  it('stands beside the theme, both CRT groups and the buddy', () => {
    localStorage.setItem('rtfm-buddy-discovered', '1');
    render(
      <>
        <ThemeSelector />
        <CrtEffects />
        <BuddySettings />
      </>
    );
    for (const name of ['Theme', 'CRT effects', 'Map tint', 'Buddy']) {
      expect(box(name)).not.toBeChecked();
    }
  });

  it('keeps this browser on its own theme until it is unticked', () => {
    followSharedLook();
    act(() => receiveSharedSettings({ theme: 'ios' }));
    render(<ThemeSelector />);
    fireEvent.click(box('Theme'));
    expect(box('Theme')).toBeChecked();
    act(() => receiveSharedSettings({ theme: 'light' }));
    expect(getSavedTheme()).toBe('ios');
    fireEvent.click(box('Theme'));
    expect(getSavedTheme()).toBe('light');
    // The picker shows it as well.
    expect(screen.getByDisplayValue('light')).toBeChecked();
  });
});

describe('the panel', () => {
  it('says what this browser keeps, and offers both ways out only then', async () => {
    render(<SharedSettingsPanel />);
    expect(screen.getByRole('status')).toHaveTextContent('follows the shared settings');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('names the own settings and follows again on request', () => {
    localStorage.setItem('rtfm-own-settings', JSON.stringify({ own: ['winter', 'theme'] }));
    receiveSharedSettings({ theme: 'ios', winter: { winter: true } });
    render(<SharedSettingsPanel />);
    expect(screen.getByRole('status')).toHaveTextContent('Theme, Winter');
    fireEvent.click(screen.getByRole('button', { name: 'Follow the shared settings here' }));
    expect(screen.getByRole('status')).toHaveTextContent('follows the shared settings');
    expect(getSavedTheme()).toBe('ios');
  });

  it('makes this browser the example', async () => {
    localStorage.setItem('rtfm-own-settings', JSON.stringify({ own: ['theme'] }));
    localStorage.setItem('remoteterm-theme', 'light');
    render(
      <>
        <SharedSettingsHost />
        <SharedSettingsPanel />
      </>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Use these settings on all my devices' }));
    await waitFor(() =>
      expect(mocks.updateSettings).toHaveBeenCalledWith({ interface_settings: { theme: 'light' } })
    );
    expect(isOwnSetting('theme')).toBe(false);
  });
});

describe('the question after the upgrade', () => {
  beforeEach(() => localStorage.setItem('remoteterm-theme', 'light'));

  it('comes at the first change, once', async () => {
    render(<SharedSettingsHost />);
    act(() => applyTheme('ios'));
    expect(await screen.findByText(QUESTION, {}, { timeout: 3000 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep this browser as it is' }));
    await waitFor(() => expect(screen.queryByText(QUESTION)).toBeNull());
    expect(mocks.updateSettings).not.toHaveBeenCalled();
    expect(isOwnSetting('theme')).toBe(true);
  });

  it('shares the change on yes', async () => {
    render(<SharedSettingsHost />);
    act(() => applyTheme('ios'));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Follow from now on' }, { timeout: 3000 })
    );
    await waitFor(() =>
      expect(mocks.updateSettings).toHaveBeenCalledWith({ interface_settings: { theme: 'ios' } })
    );
  });
});

it('says so when a shared change cannot be saved', async () => {
  mocks.updateSettings.mockRejectedValue(new Error('offline'));
  render(<SharedSettingsHost />);
  act(() => applyTheme('ios'));
  await waitFor(() =>
    expect(mocks.error).toHaveBeenCalledWith(expect.any(String), { description: 'offline' })
  );
  expect(getSavedTheme()).toBe('original');
});

it('says that font and colours for the eyes stay in this browser', () => {
  render(<AccessibilitySettings />);
  expect(screen.getByText(/Kept in this browser only/)).toBeInTheDocument();
});

describe('sounds', () => {
  const app = {
    sound_events: { ...DEFAULT_SOUND_EVENTS, dm: { enabled: true, choice: 'bong' } },
    mention_sound_volume: 70,
  } as AppSettings;

  it('come from the server, or from this browser with "This device only"', () => {
    const { result } = renderHook(() => useSoundSettings(app));
    expect(result.current).toMatchObject({ own: false, volume: 70 });
    expect(result.current.events.dm.enabled).toBe(true);

    render(
      <ThisDeviceOnly
        setting="sounds"
        values={() => ({ events: JSON.stringify(app.sound_events), volume: '70' })}
      />
    );
    fireEvent.click(box('Sounds'));
    expect(result.current).toMatchObject({ own: true, volume: 70 });
    act(() => writeOwnSounds({ volume: '10', events: '{"dm":{"enabled":false}}' }));
    expect(result.current.volume).toBe(10);
    expect(result.current.events.dm.enabled).toBe(false);
    // Events a newer version added have their default.
    expect(result.current.events.mention).toEqual(DEFAULT_SOUND_EVENTS.mention);
  });
});

it('takes a change of another browser from the live event', async () => {
  mocks.getSettings.mockResolvedValue({ hide_spam: true, interface_settings: { theme: 'ios' } });
  followSharedLook();
  const { result } = renderHook(() => useAppSettings());
  await act(async () => result.current.fetchAppSettings());
  expect(document.documentElement.dataset.theme).toBe('ios');
  act(() =>
    result.current.applySharedSettings({
      interface_settings: { theme: 'light' },
      sound_events: DEFAULT_SOUND_EVENTS,
      mention_sound_volume: 33,
      mention_sound_custom: null,
    } as SharedSettingsPayload)
  );
  expect(document.documentElement.dataset.theme).toBe('light');
  expect(result.current.appSettings).toMatchObject({ hide_spam: true, mention_sound_volume: 33 });
});

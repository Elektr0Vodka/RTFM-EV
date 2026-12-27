import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ThemeTrialBar, useTryTheme } from '../components/themeEditor/ThemeTrialBar';
import { toast } from '../components/ui/sonner';
import { useDismiss } from '../hooks/useDismiss';
import { I18nProvider } from '../i18n/I18nProvider';
import { resetMadeThemesForTests } from '../lib/themes/madeThemes';
import { THEME_SCHEMA, type MadeTheme } from '../lib/themes/parseTheme';
import { openThemeEditor, resetThemeDraftForTests } from '../lib/themes/themeDraft';
import { endThemeTrial, startThemeTrial } from '../lib/themes/themeTrial';
import { receiveSharedSettings, resetSharedSettingsForTests } from '../utils/sharedSettings';
import { applyTheme, getEffectiveTheme, getSavedTheme, previewTheme } from '../utils/theme';

const api = vi.hoisted(() => ({ listMadeThemes: vi.fn(), createMadeTheme: vi.fn() }));
vi.mock('../api', () => ({ api, ApiError: Error }));

const theme: MadeTheme = {
  format: THEME_SCHEMA.format,
  version: 1,
  name: 'From a friend',
  variants: { dark: { base: 'crt-green', colors: { background: '#101018' } } },
};
const root = document.documentElement;
const onPage = () => ({ base: root.dataset.theme, made: 'madeTheme' in root.dataset });
const TRIED = { base: 'crt-green', made: true };
const BEFORE = { base: 'light', made: false };
const button = (name: string) => screen.getByRole('button', { name });
const bar = () => screen.queryByRole('dialog', { name: 'Keep this theme?' });
const stores = () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);

const TryIt = () => {
  const tryTheme = useTryTheme();
  return <button onClick={() => tryTheme(theme)}>Try it</button>;
};
function start() {
  render(
    <I18nProvider>
      <TryIt />
      <ThemeTrialBar />
    </I18nProvider>
  );
  fireEvent.click(button('Try it'));
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  sessionStorage.clear();
  resetSharedSettingsForTests();
  resetMadeThemesForTests();
  resetThemeDraftForTests();
  vi.clearAllMocks();
  api.listMadeThemes.mockResolvedValue([]);
  api.createMadeTheme.mockImplementation(async (value) => ({
    id: 'n1',
    theme: value,
    revision: 1,
  }));
  applyTheme('light');
});
afterEach(() => {
  act(endThemeTrial);
  resetThemeDraftForTests();
  previewTheme(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('trying an imported theme', () => {
  it('shows it here, chooses and stores nothing, and asks', () => {
    const before = stores();
    start();
    expect(onPage()).toEqual(TRIED);
    expect(getEffectiveTheme()).toBe('crt-green');
    expect(getSavedTheme()).toBe('light');
    expect(stores()).toBe(before);
    expect(api.createMadeTheme).not.toHaveBeenCalled();
    expect(bar()).toHaveTextContent('From a friend');
    expect(bar()).toHaveTextContent('15');
    // Nobody else has it yet.
    expect(bar()).toHaveTextContent('If you keep it, every browser');
  });

  it('goes back by itself after 15 seconds, and can be tried again', () => {
    const info = vi.spyOn(toast, 'info');
    start();
    act(() => void vi.advanceTimersByTime(14_000));
    expect(onPage()).toEqual(TRIED);
    expect(bar()).toHaveTextContent(/\b1 second/);
    act(() => void vi.advanceTimersByTime(1_100));
    expect(onPage()).toEqual(BEFORE);
    expect(bar()).toBeNull();
    expect(info).toHaveBeenCalledTimes(1);
    const { action } = info.mock.calls[0][1] as unknown as { action: { onClick: () => void } };
    act(() => action.onClick());
    expect(onPage()).toEqual(TRIED);
    expect(bar()).toHaveTextContent('15');
  });

  it('starts on the safe side: "Go back" has the focus, and a held key does nothing', () => {
    start();
    expect(button('Go back')).toHaveFocus();
    expect(fireEvent.keyDown(button('Go back'), { key: 'Enter', repeat: true })).toBe(false);
    fireEvent.click(button('Go back'));
    expect(onPage()).toEqual(BEFORE);
    expect(bar()).toBeNull();
  });

  it.each([true, false])('goes back on Escape and closes nothing else (skips: %s)', (skips) => {
    const close = vi.fn();
    const Panel = () => {
      useDismiss({ enabled: true, onDismiss: close, inside: [], skipHandledEscape: skips });
      return null;
    };
    render(<Panel />);
    start();
    fireEvent.keyDown(button('Go back'), { key: 'Escape' });
    expect(onPage()).toEqual(BEFORE);
    expect(close).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('stores and chooses it on "Keep", and does not go back any more', async () => {
    start();
    fireEvent.click(button('Keep'));
    await waitFor(() => expect(getSavedTheme()).toBe('made:n1'));
    expect(api.createMadeTheme).toHaveBeenCalledWith(theme);
    expect(bar()).toBeNull();
    act(() => void vi.advanceTimersByTime(60_000));
    expect(onPage()).toEqual(TRIED);
  });

  it('goes back and says so when it cannot be stored', async () => {
    const error = vi.spyOn(toast, 'error');
    api.createMadeTheme.mockRejectedValue(new Error('There are 40 themes already'));
    start();
    fireEvent.click(button('Keep'));
    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(error.mock.calls[0][1]?.description).toBe('There are 40 themes already');
    expect(onPage()).toEqual(BEFORE);
    expect(getSavedTheme()).toBe('light');
  });

  it('can go back while the server takes its time; then it is stored but not chosen', async () => {
    let answer = (_: unknown) => {};
    api.createMadeTheme.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const info = vi.spyOn(toast, 'info');
    start();
    fireEvent.click(button('Keep'));
    // The clock stands still: the user has answered.
    act(() => void vi.advanceTimersByTime(20_000));
    expect(onPage()).toEqual(TRIED);
    fireEvent.click(button('Go back'));
    expect(onPage()).toEqual(BEFORE);
    await act(async () => answer({ id: 'n1', theme, revision: 1 }));
    expect(getSavedTheme()).toBe('light');
    expect(onPage()).toEqual(BEFORE);
    expect(info.mock.calls[0][0]).toContain('is in your list');
  });

  it('is over when another theme is picked or the editor opens', () => {
    start();
    act(() => applyTheme('original'));
    expect(bar()).toBeNull();
    expect(onPage()).toEqual({ base: undefined, made: false });

    act(() => startThemeTrial(theme));
    const other: MadeTheme = { ...theme, variants: { dark: { base: 'ios', colors: {} } } };
    act(() => openThemeEditor({ theme: other, tone: 'dark' }));
    expect(bar()).toBeNull();
    expect(onPage()).toEqual({ base: 'ios', made: true });
    act(() => void vi.advanceTimersByTime(60_000));
    expect(onPage()).toEqual({ base: 'ios', made: true });
  });

  it('closes the editor, which would be on the page too', () => {
    openThemeEditor({
      theme: { ...theme, variants: { dark: { base: 'ios', colors: {} } } },
      tone: 'dark',
    });
    start();
    expect(onPage()).toEqual(TRIED);
    fireEvent.click(button('Go back'));
    expect(onPage()).toEqual(BEFORE);
  });

  it('goes back to what was chosen in another browser meanwhile', () => {
    localStorage.clear();
    resetSharedSettingsForTests();
    receiveSharedSettings({ theme: 'light' });
    start();
    act(() => receiveSharedSettings({ theme: 'ios' }));
    expect(onPage()).toEqual(TRIED);
    fireEvent.click(button('Go back'));
    expect(onPage()).toEqual({ base: 'ios', made: false });
  });

  it.each([
    ['a reload', '/', 'light', BEFORE],
    ['?theme=reset', '/?theme=reset', 'original', { base: undefined, made: false }],
  ])('leaves nothing behind for %s', async (_, address, saved, look) => {
    const before = stores();
    start();
    expect(stores()).toBe(before);
    // The page goes, and its clock with it; the storage stays. Then as main.tsx starts.
    vi.clearAllTimers();
    cleanup();
    vi.resetModules();
    window.history.replaceState(null, '', address);
    const page = await import('../utils/theme');
    page.resetThemeFromAddress();
    page.applyTheme(page.getSavedTheme());
    expect(page.getSavedTheme()).toBe(saved);
    expect(onPage()).toEqual(look);
    expect(page.isTryingTheme()).toBe(false);
  });
});

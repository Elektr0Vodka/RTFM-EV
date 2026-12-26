import { act, render, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SharedSettingsHost } from '../components/SharedSettingsHost';
import {
  getMadeTheme,
  KEPT_THEME_KEY,
  MADE_THEMES_STALE_EVENT,
  resetMadeThemesForTests,
} from '../lib/themes/madeThemes';
import {
  deleteMadeTheme,
  loadMadeThemes,
  saveMadeTheme,
  useMadeThemes,
} from '../lib/themes/madeThemeSync';
import type { MadeTheme } from '../lib/themes/parseTheme';
import { receiveSharedSettings, resetSharedSettingsForTests } from '../utils/sharedSettings';
import { applyTheme, followSharedLook, getSavedTheme } from '../utils/theme';

const mocks = vi.hoisted(() => ({
  listMadeThemes: vi.fn(),
  createMadeTheme: vi.fn(),
  saveMadeTheme: vi.fn(),
  deleteMadeTheme: vi.fn(),
}));
vi.mock('../api', () => ({ api: mocks }));

const root = document.documentElement;
const ID = 'made:7f3a';

function theme(base = 'light', name = 'Test'): MadeTheme {
  return { format: 'rtfm-ev-theme', version: 1, name, variants: { dark: { base, colors: {} } } };
}
const row = (id: string, value: unknown = theme()) => ({
  id,
  theme: value,
  updated_at: 1,
  revision: 3,
});

/** The page as the server sends it, on a fresh load. */
function openPage(look: object): void {
  resetSharedSettingsForTests();
  resetMadeThemesForTests();
  const meta = document.createElement('meta');
  meta.name = 'rtfm-shared-settings';
  meta.content = JSON.stringify(look);
  document.head.replaceChildren(meta);
  applyTheme(getSavedTheme());
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  mocks.listMadeThemes.mockResolvedValue([]);
  openPage({});
});
afterEach(() => {
  localStorage.clear();
  openPage({});
});

describe('a made theme at a page start', () => {
  it('comes with the page when it is the shared one, and is kept', () => {
    openPage({ theme: ID, made_theme: { id: ID, theme: theme('ios') } });
    expect(root.dataset.theme).toBe('ios');
    expect(JSON.parse(localStorage.getItem(KEPT_THEME_KEY)!)).toMatchObject({
      id: ID,
      base: 'ios',
    });
    // It is not a setting: the copy of those stays as the server defines them.
    expect(localStorage.getItem('rtfm-shared-settings')).not.toContain('made_theme');
  });

  it('comes from this browser when the page has none', () => {
    openPage({ theme: ID, made_theme: { id: ID, theme: theme('ios') } });
    openPage({ theme: ID });
    expect(root.dataset.theme).toBe('ios');
  });

  it('takes the page over an older copy', () => {
    openPage({ theme: ID, made_theme: { id: ID, theme: theme('ios') } });
    openPage({ theme: ID, made_theme: { id: ID, theme: theme('cyberpunk') } });
    expect(root.dataset.theme).toBe('cyberpunk');
  });

  it.each([
    ['page', { theme: ID, made_theme: { id: ID, theme: { ...theme(), shape: { radius: 'x' } } } }],
    ['id', { theme: 'ios', made_theme: { id: 'ios', theme: theme() } }],
  ])('checks what it gets: %s', (_, look) => {
    openPage(look);
    expect(getMadeTheme(look.made_theme.id)).toBeNull();
    expect(root.dataset.madeTheme).toBeUndefined();
  });

  it('checks the copy in this browser as well', () => {
    localStorage.setItem(
      KEPT_THEME_KEY,
      JSON.stringify({ id: ID, theme: { ...theme(), fonts: { sans: 'url(x)' } } })
    );
    openPage({ theme: ID });
    expect(root.dataset.madeTheme).toBeUndefined();
  });
});

describe('made themes and the server', () => {
  it('lists what can be read, and what cannot apart from it', async () => {
    const rows = [row('a'), row('b', { css: 'x' }), row('c'), row('d', null)];
    mocks.listMadeThemes.mockResolvedValue(rows);
    const { result } = renderHook(() => useMadeThemes());
    await waitFor(() => expect(result.current.themes).toHaveLength(2));
    expect(result.current).toEqual({
      themes: ['made:a', 'made:c'].map((id) => ({ id, theme: theme(), revision: 3 })),
      unreadable: ['made:b', 'made:d'],
    });
  });

  it('saves a new one, then the same one', async () => {
    mocks.createMadeTheme.mockResolvedValue(row('7f3a'));
    mocks.saveMadeTheme.mockResolvedValue(row('7f3a'));
    expect(await saveMadeTheme(theme())).toMatchObject({ id: ID, theme: theme() });
    expect(await saveMadeTheme(theme(), { id: ID, revision: 3 })).toMatchObject({ id: ID });
    expect(mocks.saveMadeTheme).toHaveBeenCalledWith('7f3a', theme(), 3);
    await deleteMadeTheme(ID);
    expect(mocks.deleteMadeTheme).toHaveBeenCalledWith('7f3a');
  });

  it('repaints when the theme on the screen was changed elsewhere', async () => {
    openPage({ theme: ID, made_theme: { id: ID, theme: theme('ios') } });
    render(<SharedSettingsHost />);
    mocks.listMadeThemes.mockResolvedValue([row('7f3a', theme('cyberpunk'))]);
    act(() => void window.dispatchEvent(new Event(MADE_THEMES_STALE_EVENT)));
    await waitFor(() => expect(root.dataset.theme).toBe('cyberpunk'));
  });

  it('keeps showing a theme that was deleted elsewhere', async () => {
    openPage({ theme: ID, made_theme: { id: ID, theme: theme('ios') } });
    await loadMadeThemes();
    expect(root.dataset.theme).toBe('ios');
    expect(getSavedTheme()).toBe(ID);
  });

  it('fetches a theme that was chosen in another browser', async () => {
    const stop = followSharedLook();
    render(<SharedSettingsHost />);
    expect(mocks.listMadeThemes).not.toHaveBeenCalled();
    mocks.listMadeThemes.mockResolvedValue([row('7f3a', theme('ios'))]);
    act(() => receiveSharedSettings({ theme: ID }));
    await waitFor(() => expect(root.dataset.theme).toBe('ios'));
    expect(mocks.listMadeThemes).toHaveBeenCalledTimes(1);
    stop();
  });

  it('does not let an older answer undo a newer one', async () => {
    let answerFirst: (rows: unknown[]) => void = () => {};
    mocks.listMadeThemes.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)));
    mocks.listMadeThemes.mockResolvedValueOnce([row('7f3a', theme('ios', 'New'))]);
    const first = loadMadeThemes();
    await loadMadeThemes();
    answerFirst([row('7f3a', theme('ios', 'Old'))]);
    await first;
    expect(getMadeTheme(ID)?.name).toBe('New');
  });
});

describe('another tab', () => {
  const kept = (id: string, value: MadeTheme) =>
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: KEPT_THEME_KEY,
        newValue: JSON.stringify({ id, theme: value }),
      })
    );

  it('passes on a changed theme, for as long as it is the one here', () => {
    openPage({ theme: ID, made_theme: { id: ID, theme: theme('ios') } });
    const stop = followSharedLook();
    kept(ID, theme('cyberpunk'));
    expect(root.dataset.theme).toBe('cyberpunk');
    kept('made:other', theme('light'));
    expect(root.dataset.theme).toBe('cyberpunk');
    stop();
    kept(ID, theme('ios'));
    expect(root.dataset.theme).toBe('cyberpunk');
  });
});

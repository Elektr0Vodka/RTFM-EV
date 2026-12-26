import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { MadeThemes } from '../components/themeEditor/MadeThemes';
import { ThemeEditorHost } from '../components/themeEditor/ThemeEditorHost';
import de from '../i18n/locales/de.json';
import en from '../i18n/locales/en.json';
import nl from '../i18n/locales/nl.json';
import { I18nProvider } from '../i18n/I18nProvider';
import { resetMadeThemesForTests } from '../lib/themes/madeThemes';
import { contrastPairs, isWeak, ratioText, shownColors, toHex } from '../lib/themes/pageColors';
import { COLOR_TOKENS, THEME_SCHEMA, type MadeTheme } from '../lib/themes/parseTheme';
import {
  changeTheme,
  DRAFT_KEY,
  getThemeDraft,
  openThemeEditor,
  redoTheme,
  resetThemeDraftForTests,
  undoTheme,
} from '../lib/themes/themeDraft';
import { toast } from '../components/ui/sonner';
import { receiveSharedSettings, resetSharedSettingsForTests } from '../utils/sharedSettings';
import {
  applyTheme,
  DEFAULT_THEME_ID,
  getSavedTheme,
  previewTheme,
  resetThemeFromAddress,
  THEME_KEY,
} from '../utils/theme';
import { confirmMock } from './confirmMock';

const mocks = vi.hoisted(() => {
  class ApiError extends Error {
    constructor(
      message: string,
      readonly status: number
    ) {
      super(message);
    }
  }
  return {
    ApiError,
    api: {
      listMadeThemes: vi.fn(),
      createMadeTheme: vi.fn(),
      saveMadeTheme: vi.fn(),
      deleteMadeTheme: vi.fn(),
    },
  };
});
vi.mock('../api', () => mocks);
vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));
const screenSize = vi.hoisted(() => ({ docked: true }));
vi.mock('../map/controls/breakpoints', async (original) => ({
  ...(await original<typeof import('../map/controls/breakpoints')>()),
  useIsThemeEditorDocked: () => screenSize.docked,
}));

const { api, ApiError } = mocks;
const root = document.documentElement;

const theme = (over: Partial<MadeTheme> = {}): MadeTheme => ({
  format: THEME_SCHEMA.format,
  version: 1,
  name: 'Night',
  variants: { dark: { base: 'original', colors: { background: '#101018' } } },
  ...over,
});

/** The server, as far as these calls go. */
let stored: { id: string; theme: MadeTheme | null; revision: number }[] = [];

function serve(rows: { id: string; theme: MadeTheme | null }[]): void {
  stored = rows.map((row) => ({ ...row, revision: 1 }));
  api.listMadeThemes.mockImplementation(async () => structuredClone(stored));
  api.createMadeTheme.mockImplementation(async (value: MadeTheme) => {
    const row = { id: `new${stored.length}`, theme: value, revision: 1 };
    stored = [...stored, row];
    return row;
  });
  api.saveMadeTheme.mockImplementation(async (id: string, value: MadeTheme, revision: number) => {
    const before = stored.find((row) => row.id === id);
    if (!before) throw new ApiError('Not found', 404);
    if (before.revision !== revision) throw new ApiError('Changed somewhere else', 409);
    const after = { id, theme: value, revision: revision + 1 };
    stored = stored.map((row) => (row.id === id ? after : row));
    return after;
  });
  api.deleteMadeTheme.mockImplementation(async (id: string) => {
    stored = stored.filter((row) => row.id !== id);
  });
}

function show() {
  return render(
    <I18nProvider>
      <MadeThemes />
      <ThemeEditorHost />
    </I18nProvider>
  );
}

const paintedColor = (name: string) => {
  const sheet = (document.getElementById('rtfm-made-theme') as HTMLStyleElement | null)?.sheet;
  return ([...(sheet?.cssRules ?? [])] as CSSStyleRule[])
    .map((rule) => rule.style.getPropertyValue(name))
    .filter(Boolean)
    .pop();
};
const colorField = (name: string) => screen.getByLabelText(name) as HTMLInputElement;

// The editor is loaded on demand; on a busy machine the first load takes longer
// than a findBy waits.
beforeAll(async () => {
  await import('../components/themeEditor/ThemeEditor');
}, 30_000);

beforeEach(() => {
  localStorage.clear();
  // What a stylesheet would say; only the colours these tests look at.
  document.head.innerHTML =
    '<style>:root{--background:224 14% 8%;--foreground:0 0% 100%;--card:224 14% 12%;--primary:147 60% 39%;--primary-foreground:0 0% 100%;--radius:0.5rem}</style>';
  resetSharedSettingsForTests();
  resetMadeThemesForTests();
  resetThemeDraftForTests();
  vi.clearAllMocks();
  confirmMock.mockReset().mockResolvedValue(true);
  screenSize.docked = true;
  serve([]);
  applyTheme('original');
});
afterEach(() => {
  resetThemeDraftForTests();
  previewTheme(null);
  document.head.innerHTML = '';
  window.history.replaceState(null, '', '/');
});

describe('the theme editor', () => {
  it('starts a new theme from the one on the screen and shows a change at once', async () => {
    applyTheme('darkdutch');
    show();
    fireEvent.click(screen.getByRole('button', { name: 'New theme' }));
    await screen.findByLabelText('Background');
    expect(screen.getByLabelText('Based on')).toHaveValue('darkdutch');
    expect(colorField('Background').value).toBe('#121317');

    fireEvent.change(colorField('Background'), { target: { value: '#204060' } });
    await waitFor(() => expect(paintedColor('--background')).toBe('210 50% 25.1%'));
    // On this page only: nothing is chosen, stored or sent.
    expect(getSavedTheme()).toBe('darkdutch');
    expect(api.createMadeTheme).not.toHaveBeenCalled();
  });

  it('is a sheet on a small screen, with the colours first', async () => {
    screenSize.docked = false;
    show();
    fireEvent.click(screen.getByRole('button', { name: 'New theme' }));
    await screen.findByLabelText('Background');
    expect(root.hasAttribute('data-made-editor')).toBe(false);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Theme' }));
    expect(await screen.findByLabelText('Based on')).toHaveValue('original');
  });

  it('saves, chooses the theme and closes', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'New theme' }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Harbour ' } });
    fireEvent.change(colorField('Accent'), { target: { value: '#ff8800' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and use' }));

    await waitFor(() => expect(getSavedTheme()).toBe('made:new0'));
    expect(stored[0].theme).toMatchObject({
      name: 'Harbour',
      variants: { dark: { base: 'original', colors: { primary: '#ff8800' } } },
    });
    await waitFor(() => expect(screen.queryByLabelText('Background')).not.toBeInTheDocument());
    expect(paintedColor('--primary')).toBe('32 100% 50%');
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(screen.getByRole('radio', { name: 'Harbour' })).toBeChecked();
  });

  it('keeps the work as a new theme when it was deleted elsewhere meanwhile', async () => {
    serve([{ id: 'a1', theme: theme() }]);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Night' }));
    fireEvent.change(await screen.findByLabelText('Background'), { target: { value: '#000000' } });
    stored = [];
    fireEvent.click(screen.getByRole('button', { name: 'Save and use' }));
    await waitFor(() => expect(getSavedTheme()).toBe('made:new0'));
  });

  it('keeps both when another browser saved the theme meanwhile', async () => {
    serve([{ id: 'a1', theme: theme() }]);
    const { unmount } = show();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Night' }));
    fireEvent.change(await screen.findByLabelText('Background'), { target: { value: '#000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    unmount();
    // Also when the work waited in this browser over a reload.
    resetThemeDraftForTests();
    const theirs = theme({ variants: { dark: { base: 'light', colors: {} } } });
    stored = [{ id: 'a1', theme: theirs, revision: 2 }];
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save and use' }));
    await waitFor(() => expect(getSavedTheme()).toBe('made:new1'));
    expect(stored[0].theme).toEqual(theirs);
    expect(stored[1].theme?.name).toBe('Night (copy)');
    expect(stored[1].theme?.variants.dark?.colors).toEqual({ background: '#000000' });
  });

  it('saves the same theme twice in a row', async () => {
    serve([{ id: 'a1', theme: theme() }]);
    show();
    for (const color of ['#000000', '#111111']) {
      fireEvent.click(await screen.findByRole('button', { name: 'Edit Night' }));
      fireEvent.change(await screen.findByLabelText('Background'), { target: { value: color } });
      fireEvent.click(screen.getByRole('button', { name: 'Save and use' }));
      await waitFor(() => expect(screen.queryByLabelText('Background')).not.toBeInTheDocument());
    }
    expect(stored).toHaveLength(1);
    expect(stored[0].theme?.variants.dark?.colors.background).toBe('#111111');
  });

  it('shows a theme that it cannot read, to be deleted', async () => {
    serve([{ id: 'a1', theme: null }]);
    show();
    await screen.findByText('A theme that this version of the app cannot read');
    fireEvent.click(screen.getByRole('button', { name: 'Delete the theme that cannot be read' }));
    await waitFor(() => expect(stored).toHaveLength(0));
    await waitFor(() =>
      expect(screen.queryByText(/this version of the app cannot read/)).not.toBeInTheDocument()
    );
  });

  it.each([
    ['original', 'light', 'follow-os'],
    ['mceu-dark', 'mceu-light', 'mceu-follow-os'],
    ['original', 'original', 'original'],
  ])('goes on following the system without a theme on %s and %s', async (dark, light, after) => {
    const variants = { light: { base: light, colors: {} }, dark: { base: dark, colors: {} } };
    serve([{ id: 'a1', theme: theme({ variants }) }]);
    show();
    fireEvent.click(await screen.findByRole('radio', { name: 'Night' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Night' }));
    await waitFor(() => expect(getSavedTheme()).toBe(after));
  });

  it('stays open with the work when saving fails', async () => {
    api.createMadeTheme.mockRejectedValue(new ApiError('Too many themes', 409));
    show();
    fireEvent.click(screen.getByRole('button', { name: 'New theme' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Save and use' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save and use' })).toBeEnabled());
    expect(api.createMadeTheme).toHaveBeenCalled();
    expect(screen.getByLabelText('Background')).toBeInTheDocument();
    expect(getSavedTheme()).toBe('original');
  });

  it('keeps unsaved changes when it is closed, also for the next visit', async () => {
    const { unmount } = show();
    fireEvent.click(screen.getByRole('button', { name: 'New theme' }));
    fireEvent.change(await screen.findByLabelText('Background'), { target: { value: '#112233' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(paintedColor('--background')).toBeUndefined();
    unmount();

    resetThemeDraftForTests();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Continue' }));
    expect((await screen.findByLabelText('Background')) as HTMLInputElement).toHaveValue('#112233');
  });

  it('asks before unsaved work is replaced', async () => {
    serve([{ id: 'a1', theme: theme() }]);
    confirmMock.mockResolvedValue(false);
    show();
    fireEvent.click(screen.getByRole('button', { name: 'New theme' }));
    fireEvent.change(await screen.findByLabelText('Background'), { target: { value: '#112233' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Night' }));
    await waitFor(() => expect(confirmMock).toHaveBeenCalled());
    expect(getThemeDraft().draft?.id).toBeUndefined();
  });

  it('deletes a theme and goes back to the one it is based on', async () => {
    serve([
      {
        id: 'a1',
        theme: theme({ variants: { dark: { base: 'darkdutch', colors: {} } } }),
      },
    ]);
    show();
    fireEvent.click(await screen.findByRole('radio', { name: 'Night' }));
    expect(getSavedTheme()).toBe('made:a1');
    fireEvent.click(screen.getByRole('button', { name: 'Delete Night' }));
    await waitFor(() => expect(getSavedTheme()).toBe('darkdutch'));
    expect(screen.queryByRole('radio', { name: 'Night' })).not.toBeInTheDocument();
  });

  it('takes a typed colour and gives the built-in one back', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'New theme' }));
    const field = await screen.findByLabelText('Background, value');
    fireEvent.change(field, { target: { value: '#12' } });
    expect(getThemeDraft().draft?.theme.variants.dark?.colors).toEqual({});
    fireEvent.change(field, { target: { value: 'A0B0C0' } });
    expect(getThemeDraft().draft?.theme.variants.dark?.colors).toEqual({ background: '#a0b0c0' });
    fireEvent.click(screen.getByRole('button', { name: 'Background: back to the built-in theme' }));
    expect(getThemeDraft().draft?.theme.variants.dark?.colors).toEqual({});
  });

  it('warns about text that is hard to read', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'New theme' }));
    fireEvent.change(await screen.findByLabelText('Text'), { target: { value: '#333333' } });
    expect(
      (await screen.findAllByRole('img', { name: /Text on Background: contrast 1\.\d\d:1/ })).length
    ).toBeGreaterThan(0);
    expect(screen.getByText(/hard to read\. See Contrast/)).toBeInTheDocument();
    // Radix tabs answer to the press, not to the click.
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Contrast/ }));
    const weakest = (await screen.findAllByRole('listitem')).find((row) =>
      row.hasAttribute('data-weak')
    )!;
    expect(within(weakest).getByRole('img', { name: /at least/ })).toBeInTheDocument();
  });

  it('says which colours the app replaces, and keeps them in the theme', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'New theme' }));
    fireEvent.change(await screen.findByLabelText('Text'), { target: { value: '#141414' } });
    fireEvent.mouseDown(screen.getByRole('tab', { name: /Contrast/ }));
    expect(await screen.findByText(/shows another color for: Text\./)).toBeInTheDocument();
    expect(getThemeDraft().draft?.theme.variants.dark?.colors).toEqual({ foreground: '#141414' });
    await waitFor(() => expect(paintedColor('--foreground')).toBe('0 0% 100%'));
  });

  it.each([
    ['original', 'A built-in theme has this name. Give yours another one.'],
    ['\u3164', 'Give the theme a name.'],
  ])('does not save under the name %j', async (value, says) => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'New theme' }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value } });
    expect(screen.getByText(says)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save and use' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Harbour' } });
    expect(screen.getByRole('button', { name: 'Save and use' })).toBeEnabled();
  });

  it('sets fonts, corners and effects, and takes them back', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'New theme' }));
    await screen.findByLabelText('Background');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Fonts and shape' }));
    fireEvent.change(await screen.findByLabelText('Headings'), { target: { value: 'aldrich' } });
    fireEvent.change(screen.getByLabelText('Rounded corners'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Scanlines' }));
    expect(getThemeDraft().draft?.theme).toMatchObject({
      fonts: { heading: 'aldrich' },
      shape: { radius: 0 },
      effects: { scanlines: true },
    });
    // The built-in theme decides about the others.
    expect(Object.keys(getThemeDraft().draft?.theme.effects ?? {})).toEqual(['scanlines']);
    await waitFor(() => expect(root.dataset.crtScanlines).toBe('1'));
    fireEvent.click(screen.getByRole('switch', { name: 'Flicker' }));
    await waitFor(() => expect(root.dataset.crtFlicker).toBe('1'));
    expect(root.dataset.crtGlow).toBe('0');
    fireEvent.change(screen.getByLabelText('Headings'), { target: { value: '' } });
    expect(getThemeDraft().draft?.theme.fonts).toBeUndefined();
  });

  it('adds a second version and shows the one being edited', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'New theme' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add a light version' }));
    expect(getThemeDraft().draft).toMatchObject({
      tone: 'light',
      theme: { variants: { light: { base: 'light' }, dark: { base: 'original' } } },
    });
    await waitFor(() => expect(root.dataset.theme).toBe('light'));
    fireEvent.click(screen.getByRole('button', { name: 'Remove the light version' }));
    expect(getThemeDraft().draft?.theme.variants.light).toBeUndefined();
    await waitFor(() => expect(root.dataset.theme).toBeUndefined());
  });
});

describe('a theme file', () => {
  const file = (value: unknown) =>
    new File([typeof value === 'string' ? value : JSON.stringify(value)], 'a.json');
  const pick = (value: File) =>
    fireEvent.change(screen.getByLabelText('Open a file', { selector: 'input' }), {
      target: { files: [value] },
    });

  it('opens in the editor without being stored, and says what was left out', async () => {
    show();
    pick(
      file({
        ...theme({ name: 'From a friend' }),
        variants: { light: { base: 'aurora', colors: { background: '#101828' } } },
        fonts: { sans: 'inter', mono: 'courier' },
        shape: { radius: 99 },
      })
    );
    const note = await screen.findByRole('note');
    // A dark page: not Light, where every other colour would be a light one.
    expect(note).toHaveTextContent('It now builds on Original');
    expect(note).toHaveTextContent('Left out: fonts.sans, shape.radius.');
    expect(screen.getByLabelText('Name')).toHaveValue('From a friend');
    expect(getThemeDraft().draft?.theme.fonts).toEqual({ mono: 'courier' });
    expect(api.createMadeTheme).not.toHaveBeenCalled();
    // The note is still there on the next visit.
    const kept = JSON.parse(localStorage.getItem(DRAFT_KEY)!);
    expect(kept.leftOut).toContain('variants.light.base');
  });

  it('names an unknown base also after a long list of other names', async () => {
    show();
    const junk = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`x${i}`, 1]));
    pick(file({ ...junk, ...theme({ variants: { dark: { base: 'aurora', colors: {} } } }) }));
    expect(await screen.findByRole('note')).toHaveTextContent('It now builds on Original');
  });

  it('has no note when everything in it is known', async () => {
    show();
    pick(file(theme({ name: 'Plain' })));
    expect(await screen.findByLabelText('Name')).toHaveValue('Plain');
    expect(screen.queryByRole('note')).toBeNull();
  });

  it.each([
    ['a picture', '\u0089PNG', 'This is not a theme file.'],
    ['another json file', { rows: [] }, 'This is not a theme file.'],
    ['a newer format', theme({ version: 99 }), 'It was made by a newer version of the app.'],
    ['a built-in name', theme({ name: 'Original' }), 'It has the name of a built-in theme.'],
    [
      'css in a colour',
      theme({ variants: { dark: { base: 'original', colors: { primary: 'url(//x)' } } } }),
      'It has a value that cannot be used: variants.dark.colors.primary.',
    ],
    ['a large file', ' '.repeat(40000), 'It is larger than 32 KB.'],
  ])('is refused with the reason: %s', async (_, value, reason) => {
    show();
    const error = vi.spyOn(toast, 'error');
    pick(file(value));
    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(error.mock.calls[0][1]?.description).toContain(reason);
    expect(getThemeDraft().draft).toBeNull();
    error.mockRestore();
  });
});

describe('steps back', () => {
  const setName = (name: string, key: string) => changeTheme((now) => ({ ...now, name }), key);
  const name = () => getThemeDraft().draft?.theme.name;

  it('goes back per change, and dragging one value is one change', () => {
    act(() => openThemeEditor({ theme: theme(), tone: 'dark' }));
    act(() => {
      setName('a', 'one');
      setName('b', 'one');
      setName('c', 'two');
    });
    act(undoTheme);
    expect(name()).toBe('b');
    act(undoTheme);
    expect(name()).toBe('Night');
    act(undoTheme);
    expect(name()).toBe('Night');
    act(redoTheme);
    act(redoTheme);
    expect(name()).toBe('c');
  });

  it('does not take a damaged draft from the storage', () => {
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ tone: 'dark', theme: { ...theme(), name: 7 } })
    );
    resetThemeDraftForTests();
    expect(getThemeDraft().draft).toBeNull();
  });
});

describe('colours read from the page', () => {
  it('knows the ways the stylesheets write a colour', () => {
    expect(toHex('224 14% 8%')).toBe('#121317');
    expect(toHex(' hsl(0 100% 50%) ')).toBe('#ff0000');
    expect(toHex('#ABCDEF')).toBe('#abcdef');
    expect(toHex('')).toBeNull();
    expect(toHex('red; background: blue')).toBeNull();
  });

  it('counts the MCEU colours that follow another one', () => {
    const shown = shownColors(
      { base: 'mceu-dark', colors: { primary: '#ff8800' } },
      { 'sidebar-icon-active-color': '#0000ff', background: '#000000' }
    );
    expect(shown['sidebar-icon-active-color']).toBe('#ff8800');
    expect(shown.background).toBe('#000000');
  });

  it('puts the hardest to read first and does not round up to a pass', () => {
    const pairs = contrastPairs({
      background: '#ffffff',
      foreground: '#000000',
      'muted-foreground': '#777777',
    });
    expect(pairs[0]).toMatchObject({ text: 'muted-foreground', ground: 'background' });
    // #777777 on white is 4.478.
    expect(isWeak(pairs[0])).toBe(true);
    expect(ratioText(pairs[0].ratio)).toBe('4.47');
  });
});

describe('the way out of a theme that cannot be read', () => {
  it('puts this browser back on the default theme and cleans the address', () => {
    window.history.replaceState(null, '', '/?theme=reset&a=1#settings');
    applyTheme('light');
    resetThemeFromAddress();
    expect(getSavedTheme()).toBe(DEFAULT_THEME_ID);
    expect(localStorage.getItem(THEME_KEY)).toBe(DEFAULT_THEME_ID);
    expect(window.location.search + window.location.hash).toBe('?a=1#settings');
  });

  it('goes to Original too where the server shares the theme of a new install', () => {
    window.history.replaceState(null, '', '/?theme=reset');
    receiveSharedSettings({ theme: 'mceu-follow-os' });
    expect(getSavedTheme()).toBe('mceu-follow-os');
    resetThemeFromAddress();
    expect(getSavedTheme()).toBe('original');
  });

  it('leaves the theme alone without it', () => {
    applyTheme('light');
    resetThemeFromAddress();
    expect(getSavedTheme()).toBe('light');
  });
});

it('has a name for every value of the format, in every language', () => {
  const keys = [
    ...Object.keys(THEME_SCHEMA.colors).map((group) => `theme_group_${group}`),
    ...COLOR_TOKENS.map((token) =>
      token.startsWith('cat-')
        ? `event_colour_${token.slice(4)}`
        : `theme_color_${token.replace(/-/g, '_')}`
    ),
    ...THEME_SCHEMA.shape.borderStyle.map((style) => `theme_border_${style}`),
    ...THEME_SCHEMA.shape.shadow.map((shadow) => `theme_shadow_${shadow}`),
    ...THEME_SCHEMA.effects.map((effect) => `settings_crt_effect_${effect}`),
    'theme_font_system',
    'theme_font_system_mono',
  ];
  for (const catalog of [en, nl, de] as Record<string, unknown>[]) {
    expect(keys.filter((key) => !catalog[key])).toEqual([]);
  }
});

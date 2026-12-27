import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { MadeThemes } from '../components/themeEditor/MadeThemes';
import { ThemeEditorHost } from '../components/themeEditor/ThemeEditorHost';
import { ThemeTrialBar } from '../components/themeEditor/ThemeTrialBar';
import { toast } from '../components/ui/sonner';
import { I18nProvider } from '../i18n/I18nProvider';
import { packText } from '../lib/textCode';
import { resetMadeThemesForTests } from '../lib/themes/madeThemes';
import { themeDataColor } from '../lib/themes/paintTheme';
import { COLOR_TOKENS, THEME_SCHEMA, type MadeTheme } from '../lib/themes/parseTheme';
import { DRAFT_KEY, getThemeDraft, resetThemeDraftForTests } from '../lib/themes/themeDraft';
import { readSharedTheme, THEME_CODE_PREFIX, themeCode } from '../lib/themes/themeFile';
import { endThemeTrial } from '../lib/themes/themeTrial';
import { resetSharedSettingsForTests } from '../utils/sharedSettings';
import { applyTheme, getSavedTheme, previewTheme } from '../utils/theme';
import { confirmMock } from './confirmMock';

const api = vi.hoisted(() => ({ listMadeThemes: vi.fn(), createMadeTheme: vi.fn() }));
vi.mock('../api', () => ({ api, ApiError: Error }));
vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));
vi.mock('../map/controls/breakpoints', async (original) => ({
  ...(await original<typeof import('../map/controls/breakpoints')>()),
  useIsThemeEditorDocked: () => true,
}));
const qr = vi.hoisted(() => ({ scanQr: vi.fn(), renderQrPng: vi.fn() }));
vi.mock('../utils/communityQr', async (original) => ({
  ...(await original<typeof import('../utils/communityQr')>()),
  ...qr,
}));
const files = vi.hoisted(() => ({ downloadBlob: vi.fn() }));
vi.mock('../utils/download', async (original) => ({
  ...(await original<typeof import('../utils/download')>()),
  ...files,
}));
const clipboard = vi.hoisted(() => ({ copyText: vi.fn() }));
vi.mock('../utils/clipboard', () => clipboard);

const root = document.documentElement;
const theme = (over: Partial<MadeTheme> = {}): MadeTheme => ({
  format: THEME_SCHEMA.format,
  version: 1,
  name: 'From a friend',
  variants: { dark: { base: 'original', colors: { background: '#101018' } } },
  ...over,
});
const file = (value: unknown) =>
  new File([typeof value === 'string' ? value : JSON.stringify(value)], 'a.json');

function show(listed: MadeTheme[] = []) {
  api.listMadeThemes.mockResolvedValue(
    listed.map((one, i) => ({ id: `t${i}`, theme: one, revision: 1 }))
  );
  return render(
    <I18nProvider>
      <MadeThemes />
      <ThemeEditorHost />
      <ThemeTrialBar />
    </I18nProvider>
  );
}
const button = (name: string) => screen.getByRole('button', { name });
const openImport = () => {
  fireEvent.click(button('Import'));
  return screen.getByRole('dialog', { name: 'Import a theme' });
};
const paste = (text: string) =>
  fireEvent.change(screen.getByLabelText('Text code'), { target: { value: text } });
const pick = (value: File, label = 'Open a file') =>
  fireEvent.change(screen.getByLabelText(label, { selector: 'input' }), {
    target: { files: [value] },
  });

beforeAll(async () => {
  await import('../components/themeEditor/ThemeEditor');
}, 30_000);
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  document.head.innerHTML =
    '<style>:root{--background:224 14% 8%;--foreground:0 0% 100%;--card:224 14% 12%;--primary:147 60% 39%;--primary-foreground:0 0% 100%;--radius:0.5rem}</style>';
  resetSharedSettingsForTests();
  resetMadeThemesForTests();
  resetThemeDraftForTests();
  vi.clearAllMocks();
  confirmMock.mockReset().mockResolvedValue(true);
  clipboard.copyText.mockResolvedValue(undefined);
  api.createMadeTheme.mockImplementation(async (value) => ({
    id: 'n1',
    theme: value,
    revision: 1,
  }));
  applyTheme('light');
});
afterEach(() => {
  endThemeTrial();
  resetThemeDraftForTests();
  previewTheme(null);
  document.head.innerHTML = '';
  vi.restoreAllMocks();
});

describe('importing a theme', () => {
  it('shows what it is before anything is painted, stored or chosen', async () => {
    show();
    const look = () => ({ ...root.dataset, style: root.getAttribute('style') });
    const before = look();
    const dialog = openImport();
    const stores = JSON.stringify({ ...localStorage });
    paste(
      await themeCode(
        theme({
          author: 'Somebody',
          description: 'Grey-blue',
          fonts: { sans: 'courier' },
          effects: { flicker: true, glow: false },
        })
      )
    );
    expect(await within(dialog).findByText('From a friend')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Author (not verified): Somebody');
    expect(dialog).toHaveTextContent('The app cannot check them.');
    expect(dialog).toHaveTextContent('Grey-blue');
    expect(dialog).toHaveTextContent('1 color of its own, based on Original');
    expect(dialog).toHaveTextContent('Also changes: Fonts, Flicker.');
    expect(look()).toEqual(before);
    expect(JSON.stringify({ ...localStorage })).toBe(stores);
    expect(api.createMadeTheme).not.toHaveBeenCalled();
    expect(getSavedTheme()).toBe('light');
  });

  it('names the screen effects that come with the theme it builds on', async () => {
    show();
    const dialog = openImport();
    const variants = { dark: { base: 'crt-green', colors: {} } };
    paste(await themeCode(theme({ variants, effects: { glow: false } })));
    expect(await within(dialog).findByText(/^Also changes/)).toHaveTextContent(
      'Also changes: Scanlines, Screen curvature, Flicker.'
    );
  });

  it('says what was left out, and which base it got instead', async () => {
    show();
    const dialog = openImport();
    const junk = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`x${i}`, 1]));
    pick(
      file({
        fonts: { sans: 'inter', mono: 'courier' },
        shape: { radius: 99 },
        ...theme({ variants: { light: { base: 'aurora', colors: { background: '#101828' } } } }),
        ...junk,
      })
    );
    const note = await within(dialog).findByRole('note');
    // A dark page: not Light, where every other colour would be a light one.
    expect(note).toHaveTextContent('It now builds on Original');
    expect(note).toHaveTextContent('Left out:');
    expect(note).toHaveTextContent('x1');
  });

  it('warns about colours that are hard to read, and still lets the user try it', async () => {
    show();
    const dialog = openImport();
    const colors = { background: '#101018', foreground: '#202028' };
    paste(await themeCode(theme({ variants: { dark: { base: 'original', colors } } })));
    expect(await within(dialog).findByText(/hard to read/)).toBeInTheDocument();
    expect(dialog).toHaveTextContent(/Text on .*: 1\.\d+:1/);
    expect(dialog).toHaveTextContent('The app shows another color for');
    expect(button('Try it')).toBeEnabled();
  });

  it('names weak text before weak colours of charts, packets and nodes', async () => {
    show();
    const dialog = openImport();
    const dark = Object.fromEntries(
      ['packet-ack', 'packet-path', 'node-self', 'chart-1', 'chart-2'].map((k) => [k, '#101018'])
    );
    const colors = { ...dark, card: '#101018', 'card-foreground': '#50505a' };
    paste(await themeCode(theme({ variants: { dark: { base: 'original', colors } } })));
    const list = (await within(dialog).findByText(/The most important:/)).nextElementSibling!;
    expect(list.children).toHaveLength(4);
    expect(list.children[0]).toHaveTextContent(/^Text on cards/);
  });

  it('shows its charts and packets, and warns about two that look alike', async () => {
    show();
    const dialog = openImport();
    const colors = { 'packet-ack': '#707070', 'packet-path': '#717171' };
    paste(await themeCode(theme({ variants: { dark: { base: 'original', colors } } })));
    expect(
      await within(dialog).findByText('ACK and PATH are hard to tell apart.')
    ).toBeInTheDocument();
    const samples = [...dialog.querySelectorAll('[data-theme-sample]')];
    expect(samples.map((one) => one.getAttribute('data-theme-sample'))).toEqual(['packets']);
    expect(samples[0].innerHTML).toContain('#707070');
    expect(themeDataColor('packet-ack')).toBeUndefined();
    expect(button('Try it')).toBeEnabled();
  });

  it('shows a name with markup and direction marks as plain text', async () => {
    show();
    const dialog = openImport();
    paste(
      JSON.stringify(theme({ name: '<img src=x>\u202egnp.\u2066', author: '<b>me</b>\u202e' }))
    );
    expect(await within(dialog).findByText('<img src=x>gnp.')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Author (not verified): <b>me</b>');
    expect(dialog.querySelector('img, b')).toBeNull();
    expect(dialog.textContent).not.toMatch(/[\u202a-\u202e\u2066-\u2069]/);
  });

  it('tries it on this page, and keeps it only after a yes', async () => {
    show();
    openImport();
    paste(await themeCode(theme()));
    fireEvent.click(await screen.findByRole('button', { name: 'Try it' }));
    expect(screen.queryByRole('dialog', { name: 'Import a theme' })).toBeNull();
    expect(root.dataset.madeTheme).toBeDefined();
    expect(getSavedTheme()).toBe('light');
    expect(api.createMadeTheme).not.toHaveBeenCalled();
    fireEvent.click(button('Keep'));
    await waitFor(() => expect(getSavedTheme()).toBe('made:n1'));
    expect(api.createMadeTheme).toHaveBeenCalledWith(theme());
    // The button that had the focus is gone.
    expect(screen.getByRole('region', { name: 'Your themes' })).toHaveFocus();
  });

  it('opens in the editor without being stored, with what was left out', async () => {
    show();
    openImport();
    pick(file({ ...theme({ fonts: { sans: 'courier' } }), extra: 1 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open in the editor' }));
    expect(await screen.findByLabelText('Name')).toHaveValue('From a friend');
    expect(screen.queryByRole('dialog', { name: 'Import a theme' })).toBeNull();
    expect(screen.getByRole('note')).toHaveTextContent('Left out: extra.');
    expect(api.createMadeTheme).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(DRAFT_KEY)!)[0].draft.leftOut).toEqual(['extra']);
  });

  it('stays on the import when unsaved work is not given up for it', async () => {
    show();
    openImport();
    paste(JSON.stringify(theme()));
    fireEvent.click(await screen.findByRole('button', { name: 'Open in the editor' }));
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Mine' } });
    confirmMock.mockResolvedValue(false);
    openImport();
    paste(JSON.stringify(theme({ name: 'Another' })));
    fireEvent.click(await screen.findByRole('button', { name: 'Open in the editor' }));
    await waitFor(() => expect(confirmMock).toHaveBeenCalled());
    expect(getThemeDraft().draft?.theme.name).toBe('Mine');
    expect(screen.getByRole('dialog', { name: 'Import a theme' })).toHaveTextContent('Another');
  });

  it.each([
    ['a picture', '\u0089PNG', 'This is not a theme.'],
    ['another json file', { rows: [] }, 'This is not a theme.'],
    ['a newer format', theme({ version: 99 }), 'It was made by a newer version of the app.'],
    ['a built-in name', theme({ name: 'Original' }), 'It has the name of a built-in theme.'],
    [
      'css in a colour',
      theme({ variants: { dark: { base: 'original', colors: { primary: 'url(//x)' } } } }),
      'It has a value that cannot be used: variants.dark.colors.primary.',
    ],
    ['a large file', ' '.repeat(40_000), 'It is larger than 32 KB.'],
    ['a code that is cut short', 'RTFMTHEME1:q1bK', 'The code is damaged or not complete.'],
  ])('refuses with the reason: %s', async (_, value, reason) => {
    show();
    const dialog = openImport();
    pick(file(value));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(reason);
    expect(screen.queryByRole('button', { name: 'Try it' })).toBeNull();
  });

  it('refuses a small code that unpacks large', async () => {
    show();
    const dialog = openImport();
    paste(await packText(THEME_CODE_PREFIX, ' '.repeat(5_000_000)));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('larger than 32 KB');
  });

  it('does not let an older text come in after a newer one', async () => {
    show();
    const dialog = openImport();
    const slow = file(theme({ name: 'Slow' }));
    let answer = (_: string) => {};
    slow.text = () => new Promise((resolve) => (answer = resolve));
    pick(slow);
    paste(JSON.stringify(theme({ name: 'Fast' })));
    expect(await within(dialog).findByText('Fast')).toBeInTheDocument();
    answer(JSON.stringify(theme({ name: 'Slow' })));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(within(dialog).queryByText('Slow')).toBeNull();
  });

  it('reads the picture of a QR code, and says when there is none in it', async () => {
    show();
    const dialog = openImport();
    qr.scanQr.mockResolvedValueOnce(null).mockResolvedValueOnce(await themeCode(theme()));
    const picture = new File(['x'], 'a.png', { type: 'image/png' });
    pick(picture, 'Upload QR image');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('No QR code found');
    pick(picture, 'Upload QR image');
    expect(await within(dialog).findByText('From a friend')).toBeInTheDocument();
  });

  it('says that a QR code of something else is not a theme', async () => {
    show();
    const dialog = openImport();
    qr.scanQr.mockResolvedValue('https://example.org/');
    pick(new File(['x'], 'a.png'), 'Upload QR image');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This is not a theme.');
    expect(dialog.querySelector('a')).toBeNull();
  });
});

describe('sharing a theme', () => {
  const openShare = async (one: MadeTheme) => {
    show([one]);
    fireEvent.click(await screen.findByRole('button', { name: `Share ${one.name}` }));
    return screen.findByRole('dialog', { name: `Share "${one.name}"` });
  };

  it('gives a code and a QR code that hold the theme and nothing else', async () => {
    const one = theme({ author: 'me' });
    const dialog = await openShare(one);
    const field = within(dialog).getByLabelText('Text code') as HTMLTextAreaElement;
    await waitFor(() => expect(field.value).toMatch(/^RTFMTHEME1:/));
    expect(await readSharedTheme(field.value)).toEqual({ ok: true, theme: one, ignored: [] });
    expect(within(dialog).getByRole('img', { name: /QR code of the theme/ })).toHaveAttribute(
      'src',
      expect.stringMatching(/^data:image\/svg\+xml/)
    );
    fireEvent.click(button('Copy the code'));
    await waitFor(() => expect(clipboard.copyText).toHaveBeenCalledWith(field.value));
    // Nothing that opens or asks an address.
    expect(dialog.querySelector('a')).toBeNull();
  });

  it('saves a file that opens again', async () => {
    const one = theme({ name: 'Zee & Wind / 2' });
    await openShare(one);
    fireEvent.click(button('Save as a file'));
    const [blob, name] = files.downloadBlob.mock.calls[0] as [Blob, string];
    expect(name).toBe('theme-zee-wind-2.json');
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.readAsText(blob);
    });
    expect(await readSharedTheme(text)).toEqual({ ok: true, theme: one, ignored: [] });
  });

  it('has no QR code when the code is too long to scan', async () => {
    const colors = Object.fromEntries(
      COLOR_TOKENS.map((token, i) => [
        token,
        `#${((i * 7_654_321 + 99) % 0xffffff).toString(16).padStart(6, '0')}`,
      ])
    );
    const dialog = await openShare(
      theme({
        variants: {
          light: { base: 'light', colors },
          dark: {
            base: 'original',
            colors: Object.fromEntries(
              Object.entries(colors)
                .reverse()
                .map(([, hex], i) => [COLOR_TOKENS[i], hex])
            ),
          },
        },
      })
    );
    expect(await within(dialog).findByText(/too large for a QR code/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('img')).toBeNull();
    expect(button('Copy the code')).toBeEnabled();
  });

  it('still offers the file in a browser that cannot make a code', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    const dialog = await openShare(theme());
    expect(await within(dialog).findByText(/cannot make a text code/)).toBeInTheDocument();
    expect(button('Save as a file')).toBeEnabled();
    vi.unstubAllGlobals();
  });

  it('says so when the code could not be copied', async () => {
    const error = vi.spyOn(toast, 'error');
    clipboard.copyText.mockRejectedValue(new Error('no'));
    await openShare(theme());
    await waitFor(() => expect(button('Copy the code')).toBeEnabled());
    fireEvent.click(button('Copy the code'));
    await waitFor(() => expect(error).toHaveBeenCalledWith('Could not copy the code'));
  });
});

// The editor has to stay readable under every built-in theme, or a user cannot put a
// theme right with it. This measures its text with the real stylesheets: the built-in
// themes also style elements and classes directly, which no variable takes back.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import appLayers from '../app-layers.css?inline';
import { ThemeEditorHost } from '../components/themeEditor/ThemeEditorHost';
import { ThemeTrialBar } from '../components/themeEditor/ThemeTrialBar';
import { I18nProvider } from '../i18n/I18nProvider';
import indexCss from '../index.css?inline';
import { THEME_SCHEMA, type MadeTheme } from '../lib/themes/parseTheme';
import { openThemeEditor, resetThemeDraftForTests } from '../lib/themes/themeDraft';
import { endThemeTrial, startThemeTrial } from '../lib/themes/themeTrial';
import { layeredRgb, luminanceContrast, rgbLuminance, type Rgb } from '../utils/cvd/colorMath';
import { previewTheme } from '../utils/theme';

vi.mock('../api', () => ({ api: {}, ApiError: Error }));
const screenSize = vi.hoisted(() => ({ docked: true }));
vi.mock('../map/controls/breakpoints', async (original) => ({
  ...(await original<typeof import('../map/controls/breakpoints')>()),
  useIsThemeEditorDocked: () => screenSize.docked,
}));

/** `rgb()` as the browser gives a colour back, with how much of it covers. */
function read(color: string): { rgb: Rgb; share: number } {
  const [r, g, b, share = 1] = (/^rgba?\((.*)\)$/.exec(color)?.[1] ?? '')
    .split(/[\s,/]+/)
    .map(Number);
  if (![r, g, b, share].every(Number.isFinite)) throw new Error(`Not read: ${color}`);
  return { rgb: [r, g, b], share };
}

const FIELDS = 'input:not([type]), input[type="text"], select, textarea';
/** What has text of its own: letters, a value, or an icon in the text colour. */
const hasText = (element: Element) =>
  element.matches(`${FIELDS}, svg`) ||
  [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim());

interface Text {
  what: string;
  look: string;
  contrast: number;
}

/** Every text in the panel: what it is, its colours, and its contrast. */
function texts(element: Element, under: Rgb | null = null): Text[] {
  if (element.matches('.sr-only, option')) return [];
  const { color, backgroundColor, backgroundImage } = getComputedStyle(element);
  // A picture under the text would say nothing about its contrast.
  expect(backgroundImage, element.outerHTML.slice(0, 120)).toBe('none');
  const back = read(backgroundColor);
  if (!under) expect(back.share, 'the panel lets nothing through').toBe(1);
  const ground = under ? layeredRgb(back.rgb, back.share, under) : back.rgb;

  const inside = element.matches('svg') ? [] : [...element.children];
  const found = inside.flatMap((child) => texts(child, ground));
  // The samples of the contrast list are the theme's own colours.
  if (!hasText(element) || (element as HTMLElement).style.color) return found;
  const text = read(color);
  const seen = layeredRgb(text.rgb, text.share, ground);
  const what = `${element.tagName} ${(element as HTMLInputElement).value ?? element.textContent}`;
  return [
    {
      what: what.trim().slice(0, 60),
      look: `${seen} on ${ground}`,
      contrast: luminanceContrast(rgbLuminance(seen), rgbLuminance(ground)),
    },
    ...found,
  ];
}

/** The outlines of the controls in the panel: their contrast on what is around and in them. */
function outlines(panel: Element): Text[] {
  const controls = panel.querySelectorAll(
    `${FIELDS}, input[type="color"], [data-variant="outline"]`
  );
  return [...controls].map((element) => {
    const line = read(getComputedStyle(element).borderTopColor).rgb;
    const around = [panel, element]
      .map((on) => read(getComputedStyle(on).backgroundColor))
      .filter(({ share }) => share === 1);
    const contrast = Math.min(
      ...around.map(({ rgb }) => luminanceContrast(rgbLuminance(line), rgbLuminance(rgb)))
    );
    return { what: element.outerHTML.slice(0, 80), look: `${line}`, contrast };
  });
}

/** A theme in which nothing can be read. */
const unreadable = (base: string): MadeTheme => ({
  format: THEME_SCHEMA.format,
  version: 1,
  name: 'Test',
  author: 'Someone',
  variants: {
    dark: { base, colors: { background: '#808080', foreground: '#7f7f7f', card: '#828282' } },
  },
});

/** The panel with this built-in theme under a made one, one tab after the other. */
async function measure(over: Partial<MadeTheme>, base: string) {
  // It has a warning to show too.
  const theme: MadeTheme = { ...unreadable(base), ...over };
  render(
    <I18nProvider>
      <ThemeEditorHost />
    </I18nProvider>
  );
  openThemeEditor({ theme, tone: 'dark', leftOut: ['fonts.sans'] });
  const panel = await screen.findByRole('dialog');
  expect(document.documentElement.dataset.theme ?? 'original').toBe(base);
  const found: Text[] = [];
  const lines: Text[] = [];
  for (const tab of screen.getAllByRole('tab')) {
    fireEvent.mouseDown(tab);
    await waitFor(() => expect(tab).toHaveAttribute('data-state', 'active'));
    panel.querySelectorAll('details').forEach((group) => (group.open = true));
    found.push(...texts(panel));
    lines.push(...outlines(panel));
  }
  return { found, lines };
}

beforeAll(async () => {
  for (const css of [indexCss, appLayers]) {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.append(style);
  }
  await import('../components/themeEditor/ThemeEditor');
}, 60_000);
afterEach(() => {
  cleanup();
  resetThemeDraftForTests();
  previewTheme(null);
  localStorage.clear();
});

const SHAPE = { radius: 20, borderWidth: 4, borderStyle: 'double', shadow: 'hard' };

describe.each([
  ['beside the app', true],
  ['in the sheet', false],
])('the theme editor %s', (_where, docked) => {
  let usual: Map<string, string>;

  it.each([
    ...THEME_SCHEMA.bases.map((base) => [base, {}] as const),
    ['mceu-light', { shape: SHAPE, fonts: { sans: 'courier' }, effects: { glow: true } }] as const,
  ])(
    'can be read under %s with %j',
    async (base, over) => {
      screenSize.docked = docked;
      const { found, lines } = await measure(over, base);
      expect(found.length).toBeGreaterThan(100);
      expect(found.filter(({ contrast }) => contrast < 4.5)).toEqual([]);
      expect(lines.length).toBeGreaterThan(20);
      expect(lines.filter(({ contrast }) => contrast < 3)).toEqual([]);
      // And looks the same: nothing of the theme gets in.
      const looks = new Map(found.map(({ what, look }) => [what, look]));
      usual ??= looks;
      const others = [...looks].filter(
        // A contrast is amber or not, by the theme.
        ([what, look]) => !what.endsWith(':1') && (usual.get(what) ?? look) !== look
      );
      expect(others).toEqual([]);
    },
    60_000
  );
});

describe('"Keep this theme?"', () => {
  it.each(THEME_SCHEMA.bases)('can be read under %s', async (base) => {
    render(
      <I18nProvider>
        <ThemeTrialBar />
      </I18nProvider>
    );
    act(() => startThemeTrial(unreadable(base)));
    const bar = await screen.findByRole('dialog', { name: 'Keep this theme?' });
    expect(document.documentElement.dataset.theme ?? 'original').toBe(base);
    const found = texts(bar);
    // The title, the text and two buttons.
    expect(found).toHaveLength(4);
    expect(found.filter(({ contrast }) => contrast < 4.5)).toEqual([]);
    expect(outlines(bar).filter(({ contrast }) => contrast < 3)).toEqual([]);
    act(endThemeTrial);
  });
});

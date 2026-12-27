import { getMadeTheme, isMadeThemeId, keepPainted, receiveKept } from '../lib/themes/madeThemes';
import { paintMadeTheme, tokenValue } from '../lib/themes/paintTheme';
import type { MadeTheme, ThemeVersion } from '../lib/themes/parseTheme';
import { refreshCvdTokens } from './accessibility';
import { applyCrt, CRT_CHANGE_EVENT, legacyCrtThemeId } from './crt';
import {
  onSharedChange,
  OWN_KEYS,
  readSetting,
  setThisDeviceOnly,
  writeSetting,
  writeUnasked,
} from './sharedSettings';

/** Page layout a theme asks for. 'atlas' is the EU MeshCore Analyzer shell. */
export type ThemeLayout = 'classic' | 'atlas';

export interface Theme {
  id: string;
  name: string;
  /** 6 hex colors for the swatch preview: [bg, card, primary, accent, warm, cool] */
  swatches: [string, string, string, string, string, string];
  /** Hex background color for the PWA theme-color meta tag */
  metaThemeColor: string;
  /** Layout the app shell takes under this theme. Omitted means 'classic'. */
  layout?: ThemeLayout;
}

export const THEME_CHANGE_EVENT = 'remoteterm-theme-change';

export const FOLLOW_OS_THEME_ID = 'follow-os';
/** MCEU Light or MCEU Dark, following the system. */
export const MCEU_FOLLOW_OS_THEME_ID = 'mceu-follow-os';

export const THEMES: Theme[] = [
  {
    id: 'original',
    name: 'Original',
    swatches: ['#111419', '#181b21', '#27a05c', '#282c33', '#f59e0b', '#3b82f6'],
    metaThemeColor: '#111419',
  },
  {
    id: 'light',
    name: 'Light',
    swatches: ['#F8F7F4', '#FFFFFF', '#1B7D4E', '#EDEBE7', '#D97706', '#3B82F6'],
    metaThemeColor: '#F8F7F4',
  },
  {
    id: FOLLOW_OS_THEME_ID,
    name: 'OS Light/Dark Mode',
    // Top row: light theme preview colors; bottom row: original (dark) preview colors
    swatches: ['#F8F7F4', '#FFFFFF', '#1B7D4E', '#111419', '#181b21', '#27a05c'],
    metaThemeColor: '#111419',
  },
  {
    id: 'ios',
    name: 'iPhone',
    swatches: ['#F2F2F7', '#FFFFFF', '#007AFF', '#E5E5EA', '#FF9F0A', '#34C759'],
    metaThemeColor: '#F2F2F7',
  },
  {
    id: 'paper-grove',
    name: 'Paper Grove',
    swatches: ['#F7F1E4', '#FFF9EE', '#2F9E74', '#E7DEC8', '#E76F51', '#5C7CFA'],
    metaThemeColor: '#F7F1E4',
  },
  {
    id: 'cyberpunk',
    name: 'Cyberpunk',
    swatches: ['#07080A', '#0D1112', '#00FF41', '#141E17', '#FAFF00', '#FF2E6C'],
    metaThemeColor: '#07080A',
  },
  {
    id: 'obsidian-glass',
    name: 'Obsidian Glass',
    swatches: ['#0C0E12', '#151821', '#D4A070', '#1E2230', '#D4924A', '#5B82B4'],
    metaThemeColor: '#0C0E12',
  },
  {
    id: 'solar-flare',
    name: 'Solar Flare',
    swatches: ['#0D0607', '#151012', '#FF0066', '#2D1D22', '#FF8C1A', '#30ACD4'],
    metaThemeColor: '#0D0607',
  },
  {
    id: 'lagoon-pop',
    name: 'Lagoon Pop',
    swatches: ['#081A22', '#0F2630', '#23D7C6', '#173844', '#FF7A66', '#7C83FF'],
    metaThemeColor: '#081A22',
  },
  {
    id: 'candy-dusk',
    name: 'Candy Dusk',
    swatches: ['#140F24', '#201736', '#FF79C9', '#2A2144', '#FFC857', '#8BE9FD'],
    metaThemeColor: '#140F24',
  },
  {
    id: 'high-contrast',
    name: 'High Contrast',
    swatches: ['#000000', '#141414', '#3B9EFF', '#1E1E1E', '#FFB800', '#FF4757'],
    metaThemeColor: '#000000',
  },
  {
    id: 'monochrome',
    name: 'Monochrome',
    swatches: ['#FAFAFA', '#FFFFFF', '#111111', '#EAEAEA', '#8A8A8A', '#4A4A4A'],
    metaThemeColor: '#FAFAFA',
  },
  {
    id: 'windows-95',
    name: 'Windows 95',
    swatches: ['#008080', '#C0C0C0', '#000080', '#DFDFDF', '#FFDE59', '#000000'],
    metaThemeColor: '#008080',
  },
  {
    id: 'darkdutch',
    name: 'DarkDutch',
    swatches: ['#060709', '#12151b', '#1976e8', '#1b1f27', '#df2020', '#3ecf8e'],
    metaThemeColor: '#060709',
  },
  // MCEU: the "Atlas" look of the EU MeshCore Analyzer, in its light and dark
  // variant. Tokens and shape rules are in themes-mceu*.css; `layout: 'atlas'` also
  // switches the app shell (see useThemeLayout and AppShell).
  {
    id: 'mceu-light',
    name: 'MCEU Light',
    swatches: ['#F5F3EE', '#FFFFFF', '#0D76AB', '#EFECE5', '#C77700', '#1E8A4C'],
    metaThemeColor: '#F5F3EE',
    layout: 'atlas',
  },
  {
    id: 'mceu-dark',
    name: 'MCEU Dark',
    swatches: ['#121317', '#1A1C22', '#11A3EE', '#20232A', '#F0C064', '#6FD39B'],
    metaThemeColor: '#121317',
    layout: 'atlas',
  },
  // What a new install starts with: the server shares it when it creates its
  // database (app/database.py). The system preference picks one of the two above.
  {
    id: MCEU_FOLLOW_OS_THEME_ID,
    name: 'MCEU Light/Dark',
    // Top row: MCEU light preview colors; bottom row: MCEU dark preview colors
    swatches: ['#F5F3EE', '#FFFFFF', '#0D76AB', '#121317', '#1A1C22', '#11A3EE'],
    metaThemeColor: '#121317',
    layout: 'atlas',
  },
  // CRT phosphor themes. Selecting one applies the monochrome palette (see
  // themes.css) and turns the CRT screen effects on by default; the effect
  // toggles beneath the theme picker then work on top of any theme.
  {
    id: 'crt-green',
    name: 'CRT Green',
    swatches: ['#060a07', '#0a0f0b', '#2bff5a', '#18241b', '#ffbf40', '#00ffff'],
    metaThemeColor: '#060a07',
  },
  {
    id: 'crt-amber',
    name: 'CRT Amber',
    swatches: ['#0e0a05', '#14100a', '#ffb028', '#241a0e', '#ffbf40', '#00e5e5'],
    metaThemeColor: '#0e0a05',
  },
  {
    id: 'crt-white',
    name: 'CRT White',
    swatches: ['#080808', '#0f0f0f', '#ebebeb', '#1f1f1f', '#cfcfcf', '#9a9a9a'],
    metaThemeColor: '#080808',
  },
  {
    id: 'crt-blue',
    name: 'CRT Blue',
    swatches: ['#0d0c2f', '#15143a', '#8484ff', '#232152', '#ffbf40', '#8484ff'],
    metaThemeColor: '#0d0c2f',
  },
];

/** Holds the theme of a browser that keeps its own (see sharedSettings.ts). */
export const THEME_KEY = OWN_KEYS.theme.theme;

/**
 * The theme where neither this browser nor the server has one. It is never
 * stored by itself. A new install does not get here: its server shares
 * MCEU_FOLLOW_OS_THEME_ID. Changing this changes the look of existing installs
 * where nobody chose.
 */
export const DEFAULT_THEME_ID = 'original';

/**
 * The theme chosen for this browser: its own, else the shared one, else the
 * default. May be a follow-the-system id, or one this version does not know.
 */
export function getSavedTheme(): string {
  const raw = readSetting('theme', 'theme');
  // Migrate the retired single 'crt' theme to the matching phosphor theme.
  if (raw === 'crt') {
    const migrated = legacyCrtThemeId();
    writeUnasked('theme', { theme: migrated });
    return migrated;
  }
  return raw ?? DEFAULT_THEME_ID;
}

/** What the themes that follow the system stand for: [when light, when dark]. */
const FOLLOW_OS_PAIRS: Record<string, readonly [light: string, dark: string]> = {
  [FOLLOW_OS_THEME_ID]: ['light', 'original'],
  [MCEU_FOLLOW_OS_THEME_ID]: ['mceu-light', 'mceu-dark'],
};

/** The version the operating system prefers; dark where it does not say. */
function osTone(): 'light' | 'dark' {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

/** What a theme choice puts on the page. */
export interface ResolvedTheme {
  /** The built-in theme whose rules apply; a made theme builds on one. */
  base: string;
  made: { theme: MadeTheme; version: ThemeVersion } | null;
}

/** The theme with the version of it that goes on this screen; none in it is null. */
function asShown(theme: MadeTheme | null): ResolvedTheme['made'] {
  const { variants } = theme ?? {};
  const version = variants?.[osTone()] ?? variants?.light ?? variants?.dark;
  return theme && version ? { theme, version } : null;
}

/**
 * The one place that knows what a theme choice means: a built-in id, one that
 * follows the system, or a made theme (`made:<id>`). A made theme that is not
 * known here (deleted, or not loaded yet) is DEFAULT_THEME_ID, also where the
 * server shares another one; any other unknown id is passed on as it is.
 */
export function resolveTheme(themeId: string): ResolvedTheme {
  const pair = FOLLOW_OS_PAIRS[themeId];
  if (pair) return { base: pair[osTone() === 'light' ? 0 : 1], made: null };
  if (!isMadeThemeId(themeId)) return { base: themeId, made: null };
  const made = asShown(getMadeTheme(themeId));
  return { base: made?.version.base ?? DEFAULT_THEME_ID, made };
}

/** Whether the choice looks different when the OS switches between light and dark. */
function followsOS(themeId: string): boolean {
  const variants = getMadeTheme(themeId)?.variants;
  return themeId in FOLLOW_OS_PAIRS || !!(variants?.light && variants.dark);
}

/** The theme being edited: on this page only, over whatever was chosen. */
let draft: ResolvedTheme | null = null;
/** The imported theme being tried: on this page only as well, and over the draft. */
let trial: ResolvedTheme | null = null;

/**
 * Show a theme on this page without choosing or keeping it (the theme editor),
 * or go back to the chosen one with null.
 */
export function previewTheme(made: ResolvedTheme['made']): void {
  draft = made && { base: made.version.base, made };
  if (made) trial = null;
  repaintTheme();
}

/**
 * Try a theme on this page, or stop that with null. Choosing a theme or opening one
 * in the editor stops it too: see `isTryingTheme` on every THEME_CHANGE_EVENT.
 */
export function tryTheme(theme: MadeTheme | null): void {
  const made = asShown(theme);
  trial = made && { base: made.version.base, made };
  repaintTheme();
}

export const isTryingTheme = (): boolean => trial !== null;

/** Put on the page again what belongs there, after something else was on it. */
export function repaintTheme(): void {
  paint(getSavedTheme());
}

/**
 * The built-in theme whose rules are on the page. Unlike getSavedTheme, this
 * resolves follow-the-system ids and made themes, so it can be compared with a built-in id.
 */
export function getEffectiveTheme(): string {
  return (trial ?? draft ?? resolveTheme(getSavedTheme())).base;
}

/** The entry of a built-in theme, or undefined for an id this version does not know. */
function builtInTheme(themeId: string): Theme | undefined {
  return THEMES.find((t) => t.id === themeId);
}

/** The layout the given built-in theme (default: the one on screen) asks the shell for. */
export function getThemeLayout(themeId: string = getEffectiveTheme()): ThemeLayout {
  return builtInTheme(themeId)?.layout ?? 'classic';
}

/** Put the theme on <html>: its rules and tokens, nothing that depends on them. */
export function paintTheme({ base, made }: ResolvedTheme): void {
  const root = document.documentElement;
  if (base === 'original') delete root.dataset.theme;
  else root.dataset.theme = base;
  paintMadeTheme(made);
}

/**
 * Returns true when the currently rendered theme is dark.
 *
 * Reads the computed `--background` CSS variable (an HSL triplet like
 * `224 14% 8%`) and inspects its lightness. This works for every theme, not
 * just the OS-follow light/original pair, because it reflects what is actually
 * painted rather than mapping a fixed list of theme ids. Defaults to dark
 * (the app's "original" theme) when the value cannot be read.
 */
export function isDarkTheme(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return true;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--background').trim();
  const parts = bg.split(/\s+/);
  const lightness = parts.length >= 3 ? parseFloat(parts[2]) : NaN;
  if (Number.isNaN(lightness)) return true;
  return lightness < 50;
}

/**
 * Paint a theme, and store it when it is another one than was chosen before:
 * `applyTheme(getSavedTheme())` (every page start) only paints.
 */
export function applyTheme(themeId: string): void {
  if (themeId !== getSavedTheme()) {
    trial = null;
    writeSetting('theme', { theme: themeId });
  }

  const { made, base } = resolveTheme(themeId);
  if (made) {
    const { theme, version } = made;
    const { background } = version.colors;
    keepPainted({ id: themeId, theme }, base, background && tokenValue('background', background));
  }
  paint(themeId);
}

/**
 * `?theme=reset` in the address puts this browser on DEFAULT_THEME_ID, for when a
 * made theme cannot be read; not on the shared theme, which may be that one.
 * Other browsers keep theirs. Call at the start.
 */
export function resetThemeFromAddress(): void {
  const url = new URL(window.location.href);
  if (url.searchParams.get('theme') !== 'reset') return;
  setThisDeviceOnly('theme', true, { theme: DEFAULT_THEME_ID });
  // Where this browser had a theme of its own already.
  writeSetting('theme', { theme: DEFAULT_THEME_ID });
  url.searchParams.delete('theme');
  window.history.replaceState(window.history.state, '', url);
}

/** Paint the theme being tried, else the draft, else `themeId`, with everything that depends on the theme. */
function paint(themeId: string): void {
  const resolved = trial ?? draft ?? resolveTheme(themeId);
  paintTheme(resolved);

  // Surface tone + colourblind status tokens follow the theme just applied.
  refreshCvdTokens();

  // Keep CRT effect attributes in sync so they are present the moment a CRT
  // theme becomes active (and harmless otherwise). Effect defaults follow the
  // active theme, so this must run after data-theme is set above.
  applyCrt();

  // Match native UI (date/time picker popups, spin buttons, scrollbars) to the
  // theme's lightness so they don't render as a white panel on a dark theme.
  // isDarkTheme() reads the computed --background, which reflects the data-theme
  // attribute set above.
  try {
    document.documentElement.style.colorScheme = isDarkTheme() ? 'dark' : 'light';
  } catch {
    // style may be unavailable in exotic environments
  }

  // The active phosphor is derived from the theme, so a theme change can change
  // the map tint colour. Notify CRT listeners (e.g. the map) to re-render.
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new Event(CRT_CHANGE_EVENT));
    } catch {
      // Event constructor may be unavailable in some environments
    }
  }

  // Update PWA theme-color meta tag - reflect the effective (rendered) theme.
  const barColor =
    resolved.made?.version.colors.background ?? builtInTheme(resolved.base)?.metaThemeColor;
  if (barColor) {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', barColor);
  }

  if (typeof window !== 'undefined') {
    // Detail is the saved theme id (follow-the-system ids as is); listeners that need
    // the rendered appearance should call getEffectiveTheme().
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: themeId }));
  }
}

/**
 * Repaint when the look changes elsewhere: the shared value on the server,
 * another tab, or this browser starting or stopping to follow. Call once at
 * boot. Returns a function that stops it.
 */
export function followSharedLook(): () => void {
  // A made theme was changed, or is new here: another tab has it.
  const onStorage = (event: StorageEvent) => {
    const id = receiveKept(event);
    if (id && id === getSavedTheme()) applyTheme(id);
  };
  window.addEventListener('storage', onStorage);
  const stop = onSharedChange((ids) => {
    // Covers the CRT effects and tells the map about its tint as well.
    if (ids.includes('theme') || ids.includes('crt') || ids.includes('map_tint')) {
      applyTheme(getSavedTheme());
    }
  });
  return () => {
    window.removeEventListener('storage', onStorage);
    stop();
  };
}

let followOSInitialized = false;

/**
 * Installs a one-time listener on prefers-color-scheme so that when the user is
 * on a theme that follows the system, or on a made theme with a light and a dark
 * version, OS appearance changes re-apply it. Safe to call once from app bootstrap.
 */
export function initFollowOSListener(): void {
  if (followOSInitialized) return;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  followOSInitialized = true;
  const mql = window.matchMedia('(prefers-color-scheme: light)');
  const handler = () => {
    const saved = getSavedTheme();
    if (followsOS(saved)) applyTheme(saved);
  };
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', handler);
  } else if (typeof (mql as MediaQueryList).addListener === 'function') {
    // Safari < 14 fallback
    (mql as MediaQueryList).addListener(handler);
  }
}

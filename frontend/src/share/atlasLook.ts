/**
 * The look of the share cards under the MCEU themes ("Atlas", the design of the
 * EU MeshCore Analyzer): its colours and fonts, read from the theme itself so
 * there is no second palette to keep up. Every other theme has none, and its
 * cards are drawn as they always were.
 */
import { isDarkTheme } from '../utils/theme';
import type { CardPalette, CardTone } from './cardChrome';

export interface AtlasLook {
  tone: CardTone;
  palette: CardPalette;
  /** A colour token of the theme (`--card`) as a canvas colour. */
  color: (token: string, alpha?: number) => string;
  /** Font families as `ctx.font` takes them. */
  sans: string;
  heading: string;
  mono: string;
  /** Letter spacing of the headings, in em. */
  headingSpacing: number;
}

/** How long a card waits for its fonts before it is drawn without them. */
const FONT_TIMEOUT_MS = 4000;
/** One character from each file a font is split in (Latin, Latin Extended, flags). */
const FONT_SAMPLE = 'Aa0\u0100\u{1F1EA}\u{1F1FA}';

/** True while an MCEU theme is on the page. */
export function isAtlasTheme(): boolean {
  return (document.documentElement.dataset.theme ?? '').startsWith('mceu-');
}

/** The font the theme gives a heading; a rule on h1 to h3, not a token. */
function headingStyle(): { family: string; spacing: number } {
  const probe = document.createElement('h2');
  Object.assign(probe.style, { position: 'absolute', visibility: 'hidden' });
  document.body.appendChild(probe);
  const style = getComputedStyle(probe);
  const family = style.fontFamily;
  const spacing = parseFloat(style.letterSpacing) / parseFloat(style.fontSize);
  probe.remove();
  return { family, spacing: Number.isFinite(spacing) ? spacing : 0 };
}

function readAtlasLook(): AtlasLook {
  const css = getComputedStyle(document.documentElement);
  const token = (name: string) => css.getPropertyValue(name).trim();
  const color = (name: string, alpha = 1) => `hsl(${token(name)}${alpha < 1 ? ` / ${alpha}` : ''})`;
  const sans = token('--font-sans') || 'system-ui, sans-serif';
  const heading = headingStyle();
  return {
    tone: isDarkTheme() ? 'dark' : 'light',
    palette: {
      bg: color('--background'),
      panel: color('--card'),
      text: color('--foreground'),
      muted: color('--secondary-foreground'),
      accent: color('--primary'),
      quoteBar: color('--primary'),
    },
    color,
    sans,
    heading: heading.family || sans,
    mono: token('--font-mono') || 'monospace',
    headingSpacing: heading.spacing,
  };
}

/**
 * A canvas draws with whatever font is loaded at that moment and never comes
 * back, so the fonts are fetched first. One that fails or takes too long is
 * drawn in the next family of its stack.
 */
async function loadFonts(look: AtlasLook): Promise<void> {
  if (!document.fonts?.load) return;
  const wanted = [
    `700 40px ${look.heading}`,
    `400 20px ${look.sans}`,
    `600 20px ${look.sans}`,
    `500 20px ${look.mono}`,
  ];
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.allSettled(wanted.map((font) => document.fonts.load(font, FONT_SAMPLE))),
    new Promise((resolve) => (timer = setTimeout(resolve, FONT_TIMEOUT_MS))),
  ]);
  clearTimeout(timer);
}

/** The MCEU look with its fonts ready, or null under any other theme. */
export async function loadAtlasLook(): Promise<AtlasLook | null> {
  if (!isAtlasTheme()) return null;
  const look = readAtlasLook();
  await loadFonts(look);
  return look;
}

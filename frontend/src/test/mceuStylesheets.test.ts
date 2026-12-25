import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

// Vitest serves CSS imports empty, so read the files from disk.
const read = (file: string) =>
  readFileSync(resolve(__dirname, '..', file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const MCEU_FILES = ['themes-mceu.css', 'themes-mceu-shell.css', 'themes-mceu-map.css'];
const LAYER_ORDER = ['themes.css', ...MCEU_FILES, 'styles.css', 'popout/popout.css'];

type Rgb = [number, number, number];

/** The `H S% L%` tokens of one theme block, as sRGB. */
function tokens(theme: string): (name: string) => Rgb {
  const css = read('themes-mceu.css');
  const at = css.indexOf(`:root[data-theme='${theme}'] {`);
  const body = css.slice(at, css.indexOf('}', at));
  return (name) => {
    const m = new RegExp(`${name}:\\s*([\\d.]+) ([\\d.]+)% ([\\d.]+)%`).exec(body);
    if (!m) throw new Error(`${theme} has no ${name}`);
    const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100];
    const f = (n: number) => {
      const k = (n + h / 30) % 12;
      return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return [f(0), f(8), f(4)];
  };
}

function contrast(a: Rgb, b: Rgb): number {
  const lum = (c: Rgb) => {
    const [r, g, bl] = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

describe('MCEU stylesheets', () => {
  it('load in the utilities layer, after themes.css and before styles.css', () => {
    const imports = [...read('app-layers.css').matchAll(/@import '\.\/(.+?)' layer\((\w+)\)/g)];
    expect(imports.map((m) => m[1])).toEqual(LAYER_ORDER);
    expect(new Set(imports.map((m) => m[2]))).toEqual(new Set(['utilities']));
  });

  it('are all read by the colour token check', () => {
    const script = readFileSync(resolve(__dirname, '../../../scripts/colour_tokens.py'), 'utf8');
    for (const file of MCEU_FILES) expect(script).toContain(`"${file}"`);
  });

  it('hold every MCEU rule, and only MCEU rules', () => {
    expect(read('themes.css')).not.toContain('mceu');
    for (const file of MCEU_FILES) {
      const css = read(file).replace(/@media[^{]*\{/g, '');
      for (const [, selectors] of css.matchAll(/([^{}]+)\{/g)) {
        if (selectors.trim()) expect(selectors).toMatch(/\[data-theme\^?='mceu-/);
      }
    }
  });

  it('restyle popups on the Node Map only, not on the small maps', () => {
    const css = read('map/maplibreTheme.css').replace(/@media[^{]*\{/g, '');
    const own = [...css.matchAll(/([^{}]+)\{/g)]
      .flatMap(([, selectors]) => selectors.split(/,(?![^(]*\))/))
      .filter((selector) => selector.includes('mceu'));
    expect(own.length).toBeGreaterThan(0);
    for (const selector of own) {
      expect(selector.trim()).toMatch(/^\[data-theme\^='mceu-'\]\s+\[data-map-chips\]/);
    }
  });

  it.each([
    ['msg-ack', '--success'],
    ['msg-ack-none', '--warning'],
    ['msg-ack-pending', '--warning'],
    ['msg-ack-failed', '--destructive'],
  ])('colour the delivery mark .%s with %s, scoped to MCEU', (mark, token) => {
    const selector = `[data-theme^='mceu-'] .${mark}`;
    const colours = [...read('themes-mceu.css').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, selectors]) => selectors.split(',').some((s) => s.trim() === selector))
      .map(([, , body]) => /(?:^|;)\s*color:\s*([^;]+);/.exec(body)?.[1])
      .filter(Boolean);
    expect(colours).toEqual([`hsl(var(${token}))`]);
  });

  it.each(['mceu-light', 'mceu-dark'])('%s: delivery marks reach 4.5:1 as text', (theme) => {
    const t = tokens(theme);
    for (const ground of ['--background', '--msg-incoming', '--msg-outgoing']) {
      for (const colour of ['--success', '--warning', '--destructive']) {
        expect(contrast(t(colour), t(ground))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each(['mceu-light', 'mceu-dark'])('%s: accent and captions reach 4.5:1 as text', (theme) => {
    const t = tokens(theme);
    for (const ground of ['--background', '--card', '--msg-outgoing']) {
      expect(contrast(t('--primary'), t(ground))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t('--muted-foreground'), t(ground))).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(t('--primary-foreground'), t('--primary'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t('--primary-foreground'), t('--mceu-accent-hover'))).toBeGreaterThanOrEqual(
      4.5
    );
  });
});

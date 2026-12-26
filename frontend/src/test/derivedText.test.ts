import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { CATEGORY_COLORS, derivedTexts, type Recipe } from '../lib/themes/derivedText';
import { THEME_TONES } from '../lib/themes/parseTheme';

const css = readFileSync('src/index.css', 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The custom properties of every rule with exactly this head, the last one wins. */
function properties(...heads: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const head of heads) {
    const start = `\n${head} {`;
    for (let at = css.indexOf(start); at >= 0; at = css.indexOf(start, at + 1)) {
      const body = css.slice(at + start.length, css.indexOf('\n}', at));
      for (const [, name, value] of body.matchAll(/(--[\w-]+):([^;]*);/g)) {
        out[name] = value.replace(/\s+/g, ' ').trim();
      }
    }
  }
  return out;
}

const colour = (token: string) =>
  token.startsWith('cat-') ? `var(--${token})` : `hsl(var(--${token}))`;
/** The recipe as it is written in the stylesheet. */
function written(recipe: Recipe): string {
  if (typeof recipe === 'string') return colour(recipe);
  const share = recipe[1] === 50 && typeof recipe[0] === 'string' ? '' : ` ${recipe[1]}%`;
  return `color-mix(in oklab, ${written(recipe[0])}${share}, ${written(recipe[2])})`;
}
const flat = (value: string) =>
  value
    .replace(/\( /g, '(')
    .replace(/ \)/g, ')')
    // Half of each is what a mix is without a number.
    .replace(/ 50%/g, '');

describe.each(THEME_TONES)('mixed text colours on %s cards', (tone) => {
  const all = {
    ...properties('@theme'),
    ...properties(':root', ...(tone === 'light' ? [":root[data-tone='light']"] : [])),
  };
  const value = (name: string) =>
    flat((all[name] ?? '').replace('var(--cat-text-share)', all['--cat-text-share']));

  it('have the recipes of index.css', () => {
    for (const { name, recipe } of derivedTexts(tone)) {
      expect(`${name}: ${flat(written(recipe))}`).toBe(`${name}: ${value(name)}`);
    }
  });

  it('are all of them', () => {
    const mixes = Object.keys(all).filter(
      (name) =>
        /-text$|^--chat-markup-/.test(name) && !/^--color-(success|warning|info)-/.test(name)
    );
    expect(
      derivedTexts(tone)
        .map(({ name }) => name)
        .sort()
    ).toEqual(mixes.sort());
  });

  it('take the category colours of index.css', () => {
    const colors = Object.entries(CATEGORY_COLORS[tone]);
    expect(colors.map(([token, hex]) => `${token} ${hex}`)).toEqual(
      colors.map(([token]) => `${token} ${all[`--${token}`]}`)
    );
  });
});

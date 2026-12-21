import type { Locale } from '../../i18n/i18n';
import type { WinterLines } from './types';

export type { WinterLines } from './types';

const PACKS: Record<Locale, () => Promise<{ lines: WinterLines }>> = {
  en: () => import('./en'),
  nl: () => import('./nl'),
  de: () => import('./de'),
};

export async function loadWinterLines(locale: Locale): Promise<WinterLines> {
  return (await PACKS[locale]()).lines;
}

/**
 * Every line of a pack with its place in it ('idle.3', 'greet.0.1',
 * 'excuses.generic.2'). The album keeps the places, not the words, so a line
 * heard in one language also counts in another.
 */
export function listWinterLines(pack: WinterLines): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = [];
  const walk = (value: unknown, id: string) => {
    if (typeof value === 'string') out.push({ id, text: value });
    else if (value && typeof value === 'object')
      for (const [k, v] of Object.entries(value)) walk(v, id ? `${id}.${k}` : k);
  };
  const { haunt: _haunt, ...said } = pack;
  walk(said, '');
  return out;
}

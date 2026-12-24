import { describe, expect, it } from 'vitest';
import { EXCUSE_COUNT, excuseText, voicedT } from '../buddy/buddyVoice';
import { EV_CHARACTER_IDS } from '../buddy/own/evCharacters';
import de from '../i18n/locales/de.json';
import en from '../i18n/locales/en.json';
import nl from '../i18n/locales/nl.json';

const catalogs: Record<string, Record<string, unknown>> = { en, nl, de };
const placeholders = (text: unknown) =>
  typeof text === 'string'
    ? [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort()
    : [];

describe('buddy voices', () => {
  const texts: Record<string, string> = {
    buddy_dm: 'plain {{name}}',
    buddy_dm__richard: 'own {{name}}',
    buddy_excuse_1__richard: 'cron called.',
  };
  const t = (key: string, params?: Record<string, unknown>) =>
    (texts[key] ?? key).replace('{{name}}', String(params?.name ?? ''));

  it('takes the voiced line when there is one and the plain line otherwise', () => {
    expect(voicedT(t, 'richard')('buddy_dm', { name: 'A' })).toBe('own A');
    expect(voicedT(t, 'sarkasper')('buddy_dm', { name: 'A' })).toBe('plain A');
    expect(voicedT(t, null)).toBe(t);
    expect(voicedT(t, 'richard')('buddy_other')).toBe('buddy_other');
  });

  it('gives an excuse only to a voice that has one', () => {
    expect(excuseText(t, 'richard', () => 0)).toBe('cron called.');
    expect(excuseText(t, 'richard', () => 0.99)).toBeNull();
    expect(excuseText(t, null)).toBeNull();
  });

  it('has every voiced line in three languages, with the placeholders of the plain line', () => {
    const voiced = Object.keys(en).filter((key) => /^buddy_.+__[a-z][a-z0-9-]*$/.test(key));
    expect(voiced.length).toBeGreaterThan(0);
    for (const key of voiced) {
      const [plain, voice] = key.split('__');
      expect(EV_CHARACTER_IDS as readonly string[], key).toContain(voice);
      for (const [lang, catalog] of Object.entries(catalogs)) {
        expect(typeof catalog[key], `${lang} ${key}`).toBe('string');
        if (!plain.startsWith('buddy_excuse_')) {
          expect(typeof en[plain as keyof typeof en], `${plain} is not a line`).toBe('string');
          expect(placeholders(catalog[key]), `${lang} ${key}`).toEqual(
            placeholders(catalog[plain])
          );
        }
      }
    }
    for (const id of EV_CHARACTER_IDS) {
      for (let n = 1; n <= EXCUSE_COUNT; n++) {
        expect(typeof (en as Record<string, unknown>)[`buddy_excuse_${n}__${id}`]).toBe('string');
      }
    }
  });
});

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import en from '../i18n/locales/en.json';
import nl from '../i18n/locales/nl.json';
import de from '../i18n/locales/de.json';
import { translate, type Catalog, type Locale, type Params } from '../i18n/i18n';
import {
  LEGACY_SETTINGS_SECTION_ALIASES,
  SETTINGS_SECTION_ORDER,
  isSettingsSectionAvailable,
  resolveSettingsSection,
  settingsSectionLabelKey,
} from '../components/settings/settingsConstants';
import {
  SETTINGS_BLOCKS,
  searchSettings,
  settingsHostsFor,
} from '../components/settings/settingsRegistry';

const catalogs = { en, nl, de } as unknown as Record<Locale, Catalog>;
const tFor = (locale: Locale) => (key: string, params?: Params) =>
  translate(catalogs, locale, key, params);

// Every `<SettingsBlock id="...">` in the settings components and the page.
function settingsSources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return settingsSources(path);
    return name.endsWith('.tsx') ? [readFileSync(path, 'utf8')] : [];
  });
}
const componentsDir = resolve(__dirname, '../components');
const sources = [
  ...settingsSources(join(componentsDir, 'settings')),
  readFileSync(join(componentsDir, 'SettingsModal.tsx'), 'utf8'),
];
const blockIdsInSource = new Set(
  sources.flatMap((src) => [...src.matchAll(/<SettingsBlock id="([a-z0-9-]+)"/g)].map((m) => m[1]))
);

describe('settings section aliases', () => {
  it('maps every old section key to the section that holds its content now', () => {
    expect(resolveSettingsSection('local')).toBe('appearance');
    expect(resolveSettingsSection('radio-app')).toBe('contacts');
    expect(resolveSettingsSection('fanout')).toBe('integrations');
    expect(resolveSettingsSection('database')).toBe('data');
    expect(resolveSettingsSection('handy-info')).toBe('about');
  });

  it('keeps current keys and rejects unknown ones', () => {
    for (const section of SETTINGS_SECTION_ORDER) {
      expect(resolveSettingsSection(section)).toBe(section);
    }
    expect(resolveSettingsSection('nope')).toBeNull();
    expect(resolveSettingsSection('toString')).toBeNull();
    expect(resolveSettingsSection('')).toBeNull();
    expect(resolveSettingsSection(null)).toBeNull();
  });

  it('never aliases a key that is a current section', () => {
    for (const oldKey of Object.keys(LEGACY_SETTINGS_SECTION_ALIASES)) {
      expect(SETTINGS_SECTION_ORDER as string[]).not.toContain(oldKey);
    }
  });
});

describe('settings registry', () => {
  it('has unique block ids, each rendered somewhere', () => {
    const ids = SETTINGS_BLOCKS.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(blockIdsInSource, id).toContain(id);
    for (const id of blockIdsInSource) expect(ids, id).toContain(id);
  });

  it('gives every section at least one block, and only known sections', () => {
    for (const section of SETTINGS_SECTION_ORDER) {
      expect(settingsHostsFor(section).length, section).toBeGreaterThan(0);
    }
    for (const block of SETTINGS_BLOCKS) {
      expect(SETTINGS_SECTION_ORDER).toContain(block.section);
    }
  });

  it('only uses strings that exist in EN, NL and DE', () => {
    const keys = new Set<string>();
    for (const section of SETTINGS_SECTION_ORDER) keys.add(settingsSectionLabelKey(section));
    for (const block of SETTINGS_BLOCKS) {
      keys.add(block.titleKey);
      block.searchKeys.forEach((k) => keys.add(k));
    }
    for (const scope of ['browser', 'server', 'radio']) {
      keys.add(`settings_scope_${scope}`);
      keys.add(`settings_scope_${scope}_desc`);
    }
    for (const key of keys) {
      expect(en, key).toHaveProperty([key]);
      expect(nl, key).toHaveProperty([key]);
      expect(de, key).toHaveProperty([key]);
    }
  });
});

describe('searchSettings', () => {
  const t = tFor('en');
  const ids = (query: string, available?: Parameters<typeof searchSettings>[2]) =>
    searchSettings(query, t, available).map((hit) => hit.block.id);

  it('returns nothing for an empty query', () => {
    expect(ids('')).toEqual([]);
    expect(ids('   ')).toEqual([]);
  });

  it('matches block headings across sections', () => {
    expect(ids('font size')).toContain('font-size');
    expect(ids('mention')).toContain('mention-sound');
  });

  it('matches labels and descriptions inside a block, and says which text matched', () => {
    const hits = searchSettings('link previews', t);
    const hit = hits.find((h) => h.block.id === 'chat-parsing');
    expect(hit).toBeDefined();
    expect(hit?.match).toBe(t('settings_chat_url_previews_label'));
  });

  it('needs every word of the query, in any order', () => {
    expect(ids('size font')).toContain('font-size');
    expect(ids('font zzzz')).toEqual([]);
  });

  it('ignores case and accents', () => {
    expect(ids('FONT SIZE')).toContain('font-size');
    const tNl = tFor('nl');
    // "coördinaten" in the Dutch block title, typed without the diaeresis.
    const nlIds = searchSettings('coordinaten', tNl).map((h) => h.block.id);
    expect(nlIds).toContain('units-formats');
  });

  it('searches in the active language', () => {
    const tDe = tFor('de');
    const deIds = searchSettings('Schriftgröße', tDe).map((h) => h.block.id);
    expect(deIds).toContain('font-size');
    // The English word is not in the German catalog for this block.
    expect(searchSettings('Relative Font Size', tDe).map((h) => h.block.id)).not.toContain(
      'font-size'
    );
  });

  it('leaves out sections that are not available', () => {
    const none = (section: Parameters<typeof isSettingsSectionAvailable>[0]) =>
      isSettingsSectionAvailable(section, { isOpenHop: false, isWardrive: false });
    expect(ids('wardrive')).toContain('wardrive');
    expect(ids('wardrive', none)).not.toContain('wardrive');
  });
});

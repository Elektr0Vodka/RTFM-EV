import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { hiddenInName, nameKey, nameKeySet, nameListed, shownName } from '../utils/meshNames';

// The same cases run against the server's version in tests/test_mesh_names.py.
const CASES: { case: string; name: string; key: string; shown: string }[] = JSON.parse(
  readFileSync(resolve(process.cwd(), '..', 'tests', 'data', 'mesh_name_cases.json'), 'utf-8')
);

describe('nameKey and shownName', () => {
  it.each(CASES)('$case', ({ name, key, shown }) => {
    expect(nameKey(name)).toBe(key);
    expect(shownName(name)).toBe(shown);
    expect(nameKey(shown)).toBe(key);
  });

  it('reads nothing as nothing', () => {
    expect(nameKey(null)).toBe('');
    expect(shownName(undefined)).toBe('');
  });

  it('gives a key that is its own key, for any name', () => {
    const pool = Array.from(
      'AbZ 9~+<=>|^`[]#\u00e9e\u0301\u0308\u200b\u200d\ufe0f\ufe0e\u00ad\u00a0\u3000\u2800\u3164' +
        '\u2764\u2139\u203c\u3030\u303d\u20e3\u{1f600}\u{1f468}\u{1f3f4}\u{e0067}\u{e007f}' +
        '\u{e0100}\ufff9\ufffb\u{1d159}\u{16fe4}\u034f\u17b4\u180b\u202e\u2066\ufeff\u0410'
    );
    let seed = 623;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed;
    };
    for (let i = 0; i < 5000; i += 1) {
      const length = 1 + (next() % 12);
      let name = '';
      for (let j = 0; j < length; j += 1) name += pool[next() % pool.length];
      const key = nameKey(name);
      const shown = shownName(name);
      expect(nameKey(key)).toBe(key);
      expect(shownName(shown)).toBe(shown);
      expect(nameKey(shown)).toBe(key);
    }
  });
});

describe('nameListed', () => {
  it('matches every way of writing a name', () => {
    expect(nameListed(['Bob', 'Alice'], 'Al\u200bice')).toBe(true);
    expect(nameListed(['Al\u200bice'], 'Alice')).toBe(true);
    expect(nameListed(['Bot  1'], 'Bot 1')).toBe(true);
    expect(nameListed(['Caf\u00e9'], 'Cafe\u200b\u0301')).toBe(true);
    expect(nameListed(['\u2764 Bob'], '\u2764\ufe0f Bob')).toBe(true);
    expect(nameListed(['Alice'], 'Alicia')).toBe(false);
    expect(nameListed(['\u200d'], '\u200b')).toBe(false);
    expect(nameListed([], 'Alice')).toBe(false);
    expect(nameListed(['Alice'], null)).toBe(false);
    expect(nameKeySet(['Bot  1', 'Bot\u00a01', '\ufeff'])).toEqual(new Set(['Bot 1']));
  });
});

describe('hiddenInName', () => {
  it('writes out what a name holds that is not shown', () => {
    expect(hiddenInName('Alice')).toEqual([]);
    expect(hiddenInName('\u2764\ufe0f Bob')).toEqual([]);
    expect(hiddenInName('Al\u200bice\u202e')).toEqual(['U+200B', 'U+202E']);
    expect(hiddenInName('Al\u3164ice')).toEqual(['U+3164']);
    expect(hiddenInName('Bot\u00a0\u00a01')).not.toEqual([]);
  });
});

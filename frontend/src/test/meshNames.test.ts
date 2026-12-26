import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { nameKey, nameListed } from '../utils/meshNames';

// The same cases run against the server's version in tests/test_mesh_names.py.
const CASES: { case: string; name: string; key: string }[] = JSON.parse(
  readFileSync(resolve(process.cwd(), '..', 'tests', 'data', 'mesh_name_cases.json'), 'utf-8')
);

describe('nameKey', () => {
  it.each(CASES)('$case', ({ name, key }) => {
    expect(nameKey(name)).toBe(key);
    expect(nameKey(key)).toBe(key);
  });

  it('reads nothing as nothing', () => {
    expect(nameKey(null)).toBe('');
    expect(nameKey(undefined)).toBe('');
  });
});

describe('nameListed', () => {
  it('matches every way of writing a name', () => {
    expect(nameListed(['Bob', 'Alice'], 'Al\u200bice')).toBe(true);
    expect(nameListed(['Al\u200bice'], 'Alice')).toBe(true);
    expect(nameListed(['Bot  1'], 'Bot 1')).toBe(true);
    expect(nameListed(['Alice'], 'Alicia')).toBe(false);
    expect(nameListed(['\u200d'], '\u200b')).toBe(false);
    expect(nameListed([], 'Alice')).toBe(false);
    expect(nameListed(['Alice'], null)).toBe(false);
  });
});

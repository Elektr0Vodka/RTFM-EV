import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { COCKPIT_INSTRUMENT_IDS } from '../cockpit/cockpitSettings';
import { SLOT_IDS } from '../cockpit/instruments/slots';
import {
  checkCockpit,
  COCKPIT_BYTES_MAX,
  COCKPIT_SCHEMA,
  parseCockpit,
  type CockpitDocument,
} from '../cockpit/setup/parseCockpit';

interface Example {
  name: string;
  doc?: unknown;
  text?: string;
}
const examples = JSON.parse(readFileSync('../tests/fixtures/cockpit_documents.json', 'utf-8')) as {
  accepted: (Example & { cockpit: CockpitDocument; ignored: string[] })[];
  refused: (Example & { code: string; path: string })[];
};
const fileOf = ({ doc, text }: Example) => text ?? JSON.stringify(doc);

describe('reading a cockpit file', () => {
  it.each(examples.accepted)('takes: $name', (example) => {
    expect(parseCockpit(fileOf(example))).toEqual({
      ok: true,
      cockpit: example.cockpit,
      ignored: example.ignored,
    });
  });

  it.each(examples.refused)('refuses: $name', (example) => {
    expect(parseCockpit(fileOf(example))).toEqual({
      ok: false,
      code: example.code,
      path: example.path,
    });
  });

  it('what comes out is rebuilt, not passed on: reading it again gives the same', () => {
    for (const example of examples.accepted) {
      const again = checkCockpit(example.cockpit);
      expect(again).toEqual({ ok: true, cockpit: example.cockpit, ignored: [] });
      if (again.ok) expect(again.cockpit).not.toBe(example.cockpit);
    }
  });

  it('the size is counted in bytes, before anything is read as JSON', () => {
    const name = 'x'.repeat(10);
    const pad = (bytes: number) => {
      const start = `{"format":"rtfm-ev-cockpit","version":1,"name":"${name}","description":"`;
      return `${start}${'d'.repeat(bytes - start.length - 2)}"}`;
    };
    // At the limit it is read (and refused for its long description, not for its size).
    expect(parseCockpit(pad(COCKPIT_BYTES_MAX))).toMatchObject({ code: 'bad-value' });
    expect(parseCockpit(pad(COCKPIT_BYTES_MAX + 1))).toMatchObject({ code: 'too-large' });
    // Three bytes a character: over the limit long before its length says so.
    expect(parseCockpit('\u20ac'.repeat(COCKPIT_BYTES_MAX / 2))).toMatchObject({
      code: 'too-large',
    });
  });

  it('keys that an object inherits are never read', () => {
    const doc = JSON.parse(
      '{"format":"rtfm-ev-cockpit","version":1,"name":"n","__proto__":{"hull":"pod"},"constructor":{"x":1}}'
    );
    const result = checkCockpit(doc);
    expect(result).toMatchObject({ ok: true, cockpit: { name: 'n' } });
    if (result.ok) {
      expect(result.cockpit.hull).toBeUndefined();
      expect(result.ignored).toEqual(['__proto__', 'constructor']);
    }
  });

  it('lists at most twenty left-out names, each cut short and cleaned', () => {
    const doc: Record<string, unknown> = { format: 'rtfm-ev-cockpit', version: 1, name: 'n' };
    for (let i = 0; i < 40; i++) doc[`extra\u202e${i}${'x'.repeat(100)}`] = i;
    const result = checkCockpit(doc);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.ignored).toHaveLength(20);
      for (const name of result.ignored) {
        expect(name.length).toBeLessThanOrEqual(60);
        expect(name).not.toContain('\u202e');
      }
    }
  });

  it('no accepted file holds anything but names from the schema, colours, small numbers and short texts', () => {
    const names = new Set<string>([
      COCKPIT_SCHEMA.format,
      ...COCKPIT_SCHEMA.slots,
      ...COCKPIT_SCHEMA.instruments,
      ...COCKPIT_SCHEMA.hulls,
      ...COCKPIT_SCHEMA.colors,
      ...COCKPIT_SCHEMA.warp.styles,
      ...COCKPIT_SCHEMA.trinkets,
      ...COCKPIT_SCHEMA.zones,
    ]);
    const freeText = new Set(['name', 'author', 'description', 'text']);
    const walk = (value: unknown, key: string) => {
      if (Array.isArray(value)) value.forEach((inner) => walk(inner, key));
      else if (typeof value === 'object' && value !== null) {
        for (const [innerKey, inner] of Object.entries(value)) {
          expect(names.has(innerKey) || /^[a-zA-Z]+$/.test(innerKey)).toBe(true);
          walk(inner, innerKey);
        }
      } else if (typeof value === 'string') {
        if (freeText.has(key)) expect([...value].length).toBeLessThanOrEqual(200);
        else expect(names.has(value) || /^#[0-9a-f]{6}$/.test(value)).toBe(true);
      } else {
        expect(Number.isInteger(value)).toBe(true);
      }
    };
    for (const example of examples.accepted) walk(example.cockpit, '');
  });
});

describe('the cockpit schema and the cockpit', () => {
  it('names the slots the cockpit has', () => {
    expect(COCKPIT_SCHEMA.slots).toEqual([...SLOT_IDS]);
  });

  it('has every instrument the cockpit can show today', () => {
    for (const id of COCKPIT_INSTRUMENT_IDS) expect(COCKPIT_SCHEMA.instruments).toContain(id);
  });

  it('every name in it is shaped like a name', () => {
    const id = new RegExp(COCKPIT_SCHEMA.id);
    for (const list of [
      COCKPIT_SCHEMA.slots,
      COCKPIT_SCHEMA.instruments,
      COCKPIT_SCHEMA.hulls,
      COCKPIT_SCHEMA.colors,
      COCKPIT_SCHEMA.warp.styles,
      COCKPIT_SCHEMA.trinkets,
      COCKPIT_SCHEMA.zones,
    ]) {
      for (const name of list) expect(id.test(name), name).toBe(true);
      expect(new Set(list).size).toBe(list.length);
    }
  });
});

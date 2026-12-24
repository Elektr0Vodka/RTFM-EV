import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildExport,
  configJsonBytes,
  decodeTextCode,
  encodeTextCode,
  parseImport,
  TEXT_CODE_MAX_BYTES,
  TEXT_CODE_PREFIX,
  type DashboardExport,
} from '../lib/dashboards/shareFormat';
import type { DashboardCard, DashboardDoc } from '../types';

beforeAll(async () => {
  // jsdom may not expose the Compression Streams API; Node has it.
  if (typeof globalThis.CompressionStream === 'undefined') {
    const web = await import('node:stream/web');
    Object.assign(globalThis, {
      CompressionStream: web.CompressionStream,
      DecompressionStream: web.DecompressionStream,
    });
  }
});

function card(id: string, extra: Partial<DashboardCard> = {}): DashboardCard {
  return { id, type: 'core.note', x: 0, y: 0, w: 4, h: 3, config: { text: 'hi' }, ...extra };
}

function doc(cards: DashboardCard[]): DashboardDoc {
  return {
    format: 'rtfm-ev-dashboard',
    version: 1,
    time_range: { window: '1h', start: null, end: null },
    cards,
  };
}

function exported(cards: DashboardCard[], extra: Record<string, unknown> = {}): unknown {
  return { ...doc(cards), name: 'Shack', ...extra };
}

describe('buildExport', () => {
  it('runs exportConfig on every card and sets the name', () => {
    const exp = buildExport(
      'Shack',
      doc([card('a'), card('b', { config: { key: 's3cret' } })]),
      (c) => ({
        ...c.config,
        key: undefined,
        seen: c.id,
      })
    );
    expect(exp.name).toBe('Shack');
    expect(exp.format).toBe('rtfm-ev-dashboard');
    expect(exp.cards.map((c) => c.config.seen)).toEqual(['a', 'b']);
    expect(exp.cards[1].config.key).toBeUndefined();
  });
});

describe('parseImport', () => {
  it('accepts a valid export and keeps an unknown card type unchanged', () => {
    const future = card('f', { type: 'entity.gauge_v9', config: { node: { public_key: 'ab' } } });
    const result = parseImport(exported([card('a'), future]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.name).toBe('Shack');
    expect(result.doc.cards[1]).toEqual(future);
    expect(result.doc.time_range).toEqual({ window: '1h', start: null, end: null });
  });

  it('drops unknown top-level fields and fills a missing time range', () => {
    const raw = { format: 'rtfm-ev-dashboard', version: 1, name: ' X ', cards: [], gallery: 1 };
    const result = parseImport(raw);
    expect(result).toEqual({
      ok: true,
      name: 'X',
      doc: {
        format: 'rtfm-ev-dashboard',
        version: 1,
        time_range: { window: '1h', start: null, end: null },
        cards: [],
      },
    });
  });

  it('refuses a newer version', () => {
    expect(parseImport(exported([], { version: 2 }))).toEqual({
      ok: false,
      errorKey: 'dashboards_import_error_newer',
    });
  });

  it('refuses a wrong format', () => {
    expect(parseImport(exported([], { format: 'something-else' }))).toEqual({
      ok: false,
      errorKey: 'dashboards_import_error_format',
    });
    expect(parseImport('nope')).toEqual({ ok: false, errorKey: 'dashboards_import_error_format' });
    expect(parseImport(null)).toEqual({ ok: false, errorKey: 'dashboards_import_error_format' });
  });

  it.each([
    ['x + w > 12', [card('a', { x: 9, w: 4 })]],
    ['duplicate ids', [card('a'), card('a', { y: 3 })]],
    ['w 0', [card('a', { w: 0 })]],
    ['h 41', [card('a', { h: 41 })]],
    ['y -1', [card('a', { y: -1 })]],
    ['fractional x', [card('a', { x: 0.5 })]],
    ['bad id', [card('a b')]],
    ['bad type', [card('a', { type: 'Core.note' })]],
    ['type without dot', [card('a', { type: 'nodot' })]],
    ['config not an object', [card('a', { config: [] as unknown as Record<string, unknown> })]],
    ['config too big', [card('a', { config: { blob: 'x'.repeat(9000) } })]],
  ])('refuses %s as invalid', (_label, cards) => {
    expect(parseImport(exported(cards))).toEqual({
      ok: false,
      errorKey: 'dashboards_import_error_invalid',
    });
  });

  it('refuses a missing or empty name and too many cards', () => {
    const invalid = { ok: false, errorKey: 'dashboards_import_error_invalid' };
    expect(parseImport(exported([], { name: '   ' }))).toEqual(invalid);
    expect(parseImport(exported([], { name: 'x'.repeat(61) }))).toEqual(invalid);
    const many = Array.from({ length: 61 }, (_, i) => card(`c${i}`, { y: i }));
    expect(parseImport(exported(many))).toEqual(invalid);
  });
});

describe('configJsonBytes', () => {
  it('counts compact JSON as UTF-8 bytes, like the server', () => {
    expect(configJsonBytes({ a: 'b' })).toBe('{"a":"b"}'.length);
    // "é" is 2 bytes in UTF-8, "📡" is 4.
    expect(configJsonBytes({ a: 'é📡' })).toBe('{"a":""}'.length + 6);
  });
});

describe('text codes', () => {
  it('round-trips and starts with the prefix', async () => {
    const exp: DashboardExport = {
      ...doc([card('a', { config: { text: 'héllo 📡' } })]),
      name: 'Shack',
    };
    const code = await encodeTextCode(exp);
    expect(code.startsWith(TEXT_CODE_PREFIX)).toBe(true);
    expect(TEXT_CODE_PREFIX).toBe('RTFMDASH1:');
    expect(code).toMatch(/^RTFMDASH1:[A-Za-z0-9_-]+$/);
    expect(await decodeTextCode(`  ${code}\n`)).toEqual(exp);
  });

  it('rejects garbage, truncated data and a missing prefix', async () => {
    await expect(decodeTextCode('RTFMDASH1:%%%')).rejects.toThrow();
    await expect(decodeTextCode('hello')).rejects.toThrow();
    const code = await encodeTextCode({ ...doc([card('a')]), name: 'Shack' });
    await expect(decodeTextCode(code.slice(0, code.length - 12))).rejects.toThrow();
  });

  it('refuses a small code that unpacks very large', async () => {
    const huge = { ...doc([]), name: 'a'.repeat(TEXT_CODE_MAX_BYTES * 8) };
    const code = await encodeTextCode(huge);
    expect(code.length).toBeLessThan(64 * 1024);

    await expect(decodeTextCode(code)).rejects.toThrow('Too large');
  });

  it('takes the fullest valid dashboard', async () => {
    const config = { text: 'x'.repeat(8100) };
    const cards = Array.from({ length: 60 }, (_, i) => card(`c${i}`, { config }));
    const exp: DashboardExport = { ...doc(cards), name: 'Full' };

    const decoded = await decodeTextCode(await encodeTextCode(exp));

    expect(parseImport(decoded).ok).toBe(true);
  });
});

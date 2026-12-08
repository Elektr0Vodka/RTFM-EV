import { describe, expect, it } from 'vitest';
import {
  rangeKey,
  rangeLabel,
  rangeToStored,
  readTimeRangeOverride,
  resolveDashboardRange,
  storedToRange,
} from '../lib/dashboards/timeRange';

const preset = (window: string) => ({ window, start: null, end: null });
const t = (key: string, params?: Record<string, unknown>) =>
  params ? `${key}(${JSON.stringify(params)})` : key;

describe('resolveDashboardRange', () => {
  it('resolves a preset window back from now', () => {
    const r = resolveDashboardRange(preset('7d'), 1_000_000);
    expect(r).toMatchObject({
      startTs: 1_000_000 - 604_800,
      endTs: 1_000_000,
      windowSeconds: 604_800,
      isLive: false,
      isCustom: false,
      valid: true,
    });
  });

  it('marks 20m as the live window and knows 1y', () => {
    expect(resolveDashboardRange(preset('20m'), 5000).isLive).toBe(true);
    expect(resolveDashboardRange(preset('1y'), 5000).windowSeconds).toBe(31_536_000);
  });

  it('treats an unknown window as the live window', () => {
    expect(resolveDashboardRange(preset('bogus'), 5000)).toMatchObject({
      windowId: '20m',
      isLive: true,
    });
  });

  it('accepts a custom range only when end is after start', () => {
    expect(resolveDashboardRange({ window: 'custom', start: 10, end: 20 }, 99)).toMatchObject({
      isCustom: true,
      valid: true,
      startTs: 10,
      endTs: 20,
      windowSeconds: 10,
    });
    expect(resolveDashboardRange({ window: 'custom', start: 10, end: 5 }, 99).valid).toBe(false);
    expect(resolveDashboardRange({ window: 'custom', start: null, end: null }, 99).valid).toBe(
      false
    );
  });
});

describe('rangeKey', () => {
  it('is stable for presets and exact for custom ranges', () => {
    expect(rangeKey(preset('7d'))).toBe('p:7d');
    expect(rangeKey({ window: 'custom', start: 10, end: 20 })).toBe('c:10:20');
  });
});

describe('rangeLabel', () => {
  it('names a preset and an unset custom range', () => {
    expect(rangeLabel(preset('7d'), t)).toBe('node_window_last({"label":"time_range_7d"})');
    expect(rangeLabel({ window: 'custom', start: null, end: null }, t)).toBe(
      'node_window_custom_range'
    );
  });
});

describe('stored time range', () => {
  it('converts the My Node localStorage shape to seconds and back', () => {
    const stored = {
      id: 'custom',
      customStart: '2026-10-01T00:00',
      customEnd: '2026-10-02T00:00',
    };
    const range = storedToRange(stored);
    expect(range).toEqual({
      window: 'custom',
      start: Math.floor(new Date('2026-10-01T00:00').getTime() / 1000),
      end: Math.floor(new Date('2026-10-02T00:00').getTime() / 1000),
    });
    expect(rangeToStored(range)).toEqual(stored);
    expect(storedToRange({ id: '7d', customStart: '', customEnd: '' })).toEqual(preset('7d'));
  });
});

describe('readTimeRangeOverride', () => {
  it('returns null for anything that is not a valid range', () => {
    expect(readTimeRangeOverride({})).toBeNull();
    expect(readTimeRangeOverride({ time_range: null })).toBeNull();
    expect(readTimeRangeOverride({ time_range: 'x' })).toBeNull();
    expect(readTimeRangeOverride({ time_range: { window: 7 } })).toBeNull();
    expect(readTimeRangeOverride({ time_range: { window: '' } })).toBeNull();
    expect(readTimeRangeOverride({ time_range: { window: '1h', start: 'x' } })).toBeNull();
  });

  it('returns a valid override with missing start and end as null', () => {
    expect(readTimeRangeOverride({ time_range: { window: '24h' } })).toEqual(preset('24h'));
    expect(readTimeRangeOverride({ time_range: { window: 'custom', start: 1, end: 2 } })).toEqual({
      window: 'custom',
      start: 1,
      end: 2,
    });
  });
});

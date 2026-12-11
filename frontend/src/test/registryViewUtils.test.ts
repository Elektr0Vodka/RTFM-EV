import { describe, expect, it } from 'vitest';
import type { TFn } from '../i18n';
import type { RegistryChannel } from '../lib/channelManager';
import {
  fmtDatetime,
  mergeScopes,
  parseCSV,
  sortRegistry,
} from '../components/channelRegistry/registryViewUtils';

const t = ((key: string, vars?: Record<string, unknown>) =>
  vars ? `${key}:${JSON.stringify(vars)}` : key) as TFn;

const entry = (channel: string, over: Partial<RegistryChannel> = {}) =>
  ({ channel, status: 'active', source: 'manual', packets: 0, ...over }) as RegistryChannel;

describe('registryViewUtils', () => {
  it('parseCSV trims and drops empty parts', () => {
    expect(parseCSV(' a, ,b ,')).toEqual(['a', 'b']);
    expect(parseCSV('')).toEqual([]);
  });

  it('mergeScopes appends new scopes case-insensitively', () => {
    expect(mergeScopes('nl, BE', ['be', 'de'])).toBe('nl, BE, de');
    expect(mergeScopes('', ['nl'])).toBe('nl');
  });

  it('sortRegistry sorts by field and direction, ties by channel name', () => {
    const rows = [
      entry('#b', { packets: 2 }),
      entry('#a', { packets: 2 }),
      entry('#c', { packets: 9 }),
    ];
    expect(sortRegistry(rows, 'packets', 'desc').map((r) => r.channel)).toEqual(['#c', '#a', '#b']);
    expect(sortRegistry(rows, 'channel', 'asc').map((r) => r.channel)).toEqual(['#a', '#b', '#c']);
    expect(rows.map((r) => r.channel)).toEqual(['#b', '#a', '#c']);
  });

  it('fmtDatetime gives relative times and a dash for missing values', () => {
    expect(fmtDatetime(null, t)).toBe('-');
    expect(fmtDatetime('not a date', t)).toBe('-');
    expect(fmtDatetime(new Date().toISOString(), t)).toBe('channel_registry_just_now');
    const twoHours = new Date(Date.now() - 2 * 3600_000 - 1000).toISOString();
    expect(fmtDatetime(twoHours, t)).toBe('channel_registry_hours_ago:{"count":2}');
  });
});

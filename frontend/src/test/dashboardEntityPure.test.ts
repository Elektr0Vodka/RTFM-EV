import { describe, expect, it } from 'vitest';
import { translate, type Catalog, type Locale } from '../i18n/i18n';
import en from '../i18n/locales/en.json';
import type { TFn } from '../i18n';
import type { Contact, TelemetryHistoryEntry } from '../types';
import {
  defaultEntityConfig,
  parseEntityConfig,
} from '../components/dashboards/cards/entity/entityConfig';
import {
  collectionLink,
  discoverMetrics,
  formatMetricValue,
  metricId,
  metricLabel,
  metricUnit,
  staticMetrics,
  suggestedRange,
} from '../components/dashboards/cards/entity/metrics';
import {
  entityStatus,
  formatAge,
  gaugeFraction,
  inWindow,
  latestPoint,
  ownRadioPoints,
  signalPoints,
  snmpPoints,
  telemetryPoints,
} from '../components/dashboards/cards/entity/series';
import { relayPrefixes } from '../components/dashboards/cards/entity/relayPrefixes';

const t: TFn = (key, params) =>
  translate({ en: en as Catalog } as Record<Locale, Catalog>, 'en', key, params);

const KEY = 'ab'.repeat(32);

/** Stored rows mix numbers and an lpp_sensors list, which the type cannot express. */
const tele = (rows: unknown[]) => rows as TelemetryHistoryEntry[];

function contact(type: number, name = 'Rep X'): Contact {
  return { public_key: KEY, name, type } as Contact;
}

describe('parseEntityConfig', () => {
  it('keeps unknown fields and drops broken references', () => {
    const raw = {
      node: { public_key: 'XYZ' },
      metric: { source: 'moon', key: 'x' },
      future: 1,
      min: 'a',
    };
    const c = parseEntityConfig(raw, 'gauge');
    expect(c.node).toBeNull();
    expect(c.metric).toBeNull();
    expect(c.future).toBe(1);
    expect(c.min).toBeNull();
  });

  it('lowercases a valid key and keeps the name hint', () => {
    const key = 'AB'.repeat(32);
    expect(
      parseEntityConfig({ node: { public_key: key, name_hint: 'Rep X' } }, 'value').node
    ).toEqual({
      public_key: KEY,
      name_hint: 'Rep X',
    });
  });

  it('survives a config that is not an object', () => {
    expect(parseEntityConfig(5, 'status')).toMatchObject({ node: null, metric: null, label: '' });
    expect(parseEntityConfig({ node: 5, metric: 'x' }, 'value')).toMatchObject({
      node: null,
      metric: null,
    });
  });

  it('normalises channel, stale minutes and time range', () => {
    const status = parseEntityConfig(
      {
        metric: { source: 'contact_telemetry', key: 'temperature', channel: '1' },
        stale_after_minutes: 999999,
      },
      'status'
    );
    expect(status.metric).toEqual({
      source: 'contact_telemetry',
      key: 'temperature',
      channel: null,
    });
    expect(status.stale_after_minutes).toBe(43200);
    expect(parseEntityConfig({ time_range: 'forever' }, 'graph').time_range).toBeNull();
    expect(parseEntityConfig({ time_range: '7d' }, 'graph').time_range).toBe('7d');
  });

  it('has defaults per presentation', () => {
    expect(defaultEntityConfig('status')).toMatchObject({
      node: null,
      metric: null,
      stale_after_minutes: 120,
      warn_below: null,
      warn_above: null,
    });
    expect(defaultEntityConfig('gauge')).toMatchObject({ min: null, max: null });
    expect(defaultEntityConfig('graph')).toMatchObject({ time_range: null });
  });
});

describe('metrics', () => {
  it('formats values with their unit and decimals', () => {
    expect(
      formatMetricValue(
        { source: 'repeater_telemetry', key: 'battery_volts', channel: null },
        4.0234
      )
    ).toBe('4.02 V');
    expect(metricUnit({ source: 'signal', key: 'rssi', channel: null })).toBe('dBm');
    expect(metricUnit({ source: 'contact_telemetry', key: 'temperature', channel: 1 })).toBe('°C');
    expect(metricUnit({ source: 'snmp', key: 'battery_mv', channel: null })).toBe('mV');
  });

  it('labels LPP metrics with their channel', () => {
    expect(metricLabel({ source: 'contact_telemetry', key: 'temperature', channel: 1 }, t)).toBe(
      'Temperature (ch 1)'
    );
    expect(metricId({ source: 'contact_telemetry', key: 'temperature', channel: 1 })).toBe(
      'contact_telemetry:temperature:1'
    );
  });

  it('suggests ranges for known metrics only', () => {
    expect(suggestedRange({ source: 'own_radio', key: 'battery_volts', channel: null })).toEqual({
      min: 3,
      max: 4.3,
    });
    expect(suggestedRange({ source: 'snmp', key: 'packets_recv', channel: null })).toBeNull();
  });

  it('offers static metrics per node type', () => {
    const own = staticMetrics('own').map(metricId);
    expect(own).toContain('own_radio:battery_volts:');
    const rep = staticMetrics(contact(2)).map(metricId);
    expect(rep).toContain('repeater_telemetry:battery_volts:');
    expect(rep).toContain('signal:snr:');
    expect(rep).toContain('contact:last_heard:');
    const room = staticMetrics(contact(3)).map(metricId);
    expect(room).toContain('signal:rssi:');
    expect(room).not.toContain('repeater_telemetry:battery_volts:');
    const companion = staticMetrics(contact(1)).map(metricId);
    expect(companion).not.toContain('signal:snr:');
    expect(companion).toContain('node_watch:open_events:');
  });

  it('discovers LPP channels, numeric repeater keys and numeric SNMP keys once', () => {
    const ct = tele([
      {
        timestamp: 1,
        data: { lpp_sensors: [{ channel: 1, type_name: 'temperature', value: 20 }] },
      },
      {
        timestamp: 2,
        data: {
          lpp_sensors: [
            { channel: 1, type_name: 'temperature', value: 21 },
            { channel: 3, type_name: 'gps', value: { lat: 1 } as never },
          ],
        },
      },
    ]);
    const rt = tele([{ timestamp: 1, data: { battery_volts: 4.1, firmware: 'x' as never } }]);
    const ids = discoverMetrics({
      contactTelemetry: ct,
      repeaterTelemetry: rt,
      snmp: [{ timestamp: 1, values: { uptime_secs: 50, node_name: 'n', battery_mv: null } }],
    }).map(metricId);
    expect(ids).toEqual([
      'contact_telemetry:temperature:1',
      'repeater_telemetry:battery_volts:',
      'snmp:uptime_secs:',
    ]);
  });

  it('links to where collection is switched on', () => {
    const snmp = collectionLink(contact(2), { source: 'snmp', key: 'uptime_secs', channel: null });
    expect(snmp?.href).toBe(`#snmp/${KEY}`);
    const rt = collectionLink(contact(2), {
      source: 'repeater_telemetry',
      key: 'battery_volts',
      channel: null,
    });
    expect(rt?.href.startsWith('#contact-info/')).toBe(true);
    const sensor = collectionLink(contact(4, 'Sens'), {
      source: 'contact_telemetry',
      key: 'temperature',
      channel: 1,
    });
    expect(sensor?.href.startsWith('#contact/')).toBe(true);
    expect(collectionLink(contact(2), { source: 'signal', key: 'snr', channel: null })).toBeNull();
  });
});

describe('series', () => {
  it('telemetryPoints picks the LPP channel and skips non-numbers', () => {
    const entries = tele([
      {
        timestamp: 20,
        data: {
          lpp_sensors: [
            { channel: 1, type_name: 'temperature', value: 21.5 },
            { channel: 2, type_name: 'temperature', value: 9 },
          ],
        },
      },
      {
        timestamp: 10,
        data: { lpp_sensors: [{ channel: 1, type_name: 'temperature', value: { x: 1 } as never }] },
      },
    ]);
    expect(
      telemetryPoints(entries, { source: 'contact_telemetry', key: 'temperature', channel: 1 })
    ).toEqual([{ ts: 20, value: 21.5 }]);
  });

  it('telemetryPoints reads scalar keys sorted by time', () => {
    const entries = tele([
      { timestamp: 30, data: { battery_volts: 4.0 } },
      { timestamp: 10, data: { battery_volts: 4.2 } },
      { timestamp: 20, data: { battery_volts: Number.NaN } },
    ]);
    expect(
      telemetryPoints(entries, {
        source: 'repeater_telemetry',
        key: 'battery_volts',
        channel: null,
      })
    ).toEqual([
      { ts: 10, value: 4.2 },
      { ts: 30, value: 4.0 },
    ]);
  });

  it('snmpPoints skips text, null and sentinel values', () => {
    expect(
      snmpPoints(
        [
          { timestamp: 1, values: { battery_mv: 0 } },
          { timestamp: 2, values: { battery_mv: 3900 } },
          { timestamp: 3, values: { battery_mv: null } },
          { timestamp: 4, values: { battery_mv: 'x' } },
        ],
        'battery_mv'
      )
    ).toEqual([{ ts: 2, value: 3900 }]);
  });

  it('ownRadioPoints converts battery mV to volts and reads airtime and packets', () => {
    expect(
      ownRadioPoints('battery_volts', { battery: [{ timestamp: 5, battery_mv: 4020 }] })
    ).toEqual([{ ts: 5, value: 4.02 }]);
    expect(
      ownRadioPoints('rx_errors', {
        airtime: [
          { timestamp: 1, tx_pct: 1, rx_pct: 2, rx_errors: null },
          { timestamp: 2, tx_pct: 3, rx_pct: 4, rx_errors: 5 },
        ],
      })
    ).toEqual([{ ts: 2, value: 5 }]);
    expect(
      ownRadioPoints('packets_per_hour', {
        stats: { packets_per_hour_72h: [{ timestamp: 9, count: 12 }] } as never,
      })
    ).toEqual([{ ts: 9, value: 12 }]);
  });

  it('signalPoints reads the average per bucket', () => {
    const detail = {
      series: [
        { ts: 1, avg_snr: 5.5, avg_rssi: -90 },
        { ts: 2, avg_snr: null, avg_rssi: null },
      ],
    } as never;
    expect(signalPoints(detail, 'snr')).toEqual([{ ts: 1, value: 5.5 }]);
    expect(signalPoints(detail, 'rssi')).toEqual([{ ts: 1, value: -90 }]);
  });

  it('windows and latest point', () => {
    const pts = [
      { ts: 1, value: 1 },
      { ts: 5, value: 2 },
      { ts: 9, value: 3 },
    ];
    expect(inWindow(pts, 2, 9)).toEqual([pts[1], pts[2]]);
    expect(latestPoint(pts)).toEqual(pts[2]);
    expect(latestPoint([])).toBeNull();
  });

  it('entityStatus: warn outside thresholds, stale when old, never stale in the future', () => {
    const th = { warn_below: 3.5, warn_above: null };
    expect(entityStatus({ ts: 1000, value: 3.4 }, th, 600, 1100)).toBe('warn');
    expect(entityStatus({ ts: 1000, value: 3.9 }, th, 600, 2000)).toBe('stale');
    expect(entityStatus({ ts: 5000, value: 3.9 }, th, 600, 1000)).toBe('ok');
    expect(
      entityStatus({ ts: 1000, value: 9 }, { warn_below: null, warn_above: 5 }, 600, 1000)
    ).toBe('warn');
    expect(entityStatus(null, th, 600, 1000)).toBe('no_data');
  });

  it('formatAge shows now for a future reading', () => {
    expect(formatAge(-300, t)).toBe('just now');
    expect(formatAge(600, t)).toBe('10 min ago');
    expect(formatAge(7200, t)).toBe('2 h ago');
  });

  it('gaugeFraction clamps', () => {
    expect(gaugeFraction(5, 0, 4)).toBe(1);
    expect(gaugeFraction(-1, 0, 4)).toBe(0);
    expect(gaugeFraction(2, 0, 4)).toBe(0.5);
    expect(gaugeFraction(1, 2, 2)).toBe(0);
  });
});

describe('relayPrefixes', () => {
  it('matches node_watch.relay_prefixes', () => {
    const key = 'aabbcc' + '0'.repeat(58);
    expect(relayPrefixes(key, 2, ['aa' + '1'.repeat(62)])).toEqual(['aabb', 'aabbcc']);
    expect(relayPrefixes(key, 3, [key])).toEqual(['aa', 'aabb', 'aabbcc']);
    expect(relayPrefixes('aa'.repeat(32), 1, [])).toEqual([]);
  });
});

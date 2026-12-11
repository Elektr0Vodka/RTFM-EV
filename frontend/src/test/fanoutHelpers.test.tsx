import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TFn } from '../i18n';
import type { FanoutConfig } from '../types';
import {
  fanoutDraftHasUnsavedChanges,
  getDefaultIntegrationName,
  getNumberInputValue,
  getOptionalNumberInputValue,
  normalizeIntegrationConfigForSave,
  parseFloatInputValue,
  parseIntegerInputValue,
  parseObserverKeys,
} from '../components/settings/fanout/fanoutConfig';
import {
  censorAppriseUrl,
  formatAppriseTargets,
  formatBrokerSummary,
  formatObserverPollTopics,
  formatSqsQueueSummary,
  getStatusColor,
  getStatusLabel,
} from '../components/settings/fanout/fanoutSummary';
import { getFilterKeys, getScopeMode } from '../components/settings/fanout/fanoutScope';
import {
  APPRISE_DEFAULT_DM,
  appriseApplyFormat,
  appriseIsDefault,
  appriseRenderMarkdown,
} from '../components/settings/fanout/appriseFormat';

const t = ((key: string) => key) as TFn;

describe('fanoutConfig number inputs', () => {
  it('keeps typed text and finite numbers, falls back otherwise', () => {
    expect(getNumberInputValue('', 5)).toBe('');
    expect(getNumberInputValue('12x', 5)).toBe('12x');
    expect(getNumberInputValue(7, 5)).toBe(7);
    expect(getNumberInputValue(Number.NaN, 5)).toBe(5);
    expect(getNumberInputValue(undefined, 5)).toBe(5);
    expect(getOptionalNumberInputValue(undefined)).toBe('');
    expect(getOptionalNumberInputValue(3)).toBe(3);
  });

  it('parses integers and floats, keeping unparsable text', () => {
    expect(parseIntegerInputValue('')).toBe('');
    expect(parseIntegerInputValue('42.9')).toBe(42);
    expect(parseIntegerInputValue('abc')).toBe('abc');
    expect(parseFloatInputValue('2.5')).toBe(2.5);
    expect(parseFloatInputValue('x')).toBe('x');
  });
});

describe('normalizeIntegrationConfigForSave', () => {
  it('fills private MQTT port and topic prefix defaults', () => {
    expect(
      normalizeIntegrationConfigForSave('mqtt_private', { broker_port: '', topic_prefix: ' ' })
    ).toMatchObject({ broker_port: 1883, topic_prefix: 'meshcore' });
    expect(
      normalizeIntegrationConfigForSave('mqtt_private', { broker_port: '8883' })
    ).toMatchObject({ broker_port: 8883 });
  });

  it('clamps and defaults community MQTT values', () => {
    const out = normalizeIntegrationConfigForSave('mqtt_community', {
      broker_host: '',
      broker_port: 'bad',
      topic_template: '',
      filter_interval_ms: 10,
      status_interval_ms: '5000',
      packet_types: [5, 2, 2, 99, -1],
      offline_queue_max: 999999,
    });
    expect(out).toMatchObject({
      broker_host: 'mqtt-us-v1.letsmesh.net',
      broker_port: 443,
      topic_template: 'meshcore/{IATA}/{PUBLIC_KEY}/packets',
      publish_status: true,
      publish_packets: true,
      publish_config: false,
      filter_interval_ms: 60000,
      status_interval_ms: 5000,
      packet_types: [2, 5],
      offline_queue: true,
      offline_queue_max: 500,
      listen_broker_errors: false,
    });
  });

  it('normalizes observer poll region and allowlist', () => {
    expect(
      normalizeIntegrationConfigForSave('observer_poll', {
        iata: ' ams ',
        observers: 'AA, bb\naa',
      })
    ).toMatchObject({
      broker_port: 1883,
      topic_prefix: 'meshcore',
      iata: 'AMS',
      observers: ['aa', 'bb'],
    });
  });

  it('turns a blank map upload radius into zero', () => {
    expect(
      normalizeIntegrationConfigForSave('map_upload', { geofence_radius_km: '' })
    ).toMatchObject({ geofence_radius_km: 0 });
    expect(
      normalizeIntegrationConfigForSave('map_upload', { geofence_radius_km: '2.5' })
    ).toMatchObject({ geofence_radius_km: 2.5 });
  });

  it('leaves other types untouched and does not mutate the input', () => {
    const input = { url: 'x' };
    const out = normalizeIntegrationConfigForSave('webhook', input);
    expect(out).toEqual(input);
    expect(out).not.toBe(input);
  });

  it('parseObserverKeys dedupes and lowercases lists and text', () => {
    expect(parseObserverKeys(['AA', 'aa', ' bb '])).toEqual(['aa', 'bb']);
    expect(parseObserverKeys(undefined)).toEqual([]);
  });
});

describe('fanout draft helpers', () => {
  const original = {
    id: '1',
    type: 'webhook',
    name: 'Hook',
    enabled: true,
    config: { url: 'a' },
    scope: { messages: 'all' },
    sort_order: 0,
    created_at: 0,
  } as FanoutConfig;

  it('detects unsaved changes against the saved config', () => {
    expect(fanoutDraftHasUnsavedChanges(null, { name: 'x', config: {}, scope: {} })).toBe(false);
    expect(
      fanoutDraftHasUnsavedChanges(original, {
        name: 'Hook',
        config: { url: 'a' },
        scope: { messages: 'all' },
      })
    ).toBe(false);
    expect(
      fanoutDraftHasUnsavedChanges(original, {
        name: 'Hook',
        config: { url: 'b' },
        scope: { messages: 'all' },
      })
    ).toBe(true);
  });

  it('numbers default names per type', () => {
    expect(getDefaultIntegrationName('webhook', [original], { webhook: 'Webhook' })).toBe(
      'Webhook #2'
    );
    expect(getDefaultIntegrationName('sqs', [original], {})).toBe('sqs #1');
  });
});

describe('fanoutSummary', () => {
  it('censors Apprise URLs after the scheme', () => {
    expect(censorAppriseUrl('discord://id/token')).toBe('discord://********');
    expect(censorAppriseUrl('no-scheme')).toBe('********');
    expect(formatAppriseTargets(' a://x \n\n b://y', t)).toBe('a://********, b://********');
    expect(formatAppriseTargets('', t)).toBe('settings_fanout_no_targets_configured');
  });

  it('summarises brokers, queues and observer topics', () => {
    expect(formatBrokerSummary({}, { host: 'h', port: 1 })).toBe('h:1');
    expect(formatBrokerSummary({ broker_host: 'b', broker_port: 2 }, { host: 'h', port: 1 })).toBe(
      'b:2'
    );
    expect(formatSqsQueueSummary({ queue_url: ' ' }, t)).toBe(
      'settings_fanout_no_queue_configured'
    );
    expect(formatObserverPollTopics({ iata: 'ams' })).toBe(
      'meshcore/AMS/+/telemetry, meshcore/AMS/+/pollkey'
    );
    expect(formatObserverPollTopics({})).toBe('meshcore/+/+/telemetry, meshcore/+/+/pollkey');
  });

  it('maps status to label and colour', () => {
    expect(getStatusLabel('connected', 'webhook', t)).toBe('settings_fanout_status_active');
    expect(getStatusLabel('connected', 'mqtt_private', t)).toBe('settings_fanout_status_connected');
    expect(getStatusLabel(undefined, 'sqs', t)).toBe('settings_fanout_status_inactive');
    expect(getStatusColor('connected', false)).toBe('bg-muted-foreground');
    expect(getStatusColor('error')).toContain('bg-destructive');
  });
});

describe('fanoutScope', () => {
  it('reads the scope mode from the stored value', () => {
    expect(getScopeMode('all')).toBe('all');
    expect(getScopeMode('none')).toBe('none');
    expect(getScopeMode({ channels: ['a'], contacts: 'all' })).toBe('only');
    expect(getScopeMode({ channels: { except: ['a'] } })).toBe('except');
    expect(getScopeMode(undefined)).toBe('all');
  });

  it('extracts keys from list and except filters', () => {
    expect(getFilterKeys(['a'])).toEqual(['a']);
    expect(getFilterKeys({ except: ['b'] })).toEqual(['b']);
    expect(getFilterKeys('all')).toEqual([]);
  });
});

describe('appriseFormat', () => {
  it('substitutes every occurrence of each variable', () => {
    expect(appriseApplyFormat('{a}-{a}-{b}', { a: '1', b: '2' })).toBe('1-1-2');
  });

  it('treats blank and default formats as default', () => {
    expect(appriseIsDefault(undefined, APPRISE_DEFAULT_DM)).toBe(true);
    expect(appriseIsDefault(` ${APPRISE_DEFAULT_DM} `, APPRISE_DEFAULT_DM)).toBe(true);
    expect(appriseIsDefault('custom', APPRISE_DEFAULT_DM)).toBe(false);
  });

  it('renders bold, italic and code spans', () => {
    const { container } = render(<p>{appriseRenderMarkdown('**b** _i_ `c` plain')}</p>);
    expect(container.querySelector('strong')?.textContent).toBe('b');
    expect(container.querySelector('em')?.textContent).toBe('i');
    expect(container.querySelector('code')?.textContent).toBe('c');
    expect(container.textContent).toBe('b i c plain');
  });
});

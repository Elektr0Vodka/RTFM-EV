import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { MqttCommunityConfigEditor } from '../components/settings/fanout/MqttCommunityConfigEditor';
import {
  COMMUNITY_MQTT_PRESETS,
  applyPresetToConfig,
} from '../components/settings/communityMqttPresets';
import { createCommunityConfigDefaults } from '../components/settings/fanout/fanoutConfig';
import type { TFn } from '../i18n/I18nProvider';
import { translate, type Catalog } from '../i18n/i18n';
import en from '../i18n/locales/en.json';

const t: TFn = (key, params) =>
  translate({ en: en as unknown as Catalog, nl: {}, de: {} }, 'en', key, params);

/** Keeps the config like the fanout section does, so a sequence of edits can be followed. */
function setup(initial: Record<string, unknown> = createCommunityConfigDefaults()) {
  const calls: Record<string, unknown>[] = [];
  let latest = initial;
  function Harness() {
    const [config, setConfig] = useState(initial);
    return (
      <MqttCommunityConfigEditor
        config={config}
        onChange={(next) => {
          calls.push(next);
          latest = next;
          setConfig(next);
        }}
      />
    );
  }
  render(<Harness />);
  return { calls, current: () => latest };
}

const box = (label: string) => screen.getByRole('checkbox', { name: t(label) });

describe('MqttCommunityConfigEditor', () => {
  it('shows the defaults for a new integration', () => {
    setup();
    expect(screen.getByText(t('settings_fanout_mqtt_community_desc'))).toBeInTheDocument();
    expect(screen.getByLabelText(t('settings_fanout_broker_host_label'))).toHaveValue(
      'mqtt-us-v1.letsmesh.net'
    );
    expect(screen.getByLabelText(t('settings_fanout_broker_port_label'))).toHaveValue(443);
    expect(screen.getByLabelText(t('settings_fanout_transport_label'))).toHaveValue('websockets');
    expect(screen.getByLabelText(t('settings_fanout_authentication_label'))).toHaveValue('token');
    expect(box('settings_fanout_use_tls_label')).toBeChecked();
    expect(box('settings_fanout_verify_tls_certificates_label')).toBeChecked();
  });

  it('fills a missing config with the on-by-default publish options', () => {
    setup({});
    expect(box('settings_fanout_publish_status')).toBeChecked();
    expect(box('settings_fanout_publish_packets')).toBeChecked();
    expect(box('settings_fanout_offline_queue')).toBeChecked();
    expect(box('settings_fanout_listen_broker_errors')).not.toBeChecked();
    expect(box('settings_fanout_publish_config')).not.toBeChecked();
    expect(box('settings_fanout_publish_filter')).not.toBeChecked();
    expect(box('settings_fanout_publish_own_neighbors')).not.toBeChecked();
    expect(box('settings_fanout_publish_snmp_telemetry')).not.toBeChecked();
  });

  it('writes host, port, IATA (upper case), topic template and websocket path to the config', () => {
    const { current } = setup();
    fireEvent.change(screen.getByLabelText(t('settings_fanout_broker_host_label')), {
      target: { value: 'broker.example' },
    });
    expect(current().broker_host).toBe('broker.example');
    fireEvent.change(screen.getByLabelText(t('settings_fanout_broker_port_label')), {
      target: { value: '8883' },
    });
    expect(current().broker_port).toBe(8883);
    fireEvent.change(screen.getByLabelText(t('settings_fanout_region_code_iata_label')), {
      target: { value: 'ams' },
    });
    expect(current().iata).toBe('AMS');
    fireEvent.change(screen.getByLabelText(t('settings_fanout_packet_topic_template_label')), {
      target: { value: 'x/{IATA}' },
    });
    expect(current().topic_template).toBe('x/{IATA}');
    fireEvent.change(screen.getByLabelText(t('settings_fanout_websocket_path_label')), {
      target: { value: '/mqtt' },
    });
    expect(current().websocket_path).toBe('/mqtt');
  });

  it('keeps an emptied port as an empty string instead of a number', () => {
    const { current } = setup();
    fireEvent.change(screen.getByLabelText(t('settings_fanout_broker_port_label')), {
      target: { value: '' },
    });
    expect(current().broker_port).toBe('');
  });

  it('shows the token fields for token auth and the login fields for password auth', () => {
    const { current } = setup();
    expect(screen.getByLabelText(t('settings_fanout_token_audience_label'))).toBeInTheDocument();
    expect(screen.getByLabelText(t('settings_fanout_owner_email_label'))).toBeInTheDocument();
    expect(screen.queryByLabelText(t('settings_fanout_username_label'))).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(t('settings_fanout_authentication_label')), {
      target: { value: 'password' },
    });
    expect(current().auth_mode).toBe('password');
    expect(
      screen.queryByLabelText(t('settings_fanout_token_audience_label'))
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(t('settings_fanout_username_label')), {
      target: { value: 'me' },
    });
    fireEvent.change(screen.getByLabelText(t('settings_fanout_password_label')), {
      target: { value: 'secret' },
    });
    expect(current()).toMatchObject({ username: 'me', password: 'secret' });
    expect(screen.getByLabelText(t('settings_fanout_password_label'))).toHaveAttribute(
      'type',
      'password'
    );

    fireEvent.change(screen.getByLabelText(t('settings_fanout_authentication_label')), {
      target: { value: 'none' },
    });
    expect(screen.queryByLabelText(t('settings_fanout_username_label'))).not.toBeInTheDocument();
    expect(screen.queryByLabelText(t('settings_fanout_owner_email_label'))).not.toBeInTheDocument();
  });

  it('hides the websocket path for plain TCP', () => {
    const { current } = setup();
    fireEvent.change(screen.getByLabelText(t('settings_fanout_transport_label')), {
      target: { value: 'tcp' },
    });
    expect(current().transport).toBe('tcp');
    expect(
      screen.queryByLabelText(t('settings_fanout_websocket_path_label'))
    ).not.toBeInTheDocument();
  });

  it('disables certificate verification when TLS is switched off', () => {
    const { current } = setup();
    fireEvent.click(box('settings_fanout_use_tls_label'));
    expect(current().use_tls).toBe(false);
    expect(box('settings_fanout_verify_tls_certificates_label')).toBeDisabled();
  });

  describe('presets', () => {
    const preset = COMMUNITY_MQTT_PRESETS.find((p) => p.id === 'analyzer-eu')!;

    it('offers Custom first and every preset id, grouped by region', () => {
      setup();
      const select = screen.getByLabelText(t('settings_fanout_preset_label')) as HTMLSelectElement;
      expect(select.options[0]).toHaveTextContent(t('settings_fanout_preset_custom'));
      expect(select.options).toHaveLength(COMMUNITY_MQTT_PRESETS.length + 1);
      expect(select.querySelectorAll('optgroup').length).toBeGreaterThan(1);
    });

    it('applies the chosen preset to the config', () => {
      const initial = createCommunityConfigDefaults();
      const { current } = setup(initial);
      fireEvent.change(screen.getByLabelText(t('settings_fanout_preset_label')), {
        target: { value: preset.id },
      });
      expect(current()).toEqual(applyPresetToConfig(initial, preset));
    });

    it('does nothing when Custom is chosen again', () => {
      const { calls } = setup();
      fireEvent.change(screen.getByLabelText(t('settings_fanout_preset_label')), {
        target: { value: 'custom' },
      });
      expect(calls).toHaveLength(0);
    });

    it('explains presets that bring credentials or need a topic template', () => {
      const withCreds = COMMUNITY_MQTT_PRESETS.find((p) => p.hasEmbeddedCredentials)!;
      setup(applyPresetToConfig(createCommunityConfigDefaults(), withCreds));
      expect(screen.getByText(t('settings_fanout_preset_note_embedded_creds'))).toBeInTheDocument();
      expect(
        screen.queryByText(t('settings_fanout_preset_note_topic_required'))
      ).not.toBeInTheDocument();
    });
  });

  describe('publish options', () => {
    it('writes each tick box to its own config key', () => {
      const { current } = setup();
      const cases: [string, string, boolean][] = [
        ['settings_fanout_publish_status', 'publish_status', false],
        ['settings_fanout_publish_packets', 'publish_packets', false],
        ['settings_fanout_offline_queue', 'offline_queue', false],
        ['settings_fanout_listen_broker_errors', 'listen_broker_errors', true],
        ['settings_fanout_publish_config', 'publish_config', true],
        ['settings_fanout_publish_filter', 'publish_filter', true],
        ['settings_fanout_publish_own_neighbors', 'publish_own_neighbors', true],
        ['settings_fanout_publish_snmp_telemetry', 'publish_snmp_telemetry', true],
      ];
      for (const [label, key, expected] of cases) {
        fireEvent.click(box(label));
        expect(current()[key]).toBe(expected);
      }
    });

    it('lists the payload types and counts the ticked ones, keeping them sorted', () => {
      const { current } = setup();
      expect(screen.getByText(t('settings_fanout_packet_types_all'))).toBeInTheDocument();
      fireEvent.click(screen.getByRole('checkbox', { name: 'GRP_TXT' }));
      fireEvent.click(screen.getByRole('checkbox', { name: 'ADVERT' }));
      expect(current().packet_types).toEqual([4, 5]);
      expect(
        screen.getByText(t('settings_fanout_packet_types_some', { count: 2 }))
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('checkbox', { name: 'ADVERT' }));
      expect(current().packet_types).toEqual([5]);
    });

    it('leaves out the payload type list when packets are not published', () => {
      setup({ ...createCommunityConfigDefaults(), publish_packets: false });
      expect(screen.queryByRole('checkbox', { name: 'GRP_TXT' })).not.toBeInTheDocument();
    });

    it('clamps the offline queue size to 1..5000 and falls back to 500 on junk', () => {
      const { current } = setup();
      const input = () => screen.getByLabelText(t('settings_fanout_offline_queue_max'));
      expect(input()).toHaveValue(500);
      fireEvent.change(input(), { target: { value: '99999' } });
      expect(current().offline_queue_max).toBe(5000);
      fireEvent.change(input(), { target: { value: '0' } });
      expect(current().offline_queue_max).toBe(1);
      fireEvent.change(input(), { target: { value: '' } });
      expect(current().offline_queue_max).toBe(500);
    });

    it('hides the queue size when the offline queue is off', () => {
      setup({ ...createCommunityConfigDefaults(), offline_queue: false });
      expect(
        screen.queryByLabelText(t('settings_fanout_offline_queue_max'))
      ).not.toBeInTheDocument();
    });

    it('stores the status interval in milliseconds, clamped to 1..60 minutes', () => {
      const { current } = setup();
      const input = () => screen.getByLabelText(t('settings_fanout_status_interval_min'));
      expect(input()).toHaveValue(5);
      fireEvent.change(input(), { target: { value: '10' } });
      expect(current().status_interval_ms).toBe(600000);
      fireEvent.change(input(), { target: { value: '500' } });
      expect(current().status_interval_ms).toBe(3600000);
      fireEvent.change(input(), { target: { value: '' } });
      expect(current().status_interval_ms).toBe(300000);
    });

    it('shows the filter interval in seconds only when the filter is published, clamped to 60..600', () => {
      const { current } = setup();
      expect(
        screen.queryByLabelText(t('settings_fanout_filter_interval_sec'))
      ).not.toBeInTheDocument();
      fireEvent.click(box('settings_fanout_publish_filter'));
      const input = () => screen.getByLabelText(t('settings_fanout_filter_interval_sec'));
      expect(input()).toHaveValue(60);
      fireEvent.change(input(), { target: { value: '120' } });
      expect(current().filter_interval_ms).toBe(120000);
      fireEvent.change(input(), { target: { value: '5' } });
      expect(current().filter_interval_ms).toBe(60000);
      fireEvent.change(input(), { target: { value: '9999' } });
      expect(current().filter_interval_ms).toBe(600000);
    });
  });

  it('gives every field an accessible name', () => {
    setup();
    for (const el of [
      ...screen.getAllByRole('textbox'),
      ...screen.getAllByRole('spinbutton'),
      ...screen.getAllByRole('combobox'),
      ...screen.getAllByRole('checkbox'),
    ]) {
      expect(el).toHaveAccessibleName();
    }
  });
});

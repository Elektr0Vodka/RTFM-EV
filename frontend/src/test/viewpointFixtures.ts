/** Made-up LAN observers for the viewpoint tests. */
import type { LanObserver, LanObserverOverview, LanObserverSettings, LanTraffic } from '../types';

export const ATTIC = 'a1'.repeat(32);
export const SHED = 'b2'.repeat(32);

export function lanObserver(publicKey: string, name: string): LanObserver {
  return {
    data_source: 'lan_observer',
    public_key: publicKey,
    name,
    color: null,
    enabled: true,
    own_radio: false,
    created_at: 1,
    last_seen: null,
    reported_name: null,
    status: null,
    config: null,
    accepted: 0,
    packets: 0,
    rejected: {},
  };
}

export function lanOverview(settings: Partial<LanObserverSettings> = {}): LanObserverOverview {
  return {
    settings: {
      enabled: true,
      broker_host: 'broker.lan',
      broker_port: 1883,
      transport: 'tcp',
      websocket_path: '/mqtt',
      username: '',
      use_tls: false,
      tls_insecure: false,
      topic_prefix: 'meshcore',
      history_days: 7,
      read_packets: true,
      packet_days: 3,
      packet_max_rows: 100_000,
      viewpoints: true,
      password_set: false,
      ...settings,
    },
    link: { state: 'connected', error: null, error_code: null, since: 1, last_message_at: 1 },
    observers: [
      lanObserver(ATTIC, 'Attic'),
      lanObserver(SHED, 'Shed'),
      { ...lanObserver('c3'.repeat(32), 'Off'), enabled: false },
      { ...lanObserver('d4'.repeat(32), 'Ourselves'), own_radio: true },
    ],
    unlisted: [],
    ignored: {},
    refusals: {},
  };
}

export function lanTraffic(changes: Partial<LanTraffic> = {}): LanTraffic {
  return {
    data_source: 'lan_observer',
    start_ts: 7200,
    end_ts: 7200 + 4 * 3600,
    bucket_seconds: 3600,
    bucket_count: 4,
    total_packets: 0,
    receptions: {},
    filling: false,
    counted_from: null,
    unknown: 0,
    known_from: null,
    cells: [],
    ...changes,
  };
}

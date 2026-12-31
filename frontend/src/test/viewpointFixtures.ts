/** Made-up LAN observers for the viewpoint tests. */
import type {
  LanFilter,
  LanLink,
  LanNode,
  LanObserver,
  LanObserverOverview,
  LanObserverSettings,
  LanTraffic,
} from '../types';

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
    filter: null,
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
      read_filter: true,
      read_packets: true,
      packet_days: 3,
      packet_max_rows: 100_000,
      viewpoints: true,
      add_contacts: false,
      reply: false,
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
    own_keys: [],
    ignored: {},
    refusals: {},
  };
}

/** Every rule reported, with made-up numbers; `totals` and the rest can be changed. */
export function lanFilter(
  changes: Partial<Omit<LanFilter, 'totals'>> & { totals?: Partial<LanFilter['totals']> } = {}
): LanFilter {
  return {
    enabled: true,
    dryrun: false,
    uptime_secs: 86_400,
    boot_id: 4711,
    air_ms: 7_260_000,
    forged: { listed: 52, run: 3, dm: true },
    rules: { senders: 3, senders_max: 64, texts: 12, texts_max: 64, cut: 0 },
    air_gate: { enabled: true, limit: 10.5, no_limit: false, over: 1 },
    ...changes,
    totals: {
      ...{ hops: 30, rate: 1200, channel: 12, hash: 7, malformed: 2, advert: 40, path: 412 },
      ...{ sender: 6, text: 5, age: 4, snr: 3, allow: 900, loop: 31, whitelist: 44 },
      ...{ unscoped: 8, multipart: 0, advert_time: 15, flow: 307, key: 13, sweep: 0, dead: 41 },
      ...{ forged: 1017, forged_dm: 230, air_gate: 11 },
      ...changes.totals,
    },
  };
}

export function lanNode(key: string, changes: Partial<LanNode> = {}): LanNode {
  const now = Math.floor(Date.now() / 1000);
  return {
    data_source: 'lan_observer',
    observer: ATTIC,
    node_key: key,
    name: 'Hill',
    role: 2,
    lat: 52.1,
    lon: 5.2,
    advert_at: now - 60,
    clock_offset: 0,
    hops: 1,
    snr: 6.5,
    rssi: -90,
    first_seen: now - 600,
    last_seen: now - 60,
    reports: 1,
    ...changes,
  };
}

export function lanLink(from: string, to: string, changes: Partial<LanLink> = {}): LanLink {
  const now = Math.floor(Date.now() / 1000);
  return {
    data_source: 'lan_observer',
    observer: ATTIC,
    kind: 'path',
    from_id: from,
    to_id: to,
    snr: null,
    rssi: null,
    first_seen: now - 600,
    last_seen: now - 60,
    reports: 1,
    ...changes,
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

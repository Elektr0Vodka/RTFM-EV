import type { Channel, Contact, HealthStatus, RadioConfig } from '../types';
import { getStateKey } from '../utils/conversationState';
import type { ChatContext, ChatCounts } from './data/chatModel';
import { EMPTY_RADIO, type RadioState } from './data/cockpitState';
import { isUsablePosition, type LatLon, type ScopeNode } from './data/scopeModel';

/**
 * What the app shell holds that the cockpit shows. The shell hands it to the
 * host; the scene's own code (a separate chunk) turns it into its models with
 * the functions below, which read stored data and nothing else.
 */
export interface CockpitAppData {
  contacts: Contact[];
  channels: Channel[];
  health: HealthStatus | null;
  config: RadioConfig | null;
  unreadCounts: Record<string, number>;
  mentions: Record<string, boolean>;
  blockedKeys?: readonly string[];
  blockedNames?: readonly string[];
  /** What is open in the app (a chat, a page): `type` and `id` of the conversation. */
  activeConversation?: { type: string; id: string } | null;
}

export function scopeNodesOf(contacts: readonly Contact[]): ScopeNode[] {
  return contacts.map((contact) => ({
    key: contact.public_key,
    // The name the user gave it comes first, as everywhere in the app.
    name: contact.nickname || contact.name,
    lat: contact.lat,
    lon: contact.lon,
    lastSeen: contact.last_seen,
    firstSeen: contact.first_seen,
    type: contact.type,
  }));
}

export function ownPositionOf(config: RadioConfig | null): LatLon | null {
  if (!config || !isUsablePosition(config.lat, config.lon)) return null;
  return { lat: config.lat, lon: config.lon };
}

export function chatContextOf(data: CockpitAppData): ChatContext {
  const active = data.activeConversation;
  const openChat =
    active?.type === 'channel'
      ? { kind: 'channel' as const, key: active.id }
      : active?.type === 'contact'
        ? { kind: 'direct' as const, key: active.id }
        : null;
  return {
    openChat,
    ownName: data.config?.name ?? null,
    blockedKeys: new Set((data.blockedKeys ?? []).map((key) => key.toLowerCase())),
    blockedNames: new Set(data.blockedNames ?? []),
    mutedChannels: new Set(data.channels.filter((c) => c.muted).map((c) => c.key)),
    channelNames: new Map(data.channels.map((c) => [c.key, c.name])),
    contactNames: new Map(
      data.contacts
        .filter((c) => c.nickname || c.name)
        .map((c) => [c.public_key.toLowerCase(), (c.nickname || c.name) as string])
    ),
  };
}

/** Unread counts as the sidebar counts them: no muted channel, no blocked contact. */
export function chatCountsOf(data: CockpitAppData): ChatCounts {
  const blockedKeys = new Set((data.blockedKeys ?? []).map((key) => key.toLowerCase()));
  const blockedNames = new Set(data.blockedNames ?? []);
  let channels = 0;
  let direct = 0;
  let mention = false;
  for (const channel of data.channels) {
    if (channel.muted) continue;
    const key = getStateKey('channel', channel.key);
    channels += data.unreadCounts[key] || 0;
    if (data.mentions[key]) mention = true;
  }
  for (const contact of data.contacts) {
    if (blockedKeys.has(contact.public_key.toLowerCase())) continue;
    if (contact.name && blockedNames.has(contact.name)) continue;
    direct += data.unreadCounts[getStateKey('contact', contact.public_key)] || 0;
  }
  return { channels, direct, mention };
}

/**
 * The radio instrument's numbers. `lostAt` is when the connection was seen to
 * go (unix seconds); while there is no health yet the radio counts as there.
 */
export function radioStateOf(
  health: HealthStatus | null,
  lostAt: number | null,
  nowS: number
): RadioState {
  if (!health) return { ...EMPTY_RADIO };
  if (!health.radio_connected) {
    return {
      ...EMPTY_RADIO,
      connected: false,
      lostForS: lostAt === null ? null : Math.max(0, nowS - lostAt),
    };
  }
  const stats = health.radio_stats;
  const uptime = stats?.uptime_secs ?? null;
  const share = (seconds: number | null | undefined) =>
    uptime && uptime > 0 && typeof seconds === 'number'
      ? Math.max(0, Math.min(1, seconds / uptime))
      : null;
  return {
    connected: true,
    lostForS: null,
    noiseFloor: stats?.noise_floor ?? null,
    rssi: stats?.last_rssi ?? null,
    snr: stats?.last_snr ?? null,
    txShare: share(stats?.tx_air_secs),
    rxShare: share(stats?.rx_air_secs),
    batteryV:
      typeof stats?.battery_mv === 'number' && stats.battery_mv > 0
        ? stats.battery_mv / 1000
        : null,
    upForS: typeof uptime === 'number' && uptime >= 0 ? uptime : null,
  };
}

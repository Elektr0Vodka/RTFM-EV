import type { TFn } from '../../i18n';
import type { LanObserver, LanObserverEventPayload, LanObserverOverview } from '../../types';
import { codedErrorText } from '../../utils/localizedError';

/** Longer than this without a message counts as silent (status comes every 5 minutes). */
export const SILENT_AFTER_SECONDS = 15 * 60;

const ALL_PACKET_TYPES = 0xffff;
const TX_ON = 1;

export type ObserverState = 'own' | 'off' | 'waiting' | 'offline' | 'silent' | 'ok';

export function observerState(observer: LanObserver, nowSec: number): ObserverState {
  if (observer.own_radio) return 'own';
  if (!observer.enabled) return 'off';
  if (observer.last_seen === null) return 'waiting';
  if (nowSec - observer.last_seen > SILENT_AFTER_SECONDS) return 'silent';
  return observer.status?.data.status === 'offline' ? 'offline' : 'ok';
}

export interface SetupHint {
  id: 'status_off' | 'packets_off' | 'rx_off' | 'tx_not_on' | 'slot_filter';
  /** What to type on the observer to change it. */
  command: string;
  slot?: number;
}

/** What the observer's own settings report says is missing. */
export function setupHints(observer: LanObserver): SetupHint[] {
  const mqtt = observer.config?.data.mqtt;
  if (!mqtt) return [];
  const hints: SetupHint[] = [];
  if (mqtt.status === 0) hints.push({ id: 'status_off', command: 'set mqtt.status on' });
  if (mqtt.packets === 0) hints.push({ id: 'packets_off', command: 'set mqtt.packets on' });
  if (mqtt.rx === 0) hints.push({ id: 'rx_off', command: 'set mqtt.rx on' });
  if (mqtt.tx !== null && mqtt.tx !== TX_ON) {
    hints.push({ id: 'tx_not_on', command: 'set mqtt.tx on' });
  }
  mqtt.slot_presets.forEach((preset, index) => {
    const filter = mqtt.slot_filters[index];
    if (preset === 'custom' && filter !== undefined && filter !== ALL_PACKET_TYPES) {
      const slot = index + 1;
      hints.push({ id: 'slot_filter', command: `set mqtt${slot}.filter all`, slot });
    }
  });
  return hints;
}

/** The overview with a live event worked in; an observer that is not listed is ignored. */
export function applyLanObserverEvent(
  overview: LanObserverOverview,
  event: LanObserverEventPayload
): LanObserverOverview {
  const { observer } = event;
  const link = event.link ?? overview.link;
  const seen = Math.max(link.last_message_at ?? 0, observer?.last_seen ?? 0);
  return {
    ...overview,
    link: { ...link, last_message_at: seen || null },
    observers: observer
      ? overview.observers.map((old) => (old.public_key === observer.public_key ? observer : old))
      : overview.observers,
  };
}

const ERROR_KEYS: Readonly<Record<string, string>> = {
  own_radio: 'lan_obs_err_own_radio',
  already_listed: 'lan_obs_err_already_listed',
  too_many: 'lan_obs_err_too_many',
};

export function lanObserverErrorText(err: unknown, t: TFn): string {
  return codedErrorText(err, t, ERROR_KEYS);
}

const REASON_KEYS: Readonly<Record<string, string>> = {
  other_topic: 'lan_obs_reason_other_topic',
  not_listed: 'lan_obs_reason_not_listed',
  disabled: 'lan_obs_reason_disabled',
  own_radio: 'lan_obs_reason_own_radio',
  retained: 'lan_obs_reason_retained',
  rate_limited: 'lan_obs_reason_rate_limited',
  too_large: 'lan_obs_reason_too_large',
  not_json: 'lan_obs_reason_not_json',
  wrong_origin: 'lan_obs_reason_wrong_origin',
  wrong_field: 'lan_obs_reason_wrong_field',
  bad_packet: 'lan_obs_reason_bad_packet',
  wrong_hash: 'lan_obs_reason_wrong_hash',
  queue_full: 'lan_obs_reason_queue_full',
  buffer_full: 'lan_obs_reason_buffer_full',
  refused: 'lan_obs_reason_refused',
  error: 'lan_obs_reason_error',
};

/** "12 too large, 3 not valid JSON", largest first; empty when there is nothing. */
export function reasonCounts(counts: Record<string, number>, t: TFn): string {
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([reason, count]) => {
      const key = REASON_KEYS[reason];
      return `${count} ${key ? t(key) : reason}`;
    })
    .join(', ');
}

/**
 * SNMP beside what a LAN observer reported. SNMP is our own (regular) data, the observer
 * status is LAN data: the two meet here, in the browser, and nowhere else. Nothing is
 * merged: both are shown, each with its source and its age.
 */
import type { LanStatus, SnmpNodeOverview, SnmpValues } from '../types';

export interface SnmpOnlyNode {
  public_key: string;
  name: string;
}

/** The SNMP node with the same public key, if the user set one up. */
export function snmpNodeFor(
  publicKey: string,
  nodes: SnmpNodeOverview[]
): SnmpNodeOverview | undefined {
  const key = publicKey.toLowerCase();
  return nodes.find((node) => node.public_key.toLowerCase() === key);
}

/**
 * Nodes that have answered SNMP and are no LAN observer (switched on or not) and not our
 * own radio. `others` are the keys of those.
 */
export function snmpOnlyNodes(nodes: SnmpNodeOverview[], others: string[]): SnmpOnlyNode[] {
  const taken = new Set(others.map((key) => key.toLowerCase()));
  return nodes
    .filter((node) => node.last_ok_at !== null && !taken.has(node.public_key.toLowerCase()))
    .map((node) => ({
      public_key: node.public_key.toLowerCase(),
      name: node.name || node.public_key.slice(0, 12),
    }));
}

/**
 * What both sources can report, under the SNMP names, so one formatter serves both. An
 * observer sends 0 for a battery it cannot measure; SNMP does too (its sentinel).
 */
export const SHARED_KEYS = [
  'firmware_version',
  'uptime_secs',
  'battery_mv',
  'noise_floor',
  'total_air_time_secs',
  'rx_air_time_secs',
  'packets_recv',
  'packets_sent',
  'recv_errors',
  'error_flags',
  'mqtt_queue_depth',
  'mqtt_connected_slots',
] as const;

export function mqttAsSnmp(status: LanStatus | null | undefined): SnmpValues {
  if (!status) return {};
  return {
    firmware_version: status.firmware_version,
    uptime_secs: status.uptime_secs,
    battery_mv: status.battery_mv,
    noise_floor: status.noise_floor,
    total_air_time_secs: status.tx_air_secs,
    rx_air_time_secs: status.rx_air_secs,
    packets_recv: status.packets_received,
    packets_sent: status.packets_sent,
    recv_errors: status.recv_errors,
    error_flags: status.errors,
    mqtt_queue_depth: status.queue_len,
    mqtt_connected_slots: status.mqtt_slots_up,
  };
}

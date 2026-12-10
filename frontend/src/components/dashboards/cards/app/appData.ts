/**
 * Shared-query keys and fetchers for app cards. Every card that needs one of
 * these sources uses the key and fetcher from here, so the dashboard fetches
 * each source once. All of them are GETs: nothing is sent over the radio.
 */
import { api, apiFetch } from '../../../../api';
import type { Channel, Contact, NodeWatch, RadioConfig, SnmpNodeOverview } from '../../../../types';

export const CONTACTS_KEY = 'contacts:all';
export const CHANNELS_KEY = 'channels';
export const RADIO_CONFIG_KEY = 'radio-config';
export const SNMP_NODES_KEY = 'snmp-nodes';
export const NODE_WATCHES_KEY = 'node-watches';

const CONTACTS_PAGE = 1000;

/** Every contact, a page of 1000 at a time (as `useContactsAndChannels` does). */
export async function fetchAllContacts(signal: AbortSignal): Promise<Contact[]> {
  let all: Contact[] = [];
  for (let offset = 0; ; offset += CONTACTS_PAGE) {
    const page = await api.getContacts(CONTACTS_PAGE, offset);
    all = all.concat(page);
    if (page.length < CONTACTS_PAGE || signal.aborted) return all;
  }
}

export const fetchChannels = (): Promise<Channel[]> => api.getChannels();
export const fetchRadioConfig = (): Promise<RadioConfig> => api.getRadioConfig();
export const fetchSnmpNodes = (signal: AbortSignal): Promise<SnmpNodeOverview[]> =>
  api.snmpNodes(signal);
export const fetchNodeWatches = (): Promise<NodeWatch[]> => api.getNodeWatches();

/** GET a Mesh Health report (`./api/...`) for an absolute range. */
export async function fetchRangeReport<T>(
  path: string,
  range: { startTs: number; endTs: number } | null,
  signal: AbortSignal
): Promise<T> {
  if (!range) throw new Error('no time range');
  const r = await apiFetch(`/${path}?start_ts=${range.startTs}&end_ts=${range.endTs}`, {
    signal,
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as T;
}

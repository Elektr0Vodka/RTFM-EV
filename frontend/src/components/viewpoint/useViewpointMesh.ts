import { useCallback, useMemo } from 'react';

import { api } from '../../api';
import { useViewpoint } from '../../stores/viewpointStore';
import type { Contact, LanLinks, LanNodes, RadioConfig } from '../../types';
import {
  endResolver,
  mergeLinks,
  mergeNodes,
  type OwnLink,
  type OwnNode,
  type ViewpointLink,
  type ViewpointNode,
} from '../../utils/viewpointMesh';
import { useRefreshed } from '../lanObservers/useRefreshed';

const NO_NODES: LanNodes = { data_source: 'lan_observer', nodes: [], more: false, filling: false };
const NO_LINKS: LanLinks = { data_source: 'lan_observer', links: [], more: false, filling: false };

/**
 * What is in our own data, with only what the merge needs. That is every contact, also one
 * added by hand that our radio never heard, so what is left is "not in my own data".
 */
function ownNodes(contacts: Contact[], config: RadioConfig | null): OwnNode[] {
  const known = contacts
    .filter(({ public_key }) => public_key.length === 64)
    .map((contact) => ({
      key: contact.public_key.toLowerCase(),
      name: contact.nickname?.trim() || contact.name,
      role: contact.type,
      lat: contact.lat,
      lon: contact.lon,
      heardAt: Math.max(contact.last_seen ?? 0, contact.last_advert ?? 0),
    }));
  if (!config?.public_key) return known;
  const self = {
    key: config.public_key.toLowerCase(),
    name: config.name,
    role: 1,
    lat: config.lat,
    lon: config.lon,
    heardAt: Math.floor(Date.now() / 1000),
  };
  return [...known.filter(({ key }) => key !== self.key), self];
}

export interface ViewpointNodes {
  /** Every node, whenever it was heard. */
  nodes: ViewpointNode[];
  /** Null until the first answer of the observers is in. */
  loaded: boolean;
  error: unknown;
  /** Observers have more than fit in one answer. */
  more: boolean;
  filling: boolean;
  resolve: (end: string) => string | null;
  /**
   * The keys of our contacts and of our own radio, whatever the viewpoint is. `own` of a
   * node is only about what shows: it is never set while our own radio takes no part.
   */
  ours: ReadonlySet<string>;
}

/** The nodes of the chosen viewpoint. */
export function useViewpointNodes(
  contacts: Contact[],
  config: RadioConfig | null,
  refreshKey = 0
): ViewpointNodes {
  const { ownRadio, ownKeys, shown } = useViewpoint();
  const load = useCallback(
    async (signal: AbortSignal) =>
      shown.length === 0
        ? NO_NODES
        : api.lanNodes(
            shown.map((observer) => observer.public_key),
            signal
          ),
    [shown]
  );
  const { value, error } = useRefreshed(load, refreshKey);
  const nodes = useMemo(
    () => (value ? mergeNodes(value.nodes, ownRadio ? ownNodes(contacts, config) : []) : []),
    [value, ownRadio, contacts, config]
  );
  const resolve = useMemo(() => endResolver(nodes), [nodes]);
  const ours = useMemo(
    () =>
      new Set(
        [
          ...contacts.map(({ public_key }) => public_key),
          ...ownKeys,
          ...(config ? [config.public_key] : []),
        ].map((key) => key.toLowerCase())
      ),
    [contacts, ownKeys, config]
  );
  return {
    nodes,
    resolve,
    ours,
    error,
    loaded: value !== null,
    more: value?.more ?? false,
    filling: value?.filling ?? false,
  };
}

/**
 * The links of the chosen viewpoint over the last `hours`, between known nodes. `own` says
 * that our own packets of those hours have it: not traces, neighbour tables or routes, which
 * Link walk has too.
 */
export function useViewpointLinks(
  hours: number,
  resolve: (end: string) => string | null
): { links: ViewpointLink[]; unknown: number; more: boolean; error: unknown } {
  const { ownRadio, shown } = useViewpoint();
  const load = useCallback(
    async (signal: AbortSignal) => {
      const since = Math.floor(Date.now() / 1000) - hours * 3600;
      const [own, lan] = await Promise.all([
        ownRadio ? api.getLinkPairs(since, signal) : [],
        shown.length === 0
          ? NO_LINKS
          : api.lanLinks({ observers: shown.map((o) => o.public_key), since }, signal),
      ]);
      const ours: OwnLink[] = own.map(({ a, b, last_seen }) => ({
        a: a.toLowerCase(),
        b: b.toLowerCase(),
        heardAt: last_seen,
      }));
      return { ours, lan };
    },
    [hours, ownRadio, shown]
  );
  const { value, error } = useRefreshed(load);
  const merged = useMemo(
    () => (value ? mergeLinks(value.lan.links, value.ours, resolve) : { links: [], unknown: 0 }),
    [value, resolve]
  );
  return { ...merged, more: value?.lan.more ?? false, error };
}

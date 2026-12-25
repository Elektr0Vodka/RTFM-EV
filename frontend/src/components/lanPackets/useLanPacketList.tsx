/** The LAN observer side of a packet list: rows to mix in, and the details dialog. */
import { useCallback, useMemo, useState, type ReactNode } from 'react';

import { useKnownPackets } from '../../hooks/useKnownPackets';
import { useLanObserverNames } from '../../hooks/useLanObserverNames';
import { useLanPackets, type LanPackets } from '../../hooks/useLanPackets';
import type { PacketFilters } from '../../hooks/usePacketFilters';
import { useMarkLanOnScreen } from '../../stores/lanOnScreen';
import type { Contact, LanPacket, RawPacket } from '../../types';
import {
  filterLanPackets,
  groupLanPackets,
  type LanPacketGroup,
  type PacketSource,
} from '../../utils/lanPackets';
import { packetIdentity } from '../../utils/packetIdentity';
import type { ExtraPacketRow } from '../RawPacketList';
import { LanPacketDialog } from './LanPacketDialog';
import { LanPacketRow } from './LanPacketRow';

const NONE: LanPacketGroup[] = [];

export interface LanPacketList extends LanPackets {
  /** What the filters leave, for `rowsOf`. */
  groups: LanPacketGroup[];
  rowsOf: (groups: LanPacketGroup[]) => ExtraPacketRow[];
  dialog: ReactNode;
}

export function useLanPacketList({
  source,
  observers,
  ownPackets,
  filters,
  contacts,
  startTs,
  endTs,
  refreshToken,
}: {
  source: PacketSource;
  /** Only what these reported; without it all observers. */
  observers?: string[];
  /**
   * In a viewpoint: our own packets on the page. Each packet shows once then, and ours
   * stands for one the observers heard too.
   */
  ownPackets?: RawPacket[];
  filters: PacketFilters;
  contacts: Contact[];
  /** Left out: the newest packets, live. */
  startTs?: number;
  endTs?: number;
  refreshToken?: number;
}): LanPacketList {
  const enabled = source !== 'radio';
  useMarkLanOnScreen(enabled);
  const packets = useLanPackets({ enabled, observers, startTs, endTs, refreshToken });
  const nameOf = useLanObserverNames(enabled);
  const [open, setOpen] = useState<LanPacket | null>(null);

  // `filters` is a new object on every render; its fields are not.
  const {
    enabledTypes,
    enabledHopWidths,
    enabledRoutes,
    enabledSfs,
    allTypesEnabled,
    allHopWidthsEnabled,
    allRoutesEnabled,
    allSfsEnabled,
    hexQuery,
    hexInvalid,
    searchTerm,
    policyOnly,
    groupByHash,
  } = filters;
  const oncePerPacket = ownPackets !== undefined;
  const ownIdentities = useMemo(
    () =>
      new Set(
        (enabled ? (ownPackets ?? []) : [])
          .map((packet) => packetIdentity(packet.data))
          .filter((identity) => identity !== null)
      ),
    [enabled, ownPackets]
  );
  const all = useMemo(() => {
    if (!enabled) return NONE;
    const kept = filterLanPackets(
      packets.rows,
      {
        enabledTypes,
        enabledHopWidths,
        enabledRoutes,
        enabledSfs,
        allTypesEnabled,
        allHopWidthsEnabled,
        allRoutesEnabled,
        allSfsEnabled,
        hexQuery,
        hexInvalid,
        searchTerm,
        policyOnly,
      },
      nameOf
    );
    return groupLanPackets(kept, groupByHash || oncePerPacket);
  }, [
    enabled,
    packets.rows,
    nameOf,
    enabledTypes,
    enabledHopWidths,
    enabledRoutes,
    enabledSfs,
    allTypesEnabled,
    allHopWidthsEnabled,
    allRoutesEnabled,
    allSfsEnabled,
    hexQuery,
    hexInvalid,
    searchTerm,
    policyOnly,
    groupByHash,
    oncePerPacket,
  ]);
  const groups = useMemo(
    () =>
      ownIdentities.size === 0
        ? all
        : all.filter(({ packet }) => {
            const identity = packetIdentity(packet.data);
            return identity === null || !ownIdentities.has(identity);
          }),
    [all, ownIdentities]
  );
  const known = useKnownPackets(useMemo(() => groups.map((g) => g.packet.hash), [groups]));

  const rowsOf = useCallback(
    (shown: LanPacketGroup[]) =>
      shown.map((group) => ({
        key: `lan-${group.packet.id}`,
        timestamp: group.packet.received_at,
        node: (
          <LanPacketRow
            group={group}
            nameOf={nameOf}
            alsoOwn={known.has(group.packet.hash)}
            contacts={contacts}
            onOpen={() => setOpen(group.packet)}
          />
        ),
      })),
    [nameOf, known, contacts]
  );

  return {
    ...packets,
    groups,
    rowsOf,
    dialog: open && (
      <LanPacketDialog
        packet={open}
        nameOf={nameOf}
        contacts={contacts}
        onClose={() => setOpen(null)}
      />
    ),
  };
}

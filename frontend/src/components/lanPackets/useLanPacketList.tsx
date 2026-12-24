/** The LAN observer side of a packet list: rows to mix in, and the details dialog. */
import { useCallback, useMemo, useState, type ReactNode } from 'react';

import { useKnownPackets } from '../../hooks/useKnownPackets';
import { useLanObserverNames } from '../../hooks/useLanObserverNames';
import { useLanPackets, type LanPackets } from '../../hooks/useLanPackets';
import type { PacketFilters } from '../../hooks/usePacketFilters';
import type { Contact, LanPacket } from '../../types';
import {
  filterLanPackets,
  groupLanPackets,
  type LanPacketGroup,
  type PacketSource,
} from '../../utils/lanPackets';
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
  filters,
  contacts,
  startTs,
  endTs,
  refreshToken,
}: {
  source: PacketSource;
  filters: PacketFilters;
  contacts: Contact[];
  /** Left out: the newest packets, live. */
  startTs?: number;
  endTs?: number;
  refreshToken?: number;
}): LanPacketList {
  const enabled = source !== 'radio';
  const packets = useLanPackets({ enabled, startTs, endTs, refreshToken });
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
  const groups = useMemo(() => {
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
    return groupLanPackets(kept, groupByHash);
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
  ]);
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

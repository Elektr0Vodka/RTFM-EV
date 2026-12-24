import type { ReactNode } from 'react';

/** One layer in the Layers panel: a switch, its name, help behind (i), a
 *  live status line and its own settings behind a chevron (shown while on). */
export interface MapLayerRow {
  id: string;
  label: string;
  /** Shorter name for the layer's chip (MapChipRow); `label` when left out. */
  chipLabel?: string;
  on: boolean;
  onToggle: (on: boolean) => void;
  hint?: ReactNode;
  /** A count or warning, read out when it changes. Shown while on. */
  status?: ReactNode;
  settings?: ReactNode;
}

/** One filter in the Filters panel, also shown as a chip on the map while
 *  `active` (set away from its default). */
export interface MapFilterSection {
  id: string;
  /** Section heading ("Since"). */
  title: string;
  /** Name with the value ("Since: 24h"), for the chip and the Filters button. */
  chipLabel: string;
  active: boolean;
  /** Puts this filter back to its default. */
  onReset: () => void;
  body: ReactNode;
  hint?: ReactNode;
  /** For a filter that is one switch: the same switch as data, so the Nodes
   *  card can draw it as a single row. The Filters panel draws `body`. */
  toggle?: { checked: boolean; onChange: (on: boolean) => void; note?: ReactNode };
  /** The control lives in this layer's settings (Links' own time window):
   *  the filter is a chip only, and the chip opens that layer. */
  layer?: string;
}

/** One section of the Map settings panel (preferences that change how the
 *  map looks or behaves, not what it shows). */
export interface MapSettingsSection {
  id: string;
  title: string;
  body: ReactNode;
}

/** The node roles switched off in the role filter, and how to change them. The
 *  Nodes chip is on while at least one role shows. */
export interface MapNodeRoles {
  hidden: ReadonlySet<number>;
  onChange: (hidden: Set<number>) => void;
}

/** Where a layer, filter or setting goes; used to order rows coming from two
 *  places (MapControls' own and MapView's). */
export const LAYER_ORDER = [
  'packets',
  'links',
  'telemetry',
  'shared-locations',
  'beacons',
  'trackers',
  'relay-signal',
  'guessed-locations',
  'external',
  'antenna-register',
] as const;

export const SETTINGS_ORDER = [
  'nodes',
  'packet-style',
  'link-style',
  'buildings',
  'screensaver',
] as const;

export function orderBy<T extends { id: string }>(items: T[], order: readonly string[]): T[] {
  const rank = (id: string) => {
    const i = order.indexOf(id);
    return i < 0 ? order.length : i;
  };
  return [...items].sort((a, b) => rank(a.id) - rank(b.id));
}

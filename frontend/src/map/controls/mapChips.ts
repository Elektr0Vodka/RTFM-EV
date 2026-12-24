import { LAYER_ORDER, orderBy, type MapLayerRow } from './mapPanelTypes';

/** Chips that hold several layers: the card has a switch per layer. */
export const CHIP_GROUPS: Readonly<Record<string, readonly string[]>> = {
  nodes: ['telemetry', 'guessed-locations', 'external'],
  positions: ['shared-locations', 'beacons', 'trackers'],
};

/** The map's main chips, before the divider. */
const MAIN_CHIPS = ['nodes', 'links', 'packets', 'relay-signal'];
/** First after the divider; a layer named nowhere here follows on its own chip. */
const REST_CHIPS = ['positions'];

export interface MapChipDef {
  id: string;
  /** The layers this chip stands for: one, or those of a group. */
  layers: MapLayerRow[];
}

/**
 * The layers of the map as chips, in row order. Every layer ends up in exactly
 * one chip, so a layer added to the map shows in the row without a change here.
 */
export function chipsForLayers(layers: MapLayerRow[]): { main: MapChipDef[]; rest: MapChipDef[] } {
  const chips = new Map<string, MapChipDef>();
  // The nodes themselves are no layer row, so their chip is there without one.
  chips.set('nodes', { id: 'nodes', layers: [] });
  for (const layer of orderBy(layers, LAYER_ORDER)) {
    const group = Object.keys(CHIP_GROUPS).find((id) => CHIP_GROUPS[id].includes(layer.id));
    const id = group ?? layer.id;
    const chip = chips.get(id);
    if (chip) chip.layers.push(layer);
    else chips.set(id, { id, layers: [layer] });
  }
  const all = orderBy([...chips.values()], [...MAIN_CHIPS, ...REST_CHIPS]);
  return {
    main: all.filter((c) => MAIN_CHIPS.includes(c.id)),
    rest: all.filter((c) => !MAIN_CHIPS.includes(c.id)),
  };
}

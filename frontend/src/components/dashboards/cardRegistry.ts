import type { DashboardCard } from '../../types';
import { CARD_FAMILIES, type CardDefinition, type CardFamily } from './cardTypes';
import { CARDS as APP_CARDS } from './cards/app';
import { CARDS as CORE_CARDS } from './cards/core';
import { CARDS as ENTITY_CARDS } from './cards/entity';
import { CARDS as MYNODE_CARDS } from './cards/mynode';

/** Every card type this version knows, one folder per family. */
export const ALL_CARDS: CardDefinition[] = [
  ...CORE_CARDS,
  ...MYNODE_CARDS,
  ...APP_CARDS,
  ...ENTITY_CARDS,
];

const BY_TYPE = new Map(ALL_CARDS.map((def) => [def.type, def]));

export function getCardDefinition(type: string): CardDefinition | undefined {
  return BY_TYPE.get(type);
}

export function cardsByFamily(): Record<CardFamily, CardDefinition[]> {
  const out = Object.fromEntries(CARD_FAMILIES.map((f) => [f, [] as CardDefinition[]])) as Record<
    CardFamily,
    CardDefinition[]
  >;
  for (const def of ALL_CARDS) out[def.family].push(def);
  return out;
}

/** A card's config as it goes into an export: secrets removed, unknown types unchanged. */
export function exportCardConfig(card: DashboardCard): Record<string, unknown> {
  const def = getCardDefinition(card.type);
  return def?.exportConfig ? def.exportConfig(card.config) : card.config;
}

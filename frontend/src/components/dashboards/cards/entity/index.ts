import type { TFn } from '../../../../i18n';
import { defineCard, type CardDefinition } from '../../cardTypes';
import { defaultEntityConfig, parseEntityConfig, type EntityPresentation } from './entityConfig';
import { entityHeading } from './metrics';
import { EntityGaugeCard } from './EntityGaugeCard';
import {
  EntityGaugeSettings,
  EntityGraphSettings,
  EntityStatusSettings,
  EntityValueSettings,
} from './EntitySettings';
import { EntityGraphCard } from './EntityGraphCard';
import { EntityStatusCard } from './EntityStatusCard';
import { EntityValueCard } from './EntityValueCard';
import { OWN_DATASET } from './useEntityData';

// Entity cards (phase 4): one node (or the own radio) and one stored metric,
// as value, gauge, graph or status. Read-only: they never ask the radio or a
// node for anything.
/** `Value: Repeater X · Battery`, so cards of one kind differ in their edit buttons. */
function cardLabel(kind: EntityPresentation, titleKey: string) {
  return (config: Record<string, unknown>, t: TFn): string | null => {
    const heading = entityHeading(parseEntityConfig(config, kind), t);
    return heading ? t('dashboards_entity_card_label', { kind: t(titleKey), name: heading }) : null;
  };
}

/**
 * An own-radio card follows the dashboard's radio picker, except packets per
 * hour: `/statistics` has no per-radio split.
 */
function usesRadioFilter(kind: EntityPresentation) {
  return (config: Record<string, unknown>): boolean => {
    const { node, metric } = parseEntityConfig(config, kind);
    if (node !== null || metric?.source !== 'own_radio') return false;
    const set = OWN_DATASET[metric.key];
    return set !== undefined && set !== 'stats';
  };
}

export const CARDS: CardDefinition[] = [
  defineCard<Record<string, unknown>>({
    type: 'entity.value',
    family: 'entity',
    titleKey: 'dashboards_card_entity_value_title',
    cardLabel: cardLabel('value', 'dashboards_card_entity_value_title'),
    usesRadioFilter: usesRadioFilter('value'),
    descriptionKey: 'dashboards_card_entity_value_desc',
    defaultSize: { w: 3, h: 2 },
    minSize: { w: 2, h: 2 },
    defaultConfig: () => defaultEntityConfig('value'),
    Render: EntityValueCard,
    Settings: EntityValueSettings,
  }),
  defineCard<Record<string, unknown>>({
    type: 'entity.gauge',
    family: 'entity',
    titleKey: 'dashboards_card_entity_gauge_title',
    cardLabel: cardLabel('gauge', 'dashboards_card_entity_gauge_title'),
    usesRadioFilter: usesRadioFilter('gauge'),
    descriptionKey: 'dashboards_card_entity_gauge_desc',
    defaultSize: { w: 3, h: 3 },
    minSize: { w: 2, h: 3 },
    defaultConfig: () => defaultEntityConfig('gauge'),
    Render: EntityGaugeCard,
    Settings: EntityGaugeSettings,
  }),
  defineCard<Record<string, unknown>>({
    type: 'entity.graph',
    family: 'entity',
    titleKey: 'dashboards_card_entity_graph_title',
    cardLabel: cardLabel('graph', 'dashboards_card_entity_graph_title'),
    usesRadioFilter: usesRadioFilter('graph'),
    descriptionKey: 'dashboards_card_entity_graph_desc',
    defaultSize: { w: 6, h: 4 },
    minSize: { w: 3, h: 3 },
    defaultConfig: () => defaultEntityConfig('graph'),
    Render: EntityGraphCard,
    Settings: EntityGraphSettings,
    marks: true,
  }),
  defineCard<Record<string, unknown>>({
    type: 'entity.status',
    family: 'entity',
    titleKey: 'dashboards_card_entity_status_title',
    cardLabel: cardLabel('status', 'dashboards_card_entity_status_title'),
    usesRadioFilter: usesRadioFilter('status'),
    descriptionKey: 'dashboards_card_entity_status_desc',
    defaultSize: { w: 3, h: 2 },
    minSize: { w: 2, h: 2 },
    defaultConfig: () => defaultEntityConfig('status'),
    Render: EntityStatusCard,
    Settings: EntityStatusSettings,
  }),
];

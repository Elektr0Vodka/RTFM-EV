import { defineCard, type CardDefinition } from '../../cardTypes';
import { defaultEntityConfig } from './entityConfig';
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

// Entity cards (phase 4): one node (or the own radio) and one stored metric,
// as value, gauge, graph or status. Read-only: they never ask the radio or a
// node for anything.
export const CARDS: CardDefinition[] = [
  defineCard<Record<string, unknown>>({
    type: 'entity.value',
    family: 'entity',
    titleKey: 'dashboards_card_entity_value_title',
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
    descriptionKey: 'dashboards_card_entity_graph_desc',
    defaultSize: { w: 6, h: 4 },
    minSize: { w: 3, h: 3 },
    defaultConfig: () => defaultEntityConfig('graph'),
    Render: EntityGraphCard,
    Settings: EntityGraphSettings,
  }),
  defineCard<Record<string, unknown>>({
    type: 'entity.status',
    family: 'entity',
    titleKey: 'dashboards_card_entity_status_title',
    descriptionKey: 'dashboards_card_entity_status_desc',
    defaultSize: { w: 3, h: 2 },
    minSize: { w: 2, h: 2 },
    defaultConfig: () => defaultEntityConfig('status'),
    Render: EntityStatusCard,
    Settings: EntityStatusSettings,
  }),
];

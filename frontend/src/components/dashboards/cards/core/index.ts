import { defineCard, type CardDefinition } from '../../cardTypes';
import { NoteCard, NoteSettings, type NoteConfig } from './NoteCard';
import { OwnBatteryCard } from './OwnBatteryCard';

// Core cards: the phase 1 starter set. They use no My Node code, so phase 2
// can split MyNodeView without touching them.
export const CARDS: CardDefinition[] = [
  defineCard<NoteConfig>({
    type: 'core.note',
    family: 'core',
    titleKey: 'dashboards_card_note_title',
    descriptionKey: 'dashboards_card_note_desc',
    defaultSize: { w: 4, h: 3 },
    minSize: { w: 2, h: 2 },
    defaultConfig: () => ({ text: '' }),
    Render: NoteCard,
    Settings: NoteSettings,
  }),
  defineCard<Record<string, never>>({
    type: 'core.own_battery',
    family: 'core',
    titleKey: 'dashboards_card_own_battery_title',
    descriptionKey: 'dashboards_card_own_battery_desc',
    defaultSize: { w: 3, h: 2 },
    minSize: { w: 2, h: 2 },
    defaultConfig: () => ({}),
    Render: OwnBatteryCard,
  }),
];

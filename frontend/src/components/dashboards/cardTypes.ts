import type { ComponentType } from 'react';
import type { TFn } from '../../i18n';
import type { DashboardCard, DashboardTimeRange } from '../../types';

/** Card families; each has its own folder under `cards/` and its own phase. */
export type CardFamily = 'core' | 'mynode' | 'app' | 'entity';

export const CARD_FAMILIES: CardFamily[] = ['core', 'mynode', 'app', 'entity'];

export interface CardSize {
  w: number;
  h: number;
}

export interface CardRenderProps<C> {
  card: DashboardCard & { config: C };
  timeRange: DashboardTimeRange;
  editing: boolean;
}

export interface CardSettingsProps<C> {
  config: C;
  onChange: (next: C) => void;
}

export interface CardDefinition<C = Record<string, unknown>> {
  /** Namespaced: 'core.note'. */
  type: string;
  family: CardFamily;
  /** i18n key. */
  titleKey: string;
  /** i18n key, shown in the catalog. */
  descriptionKey: string;
  defaultSize: CardSize;
  minSize: CardSize;
  defaultConfig: () => C;
  Render: ComponentType<CardRenderProps<C>>;
  Settings?: ComponentType<CardSettingsProps<C>>;
  /**
   * This card's own name, e.g. `Value: Repeater X · Battery`, for its edit buttons
   * ("Settings for ...") so cards of one type can be told apart. Null or absent:
   * the type title.
   */
  cardLabel?: (config: C, t: TFn) => string | null;
  /** Remove secrets (channel keys) before export. Default: config unchanged. */
  exportConfig?: (config: C) => C;
}

/** Type a card with its own config shape, stored in the registry's common shape. */
export function defineCard<C>(def: CardDefinition<C>): CardDefinition {
  return def as unknown as CardDefinition;
}

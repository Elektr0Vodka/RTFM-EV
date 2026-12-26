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
   * The card has a graph over time, so its settings say whether event marks are
   * drawn on it: `config.marks` is `show`, `hide`, or absent (the graph's own
   * choice).
   */
  marks?: boolean;
  /**
   * This card's own name, e.g. `Value: Repeater X · Battery`, for its edit buttons
   * ("Settings for ...") so cards of one type can be told apart. Null or absent:
   * the type title.
   */
  cardLabel?: (config: C, t: TFn) => string | null;
  /** Remove secrets (channel keys) before export. Default: config unchanged. */
  exportConfig?: (config: C) => C;
  /**
   * 'own': the card draws its own border and heading (the My Node sections); the
   * frame adds its title bar and controls only in edit mode. Default 'frame'.
   */
  chrome?: 'frame' | 'own';
  /** In view mode the card takes the height of its content; `h` applies in edit mode and until measured. */
  fitContent?: boolean;
  /**
   * Hook: true while the card has nothing to show. View mode leaves the card out
   * and closes the gap on its row; edit mode always shows it.
   */
  useHidden?: (props: CardRenderProps<C>) => boolean;
  /**
   * The card reads the radio picked in the dashboard header (own-radio data).
   * A function decides per card config (an entity card only on the own radio).
   */
  usesRadioFilter?: boolean | ((config: C) => boolean);
}

/** Whether this card follows the dashboard's radio picker. */
export function cardUsesRadioFilter(def: CardDefinition | undefined, config: unknown): boolean {
  const uses = def?.usesRadioFilter;
  return typeof uses === 'function' ? uses(config as Record<string, unknown>) : uses === true;
}

/** What a card's config says about event marks; null for nothing. */
export function cardMarks(config: unknown): boolean | null {
  const value = (config as { marks?: unknown } | null)?.marks;
  return value === 'show' ? true : value === 'hide' ? false : null;
}

/** Type a card with its own config shape, stored in the registry's common shape. */
export function defineCard<C>(def: CardDefinition<C>): CardDefinition {
  return def as unknown as CardDefinition;
}

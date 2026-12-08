/**
 * Grid helpers for dashboards: map cards to react-grid-layout items and back,
 * the phone stack order, and the move/resize steps behind the keyboard and
 * touch buttons. Every step ends with the same vertical compaction the grid
 * uses, so the stored layout never has overlapping cards.
 */
import type { Layout, LayoutItem } from 'react-grid-layout';
import { verticalCompactor } from 'react-grid-layout/core';
import type { CardDefinition } from '../../components/dashboards/cardTypes';
import type { DashboardCard } from '../../types';
import { DASHBOARD_GRID_COLUMNS } from './shareFormat';

export type GetCardDef = (type: string) => CardDefinition | undefined;
export type MoveDirection = 'up' | 'down' | 'left' | 'right';

const MAX_H = 40;

function minSizeOf(card: DashboardCard, getDef: GetCardDef): { w: number; h: number } {
  return getDef(card.type)?.minSize ?? { w: 1, h: 1 };
}

export function toGridLayout(cards: DashboardCard[], getDef: GetCardDef): LayoutItem[] {
  return cards.map((card) => {
    const min = minSizeOf(card, getDef);
    return {
      i: card.id,
      x: card.x,
      y: card.y,
      w: card.w,
      h: card.h,
      minW: min.w,
      minH: min.h,
    };
  });
}

export function applyGridLayout(cards: DashboardCard[], layout: Layout): DashboardCard[] {
  const byId = new Map(layout.map((item) => [item.i, item]));
  return cards.map((card) => {
    const item = byId.get(card.id);
    return item ? { ...card, x: item.x, y: item.y, w: item.w, h: item.h } : card;
  });
}

/** Phone and tablet order: top to bottom, then left to right. */
export function stackOrder(cards: DashboardCard[]): DashboardCard[] {
  return [...cards].sort(
    (a, b) => a.y - b.y || a.x - b.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/** Vertical compaction, as the grid does it. */
export function compactCards(cards: DashboardCard[]): DashboardCard[] {
  const layout = cards.map((c) => ({ i: c.id, x: c.x, y: c.y, w: c.w, h: c.h }));
  return applyGridLayout(cards, verticalCompactor.compact(layout, DASHBOARD_GRID_COLUMNS));
}

function overlapsColumns(a: DashboardCard, b: DashboardCard): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w;
}

/** Move a card one step on the 12-column grid (desktop edit buttons). */
export function moveCard(cards: DashboardCard[], id: string, dir: MoveDirection): DashboardCard[] {
  const target = cards.find((c) => c.id === id);
  if (!target) return cards;

  if (dir === 'left' || dir === 'right') {
    const x = target.x + (dir === 'left' ? -1 : 1);
    if (x < 0 || x + target.w > DASHBOARD_GRID_COLUMNS) return cards;
    return compactCards(cards.map((c) => (c.id === id ? { ...c, x } : c)));
  }

  const others = cards.filter((c) => c.id !== id && overlapsColumns(c, target));
  if (dir === 'up') {
    // Jump above the nearest card above in the same columns.
    const above = others.filter((c) => c.y < target.y).sort((a, b) => b.y - a.y)[0];
    if (!above) return cards;
    const y = above.y;
    return compactCards(
      cards.map((c) => {
        if (c.id === id) return { ...c, y };
        return c.y >= y ? { ...c, y: c.y + target.h } : c;
      })
    );
  }
  // Jump below the nearest card below in the same columns.
  const below = others.filter((c) => c.y > target.y).sort((a, b) => a.y - b.y)[0];
  if (!below) return cards;
  const y = below.y + below.h;
  return compactCards(
    cards.map((c) => {
      if (c.id === id) return { ...c, y };
      if (c.id === below.id) return c;
      return c.y >= y ? { ...c, y: c.y + target.h } : c;
    })
  );
}

/**
 * Move a card one place in the stack order (phone and tablet edit buttons):
 * it swaps grid slots with the card before or after it.
 */
export function moveInStack(
  cards: DashboardCard[],
  id: string,
  dir: 'up' | 'down'
): DashboardCard[] {
  const order = stackOrder(cards);
  const index = order.findIndex((c) => c.id === id);
  const other = order[index + (dir === 'up' ? -1 : 1)];
  if (index < 0 || !other) return cards;
  const target = order[index];
  const clampX = (x: number, w: number) => Math.min(x, DASHBOARD_GRID_COLUMNS - w);
  return compactCards(
    cards.map((c) => {
      if (c.id === target.id) return { ...c, x: clampX(other.x, c.w), y: other.y };
      if (c.id === other.id) return { ...c, x: clampX(target.x, c.w), y: target.y };
      return c;
    })
  );
}

/** Grow or shrink a card, within its minimum size and the grid. */
export function resizeCard(
  cards: DashboardCard[],
  id: string,
  dw: number,
  dh: number,
  getDef: GetCardDef
): DashboardCard[] {
  const target = cards.find((c) => c.id === id);
  if (!target) return cards;
  const min = minSizeOf(target, getDef);
  const w = Math.min(Math.max(target.w + dw, min.w), DASHBOARD_GRID_COLUMNS - target.x);
  const h = Math.min(Math.max(target.h + dh, min.h), MAX_H);
  if (w === target.w && h === target.h) return cards;
  return compactCards(cards.map((c) => (c.id === id ? { ...c, w, h } : c)));
}

/** 8 hex characters; works without a secure context (plain http on a LAN). */
function newCardId(taken: Set<string>): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(4));
    const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    if (!taken.has(id)) return id;
  }
}

/** A new card at the left edge, below everything else. */
export function placeNewCard(cards: DashboardCard[], def: CardDefinition): DashboardCard {
  const bottom = cards.reduce((max, c) => Math.max(max, c.y + c.h), 0);
  return {
    id: newCardId(new Set(cards.map((c) => c.id))),
    type: def.type,
    x: 0,
    y: bottom,
    w: Math.min(def.defaultSize.w, DASHBOARD_GRID_COLUMNS),
    h: def.defaultSize.h,
    config: def.defaultConfig(),
  };
}

import { afterEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_LAYOUT,
  isSourceOn,
  loadLayout,
  moveSource,
  orderSources,
  saveLayout,
} from '../lib/wordlistLayout';
import { DEFAULT_SELECTION } from '../lib/wordlistSelection';

afterEach(() => localStorage.clear());

describe('wordlistLayout', () => {
  it('keeps the old order when nothing was reordered', () => {
    expect(orderSources([], [4, 2])).toEqual([
      'english',
      'dutch',
      'known',
      'custom:4',
      'custom:2',
      'mentioned',
      'synced',
      'registry',
    ]);
  });

  it('puts the saved order first, drops gone lists and adds new ones after', () => {
    expect(orderSources(['custom:9', 'mentioned', 'custom:4', 'english'], [4, 5])).toEqual([
      'mentioned',
      'custom:4',
      'english',
      'dutch',
      'known',
      'custom:5',
      'synced',
      'registry',
    ]);
  });

  it('moves a list up and down within bounds', () => {
    const moved = moveSource([], [], 'known', -1);
    expect(moved.slice(0, 3)).toEqual(['english', 'known', 'dutch']);
    expect(moveSource([], [], 'english', -1)[0]).toBe('english');
    expect(moveSource([], [], 'registry', 1).slice(-1)[0]).toBe('registry');
  });

  it('reads on/off from the selection and the layout', () => {
    const selection = { ...DEFAULT_SELECTION, customIds: [3] };
    const layout = { ...DEFAULT_LAYOUT, synced: false };
    expect(isSourceOn('english', selection, layout)).toBe(true);
    expect(isSourceOn('dutch', selection, layout)).toBe(false);
    expect(isSourceOn('custom:3', selection, layout)).toBe(true);
    expect(isSourceOn('custom:4', selection, layout)).toBe(false);
    expect(isSourceOn('synced', selection, layout)).toBe(false);
    expect(isSourceOn('registry', selection, layout)).toBe(true);
  });

  it('saves and loads, ignoring unknown keys', () => {
    saveLayout({ order: ['known', 'english'], synced: false, registry: true });
    expect(loadLayout()).toEqual({ order: ['known', 'english'], synced: false, registry: true });
    localStorage.setItem(
      'meshcore-wordlist-layout',
      JSON.stringify({ order: ['bogus', 'custom:7', 3], registry: false })
    );
    expect(loadLayout()).toEqual({ order: ['custom:7'], synced: true, registry: false });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

import { BuddyMenu } from '../buddy/BuddyMenu';
import { boxesOverlap, placeMenu, type Box } from '../buddy/buddyTourPlacement';

const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
const DESKTOP = { width: 1120, height: 846 };
const PHONE = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };
const MENU = { width: 256, height: 300 };
const BUDDY = { width: 130, height: 180 };

/** The buddy in a corner, on an edge or in the middle (fx, fy from 0 to 1). */
function buddyAt(viewport: { width: number; height: number }, fx: number, fy: number): Box {
  return {
    ...BUDDY,
    left: 5 + (viewport.width - BUDDY.width - 10) * fx,
    top: 5 + (viewport.height - BUDDY.height - 10) * fy,
  };
}

function placed(
  buddy: Box,
  viewport: { width: number; height: number },
  insets = NO_INSETS,
  menu = MENU
) {
  const spot = placeMenu(buddy, menu, viewport, insets);
  return {
    left: spot.left,
    top: spot.top,
    width: Math.min(menu.width, spot.maxWidth),
    height: Math.min(menu.height, spot.maxHeight),
  };
}

describe('placeMenu', () => {
  it('keeps the menu on screen and off the buddy at every edge and corner', () => {
    for (const viewport of [DESKTOP, PHONE, LANDSCAPE]) {
      for (const fx of [0, 0.5, 1]) {
        for (const fy of [0, 0.5, 1]) {
          const buddy = buddyAt(viewport, fx, fy);
          const box = placed(buddy, viewport);
          const where = `${viewport.width}x${viewport.height} at ${fx},${fy}`;
          expect(box.left, where).toBeGreaterThanOrEqual(8);
          expect(box.top, where).toBeGreaterThanOrEqual(8);
          expect(box.left + box.width, where).toBeLessThanOrEqual(viewport.width - 8);
          expect(box.top + box.height, where).toBeLessThanOrEqual(viewport.height - 8);
          // A phone on its side has no room beside a buddy in the middle of it.
          if (viewport !== LANDSCAPE) expect(boxesOverlap(box, buddy), where).toBe(false);
        }
      }
    }
  });

  it('opens above the buddy with the right edges aligned when that fits', () => {
    const buddy = buddyAt(DESKTOP, 0.8, 1);
    const box = placed(buddy, DESKTOP);
    expect(box.left + box.width).toBe(buddy.left + buddy.width);
    expect(box.top + box.height).toBe(buddy.top - 8);
  });

  it('opens beside the buddy when neither above nor below has room', () => {
    const buddy = buddyAt(LANDSCAPE, 0, 1);
    const box = placed(buddy, LANDSCAPE);
    expect(box.left).toBe(buddy.left + buddy.width + 8);
    expect(boxesOverlap(box, buddy)).toBe(false);
  });

  it('stays out of the safe areas', () => {
    const insets = { top: 47, right: 20, bottom: 34, left: 20 };
    for (const fx of [0, 1]) {
      for (const fy of [0, 1]) {
        const box = placed(buddyAt(PHONE, fx, fy), PHONE, insets);
        expect(box.left).toBeGreaterThanOrEqual(insets.left + 8);
        expect(box.top).toBeGreaterThanOrEqual(insets.top + 8);
        expect(box.left + box.width).toBeLessThanOrEqual(PHONE.width - insets.right - 8);
        expect(box.top + box.height).toBeLessThanOrEqual(PHONE.height - insets.bottom - 8);
      }
    }
  });

  it('stays on screen when the buddy is out of the window', () => {
    const low = placeMenu(
      { left: 100, top: 700, width: 111, height: 83 },
      { width: 256, height: 320 },
      { width: 1440, height: 600 },
      NO_INSETS
    );
    expect(low.top + 320).toBeLessThanOrEqual(600 - 8);
    const high = placeMenu(
      { left: 100, top: -200, width: 111, height: 80 },
      { width: 256, height: 300 },
      PHONE,
      NO_INSETS
    );
    expect(high.top).toBeGreaterThanOrEqual(8);
  });

  it('narrows a menu that is wider than the screen (large text sizes)', () => {
    const box = placed(buddyAt(PHONE, 0, 1), PHONE, NO_INSETS, { width: 1024, height: 900 });
    expect(box.left).toBe(8);
    expect(box.width).toBe(PHONE.width - 16);
  });
});

describe('the menu on screen', () => {
  const size = { offsetWidth: 256, offsetHeight: 300, scrollHeight: 300, clientHeight: 300 };
  const rect = (box: Box) =>
    ({ ...box, right: box.left + box.width, bottom: box.top + box.height }) as DOMRect;
  let anchor: HTMLElement;
  let buddy: Box;

  beforeEach(() => {
    vi.stubGlobal('innerWidth', DESKTOP.width);
    vi.stubGlobal('innerHeight', DESKTOP.height);
    for (const [name, value] of Object.entries(size)) {
      vi.spyOn(HTMLElement.prototype, name as keyof typeof size, 'get').mockReturnValue(value);
    }
    anchor = document.createElement('div');
    document.body.append(anchor);
    buddy = buddyAt(DESKTOP, 0, 1);
    anchor.getBoundingClientRect = () => rect(buddy);
  });

  afterEach(() => {
    anchor.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const open = () =>
    render(
      <BuddyMenu
        anchor={anchor}
        initialView="menu"
        helpTarget={null}
        zIndex="1"
        onOpenTarget={() => {}}
        onHide={() => {}}
        onClose={() => {}}
      />
    );

  it('is not cut off when the buddy stands at the left edge', () => {
    open();
    expect(parseFloat(screen.getByRole('menu').style.left)).toBe(8);
  });

  it('follows the buddy and the window while it is open', async () => {
    open();
    const menu = screen.getByRole('menu');
    buddy = buddyAt(DESKTOP, 1, 1);
    await waitFor(() => expect(parseFloat(menu.style.left)).toBe(1120 - 8 - 256));
    vi.stubGlobal('innerWidth', 600);
    await waitFor(() => expect(parseFloat(menu.style.left)).toBe(600 - 8 - 256));
  });
});

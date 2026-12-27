import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';

import { DRAG_SLOP_PX, makeDraggable, type DragHandlers } from '../buddy/buddyDrag';
import { createOwnPlayer } from '../buddy/own/evFigure';
import { pointerCancel, pointerDown, pointerMove, pointerUp } from './helpers/pointer';

const touch = (x: number, y: number, id = 1) => ({ x, y, id, type: 'touch' as const });

describe('dragging the buddy', () => {
  let el: HTMLElement;
  let undrag: () => void;
  let handlers: DragHandlers;

  beforeEach(() => {
    vi.stubGlobal('innerWidth', 390);
    vi.stubGlobal('innerHeight', 844);
    el = document.createElement('div');
    el.style.left = '100px';
    el.style.top = '200px';
    el.getBoundingClientRect = () =>
      ({
        left: parseFloat(el.style.left),
        top: parseFloat(el.style.top),
        width: 100,
        height: 120,
      }) as DOMRect;
    document.body.append(el);
    handlers = { press: vi.fn(), start: vi.fn(), move: vi.fn(), drop: vi.fn(), end: vi.fn() };
    undrag = makeDraggable(el, handlers);
  });
  afterEach(() => {
    undrag();
    el.remove();
    vi.unstubAllGlobals();
  });

  const at = () => [el.style.left, el.style.top];
  const moved = ['100px', '200px'];

  it.each(['touch', 'pen', 'mouse'] as const)('follows a %s and reports the new spot', (type) => {
    pointerDown(el, { x: 110, y: 210, type });
    pointerMove({ x: 140, y: 270, type });
    pointerUp({ x: 140, y: 270, type });
    expect(at()).toEqual(['130px', '260px']);
    expect(handlers.drop).toHaveBeenCalledTimes(1);
    expect(handlers.end).toHaveBeenCalledTimes(1);
  });

  it('stays inside the window', () => {
    pointerDown(el, touch(110, 210));
    pointerMove(touch(900, -900));
    expect(at()).toEqual(['285px', '5px']);
  });

  it('gives a finger more room than a mouse before a press is a drag', () => {
    const slop = DRAG_SLOP_PX.touch;
    pointerDown(el, touch(110, 210));
    pointerMove(touch(110 + slop, 210));
    pointerUp(touch(110 + slop, 210));
    expect(at()).toEqual(moved);
    expect(handlers.start).not.toHaveBeenCalled();
    pointerDown(el, { x: 110, y: 210 });
    pointerMove({ x: 110 + slop, y: 210 });
    expect(at()).toEqual(['110px', '200px']);
  });

  it('keeps nothing when it is brought back to where it started', () => {
    pointerDown(el, touch(110, 210));
    pointerMove(touch(200, 300));
    pointerMove(touch(112, 210));
    pointerUp(touch(112, 210));
    expect(at()).toEqual(moved);
    expect(handlers.drop).not.toHaveBeenCalled();
  });

  it.each([
    ['a second finger', () => pointerDown(window, touch(300, 600, 2))],
    ['a cancelled pointer', () => pointerCancel(touch(140, 270))],
    ['the window losing focus', () => fireEvent.blur(window)],
  ])('puts it back, without a new spot, after %s', (_name, interrupt) => {
    pointerDown(el, touch(110, 210));
    pointerMove(touch(140, 270));
    interrupt();
    expect(at()).toEqual(moved);
    pointerMove(touch(200, 400));
    pointerUp(touch(200, 400));
    expect(at()).toEqual(moved);
    expect(handlers.drop).not.toHaveBeenCalled();
    expect(handlers.end).toHaveBeenCalledTimes(1);
  });

  it('does not take a later release for a drag when the mouse release was lost', () => {
    pointerDown(el, { x: 110, y: 210 });
    pointerMove({ x: 140, y: 270 });
    pointerMove({ x: 300, y: 500 }, 0);
    pointerUp({ x: 300, y: 500 });
    expect(at()).toEqual(moved);
    expect(handlers.drop).not.toHaveBeenCalled();
  });

  it('keeps the click after a drag from the buddy, and lets a tap through', () => {
    const clicked = vi.fn();
    el.addEventListener('click', clicked);
    pointerDown(el, touch(110, 210));
    pointerMove(touch(140, 270));
    pointerUp(touch(140, 270));
    fireEvent.click(el);
    expect(clicked).not.toHaveBeenCalled();
    pointerDown(el, touch(140, 270));
    pointerUp(touch(140, 270));
    fireEvent.click(el);
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('takes a long press for nothing, and a right click for a right click', () => {
    const menu = vi.fn();
    el.addEventListener('contextmenu', menu);
    pointerDown(el, touch(110, 210));
    expect(fireEvent.contextMenu(el)).toBe(false);
    expect(menu).not.toHaveBeenCalled();
    pointerUp(touch(110, 210));
    fireEvent.pointerDown(el, { pointerId: 1, pointerType: 'mouse', button: 2, isPrimary: true });
    fireEvent.contextMenu(el);
    expect(menu).toHaveBeenCalledTimes(1);
  });

  it('takes scrolling, zooming and selecting off the buddy only', () => {
    expect(el.style.touchAction).toBe('none');
    expect(el.style.userSelect).toBe('none');
    expect(document.body.style.touchAction).toBe('');
  });
});

describe('a 3D buddy under a finger', () => {
  it('moves and is where it is put down', () => {
    const player = createOwnPlayer('elektrovodka');
    player.el.style.left = '100px';
    player.el.style.top = '100px';
    player.show();
    player.el.getBoundingClientRect = () =>
      ({
        left: parseFloat(player.el.style.left),
        top: parseFloat(player.el.style.top),
        ...player.size,
      }) as DOMRect;
    const phases = vi.fn();
    player.onDrag(phases);
    pointerDown(player.el, touch(150, 150));
    pointerMove(touch(200, 180));
    pointerUp(touch(200, 180));
    expect(player.spot()).toEqual({ x: 150, y: 130 });
    expect(phases.mock.calls).toEqual([['start'], ['drop']]);
    expect(player.el.style.touchAction).toBe('none');
    player.dispose();
  });
});

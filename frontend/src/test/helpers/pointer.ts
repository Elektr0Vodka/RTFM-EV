import { fireEvent } from '@testing-library/react';

export interface PointerAt {
  x: number;
  y: number;
  /** Which finger. */
  id?: number;
  type?: 'mouse' | 'touch' | 'pen';
}

const init = ({ x, y, id = 1, type = 'mouse' }: PointerAt, buttons: number) => ({
  clientX: x,
  clientY: y,
  pointerId: id,
  pointerType: type,
  isPrimary: id === 1,
  button: 0,
  buttons,
});

export const pointerDown = (el: Element | Window, at: PointerAt) =>
  fireEvent.pointerDown(el, init(at, 1));
export const pointerMove = (at: PointerAt, buttons = 1) =>
  fireEvent.pointerMove(window, init(at, buttons));
export const pointerUp = (at: PointerAt) => fireEvent.pointerUp(window, init(at, 0));
export const pointerCancel = (at: PointerAt) => fireEvent.pointerCancel(window, init(at, 0));

/** Press on `el`, move from (x, y) by (dx, dy) and let go there. */
export function drag(el: Element, dx: number, dy: number, at: PointerAt = { x: 10, y: 10 }) {
  const to = { ...at, x: at.x + dx, y: at.y + dy };
  pointerDown(el, at);
  pointerMove(to);
  pointerUp(to);
}

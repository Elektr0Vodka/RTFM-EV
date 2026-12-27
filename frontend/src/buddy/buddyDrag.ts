/**
 * Dragging the buddy about with a mouse, a finger or a pen. One drag for every
 * kind of buddy: its element is moved with `left` and `top` and stays inside
 * the window.
 */

/**
 * A press that stays this close to where it started is a click or a tap, not a
 * drag (CSS pixels). A finger wobbles more than a mouse.
 */
export const DRAG_SLOP_PX = { mouse: 5, touch: 10 } as const;

const SCREEN_EDGE_PX = 5;

export interface DragHandlers {
  /** A press begins: end anything that has the element drawn elsewhere. */
  press(): void;
  /** The press became a drag. */
  start(): void;
  /** The element has moved. */
  move(): void;
  /** Released somewhere else: this is its new spot. */
  drop(): void;
  /** A drag is over, however it ended. */
  end(): void;
}

interface Press {
  id: number;
  slop: number;
  x: number;
  y: number;
  box: DOMRect;
  /** Where its style had it, to put it back. */
  left: string;
  top: string;
  dragging: boolean;
}

/** Let the user drag `el` about. Returns a function that takes that away. */
export function makeDraggable(el: HTMLElement, handlers: DragHandlers): () => void {
  let press: Press | null = null;
  let pointerType = 'mouse';
  let pointerButton = 0;
  /** The click that the browser sends after a drag is not a click. */
  let swallowClick = false;

  // A finger on the buddy drags it; it does not scroll, zoom, select or call up
  // the sheet for saving a picture. The rest of the page is left alone.
  el.style.touchAction = 'none';
  el.style.userSelect = 'none';
  el.style.setProperty('-webkit-user-select', 'none');
  el.style.setProperty('-webkit-touch-callout', 'none');

  const distance = (e: PointerEvent, from: Press) =>
    Math.hypot(e.clientX - from.x, e.clientY - from.y);
  const restore = (from: Press) => {
    el.style.left = from.left;
    el.style.top = from.top;
    handlers.move();
  };
  /** Ends the press without a new spot: a half-way one is not kept. */
  const cancel = () => {
    const was = press;
    press = null;
    if (!was?.dragging) return;
    restore(was);
    handlers.end();
  };

  const onDown = (e: PointerEvent) => {
    pointerType = e.pointerType;
    pointerButton = e.button;
    swallowClick = false;
    if (press || !e.isPrimary || e.button !== 0) return;
    handlers.press();
    press = {
      id: e.pointerId,
      slop: e.pointerType === 'mouse' || !e.pointerType ? DRAG_SLOP_PX.mouse : DRAG_SLOP_PX.touch,
      x: e.clientX,
      y: e.clientY,
      box: el.getBoundingClientRect(),
      left: el.style.left,
      top: el.style.top,
      dragging: false,
    };
  };
  // A second finger, wherever it lands.
  const onOtherDown = (e: PointerEvent) => {
    if (press && e.pointerId !== press.id) cancel();
  };
  const onMove = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    // The release was lost: no button is held any more.
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
      cancel();
      return;
    }
    if (!press.dragging) {
      if (distance(e, press) <= press.slop) return;
      press.dragging = true;
      handlers.start();
    }
    const { box } = press;
    const inside = (value: number, room: number) =>
      Math.max(SCREEN_EDGE_PX, Math.min(value, room - SCREEN_EDGE_PX));
    el.style.transition = '';
    el.style.left = `${inside(box.left + e.clientX - press.x, window.innerWidth - box.width)}px`;
    el.style.top = `${inside(box.top + e.clientY - press.y, window.innerHeight - box.height)}px`;
    handlers.move();
  };
  const onUp = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id) return;
    const was = press;
    press = null;
    if (!was.dragging) return;
    // Brought back to where it started: nothing moved, and it was still a click.
    if (distance(e, was) <= was.slop) restore(was);
    else {
      swallowClick = true;
      handlers.drop();
    }
    handlers.end();
  };
  const onPointerCancel = (e: PointerEvent) => {
    if (press && e.pointerId === press.id) cancel();
  };
  const onClick = (e: Event) => {
    if (!swallowClick) return;
    swallowClick = false;
    e.stopImmediatePropagation();
  };
  // A long press asks for the context menu, which on the buddy sends it away.
  // Only a real right click (mouse or pen button) does that.
  const onContextMenu = (e: Event) => {
    if (pointerType === 'mouse' || !pointerType || pointerButton !== 0) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  // No text selection and no picture dragged along with a mouse.
  const onMouseDown = (e: Event) => e.preventDefault();

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('click', onClick);
  el.addEventListener('contextmenu', onContextMenu);
  el.addEventListener('mousedown', onMouseDown);
  window.addEventListener('pointerdown', onOtherDown, true);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('blur', cancel);
  return () => {
    el.removeEventListener('pointerdown', onDown);
    el.removeEventListener('click', onClick);
    el.removeEventListener('contextmenu', onContextMenu);
    el.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('pointerdown', onOtherDown, true);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('blur', cancel);
  };
}

/**
 * A quick second tap on the phone menu button must not reach the drawer that
 * just opened under the finger (upstream #366).
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OPEN_TAP_GUARD_MS, useOpenTapGuard } from '../hooks/useOpenTapGuard';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../components/ui/sheet';

function Drawer({
  open,
  onAdd,
  onOpenChange,
}: {
  open: boolean;
  onAdd: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  const guard = useOpenTapGuard(open);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" hideCloseButton {...guard}>
        <SheetTitle>Navigation</SheetTitle>
        <SheetDescription>Sidebar</SheetDescription>
        <button type="button" onClick={onAdd}>
          Add Channel/Contact
        </button>
      </SheetContent>
    </Sheet>
  );
}

describe('useOpenTapGuard', () => {
  let now = 0;

  beforeEach(() => {
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function tap(element: HTMLElement) {
    fireEvent.pointerDown(element, { button: 0, pointerType: 'touch' });
    fireEvent.pointerUp(element, { button: 0, pointerType: 'touch' });
    fireEvent.click(element);
  }

  it('ignores a tap that lands right after the drawer opens, and keeps it open', () => {
    const onAdd = vi.fn();
    const onOpenChange = vi.fn();
    const { rerender } = render(<Drawer open={false} onAdd={onAdd} onOpenChange={onOpenChange} />);
    rerender(<Drawer open onAdd={onAdd} onOpenChange={onOpenChange} />);

    now += 150; // the second tap of a double tap
    tap(screen.getByRole('button', { name: 'Add Channel/Contact' }));

    expect(onAdd).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('lets taps through once the drawer has settled', () => {
    const onAdd = vi.fn();
    const onOpenChange = vi.fn();
    const { rerender } = render(<Drawer open={false} onAdd={onAdd} onOpenChange={onOpenChange} />);
    rerender(<Drawer open onAdd={onAdd} onOpenChange={onOpenChange} />);

    now += OPEN_TAP_GUARD_MS;
    tap(screen.getByRole('button', { name: 'Add Channel/Contact' }));

    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('starts the window again on every open', () => {
    const onAdd = vi.fn();
    const onOpenChange = vi.fn();
    const { rerender } = render(<Drawer open onAdd={onAdd} onOpenChange={onOpenChange} />);
    now += OPEN_TAP_GUARD_MS * 4;
    rerender(<Drawer open={false} onAdd={onAdd} onOpenChange={onOpenChange} />);
    rerender(<Drawer open onAdd={onAdd} onOpenChange={onOpenChange} />);

    now += 100;
    tap(screen.getByRole('button', { name: 'Add Channel/Contact' }));
    expect(onAdd).not.toHaveBeenCalled();

    now += OPEN_TAP_GUARD_MS;
    tap(screen.getByRole('button', { name: 'Add Channel/Contact' }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });
});

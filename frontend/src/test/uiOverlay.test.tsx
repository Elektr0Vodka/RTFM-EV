import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog';
import { useDismiss } from '../hooks/useDismiss';

function Menu({ onPick = () => {} }: { onPick?: (v: string) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger>Open</DropdownMenuTrigger>
      <DropdownMenuContent aria-label="Actions">
        <DropdownMenuItem onClick={() => onPick('a')}>Alpha</DropdownMenuItem>
        <DropdownMenuItem disabled>Beta</DropdownMenuItem>
        <DropdownMenuItem onClick={() => onPick('c')}>Gamma</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

describe('DropdownMenu', () => {
  it('sets the trigger ARIA and toggles on click', () => {
    render(<Menu />);
    const trigger = screen.getByRole('button', { name: 'Open' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(trigger, { detail: 1 });
    expect(screen.getByRole('menu', { name: 'Actions' })).toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(trigger, { detail: 1 });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('moves focus with the arrow keys, Home and End, skipping disabled items', () => {
    render(<Menu />);
    const trigger = screen.getByRole('button', { name: 'Open' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const alpha = screen.getByRole('menuitem', { name: 'Alpha' });
    const gamma = screen.getByRole('menuitem', { name: 'Gamma' });
    expect(alpha).toHaveFocus();
    fireEvent.keyDown(alpha, { key: 'ArrowDown' });
    expect(gamma).toHaveFocus();
    fireEvent.keyDown(gamma, { key: 'ArrowDown' });
    expect(alpha).toHaveFocus();
    fireEvent.keyDown(alpha, { key: 'ArrowUp' });
    expect(gamma).toHaveFocus();
    fireEvent.keyDown(gamma, { key: 'Home' });
    expect(alpha).toHaveFocus();
    fireEvent.keyDown(alpha, { key: 'End' });
    expect(gamma).toHaveFocus();
  });

  it('opens on ArrowUp with focus on the last item', () => {
    render(<Menu />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Open' }), { key: 'ArrowUp' });
    expect(screen.getByRole('menuitem', { name: 'Gamma' })).toHaveFocus();
  });

  it('Enter or Space on the trigger (a click with detail 0) focuses the first item', () => {
    render(<Menu />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }), { detail: 0 });
    expect(screen.getByRole('menuitem', { name: 'Alpha' })).toHaveFocus();
  });

  it('closes on Escape and puts focus back on the trigger', () => {
    render(<Menu />);
    const trigger = screen.getByRole('button', { name: 'Open' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Alpha' }), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('closes on a press outside without moving focus there', () => {
    render(
      <>
        <Menu />
        <p>elsewhere</p>
      </>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open' }), { detail: 1 });
    fireEvent.mouseDown(screen.getByRole('menu'));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByText('elsewhere'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('runs the item, closes and returns focus on a choice', () => {
    const onPick = vi.fn();
    render(<Menu onPick={onPick} />);
    const trigger = screen.getByRole('button', { name: 'Open' });
    fireEvent.click(trigger, { detail: 1 });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Gamma' }));
    expect(onPick).toHaveBeenCalledWith('c');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('closes when Tab leaves it', () => {
    render(<Menu />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Open' }), { key: 'ArrowDown' });
    fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Alpha' }), { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('keeps a trigger child and its own click handler (asChild)', () => {
    const own = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="mine" onClick={own}>
            Mine
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>One</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
    const trigger = screen.getByRole('button', { name: 'Mine' });
    expect(trigger).toHaveClass('mine');
    fireEvent.click(trigger, { detail: 1 });
    expect(own).toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });
});

describe('Popover', () => {
  function Harness() {
    const [open, setOpen] = useState(false);
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger>Filters</PopoverTrigger>
        <PopoverContent aria-label="Filter panel">
          <label>
            <input type="checkbox" /> Hide bots
          </label>
        </PopoverContent>
      </Popover>
    );
  }

  it('is a non-modal dialog that closes on Escape with focus back on the trigger', () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Filters' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    fireEvent.click(trigger, { detail: 1 });
    const panel = screen.getByRole('dialog', { name: 'Filter panel' });
    fireEvent.click(screen.getByRole('checkbox'));
    expect(panel).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('checkbox'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('does not take arrow keys from the controls inside it', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }), { detail: 1 });
    const box = screen.getByRole('checkbox');
    box.focus();
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(box).toHaveFocus();
  });
});

describe('Escape order with several layers', () => {
  function Stopper({ onEscape }: { onEscape: () => void }) {
    // Like the buddy tour panel: it handles Escape itself and stops it there.
    return (
      <div
        role="region"
        aria-label="tour"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onEscape();
          }
        }}
      >
        tour
      </div>
    );
  }

  it('a panel that stops Escape on itself keeps an open menu open', () => {
    const onEscape = vi.fn();
    render(
      <>
        <Menu />
        <Stopper onEscape={onEscape} />
      </>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open' }), { detail: 1 });
    fireEvent.keyDown(screen.getByRole('region', { name: 'tour' }), { key: 'Escape' });
    expect(onEscape).toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('Escape in a menu inside a dialog closes both, as the hand-built menus did', () => {
    function InDialog() {
      const [open, setOpen] = useState(true);
      return (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogTitle>Settings</DialogTitle>
            <DialogDescription>desc</DialogDescription>
            <Menu />
          </DialogContent>
        </Dialog>
      );
    }
    render(<InDialog />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }), { detail: 1 });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Open' }), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('two open layers both close on one Escape (listeners on document, bubble phase)', () => {
    const a = vi.fn();
    const b = vi.fn();
    function Layer({ onDismiss }: { onDismiss: () => void }) {
      useDismiss({ enabled: true, inside: [], onDismiss, outside: false });
      return null;
    }
    render(
      <>
        <Layer onDismiss={a} />
        <Layer onDismiss={b} />
      </>
    );
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(a).toHaveBeenCalledWith('escape');
    expect(b).toHaveBeenCalledWith('escape');
  });
});

describe('useDismiss', () => {
  function Panel({
    onDismiss,
    events,
  }: {
    onDismiss: (r: string) => void;
    events?: ('mousedown' | 'touchstart')[];
  }) {
    const [el, setEl] = useState<HTMLDivElement | null>(null);
    useDismiss({ enabled: true, inside: [el], onDismiss, outsideEvents: events });
    return (
      <>
        <div ref={setEl}>inside</div>
        <div>outside</div>
      </>
    );
  }

  it('ignores presses inside and reports presses outside', () => {
    const onDismiss = vi.fn();
    render(<Panel onDismiss={onDismiss} />);
    fireEvent.mouseDown(screen.getByText('inside'));
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByText('outside'));
    expect(onDismiss).toHaveBeenCalledWith('outside');
  });

  it('listens to touchstart only when asked', () => {
    const onDismiss = vi.fn();
    const { unmount } = render(<Panel onDismiss={onDismiss} />);
    fireEvent.touchStart(screen.getByText('outside'));
    expect(onDismiss).not.toHaveBeenCalled();
    unmount();
    render(<Panel onDismiss={onDismiss} events={['mousedown', 'touchstart']} />);
    fireEvent.touchStart(screen.getByText('outside'));
    expect(onDismiss).toHaveBeenCalledWith('outside');
  });

  it('skips an Escape another layer already handled when asked', () => {
    const onDismiss = vi.fn();
    function Layer() {
      useDismiss({ enabled: true, inside: [], onDismiss, outside: false, skipHandledEscape: true });
      return null;
    }
    render(<Layer />);
    const handled = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    handled.preventDefault();
    document.body.dispatchEvent(handled);
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledWith('escape');
  });
});

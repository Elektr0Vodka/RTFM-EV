import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ConfirmDialog,
  ConfirmProvider,
  useConfirm,
  type ConfirmOptions,
} from '../components/ui/confirm-dialog';

function Harness({
  options,
  onResult,
}: {
  options: ConfirmOptions;
  onResult: (ok: boolean) => void;
}) {
  const confirm = useConfirm();
  return <button onClick={async () => onResult(await confirm(options))}>trigger</button>;
}

function setup(options: ConfirmOptions = { description: 'Delete it?' }) {
  const onResult = vi.fn();
  render(
    <ConfirmProvider>
      <Harness options={options} onResult={onResult} />
    </ConfirmProvider>
  );
  const trigger = screen.getByRole('button', { name: 'trigger' });
  const open = () => {
    trigger.focus();
    fireEvent.click(trigger);
  };
  return { onResult, trigger, open };
}

const closed = () => waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());

describe('useConfirm', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows an alert dialog with a default title and translated buttons', () => {
    const { open } = setup();
    open();
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveAccessibleName('Are you sure?');
    expect(dialog).toHaveAccessibleDescription('Delete it?');
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('uses the given title and labels, and puts cancel before confirm', () => {
    const { open } = setup({
      title: 'Remove node',
      description: <p>All of it</p>,
      confirmLabel: 'Remove',
      cancelLabel: 'Keep',
    });
    open();
    expect(screen.getByRole('alertdialog')).toHaveAccessibleName('Remove node');
    const names = Array.from(screen.getByRole('alertdialog').querySelectorAll('button')).map(
      (b) => b.textContent
    );
    expect(names).toEqual(['Keep', 'Remove']);
  });

  it('a careful one starts on Cancel, and a held key presses nothing', async () => {
    const { open, onResult } = setup({ description: 'Really?', careful: true });
    open();
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    await waitFor(() => expect(cancel).toHaveFocus());
    for (const key of ['Enter', ' ']) {
      expect(fireEvent.keyDown(confirm, { key, repeat: true })).toBe(false);
      expect(fireEvent.keyDown(cancel, { key, repeat: true })).toBe(false);
      expect(fireEvent.keyDown(confirm, { key })).toBe(true); // pressed anew
    }
    expect(fireEvent.keyDown(confirm, { key: 'Tab', repeat: true })).toBe(true);
    fireEvent.click(confirm);
    await closed();
    expect(onResult.mock.calls).toEqual([[true]]);
  });

  it('resolves true on confirm', async () => {
    const { open, onResult } = setup();
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await closed();
    expect(onResult.mock.calls).toEqual([[true]]);
  });

  it('resolves false on cancel', async () => {
    const { open, onResult } = setup();
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await closed();
    expect(onResult.mock.calls).toEqual([[false]]);
  });

  it('resolves false on Escape', async () => {
    const { open, onResult } = setup();
    open();
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    await closed();
    expect(onResult.mock.calls).toEqual([[false]]);
  });

  it('resolves false on a click on the backdrop', async () => {
    const { open, onResult } = setup();
    open();
    // Radix starts listening for outside pointer events one tick after mount.
    await act(() => new Promise((r) => setTimeout(r, 0)));
    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);
    await closed();
    expect(onResult.mock.calls).toEqual([[false]]);
  });

  it('resolves once when confirm is clicked twice', async () => {
    const { open, onResult } = setup();
    open();
    const button = screen.getByRole('button', { name: 'Confirm' });
    fireEvent.click(button);
    fireEvent.click(button);
    await closed();
    expect(onResult.mock.calls).toEqual([[true]]);
  });

  it('refuses a second confirm while one is open', async () => {
    const { open, onResult, trigger } = setup();
    open();
    await act(async () => {
      fireEvent.click(trigger);
    });
    expect(onResult.mock.calls).toEqual([[false]]);
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await closed();
    expect(onResult.mock.calls).toEqual([[false], [true]]);
  });

  it('can be used again after it closed', async () => {
    const { open, onResult } = setup();
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await closed();
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await closed();
    expect(onResult.mock.calls).toEqual([[false], [true]]);
  });

  it('focuses cancel and styles confirm as destructive for a destructive confirm', () => {
    const { open } = setup({ description: 'Delete it?', destructive: true });
    open();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveClass('bg-destructive');
  });

  it('focuses confirm otherwise', () => {
    const { open } = setup();
    open();
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveClass('bg-primary');
  });

  it('returns focus to the trigger on close', async () => {
    const { open, trigger } = setup();
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await closed();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('fails loudly without a provider instead of answering', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let failure: unknown;
    function NoProvider() {
      const confirm = useConfirm();
      return (
        <button
          onClick={() =>
            void confirm({ description: 'x' }).catch((e: unknown) => {
              failure = e;
            })
          }
        >
          trigger
        </button>
      );
    }
    render(<NoProvider />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'trigger' }));
    });
    expect(String(failure)).toContain('ConfirmProvider');
    expect(error).toHaveBeenCalled();
  });
});

describe('ConfirmDialog', () => {
  it('reports confirm and cancel to its owner', async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    function Owner() {
      const [open, setOpen] = useState(true);
      return (
        <ConfirmDialog
          open={open}
          description="Sure?"
          onConfirm={() => {
            onConfirm();
            setOpen(false);
          }}
          onCancel={() => {
            onCancel();
            setOpen(false);
          }}
        />
      );
    }
    render(<Owner />);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await closed();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });
});

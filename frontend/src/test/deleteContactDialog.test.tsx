import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DeleteContactDialog } from '../components/DeleteContactDialog';

function renderDialog() {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <DeleteContactDialog
      open
      contactName="SpamBot 3000"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
  return { onConfirm, onCancel };
}

describe('DeleteContactDialog', () => {
  it('defaults to removing the contact only, with the messages box disabled', () => {
    renderDialog();
    expect(screen.getByText(/SpamBot 3000/)).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /remove contact only/i })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /also delete its messages/i })).toBeDisabled();
  });

  it('enables the messages box when removing everything', () => {
    renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: /remove everything about this node/i }));
    expect(screen.getByRole('checkbox', { name: /also delete its messages/i })).toBeEnabled();
  });

  it('confirms with the chosen options', () => {
    const { onConfirm } = renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: /remove everything about this node/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /also delete its messages/i }));
    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    expect(onConfirm).toHaveBeenCalledWith({ scope: 'all', messages: true });
  });

  it('confirms the default as contact only without messages', () => {
    const { onConfirm } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    expect(onConfirm).toHaveBeenCalledWith({ scope: 'contact', messages: false });
  });

  it('drops the messages choice when switching back to contact only', () => {
    const { onConfirm } = renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: /remove everything about this node/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /also delete its messages/i }));
    fireEvent.click(screen.getByRole('radio', { name: /remove contact only/i }));
    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));
    expect(onConfirm).toHaveBeenCalledWith({ scope: 'contact', messages: false });
  });

  it('cancel does not confirm', () => {
    const { onConfirm, onCancel } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));
    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

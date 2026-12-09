import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DashboardNameDialog } from '../components/dashboards/DashboardNameDialog';
import { DASHBOARD_NAME_MAX } from '../lib/dashboards/shareFormat';

function renderDialog(initial = '') {
  const onSubmit = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <DashboardNameDialog
      open
      onOpenChange={onOpenChange}
      title="New dashboard"
      label="Name of the new dashboard"
      confirmLabel="Create"
      initialName={initial}
      onSubmit={onSubmit}
    />
  );
  return { onSubmit, onOpenChange, field: screen.getByLabelText('Name of the new dashboard') };
}

describe('DashboardNameDialog', () => {
  it('starts with the current name and limits its length', () => {
    const { field } = renderDialog('Shack');
    expect(field).toHaveValue('Shack');
    expect(field).toHaveAttribute('maxLength', String(DASHBOARD_NAME_MAX));
  });

  it('submits the trimmed name on Enter', () => {
    const { onSubmit, field } = renderDialog();
    fireEvent.change(field, { target: { value: '  Garden  ' } });
    fireEvent.submit(field.closest('form')!);
    expect(onSubmit).toHaveBeenCalledWith('Garden');
  });

  it('submits with the confirm button', () => {
    const { onSubmit, field } = renderDialog();
    fireEvent.change(field, { target: { value: 'Garden' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(onSubmit).toHaveBeenCalledWith('Garden');
  });

  it('does not submit an empty name', () => {
    const { onSubmit, field } = renderDialog();
    fireEvent.change(field, { target: { value: '   ' } });
    expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
    fireEvent.submit(field.closest('form')!);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('Cancel closes without submitting', () => {
    const { onSubmit, onOpenChange } = renderDialog('Shack');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

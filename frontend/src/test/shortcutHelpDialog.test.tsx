import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ShortcutHelpDialog } from '../components/ShortcutHelpDialog';
import { openShortcutHelp } from '../utils/shortcutHelp';

describe('ShortcutHelpDialog', () => {
  it('opens with ? and lists the shortcuts', () => {
    render(<ShortcutHelpDialog />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: '?', shiftKey: true });

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Open the command palette')).toBeInTheDocument();
    expect(screen.getByText('Collapse or expand the sidebar')).toBeInTheDocument();
  });

  it('leaves a ? typed into a field alone', () => {
    render(
      <>
        <input aria-label="field" />
        <ShortcutHelpDialog />
      </>
    );

    fireEvent.keyDown(screen.getByLabelText('field'), { key: '?', shiftKey: true });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens when a button asks for it', () => {
    render(<ShortcutHelpDialog />);

    act(() => openShortcutHelp());

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

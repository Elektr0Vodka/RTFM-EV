import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { OffToolsHint } from '../components/sidebar/OffToolsHint';
import { StatusBar } from '../components/StatusBar';
import { COMMAND_PALETTE_OPEN_EVENT } from '../utils/commandPalette';

describe('hint for switched-off tools', () => {
  it('says where to switch each one on', () => {
    render(<OffToolsHint spamGuardEnabled={false} wardriveEnabled={false} />);
    expect(screen.getByText(/Settings > Protection/)).toBeInTheDocument();
    expect(screen.getByText(/MESHCORE_WARDRIVE=true/)).toBeInTheDocument();
  });

  it('shows nothing when both are on', () => {
    const { container } = render(<OffToolsHint spamGuardEnabled wardriveEnabled />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('command palette button in the classic header', () => {
  it('opens the palette', () => {
    const opened = vi.fn();
    window.addEventListener(COMMAND_PALETTE_OPEN_EVENT, opened);
    render(<StatusBar health={null} config={null} onSettingsClick={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Search anything' }));
    expect(opened).toHaveBeenCalledTimes(1);
    window.removeEventListener(COMMAND_PALETTE_OPEN_EVENT, opened);
  });

  it('is in the Atlas top bar once, as its search field', () => {
    render(<StatusBar health={null} config={null} onSettingsClick={() => {}} variant="topbar" />);
    expect(screen.getAllByRole('button', { name: 'Search anything' })).toHaveLength(1);
  });
});

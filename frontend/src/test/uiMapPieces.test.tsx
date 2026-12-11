import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { I18nProvider } from '../i18n/I18nProvider';
import { MapControlButton, MapControlGroup } from '../components/ui/map-control';
import { FloatingPanel } from '../components/ui/floating-panel';
import { Slider } from '../components/ui/slider';
import { FilterChip } from '../components/ui/filter-chip';
import { SettingRow } from '../components/ui/setting-row';
import { BottomSheet } from '../components/ui/bottom-sheet';

const wrap = (ui: React.ReactNode) => render(<I18nProvider>{ui}</I18nProvider>);

describe('MapControlButton and MapControlGroup', () => {
  it('names the button, shows pressed or expanded state and a badge', () => {
    wrap(
      <MapControlGroup label="Map navigation" variant="attached">
        <MapControlButton label="3D view" size="sm" pressed>
          x
        </MapControlButton>
        <MapControlButton label="Filters, 2 active" expanded controls="p1" badge={2}>
          y
        </MapControlButton>
        <MapControlButton label="Zoom in" size="sm">
          z
        </MapControlButton>
      </MapControlGroup>
    );
    expect(screen.getByRole('group', { name: 'Map navigation' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '3D view' })).toHaveAttribute('aria-pressed', 'true');
    const filters = screen.getByRole('button', { name: 'Filters, 2 active' });
    expect(filters).toHaveAttribute('aria-expanded', 'true');
    expect(filters).toHaveAttribute('aria-controls', 'p1');
    expect(filters).toHaveTextContent('2');
    const zoom = screen.getByRole('button', { name: 'Zoom in' });
    expect(zoom).not.toHaveAttribute('aria-pressed');
    expect(zoom).not.toHaveAttribute('aria-expanded');
    expect(zoom).toHaveAttribute('title', 'Zoom in');
  });
});

describe('FloatingPanel', () => {
  it('is a non-modal dialog named by its title, with a close button', () => {
    const onClose = vi.fn();
    wrap(
      <FloatingPanel title="Layers" onClose={onClose}>
        body
      </FloatingPanel>
    );
    const dialog = screen.getByRole('dialog', { name: 'Layers' });
    expect(dialog).toHaveAttribute('aria-modal', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('Slider', () => {
  it('labels the range, shows its value and reports a number', () => {
    const onValueChange = vi.fn();
    wrap(
      <Slider
        label="Node size"
        value={1}
        min={0.5}
        max={2.5}
        step={0.1}
        valueText="1.0x"
        onValueChange={onValueChange}
      />
    );
    const range = screen.getByRole('slider', { name: 'Node size' });
    expect(range).toHaveAttribute('aria-valuetext', '1.0x');
    expect(screen.getByText('1.0x')).toBeInTheDocument();
    fireEvent.change(range, { target: { value: '1.5' } });
    expect(onValueChange).toHaveBeenCalledWith(1.5);
  });
});

describe('FilterChip', () => {
  it('removes and opens its filter', () => {
    const onRemove = vi.fn();
    const onOpen = vi.fn();
    wrap(<FilterChip label="Since: 24h" onRemove={onRemove} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Since: 24h' }));
    expect(onRemove).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Since: 24h' }));
    expect(onOpen).toHaveBeenCalled();
  });
});

describe('SettingRow', () => {
  it('switches, shows help behind the info button and folds its settings', () => {
    function Row() {
      const [on, setOn] = useState(false);
      return (
        <SettingRow
          label="Links"
          checked={on}
          onCheckedChange={setOn}
          hint="Lines between nodes"
          status="12 links"
        >
          <span>Link source</span>
        </SettingRow>
      );
    }
    wrap(<Row />);
    const sw = screen.getByRole('switch', { name: 'Links' });
    fireEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByText('Lines between nodes')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'About Links' }));
    expect(screen.getByText('Lines between nodes')).toBeInTheDocument();
    expect(screen.getByText('12 links')).toBeInTheDocument();
    expect(screen.getByText('Link source')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Settings for Links' }));
    expect(screen.queryByText('Link source')).not.toBeInTheDocument();
  });
});

describe('BottomSheet', () => {
  function Host({ onOpenChange }: { onOpenChange?: (o: boolean) => void }) {
    const [open, setOpen] = useState(true);
    return (
      <>
        <button type="button">behind</button>
        <BottomSheet
          open={open}
          onOpenChange={(o) => {
            setOpen(o);
            onOpenChange?.(o);
          }}
          title="Filters"
        >
          <p>sheet body</p>
        </BottomSheet>
      </>
    );
  }

  it('opens at half height, grows from its handle and stays open on a press behind it', () => {
    wrap(<Host />);
    const sheet = screen.getByRole('dialog', { name: 'Filters' });
    expect(sheet).toHaveAttribute('data-snap', 'half');
    fireEvent.click(screen.getByRole('button', { name: 'Make larger' }));
    expect(sheet).toHaveAttribute('data-snap', 'full');
    fireEvent.pointerDown(screen.getByText('behind'));
    expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument();
  });

  it('closes from its close button', () => {
    const onOpenChange = vi.fn();
    wrap(<Host onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument();
  });
});

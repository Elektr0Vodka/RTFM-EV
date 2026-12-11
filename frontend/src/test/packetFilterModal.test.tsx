import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PacketFilterModal } from '../components/PacketFilterModal';
import { KNOWN_PAYLOAD_TYPES, ROUTE_FILTER_TYPES } from '../utils/rawPacketStats';

function baseProps() {
  return {
    open: true,
    onOpenChange: vi.fn(),
    enabledTypes: new Set(KNOWN_PAYLOAD_TYPES),
    enabledHopWidths: new Set<string>(),
    allTypesEnabled: true,
    allHopWidthsEnabled: false,
    groupByHash: false,
    onToggleAll: vi.fn(),
    onToggleType: vi.fn(),
    onOnlyType: vi.fn(),
    onToggleAllHopWidths: vi.fn(),
    onToggleHopWidth: vi.fn(),
    onOnlyHopWidth: vi.fn(),
    enabledRoutes: new Set<string>(ROUTE_FILTER_TYPES),
    allRoutesEnabled: true,
    onToggleAllRoutes: vi.fn(),
    onToggleRoute: vi.fn(),
    onOnlyRoute: vi.fn(),
    onGroupByHashChange: vi.fn(),
    onReset: vi.fn(),
    matchCount: 12,
    totalCount: 40,
  };
}

describe('PacketFilterModal', () => {
  it('renders every payload-type checkbox and the group toggle', () => {
    render(<PacketFilterModal {...baseProps()} />);
    for (const type of KNOWN_PAYLOAD_TYPES) {
      expect(screen.getByLabelText(type)).toBeInTheDocument();
    }
    expect(screen.getByText('Group repeats by content')).toBeInTheDocument();
  });

  it('fires onGroupByHashChange when the group toggle is clicked', () => {
    const props = baseProps();
    render(<PacketFilterModal {...props} />);
    fireEvent.click(screen.getByLabelText('Group repeats by content'));
    expect(props.onGroupByHashChange).toHaveBeenCalledWith(true);
  });

  it('fires onOnlyType from a type "only" button', () => {
    const props = baseProps();
    render(<PacketFilterModal {...props} />);
    const row = screen
      .getByLabelText(KNOWN_PAYLOAD_TYPES[0])
      .closest<HTMLElement>('span:not([data-slot="checkbox"])')!;
    fireEvent.click(within(row).getByRole('button', { name: /only/i }));
    expect(props.onOnlyType).toHaveBeenCalledWith(KNOWN_PAYLOAD_TYPES[0]);
  });

  it('offers every route type with toggle, only and all', () => {
    const props = baseProps();
    render(<PacketFilterModal {...props} />);
    for (const route of ROUTE_FILTER_TYPES) {
      expect(screen.getByLabelText(route)).toBeChecked();
    }
    fireEvent.click(screen.getByLabelText('TransportFlood'));
    expect(props.onToggleRoute).toHaveBeenCalledWith('TransportFlood');
    const row = screen
      .getByLabelText('Flood')
      .closest<HTMLElement>('span:not([data-slot="checkbox"])')!;
    fireEvent.click(within(row).getByRole('button', { name: /only/i }));
    expect(props.onOnlyRoute).toHaveBeenCalledWith('Flood');
    fireEvent.click(screen.getByLabelText('All routes'));
    expect(props.onToggleAllRoutes).toHaveBeenCalled();
  });

  it('fires onReset from Reset all', () => {
    const props = baseProps();
    render(<PacketFilterModal {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /reset all/i }));
    expect(props.onReset).toHaveBeenCalled();
  });
});

describe('PacketFilterModal hide malformed', () => {
  it('offers the toggle only where a handler is given', () => {
    const { unmount } = render(<PacketFilterModal {...baseProps()} />);
    expect(screen.queryByLabelText('Hide malformed')).toBeNull();
    unmount();

    const onHideMalformedChange = vi.fn();
    render(<PacketFilterModal {...baseProps()} onHideMalformedChange={onHideMalformedChange} />);
    fireEvent.click(screen.getByLabelText('Hide malformed'));
    expect(onHideMalformedChange).toHaveBeenCalledWith(true);
  });
});

describe('PacketFilterModal policy only', () => {
  it('offers the toggle only where a handler is given', () => {
    const { unmount } = render(<PacketFilterModal {...baseProps()} />);
    expect(screen.queryByLabelText('Only packets a policy rule decided')).toBeNull();
    unmount();

    const onPolicyOnlyChange = vi.fn();
    render(<PacketFilterModal {...baseProps()} onPolicyOnlyChange={onPolicyOnlyChange} />);
    fireEvent.click(screen.getByLabelText('Only packets a policy rule decided'));
    expect(onPolicyOnlyChange).toHaveBeenCalledWith(true);
  });
});

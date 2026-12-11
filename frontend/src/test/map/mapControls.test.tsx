import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';

vi.mock('../../map/controls/breakpoints', async (orig) => ({
  ...(await orig<typeof import('../../map/controls/breakpoints')>()),
  useIsCompactMap: vi.fn(() => false),
  useIsSidebarDrawer: vi.fn(() => false),
}));

import { I18nProvider } from '../../i18n/I18nProvider';
import { MapControls } from '../../map/controls/MapControls';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../components/ui/dialog';
import { useIsCompactMap, useIsSidebarDrawer } from '../../map/controls/breakpoints';

const mockCompact = useIsCompactMap as unknown as ReturnType<typeof vi.fn>;
const mockMobile = useIsSidebarDrawer as unknown as ReturnType<typeof vi.fn>;

const renderControls = (props = {}) =>
  render(
    <I18nProvider>
      <MapControls
        fabs={{ layers: true, legend: true }}
        basemaps={[
          { id: 'nova', label: 'map_layer_nova' },
          { id: 'ofm-positron', label: 'map_layer_ofm_positron' },
        ]}
        selectedBasemapId="nova"
        onSelectBasemap={vi.fn()}
        {...props}
      />
    </I18nProvider>
  );

beforeEach(() => {
  localStorage.clear();
  mockCompact.mockReturnValue(false);
  mockMobile.mockReturnValue(false);
});

describe('MapControls', () => {
  it('renders a group FAB only when it has enabled members', () => {
    renderControls({ fabs: { layers: true } });
    expect(screen.getByRole('button', { name: 'Display' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Filters' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Overlays' })).not.toBeInTheDocument();
  });

  it('groups panel FABs into categories and hides the individual ones', () => {
    renderControls({
      fabs: { layers: true, legend: true, search: true, nodeSize: true, links: true },
    });
    expect(screen.getByRole('button', { name: 'Display' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Overlays' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Size & colors' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
    // Individual panel FABs are folded into groups.
    expect(screen.queryByRole('button', { name: 'Legend' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Node size' })).not.toBeInTheDocument();
  });

  it('does not render group FABs when only Search is enabled', () => {
    renderControls({ fabs: { search: true } });
    expect(screen.queryByRole('button', { name: 'Display' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Filters' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Overlays' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
  });

  it('opens the basemap picker from the Display group and reports a selection', () => {
    const onSelectBasemap = vi.fn();
    renderControls({ onSelectBasemap });
    fireEvent.click(screen.getByRole('button', { name: 'Display' }));
    fireEvent.change(screen.getByLabelText('Basemap'), { target: { value: 'ofm-positron' } });
    expect(onSelectBasemap).toHaveBeenCalledWith('ofm-positron');
  });

  it('stacks member sections inside the Display group panel', () => {
    renderControls({ fabs: { layers: true, legend: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Display' }));
    expect(screen.getByText('OpenFreeMap Positron')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /keep legend on screen/i })).toBeInTheDocument();
  });

  it('collapses and expands a section from its header', () => {
    renderControls({ fabs: { layers: true, legend: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Display' }));
    const header = screen.getByRole('button', { name: 'Basemap' });
    expect(header).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(header);
    expect(header).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('Basemap')).not.toBeInTheDocument();
    // Other sections stay open.
    expect(screen.getByRole('button', { name: /keep legend on screen/i })).toBeInTheDocument();
    fireEvent.click(header);
    expect(screen.getByLabelText('Basemap')).toBeInTheDocument();
  });

  it('remembers collapsed sections across remounts', () => {
    const first = renderControls({ fabs: { layers: true, legend: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Display' }));
    fireEvent.click(screen.getByRole('button', { name: 'Legend' }));
    first.unmount();
    renderControls({ fabs: { layers: true, legend: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Display' }));
    expect(screen.getByRole('button', { name: 'Legend' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(
      screen.queryByRole('button', { name: /keep legend on screen/i })
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Basemap')).toBeInTheDocument();
  });

  it('ignores an invalid stored collapsed-sections value', () => {
    localStorage.setItem('remoteterm-map-collapsed-sections', '{"layers":true}');
    renderControls({ fabs: { layers: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Display' }));
    expect(screen.getByLabelText('Basemap')).toBeInTheDocument();
  });

  it('houses the size and colour settings in their own cogwheel FAB, not Display', () => {
    renderControls({ fabs: { layers: true, nodeSize: true }, onRoleColorChange: vi.fn() });
    fireEvent.click(screen.getByRole('button', { name: 'Display' }));
    expect(screen.queryByLabelText('Node size')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Size & colors' }));
    expect(screen.getByLabelText('Node size')).toBeInTheDocument();
    expect(screen.getByLabelText('Color for Client')).toBeInTheDocument();
  });

  it('gives every FAB a title tooltip', () => {
    renderControls();
    expect(screen.getByRole('button', { name: 'Display' })).toHaveAttribute('title', 'Display');
  });

  it('shifts the FAB stack right when mobile and the sidebar is open', () => {
    mockMobile.mockReturnValue(true);
    renderControls({ fabs: { search: true }, sidebarOpen: true });
    const stack = screen.getByTestId('map-fab-stack');
    expect(stack.className).toContain('left-[288px]');
    expect(stack.className).not.toContain('left-3');
  });

  it('does not shift the FAB stack on tablet/desktop even if the sidebar is open', () => {
    // Compact (tablet/touch) but not mobile: persistent sidebar, no overlay drawer.
    mockCompact.mockReturnValue(true);
    mockMobile.mockReturnValue(false);
    renderControls({ fabs: { search: true }, sidebarOpen: true });
    const stack = screen.getByTestId('map-fab-stack');
    expect(stack.className).toContain('left-3');
    expect(stack.className).not.toContain('left-[288px]');
  });

  // Layout itself is checked in a browser (844x390): jsdom has none. This keeps
  // the rail filling the map height and flowing into a second column.
  it('lets the rail flow into a second column on a short map', () => {
    renderControls({ fabs: { layers: true, search: true, tilt: true } });
    expect(screen.getByTestId('map-fab-stack').className).toContain('bottom-3');
    expect(screen.getByTestId('map-fab-rail')).toHaveClass('grid', 'grid-flow-col', 'max-h-full');
  });

  it('does not shift the FAB stack when mobile but the sidebar is closed', () => {
    mockMobile.mockReturnValue(true);
    renderControls({ fabs: { search: true }, sidebarOpen: false });
    const stack = screen.getByTestId('map-fab-stack');
    expect(stack.className).toContain('left-3');
  });

  it('shows link mode radios, and confidence only in advert mode', () => {
    const onLinkMode = vi.fn();
    renderControls({
      fabs: { links: true },
      linksOn: true,
      linkMode: 'liveness',
      onLinkMode,
      linkConfidence: 2,
    });
    // Links is now a section inside the Overlays group panel.
    fireEvent.click(screen.getByRole('button', { name: 'Overlays' }));
    expect(screen.getByRole('radio', { name: 'Liveness' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Advert paths' }));
    expect(onLinkMode).toHaveBeenCalledWith('advert');
    // Confidence group is hidden while mode is liveness.
    expect(screen.queryByRole('radio', { name: /1b\+/ })).not.toBeInTheDocument();
  });

  it('hides the link sub-options while links are disabled', () => {
    renderControls({ fabs: { links: true }, linksOn: false, linkMode: 'advert' });
    fireEvent.click(screen.getByRole('button', { name: 'Overlays' }));
    expect(screen.getByRole('checkbox', { name: /links/i })).not.toBeChecked();
    expect(screen.queryByRole('radio', { name: 'Liveness' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /1b\+/ })).not.toBeInTheDocument();
  });

  it('reports a trail fade-out preset from the size & colors panel', () => {
    const onArcFadeMs = vi.fn();
    renderControls({ fabs: { nodeSize: true }, arcFadeMs: 900_000, onArcFadeMs });
    fireEvent.click(screen.getByRole('button', { name: 'Size & colors' }));
    expect(screen.getByText(/Trail fade-out: 15 min/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Trail fade-out'), { target: { value: '0' } });
    expect(onArcFadeMs).toHaveBeenCalledWith(1_000);
  });

  it('renders the confidence radios when link mode is advert', () => {
    renderControls({
      fabs: { links: true },
      linksOn: true,
      linkMode: 'advert',
      linkConfidence: 2,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Overlays' }));
    expect(screen.getByRole('radio', { name: /1b\+/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /3b/ })).toBeInTheDocument();
  });

  it('pins the legend from the Display group and can close it', () => {
    renderControls();
    fireEvent.click(screen.getByRole('button', { name: 'Display' }));
    // The Legend section offers a pin control.
    fireEvent.click(screen.getByRole('button', { name: /keep legend on screen/i }));
    // Pinned card is shown with a close (unpin) control.
    const close = screen.getByRole('button', { name: /close pinned legend/i });
    expect(close).toBeInTheDocument();
    // First placed beside the panel (rail 56 px + 8 + 224 px panel + 8), not on it.
    expect(close.closest('.z-map-popover')).toHaveStyle({ left: '296px', top: '8px' });
    fireEvent.click(close);
    expect(screen.queryByRole('button', { name: /close pinned legend/i })).not.toBeInTheDocument();
  });

  it('remembers a pinned legend across remounts', () => {
    const first = renderControls();
    fireEvent.click(screen.getByRole('button', { name: 'Display' }));
    fireEvent.click(screen.getByRole('button', { name: /keep legend on screen/i }));
    first.unmount();
    renderControls();
    expect(screen.getByRole('button', { name: /close pinned legend/i })).toBeInTheDocument();
  });

  it('opens a bottom sheet instead of an anchored panel on compact viewports', () => {
    mockCompact.mockReturnValue(true);
    renderControls();
    fireEvent.click(screen.getByRole('button', { name: 'Display' }));
    // shadcn Sheet renders a Radix dialog.
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    // The basemap options render inside it.
    expect(screen.getByText('OpenFreeMap Positron')).toBeInTheDocument();
  });

  it('reports a per-role node colour change from the node-size panel', () => {
    const onRoleColorChange = vi.fn();
    renderControls({ fabs: { nodeSize: true }, onRoleColorChange });
    fireEvent.click(screen.getByRole('button', { name: 'Size & colors' }));
    const clientColor = screen.getByLabelText('Color for Client') as HTMLInputElement;
    fireEvent.input(clientColor, { target: { value: '#ff0000' } });
    // CONTACT_TYPE_CLIENT === 1
    expect(onRoleColorChange).toHaveBeenCalledWith(1, '#ff0000');
  });

  it('reports a reset of the node colours', () => {
    const onResetRoleColors = vi.fn();
    renderControls({ fabs: { nodeSize: true }, onRoleColorChange: vi.fn(), onResetRoleColors });
    fireEvent.click(screen.getByRole('button', { name: 'Size & colors' }));
    fireEvent.click(screen.getByRole('button', { name: /reset/i }));
    expect(onResetRoleColors).toHaveBeenCalledTimes(1);
  });

  it('omits the colour pickers when no colour handler is provided', () => {
    renderControls({ fabs: { nodeSize: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Size & colors' }));
    expect(screen.queryByLabelText('Color for Client')).not.toBeInTheDocument();
  });

  it('renders the telemetry overlay toggle in Overlays and reports toggling', () => {
    const onToggleTelemetry = vi.fn();
    renderControls({ fabs: { telemetry: true }, telemetryOn: false, onToggleTelemetry });
    fireEvent.click(screen.getByRole('button', { name: 'Overlays' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /telemetry/i }));
    expect(onToggleTelemetry).toHaveBeenCalledWith(true);
  });

  it('renders the label-mode radios and reports a selection', () => {
    const onLabelMode = vi.fn();
    renderControls({ fabs: { labelMode: true }, labelMode: 'off', onLabelMode });
    fireEvent.click(screen.getByRole('button', { name: 'Display' }));
    expect(screen.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: 'ID tag' }));
    expect(onLabelMode).toHaveBeenCalledWith('tag');
    fireEvent.click(screen.getByRole('radio', { name: 'Name' }));
    expect(onLabelMode).toHaveBeenCalledWith('name');
  });

  it('reports a max link distance and clears it back to no limit', () => {
    const onLinkMaxKm = vi.fn();
    renderControls({ fabs: { links: true }, linksOn: true, linkMaxKm: 150, onLinkMaxKm });
    fireEvent.click(screen.getByRole('button', { name: 'Overlays' }));
    const input = screen.getByLabelText('Max link distance (km)');
    expect(input).toHaveValue(150);
    fireEvent.change(input, { target: { value: '75' } });
    expect(onLinkMaxKm).toHaveBeenLastCalledWith(75);
    fireEvent.change(input, { target: { value: '' } });
    expect(onLinkMaxKm).toHaveBeenLastCalledWith(0);
  });

  it('shows an empty max link distance when there is no limit', () => {
    renderControls({ fabs: { links: true }, linksOn: true, linkMaxKm: 0, onLinkMaxKm: vi.fn() });
    fireEvent.click(screen.getByRole('button', { name: 'Overlays' }));
    expect(screen.getByLabelText('Max link distance (km)')).toHaveValue(null);
  });

  it('hides the max link distance while links are disabled', () => {
    renderControls({ fabs: { links: true }, linksOn: false, onLinkMaxKm: vi.fn() });
    fireEvent.click(screen.getByRole('button', { name: 'Overlays' }));
    expect(screen.queryByLabelText('Max link distance (km)')).not.toBeInTheDocument();
  });

  it('renders a fullscreen FAB that toggles and reflects the state', () => {
    const onToggleFullscreen = vi.fn();
    const { rerender } = renderControls({ fabs: { fullscreen: true }, onToggleFullscreen });
    const enter = screen.getByRole('button', { name: 'Fullscreen' });
    expect(enter).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(enter);
    expect(onToggleFullscreen).toHaveBeenCalledTimes(1);
    rerender(
      <I18nProvider>
        <MapControls
          fabs={{ fullscreen: true }}
          fullscreen
          onToggleFullscreen={onToggleFullscreen}
        />
      </I18nProvider>
    );
    expect(screen.getByRole('button', { name: 'Exit fullscreen' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('omits the fullscreen FAB when the browser cannot go fullscreen', () => {
    renderControls({ fabs: { fullscreen: true } });
    expect(screen.queryByRole('button', { name: 'Fullscreen' })).not.toBeInTheDocument();
  });
});

describe('MapControls traffic link mode', () => {
  it('offers the traffic mode and shows confidence + link age panel for it', () => {
    const onLinkMode = vi.fn();
    renderControls({
      fabs: { links: true },
      linksOn: true,
      linkMode: 'traffic',
      onLinkMode,
      linkConfidence: 2,
      linkAgePanel: <div data-testid="link-age-panel" />,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Overlays' }));
    expect(screen.getByRole('radio', { name: 'All traffic' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    expect(screen.getByRole('radio', { name: /1b\+/ })).toBeInTheDocument();
    expect(screen.getByTestId('link-age-panel')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Liveness' }));
    expect(onLinkMode).toHaveBeenCalledWith('liveness');
  });

  it('hides the link age panel in liveness mode', () => {
    renderControls({
      fabs: { links: true },
      linksOn: true,
      linkMode: 'liveness',
      linkAgePanel: <div data-testid="link-age-panel" />,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Overlays' }));
    expect(screen.queryByTestId('link-age-panel')).not.toBeInTheDocument();
  });

  it('counts active filters on the Filters button and names them', () => {
    const extraFabs = [
      { id: 'since', label: 'Since: 30d', icon: null, panel: null, active: true },
      { id: 'roles', label: 'Node roles (3/4)', icon: null, panel: null, active: true },
      { id: 'heard', label: 'Heard by server: All', icon: null, panel: null, active: false },
    ];
    renderControls({ fabs: {}, extraFabs });
    const button = screen.getByRole('button', {
      name: 'Filters, 2 active: Since: 30d, Node roles (3/4)',
    });
    expect(button).toHaveAttribute('title', 'Filters, 2 active: Since: 30d, Node roles (3/4)');
    expect(screen.getByTestId('map-fab-badge-filters')).toHaveTextContent('2');
  });

  it('shows no badge while every filter is at its default', () => {
    const extraFabs = [{ id: 'since', label: 'Since: 7d', icon: null, panel: null }];
    renderControls({ fabs: {}, extraFabs });
    expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
    expect(screen.queryByTestId('map-fab-badge-filters')).not.toBeInTheDocument();
  });

  it('lists up to 8 search matches, counts the rest and reports a pick', () => {
    const matches = Array.from({ length: 10 }, (_, i) => ({
      key: `k${i}`,
      name: `Rpt ${i}`,
      hidden: false,
    }));
    const onSearchPick = vi.fn();
    renderControls({
      fabs: { search: true },
      onSearch: () => ({ matches, flown: false }),
      onSearchPick,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    const input = screen.getByRole('searchbox', { name: 'Search' });
    fireEvent.change(input, { target: { value: 'rpt' } });
    fireEvent.submit(input.closest('form')!);
    expect(screen.getByRole('status')).toHaveTextContent('10 matching nodes');
    const list = screen.getByRole('list', { name: 'Search results' });
    expect(within(list).getAllByRole('button')).toHaveLength(8);
    expect(screen.getByText('2 more, type more of the name')).toBeInTheDocument();
    fireEvent.click(within(list).getByRole('button', { name: 'Rpt 3' }));
    expect(onSearchPick).toHaveBeenCalledWith('k3', false);
  });

  it('names the tilt button "3D view" and shows on/off with aria-pressed', () => {
    const onToggleTilt = vi.fn();
    renderControls({ fabs: { tilt: true }, tilt3D: false, onToggleTilt });
    const button = screen.getByRole('button', { name: '3D view' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(button);
    expect(onToggleTilt).toHaveBeenCalledWith(true);
  });

  it('says to zoom in when buildings cannot show at this zoom', () => {
    const { unmount } = renderControls({ fabs: { buildings: true }, buildings: true });
    expect(screen.getByRole('button', { name: '3D buildings' })).not.toHaveClass('opacity-60');
    unmount();
    renderControls({ fabs: { buildings: true }, buildings: true, buildingsBelowZoom: true });
    const button = screen.getByRole('button', { name: '3D buildings (zoom in to see them)' });
    expect(button).toHaveClass('opacity-60');
    expect(button).toHaveAttribute('aria-pressed', 'true');
  });

  describe('closing the desktop panel', () => {
    const openDisplay = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Display' }));
      expect(screen.getByTestId('map-panel')).toBeInTheDocument();
    };

    it('closes on Escape and puts focus back on its rail button', () => {
      renderControls();
      openDisplay();
      fireEvent.keyDown(screen.getByLabelText('Basemap'), { key: 'Escape' });
      expect(screen.queryByTestId('map-panel')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Display' })).toHaveFocus();
    });

    it('closes from the close button in its header', () => {
      renderControls();
      openDisplay();
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(screen.queryByTestId('map-panel')).not.toBeInTheDocument();
    });

    it('stays open when a dialog above the map already handled the Escape', () => {
      renderControls();
      openDisplay();
      const event = new KeyboardEvent('keydown', {
        key: 'Escape',
        bubbles: true,
        cancelable: true,
      });
      event.preventDefault();
      document.body.dispatchEvent(event);
      expect(screen.getByTestId('map-panel')).toBeInTheDocument();
    });

    it('leaves the panel open when Escape closes a dialog opened over the map', () => {
      render(
        <Dialog open onOpenChange={() => {}}>
          <DialogContent>
            <DialogTitle>Details</DialogTitle>
            <DialogDescription>node</DialogDescription>
          </DialogContent>
        </Dialog>
      );
      renderControls();
      openDisplay();
      fireEvent.keyDown(screen.getByRole('dialog', { name: 'Details' }), { key: 'Escape' });
      expect(screen.getByTestId('map-panel')).toBeInTheDocument();
    });

    it('stays open on a press outside the map canvas (popup, playback bar)', () => {
      renderControls();
      openDisplay();
      fireEvent.mouseDown(document.body);
      fireEvent.click(document.body);
      expect(screen.getByTestId('map-panel')).toBeInTheDocument();
    });

    it('closes on a click on the map and stops listening once closed', () => {
      const handlers: Record<string, () => void> = {};
      const map = {
        on: vi.fn((ev: string, cb: () => void) => (handlers[ev] = cb)),
        off: vi.fn(),
      };
      renderControls({ mapRef: { current: map as never } });
      openDisplay();
      expect(map.on).toHaveBeenCalledWith('click', expect.any(Function));
      act(() => handlers.click());
      expect(screen.queryByTestId('map-panel')).not.toBeInTheDocument();
      expect(map.off).toHaveBeenCalledWith('click', handlers.click);
    });
  });
});

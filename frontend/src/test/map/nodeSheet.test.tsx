import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

import { NodeMapPopup, type NodeMapPopupProps } from '../../map/NodeMapPopup';
import { NodeSheet } from '../../map/NodeSheet';
import { MAP_PREFS_KEY } from '../../map/mapPrefs';
import { translate, type Catalog } from '../../i18n';
import en from '../../i18n/locales/en.json';
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
  type Contact,
} from '../../types';
import { savedMapPref } from '../mapPrefsTestUtils';

const t = (key: string, params?: Record<string, string | number>) =>
  translate({ en: en as Catalog, nl: {}, de: {} }, 'en', key, params);
const NOW = 1_800_000_000;

const contact = (over: Partial<Contact>): Contact => ({
  public_key: 'aa11',
  name: 'Node A',
  type: CONTACT_TYPE_CLIENT,
  flags: 0,
  direct_path: null,
  direct_path_len: -1,
  direct_path_hash_mode: 0,
  last_advert: null,
  lat: 52.9,
  lon: 4.75,
  last_seen: NOW - 240,
  on_radio: false,
  favorite: false,
  radio_policy: 'auto',
  last_contacted: null,
  last_read_at: null,
  first_seen: null,
  ...over,
});

const nodeProps = (over: Partial<Contact> = {}): NodeMapPopupProps => ({
  t,
  contact: contact(over),
  nowSec: NOW,
  roleColor: '#123456',
  selfLatLon: [52.8, 4.7],
  distanceUnit: 'metric',
  coordinateFormat: 'decimal',
  linkCount: 3,
  triangulateUrl: 'https://example.test/',
  onOpenChat: vi.fn(),
  onOpenDetails: vi.fn(),
  onOpenOwner: vi.fn(),
  onOrbit: vi.fn(),
  onFlyover: vi.fn(),
  onLineOfSight: vi.fn(),
  onReachForecast: vi.fn(),
  onLinkWalk: vi.fn(),
});

/** The sheet as MapView hosts it: gone once closed, on a root with a canvas. */
function Host({ node, card = false }: { node: NodeMapPopupProps; card?: boolean }) {
  const [shown, setShown] = useState(true);
  return (
    <div data-testid="map-root">
      <canvas className="maplibregl-canvas" tabIndex={0} />
      {card && <section data-slot="map-card" />}
      {shown && <NodeSheet {...node} playbackBar={null} onClose={() => setShown(false)} />}
    </div>
  );
}

const sheet = () => screen.getByTestId('node-sheet');
const toggle = () => sheet().querySelector<HTMLElement>('[data-slot="node-sheet-toggle"]')!;
const actionNames = () => {
  fireEvent.click(screen.getByRole('button', { name: 'More actions for this node' }));
  const names = [
    ...screen.getAllByRole('button').map((b) => b.textContent?.trim()),
    ...screen.getAllByRole('menuitem').map((b) => b.textContent),
  ];
  return names.filter(Boolean);
};

beforeEach(() => localStorage.clear());

describe('NodeSheet', () => {
  it('starts folded: one row with the role dot, name, status, Details and close', () => {
    const node = nodeProps({ favorite: true });
    render(<Host node={node} />);
    expect(screen.getByRole('region', { name: 'Node A' })).toBe(sheet());
    expect(sheet()).toHaveAttribute('data-state', 'folded');
    expect(sheet().querySelector('[data-slot="node-sheet-role"]')).toHaveStyle({
      backgroundColor: '#123456',
    });
    expect(toggle()).toHaveTextContent('Client');
    expect(toggle()).toHaveTextContent('heard 4 min ago');
    expect(screen.getByLabelText('Favorite')).toBeInTheDocument();
    expect(screen.queryByText('Reported location')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(node.onOpenDetails).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('node-sheet')).toBeNull();
  });

  it('remembers whether it was opened or folded', () => {
    const { unmount } = render(<Host node={nodeProps()} />);
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(toggle().getAttribute('aria-controls')!)).not.toBeNull();
    expect(screen.getByText('Reported location')).toBeInTheDocument();
    expect(savedMapPref('node-sheet-open')).toBe(true);
    unmount();
    render(<Host node={nodeProps()} />);
    expect(sheet()).toHaveAttribute('data-state', 'open');
  });

  it.each([
    ['client', CONTACT_TYPE_CLIENT],
    ['repeater', CONTACT_TYPE_REPEATER],
    ['room', CONTACT_TYPE_ROOM],
    ['sensor', CONTACT_TYPE_SENSOR],
  ])('opened, a %s has the facts and actions of its popup', (_name, type) => {
    const node = nodeProps({ type, name: 'Node A' });
    const popup = render(<NodeMapPopup {...node} />);
    const chatInName = screen.getByTitle('Open conversation with Node A');
    expect(chatInName).toBeInTheDocument();
    const popupText = popup.container.textContent!;
    const popupActions = actionNames().filter((n) => n !== 'Node A');
    popup.unmount();

    localStorage.setItem(
      MAP_PREFS_KEY,
      JSON.stringify({ v: 1, prefs: { 'node-sheet-open': true } })
    );
    render(<Host node={node} />);
    const facts = document.querySelector('[data-slot="node-sheet-body"] > div')!;
    expect(facts.textContent!.length).toBeGreaterThan(0);
    expect(popupText).toContain(facts.textContent);
    const sheetActions = actionNames();
    for (const action of popupActions) expect(sheetActions).toContain(action);
    // The name does not open the chat here, so a button does, for every type.
    const chat = within(sheet()).getByRole('button', {
      name: /^(Message|Open room|Open conversation)$/,
    });
    fireEvent.click(chat);
    expect(node.onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('takes the focus for every picked node and keeps its place in the page', () => {
    const { rerender } = render(<Host node={nodeProps()} />);
    const first = sheet();
    expect(first).toHaveFocus();
    document.querySelector('canvas')!.focus();
    rerender(<Host node={nodeProps({ public_key: 'bb22', name: 'Node B' })} />);
    expect(sheet()).toBe(first);
    expect(first).toHaveFocus();
    expect(first).toHaveAccessibleName('Node B');
    // An update of the same node leaves the focus alone.
    document.querySelector('canvas')!.focus();
    rerender(<Host node={nodeProps({ public_key: 'bb22', name: 'Node B', last_seen: NOW })} />);
    expect(document.querySelector('canvas')).toHaveFocus();
  });

  it('gives the focus back to the map when it closes around it', () => {
    render(<Host node={nodeProps()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(document.querySelector('canvas')).toHaveFocus();
  });

  it('Escape closes the menu first, then the sheet', () => {
    localStorage.setItem(
      MAP_PREFS_KEY,
      JSON.stringify({ v: 1, prefs: { 'node-sheet-open': true } })
    );
    render(<Host node={nodeProps()} />);
    const more = screen.getByRole('button', { name: 'More actions for this node' });
    fireEvent.click(more);
    fireEvent.keyDown(more, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.keyDown(more, { key: 'Escape' });
    expect(screen.queryByTestId('node-sheet')).toBeNull();
  });

  it('Escape outside the sheet leaves it to an open card, inside it is handled here', () => {
    render(<Host node={nodeProps()} card />);
    fireEvent.keyDown(document.querySelector('canvas')!, { key: 'Escape' });
    expect(sheet()).toBeInTheDocument();
    // fireEvent returns false when the event was marked as handled.
    expect(fireEvent.keyDown(toggle(), { key: 'Escape' })).toBe(false);
    expect(screen.queryByTestId('node-sheet')).toBeNull();
  });

  it('publishes its place on the map and takes it back', () => {
    render(<Host node={nodeProps()} />);
    const root = screen.getByTestId('map-root');
    expect(root.style.getPropertyValue('--node-sheet-bottom')).toBe('12px');
    expect(root.style.getPropertyValue('--node-sheet-top')).toBe('12px');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(root.style.getPropertyValue('--node-sheet-bottom')).toBe('');
    expect(root.style.getPropertyValue('--node-sheet-top')).toBe('');
  });
});

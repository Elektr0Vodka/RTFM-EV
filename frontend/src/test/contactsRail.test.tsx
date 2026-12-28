import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ContactsView } from '../components/contacts/ContactsView';
import { LIST_RAIL_QUERY, MOBILE_QUERY } from '../map/controls/breakpoints';
import type { AppSettings, Contact } from '../types';
import { setSavedListRail } from '../utils/listRailPreference';

const { scrollToIndex } = vi.hoisted(() => ({ scrollToIndex: vi.fn() }));
vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));
vi.mock('../api', () => ({ api: {} }));
// jsdom has no layout: mount the first rows only, like a window on the list.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count, estimateSize }: { count: number; estimateSize: () => number }) => ({
    getVirtualItems: () =>
      Array.from({ length: Math.min(count, 5) }, (_, index) => ({
        index,
        key: index,
        start: index * estimateSize(),
        size: estimateSize(),
      })),
    getTotalSize: () => count * estimateSize(),
    measure: () => {},
    scrollToIndex,
  }),
}));

const DAY = 86_400;
const now = Math.floor(Date.now() / 1000);

const contact = (i: number, over: Partial<Contact> = {}): Contact => ({
  public_key: i.toString(16).padStart(4, '0').padEnd(64, 'c'),
  name: `${String.fromCharCode(65 + (i % 20))} node ${i}`,
  type: (i % 2) + 1,
  flags: 0,
  direct_path: null,
  direct_path_len: -1,
  direct_path_hash_mode: 0,
  last_advert: null,
  lat: null,
  lon: null,
  // 20 never heard, the rest spread over half a year and none in the last month.
  last_seen: i < 20 ? null : now - (40 + i) * DAY,
  on_radio: false,
  favorite: false,
  radio_policy: 'auto',
  last_contacted: null,
  last_read_at: null,
  first_seen: null,
  ...over,
});
const contacts = Array.from({ length: 200 }, (_, i) => contact(i));

const settings = {
  blocked_keys: [],
  blocked_names: [],
  contact_groups: [],
} as unknown as AppSettings;

const noop = vi.fn();
const view = (list: Contact[] = contacts) => (
  <ContactsView
    contacts={list}
    appSettings={settings}
    onSaveAppSettings={noop}
    onToggleBlockedKey={noop}
    onToggleBlockedName={noop}
    onVisibilityPolicyChanged={noop}
    onContactsDeleted={noop}
    onRefreshContacts={noop}
    onOpenContact={noop}
    onAddContact={noop}
    onImportLink={noop}
  />
);

let matching: Set<string>;
const realMatchMedia = globalThis.matchMedia;

const strip = () => document.querySelector('[data-slot="list-rail-strip"]');
const rail = () => screen.getByRole('navigation', { name: 'Jump in the list' });
const names = () =>
  within(rail())
    .getAllByRole('button')
    .map((b) => b.getAttribute('aria-label')!);
const total = () => names().reduce((sum, n) => sum + Number(/(\d+) contacts?$/.exec(n)![1]), 0);

beforeEach(() => {
  scrollToIndex.mockClear();
  localStorage.clear();
  matching = new Set([LIST_RAIL_QUERY]);
  globalThis.matchMedia = ((query: string) => ({
    matches: matching.has(query),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof globalThis.matchMedia;
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
});
afterEach(() => {
  vi.restoreAllMocks();
  globalThis.matchMedia = realMatchMedia;
});

describe('Contact Manager jump rail', () => {
  it('follows the sort and its direction', () => {
    render(view());
    expect(names().slice(-1)[0]).toBe('Never, 20 contacts');
    expect(total()).toBe(200);
    fireEvent.click(screen.getByRole('button', { name: 'Name' }));
    expect(names()[0]).toMatch(/^A, /);
    expect(names().slice(-1)[0]).toMatch(/^T, /);
    expect(total()).toBe(200);
    fireEvent.click(screen.getByRole('button', { name: 'Name' }));
    expect(names()[0]).toMatch(/^T, /);
  });

  it('follows a filter and a search', () => {
    render(view());
    fireEvent.change(screen.getByRole('combobox', { name: 'Type' }), { target: { value: '2' } });
    expect(total()).toBe(100);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'node 199' } });
    expect(strip()).not.toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Jump in the list' })).toBeNull();
  });

  it('jumps with a smooth scroll, at once with reduced motion', () => {
    render(view());
    const never = within(rail()).getByRole('button', { name: 'Never, 20 contacts' });
    fireEvent.click(never);
    expect(scrollToIndex).toHaveBeenLastCalledWith(180, { align: 'start', behavior: 'smooth' });
    matching.add('(prefers-reduced-motion: reduce)');
    fireEvent.click(never);
    expect(scrollToIndex).toHaveBeenLastCalledWith(180, { align: 'start', behavior: 'auto' });
  });

  it('starts a long jump two screens from the group, so no empty rows fly by', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(200 * 40 + 36);
    render(view());
    const list = screen.getByRole('table');
    // Never starts at row 180 of 40 px.
    fireEvent.click(within(rail()).getByRole('button', { name: 'Never, 20 contacts' }));
    expect(list.scrollTop).toBe(180 * 40 - 2 * 600);
    // From below: the first group is at 0.
    fireEvent.click(within(rail()).getAllByRole('button')[0]);
    expect(list.scrollTop).toBe(2 * 600);
    expect(scrollToIndex).toHaveBeenLastCalledWith(0, { align: 'start', behavior: 'smooth' });
    // Near enough: only the smooth scroll moves it.
    list.scrollTop = 1000;
    fireEvent.click(within(rail()).getAllByRole('button')[0]);
    expect(list.scrollTop).toBe(1000);
  });

  it('jumps to where a group is after the list changed order', () => {
    const { rerender } = render(view());
    // Two contacts that were never heard are heard now.
    rerender(view(contacts.map((c, i) => (i < 2 ? { ...c, last_seen: now } : c))));
    expect(names()[0]).toBe('Today, 2 contacts');
    fireEvent.click(within(rail()).getByRole('button', { name: 'Never, 18 contacts' }));
    expect(scrollToIndex).toHaveBeenLastCalledWith(182, { align: 'start', behavior: 'smooth' });
  });

  it('leaves the ticked contacts alone', () => {
    render(view());
    const box = screen.getAllByRole('checkbox', { name: /^Select [A-T] node/ })[0];
    fireEvent.click(box);
    fireEvent.click(within(rail()).getAllByRole('button')[2]);
    expect(box).toBeChecked();
    expect(screen.getByText('1 selected')).toBeInTheDocument();
  });

  it('goes away with the switch, and comes back', () => {
    render(view());
    act(() => setSavedListRail(false));
    expect(strip()).toBeNull();
    act(() => setSavedListRail(true));
    expect(strip()).not.toBeNull();
  });

  it('is not there on a touch screen or in the card layout', () => {
    matching = new Set();
    const { unmount } = render(view());
    expect(strip()).toBeNull();
    unmount();
    matching = new Set([LIST_RAIL_QUERY, MOBILE_QUERY]);
    render(view());
    expect(strip()).toBeNull();
  });
});

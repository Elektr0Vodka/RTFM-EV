/** The Blocked pill of the sidebar's Contacts section (#645). */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Sidebar } from '../components/Sidebar';
import { useLeaveBlockedFilter } from '../hooks/useLeaveBlockedFilter';
import {
  resetViewpointStore,
  setViewpoint,
  applyViewpointOverview,
} from '../stores/viewpointStore';
import { CONTACT_TYPE_REPEATER, type Contact } from '../types';
import { takeBlockedViewRequest } from '../utils/blockedViewNavigation';
import { getStateKey } from '../utils/conversationState';
import { loadContactPill, saveContactPill } from '../utils/contactPillPreference';
import {
  INACTIVE_TEMP_RADIO,
  setContactSightings,
  setCurrentRadioStamp,
  setTempRadioState,
} from '../utils/tempRadio';
import { SHED, lanOverview } from './viewpointFixtures';

const ALICE = '11'.repeat(32);
const BOB = '22'.repeat(32);
const RELAY = '33'.repeat(32);
const DAVE = '44'.repeat(32);

function contact(
  public_key: string,
  name: string,
  type = 1,
  extra: Partial<Contact> = {}
): Contact {
  return {
    public_key,
    name,
    type,
    flags: 0,
    direct_path: null,
    direct_path_len: -1,
    direct_path_hash_mode: 0,
    last_advert: null,
    lat: null,
    lon: null,
    last_seen: null,
    on_radio: false,
    favorite: false,
    radio_policy: 'auto',
    last_contacted: null,
    last_read_at: null,
    first_seen: null,
    ...extra,
  };
}

const contacts = [
  contact(ALICE, 'Alice'),
  // Stored with a no-break space; blocked by the name as typed.
  contact(BOB, 'Bob\u00a0Smith'),
  contact(RELAY, 'Relay', CONTACT_TYPE_REPEATER),
  contact(DAVE, 'Dave', 1, { favorite: true }),
];

// Relay by key, Bob by name, Dave by both (a favorite), one entry for nobody.
const blockedKeys = [RELAY, DAVE];
const blockedNames = ['Bob Smith', 'Dave', 'Ghost'];

type Props = ComponentProps<typeof Sidebar>;

function sidebarProps(extra: Partial<Props> = {}): Props {
  return {
    contacts,
    channels: [],
    activeConversation: null,
    onSelectConversation: vi.fn(),
    onNewMessage: vi.fn(),
    lastMessageTimes: {},
    unreadCounts: {},
    mentions: {},
    showCracker: false,
    crackerRunning: false,
    onToggleCracker: vi.fn(),
    onMarkAllRead: vi.fn(),
    isConversationNotificationsEnabled: () => false,
    blockedKeys,
    blockedNames,
    ...extra,
  };
}

const renderSidebar = (extra: Partial<Props> = {}) => {
  const props = sidebarProps(extra);
  const view = render(<Sidebar {...props} />);
  return { ...view, props };
};

const pill = (name: string) => screen.queryByRole('radio', { name: new RegExp(`^${name}`) });
const choose = (name: string) => fireEvent.click(pill(name)!);
const rowNames = () =>
  // The name only, without the radio setting chips behind it.
  [...document.querySelectorAll<HTMLElement>('[role="button"] .name')].map(
    (el) => el.firstChild?.textContent
  );
const contactsHeading = () =>
  screen.getByRole('heading', { name: 'Contacts' }).closest<HTMLElement>('.sidebar-heading-1')!;
const search = (value: string) =>
  fireEvent.change(screen.getByLabelText('Search conversations'), { target: { value } });

beforeEach(() => {
  localStorage.clear();
  takeBlockedViewRequest();
  resetViewpointStore();
  act(() => {
    setTempRadioState(INACTIVE_TEMP_RADIO);
    setCurrentRadioStamp(null);
    setContactSightings({});
  });
});
afterEach(() => act(resetViewpointStore));

describe('the Blocked pill', () => {
  it('is absent while nothing that is stored is blocked', () => {
    renderSidebar({ blockedKeys: [], blockedNames: ['Ghost'] });
    expect(pill('Blocked')).toBeNull();
  });

  it('replaces the Blocked row, with the count of blocked contacts', () => {
    renderSidebar();
    expect(screen.queryByRole('button', { name: /^Blocked \(/ })).toBeNull();
    expect(pill('Blocked')).toHaveTextContent('Blocked3');
    expect(pill('All')).toHaveTextContent('All1');
  });

  it('lists the blocked contacts under a heading per node type', () => {
    renderSidebar();
    expect(rowNames()).toEqual(['Alice']);
    choose('Blocked');
    // A favorite is blocked away from Favorites too, so it is listed here.
    expect(rowNames()).toEqual(['Bob\u00a0Smith', 'Dave', 'Relay']);
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(['Companions', 'Repeaters']);
    // The header of the section counts what it lists, like with any pill.
    expect(within(contactsHeading()).getByLabelText('3 total')).toBeInTheDocument();
    expect(loadContactPill()).toBe('blocked');
  });

  it('folds its own type headings, apart from the All view', () => {
    renderSidebar({ contacts: [...contacts, contact('55'.repeat(32), 'Mast', 2)] });
    choose('Blocked');
    fireEvent.click(screen.getByRole('button', { name: 'Repeaters' }));
    expect(rowNames()).not.toContain('Relay');
    choose('All');
    expect(rowNames()).toContain('Mast');
  });

  it('shows without any other pill, and when every contact is blocked', () => {
    renderSidebar({ contacts: [contacts[0], contacts[2]] });
    expect(pill('Blocked')).toHaveTextContent('Blocked1');
    // One type besides Blocked: the row would not show on its own.
    expect(pill('Companions')).not.toBeNull();
  });

  it('keeps the section and its pill when every contact is blocked', () => {
    renderSidebar({ contacts: [contacts[2]] });
    expect(pill('All')).toHaveTextContent('All0');
    expect(pill('Blocked')).toHaveTextContent('Blocked1');
    expect(screen.queryByText('No conversations yet')).toBeNull();
    choose('Blocked');
    expect(rowNames()).toEqual(['Relay']);
  });

  it('opens the page of a blocked contact, as a normal row does', () => {
    const { props } = renderSidebar();
    choose('Blocked');
    fireEvent.click(screen.getByText('Relay'));
    expect(props.onSelectConversation).toHaveBeenCalledWith({
      type: 'contact',
      id: RELAY,
      name: 'Relay',
    });
  });

  it('shows no unread count, new mark or bell for a blocked contact', () => {
    const unread = {
      [getStateKey('contact', BOB)]: 4,
      [getStateKey('contact', ALICE)]: 2,
    };
    renderSidebar({
      unreadCounts: unread,
      mentions: { [getStateKey('contact', BOB)]: true },
      isConversationNotificationsEnabled: () => true,
    });
    choose('Blocked');
    expect(screen.queryByLabelText(/unread messages?$/)).toBeNull();
    expect(screen.queryByLabelText('Notifications enabled')).toBeNull();
    expect(screen.queryByLabelText('New')).toBeNull();
    const heading = within(contactsHeading());
    expect(heading.queryByLabelText(/unread$/)).toBeNull();
    expect(heading.queryByLabelText(/new$/)).toBeNull();
    expect(heading.queryByRole('button', { name: 'Mark section read and seen' })).toBeNull();
  });

  it('does not count a blocked contact as new', () => {
    const view = renderSidebar({ contacts: [contacts[0]], blockedKeys: [], blockedNames: [] });
    view.rerender(<Sidebar {...sidebarProps()} />);
    choose('Blocked');
    expect(screen.queryByLabelText('New')).toBeNull();
    expect(within(contactsHeading()).queryByLabelText(/new$/)).toBeNull();
  });

  it('searches the blocked list, and the other pills leave blocked contacts out', () => {
    renderSidebar();
    search('rel');
    expect(pill('Blocked')).toHaveTextContent('Blocked1');
    expect(rowNames()).toEqual([]);
    // The pill says there is a match, so no "nothing found" under it.
    expect(screen.queryByText('No matches found')).toBeNull();
    choose('Blocked');
    expect(rowNames()).toEqual(['Relay']);
    search('zzz');
    expect(screen.getByText('No matches found')).toBeInTheDocument();
  });

  it('follows the Heard on filter', () => {
    const SF7 = { freq: 869.618, bw: 62.5, sf: 7, cr: 8, first_seen: 1, last_seen: 2 };
    act(() => {
      setCurrentRadioStamp({ freq: 869.618, bw: 62.5, sf: 7, cr: 8 });
      setContactSightings({ [BOB]: [SF7], [DAVE]: [{ ...SF7, sf: 8 }] });
    });
    renderSidebar();
    // Only Alice is listed under All, heard on one setting: no filter.
    expect(screen.queryByLabelText('Heard on')).toBeNull();
    choose('Blocked');
    fireEvent.change(screen.getByLabelText('Heard on'), { target: { value: '8' } });
    expect(rowNames()).toEqual(['Dave']);
    expect(pill('Blocked')).toHaveTextContent('Blocked3');
    expect(within(contactsHeading()).getByLabelText('1 total')).toBeInTheDocument();
    choose('All');
    expect(rowNames()).toEqual(['Alice']);
  });

  it('sorts the blocked list with the section', () => {
    renderSidebar({
      contacts: [
        contact(BOB, 'Bob Smith', 1, { last_seen: 100 }),
        contact(DAVE, 'Dave', 1, { last_seen: 900 }),
      ],
      // A left-over unread count does not float a blocked contact up.
      unreadCounts: { [getStateKey('contact', DAVE)]: 2 },
    });
    choose('Blocked');
    expect(rowNames()).toEqual(['Dave', 'Bob Smith']);
    fireEvent.click(screen.getByRole('button', { name: /^Sort Contacts/ }));
    expect(rowNames()).toEqual(['Bob Smith', 'Dave']);
  });

  it('keeps a short way to the Contact Manager under the list', () => {
    const { props } = renderSidebar();
    expect(screen.queryByTestId('sidebar-blocked-manage')).toBeNull();
    choose('Blocked');
    const link = screen.getByTestId('sidebar-blocked-manage');
    expect(link).toHaveTextContent('1 block without a contact: see Contact Manager');
    fireEvent.click(link);
    expect(props.onSelectConversation).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'contacts', id: 'contacts' })
    );
    expect(takeBlockedViewRequest()).toBe(true);
  });

  it('names the Contact Manager when every block has its contact', () => {
    renderSidebar({ blockedNames: ['Bob Smith'] });
    choose('Blocked');
    expect(screen.getByTestId('sidebar-blocked-manage')).toHaveTextContent(
      'Manage in Contact Manager'
    );
  });

  it('goes with the Contacts section when that is hidden', () => {
    saveContactPill('blocked');
    renderSidebar({ sidebarHidden: { sections: ['contacts'], tools: [], favorites: [] } });
    expect(screen.queryByRole('radio', { name: /^Blocked/ })).toBeNull();
  });

  it('is not there under an observer viewpoint, and comes back after', () => {
    saveContactPill('blocked');
    act(() => {
      applyViewpointOverview(lanOverview());
      setViewpoint({ kind: 'observer', key: SHED });
    });
    renderSidebar();
    expect(pill('Blocked')).toBeNull();
    act(resetViewpointStore);
    expect(pill('Blocked')).toHaveAttribute('aria-checked', 'true');
    expect(rowNames()).toContain('Relay');
  });
});

function WithReset(props: Props) {
  useLeaveBlockedFilter(props.contacts, props.blockedKeys!, props.blockedNames!);
  return <Sidebar {...props} />;
}

describe('unblocking the last contact', () => {
  it('goes back to All, and stays there when something is blocked again', () => {
    const props = sidebarProps();
    const view = render(<WithReset {...props} />);
    choose('Blocked');
    view.rerender(<WithReset {...props} blockedKeys={[]} blockedNames={[]} />);
    expect(pill('All')).toHaveAttribute('aria-checked', 'true');
    expect(pill('Blocked')).toBeNull();
    expect(loadContactPill()).toBe('all');
    view.rerender(<WithReset {...props} />);
    expect(pill('All')).toHaveAttribute('aria-checked', 'true');
  });

  it('keeps a remembered Blocked choice while the lists are still loading', () => {
    saveContactPill('blocked');
    const view = render(<WithReset {...sidebarProps({ blockedKeys: [], blockedNames: [] })} />);
    view.rerender(<WithReset {...sidebarProps()} />);
    expect(pill('Blocked')).toHaveAttribute('aria-checked', 'true');
  });
});

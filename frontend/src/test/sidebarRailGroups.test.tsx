import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Sidebar } from '../components/Sidebar';
import { CollapsedSidebarSettings } from '../components/settings/CollapsedSidebarSettings';
import { findAnchorElement, railGroupAnchor, toolAnchor } from '../buddy/buddyAnchors';
import { buddyTourTextKey, BUDDY_TOUR_STEPS } from '../buddy/buddyTourSteps';
import { NAV_GROUP_ICONS, PAGE_LIST } from '../navigation/pageRegistry';
import type { Channel, Contact, Conversation } from '../types';
import { getStateKey } from '../utils/conversationState';
import { getSavedRailToolsMode, setSavedRailToolsMode } from '../utils/railToolsPreference';

const bravo = { key: 'B'.repeat(32), name: 'Bravo' } as Channel;
const alice = { public_key: 'ab'.repeat(32), name: 'Alice', type: 1 } as Contact;

interface Options {
  channels?: Channel[];
  contacts?: Contact[];
  unreadCounts?: Record<string, number>;
  mentions?: Record<string, boolean>;
  activeConversation?: Conversation | null;
  sidebarToolOrder?: string[];
  hiddenTools?: string[];
  spamGuardEnabled?: boolean;
  showCracker?: boolean;
  crackerRunning?: boolean;
  forceExpanded?: boolean;
  onOpenChats?: () => void;
}

function renderRail(options: Options = {}) {
  const onSelectConversation = vi.fn();
  const onToggleCracker = vi.fn();
  render(
    <Sidebar
      contacts={options.contacts ?? []}
      channels={options.channels ?? []}
      activeConversation={options.activeConversation ?? null}
      onSelectConversation={onSelectConversation}
      onNewMessage={vi.fn()}
      lastMessageTimes={{}}
      unreadCounts={options.unreadCounts ?? {}}
      mentions={options.mentions ?? {}}
      showCracker={options.showCracker ?? false}
      crackerRunning={options.crackerRunning ?? false}
      onToggleCracker={onToggleCracker}
      onMarkAllRead={vi.fn()}
      spamGuardEnabled={options.spamGuardEnabled}
      sidebarToolOrder={options.sidebarToolOrder}
      sidebarHidden={{ sections: [], tools: options.hiddenTools ?? [], favorites: [] }}
      forceExpanded={options.forceExpanded}
      onOpenChats={options.onOpenChats}
    />
  );
  return { onSelectConversation, onToggleCracker };
}

const groupIcons = () => screen.getAllByRole('button').filter((b) => b.ariaHasPopup === 'menu');
const groupNames = () => groupIcons().map((b) => b.getAttribute('aria-label'));
const icon = (name: string) => screen.getByRole('button', { name });
const flyoutItems = () =>
  within(screen.getByRole('menu'))
    .getAllByRole('menuitem')
    .map((item) => item.textContent);
/** A mouse click; `fireEvent.click` alone counts as Enter or Space (detail 0). */
const mouseClick = (el: HTMLElement) => {
  fireEvent.mouseDown(el);
  fireEvent.click(el, { detail: 1 });
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('remoteterm-sidebar-rail-collapsed', 'true');
});

describe('collapsed sidebar: Groups', () => {
  it('shows one icon per group by default, with the group name', () => {
    renderRail();
    expect(groupNames()).toEqual([
      'Chat tools',
      'Map',
      'Monitor',
      'Packet tools',
      'Network and assets',
      'Library',
    ]);
    expect(icon('Monitor')).toHaveAttribute('title', 'Monitor');
    expect(screen.queryByRole('button', { name: 'Mesh Health' })).toBeNull();
  });

  it('gives every group an icon no page uses', () => {
    const icons = Object.values(NAV_GROUP_ICONS);
    expect(new Set(icons).size).toBe(icons.length);
    for (const page of PAGE_LIST) expect(icons).not.toContain(page.icon);
  });

  it('opens the tools of a group on a click, under its name, and opens the chosen one', () => {
    const { onSelectConversation } = renderRail();
    mouseClick(icon('Packet tools'));
    const menu = screen.getByRole('menu', { name: 'Packet tools' });
    expect(flyoutItems()).toEqual(['Packets', 'Trace', 'Mesh Discovery']);

    // The panel is in <body>: a press inside it is not a press outside.
    mouseClick(within(menu).getByRole('menuitem', { name: 'Trace' }));
    expect(onSelectConversation).toHaveBeenCalledWith({
      type: 'trace',
      id: 'trace',
      name: 'Trace',
    });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes on a press outside and shows one menu at a time', () => {
    renderRail();
    mouseClick(icon('Packet tools'));
    mouseClick(icon('Library'));
    expect(screen.getByRole('menu', { name: 'Library' })).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('works with the keyboard', () => {
    const { onSelectConversation } = renderRail();
    const monitor = icon('Monitor');
    act(() => monitor.focus());

    fireEvent.click(monitor); // Enter or Space
    expect(screen.getByRole('menuitem', { name: 'My Node' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(screen.getByRole('menuitem', { name: 'Dashboards' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(monitor).toHaveFocus();

    fireEvent.keyDown(monitor, { key: 'ArrowRight' });
    expect(screen.getByRole('menuitem', { name: 'My Node' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(monitor).toHaveFocus();

    // Tab goes on from the icon, not from the end of <body>.
    fireEvent.keyDown(monitor, { key: 'ArrowDown' });
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(monitor).toHaveFocus();

    fireEvent.click(monitor);
    fireEvent.click(document.activeElement!);
    expect(onSelectConversation).toHaveBeenCalledWith(expect.objectContaining({ type: 'node' }));
    expect(monitor).toHaveFocus();
  });

  it('follows the order of groups and tools, and leaves hidden tools out', () => {
    renderRail({
      sidebarToolOrder: [
        'group:library',
        'group:map',
        'group:chat-tools',
        'group:monitor',
        'group:packets',
        'group:network',
        'group:protect',
        'trace',
        'raw',
        'mesh-discovery',
      ],
      hiddenTools: ['mesh-discovery', 'manual'],
    });
    expect(groupNames().slice(0, 3)).toEqual(['Library', 'Map', 'Chat tools']);
    mouseClick(icon('Packet tools'));
    expect(flyoutItems()).toEqual(['Trace', 'Packets']);
    mouseClick(icon('Library'));
    expect(flyoutItems()).not.toContain('User Guide');
  });

  it('leaves out a group whose tools are all hidden', () => {
    renderRail({ hiddenTools: ['raw', 'mesh-discovery', 'trace'] });
    expect(groupNames()).not.toContain('Packet tools');
  });

  it('opens the only visible tool of a group directly', () => {
    const { onSelectConversation } = renderRail({
      hiddenTools: ['raw', 'mesh-discovery'],
      spamGuardEnabled: true,
      activeConversation: { type: 'trace', id: 'trace', name: 'Trace' },
    });
    expect(icon('Trace')).toHaveAttribute('aria-current', 'page');
    expect(icon('Trace')).not.toHaveAttribute('aria-haspopup');
    fireEvent.click(icon('Spam Guard'));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onSelectConversation).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'spam-guard' })
    );
  });

  it.each([
    ['a page', { type: 'mesh-health', id: 'mesh-health', name: '' }, 'Mesh Health'],
    ['one dashboard', { type: 'dashboard', id: 'my-board', name: '' }, 'Dashboards'],
  ] as const)('marks the group and the tool of the open page: %s', (_, conversation, tool) => {
    renderRail({ activeConversation: conversation });
    expect(groupIcons().filter((b) => b.ariaCurrent === 'true')).toEqual([icon('Monitor')]);
    mouseClick(icon('Monitor'));
    const current = screen
      .getAllByRole('menuitem')
      .filter((item) => item.getAttribute('aria-current') === 'page');
    expect(current.map((item) => item.textContent)).toEqual([tool]);
  });

  it('rolls a running Channel Finder up to its group, and toggles it from the menu', () => {
    const { onToggleCracker } = renderRail({ crackerRunning: true, showCracker: true });
    const library = icon('Library, Channel Finder running');
    expect(within(library).getByTestId('rail-group-dot')).toBeInTheDocument();
    expect(screen.getAllByTestId('rail-group-dot')).toHaveLength(1);
    mouseClick(library);
    const item = screen.getByRole('menuitem', { name: /Hide Channel Finder.*running/ });
    mouseClick(item);
    expect(onToggleCracker).toHaveBeenCalledTimes(1);
  });

  it('shows no dot while the Channel Finder is idle', () => {
    renderRail();
    expect(screen.queryByTestId('rail-group-dot')).toBeNull();
  });

  it('keeps the Chats button above the groups', () => {
    const onOpenChats = vi.fn();
    renderRail({ onOpenChats });
    const chats = icon('Chats');
    expect(
      chats.compareDocumentPosition(icon('Chat tools')) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    fireEvent.click(chats);
    expect(onOpenChats).toHaveBeenCalled();
  });

  it.each([
    ['a mention', [bravo], { [getStateKey('channel', bravo.key)]: true }, true, ', mentions you'],
    ['a direct message', [], {}, true, ''],
    ['a channel message', [bravo], {}, false, ''],
  ] as const)('marks Chats for %s', (what, channels, mentions, red, suffix) => {
    const dm = what === 'a direct message';
    const key = dm ? getStateKey('contact', alice.public_key) : getStateKey('channel', bravo.key);
    renderRail({
      onOpenChats: vi.fn(),
      channels: [...channels],
      contacts: dm ? [alice] : [],
      unreadCounts: { [key]: 2 },
      mentions,
    });
    const chats = icon(`Chats, 2 unread messages${suffix}`);
    expect(
      within(chats).getByTestId('chats-entry-dot').classList.contains('bg-badge-mention')
    ).toBe(red);
  });

  it('does not change the phone drawer', () => {
    renderRail({ forceExpanded: true });
    expect(screen.getByLabelText('Search conversations')).toBeInTheDocument();
    expect(groupNames()).toEqual([]);
  });
});

describe('collapsed sidebar: Every tool', () => {
  it('shows one icon per tool', () => {
    setSavedRailToolsMode('tools');
    renderRail();
    expect(icon('Mesh Health')).toBeInTheDocument();
    expect(icon('Trace')).toBeInTheDocument();
    expect(groupNames()).toEqual([]);
  });

  it('is chosen in Settings and applies at once', () => {
    renderRail();
    render(<CollapsedSidebarSettings />);
    expect(icon('Groups')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(icon('Every tool'));
    expect(getSavedRailToolsMode()).toBe('tools');
    expect(icon('Mesh Health')).toBeInTheDocument();
    fireEvent.click(icon('Groups'));
    expect(getSavedRailToolsMode()).toBe('groups');
    expect(screen.queryByRole('button', { name: 'Mesh Health' })).toBeNull();
  });

  it('reads anything unknown as Groups', () => {
    localStorage.setItem('rtfm-sidebar-rail-tools', 'nope');
    expect(getSavedRailToolsMode()).toBe('groups');
  });
});

describe('walkthrough in the collapsed sidebar', () => {
  const visible = () =>
    vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockReturnValue({ left: 0, top: 10, width: 48, height: 36 } as DOMRect);

  it('finds the group icon that holds a tool, not the tool', () => {
    const rect = visible();
    renderRail();
    expect(findAnchorElement(toolAnchor('tool-my-node'))).toBeNull();
    expect(findAnchorElement(railGroupAnchor('my-node'))?.el).toBe(icon('Monitor'));
    expect(findAnchorElement(railGroupAnchor('manual'))?.el).toBe(icon('Library'));
    rect.mockRestore();
  });

  it('does not claim a group for a hidden tool', () => {
    const rect = visible();
    renderRail({ hiddenTools: ['my-node'] });
    expect(findAnchorElement(railGroupAnchor('my-node'))).toBeNull();
    rect.mockRestore();
  });

  it.each([
    ['tools', 'rail-groups', 'buddy_tour_tools_groups_text'],
    ['my_node', railGroupAnchor('my-node'), 'buddy_tour_my_node_group_text'],
    ['guide', railGroupAnchor('manual'), 'buddy_tour_guide_group_text'],
  ])('has a text of its own for the %s stop', (id, anchor, key) => {
    const step = BUDDY_TOUR_STEPS.find((s) => s.id === id)!;
    expect(step.anchors).toContain(anchor);
    expect(buddyTourTextKey(step, anchor)).toBe(key);
  });
});

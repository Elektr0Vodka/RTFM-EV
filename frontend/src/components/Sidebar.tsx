import { memo, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowUp,
  CheckCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
  SquarePen,
  X,
} from 'lucide-react';
import type { Contact, Conversation } from '../types';
import { useRevealActiveRow } from '../hooks/useRevealActiveRow';
import {
  getStateKey,
  saveLocalStorageSidebarSectionSortOrders,
  type SidebarSortableSection,
} from '../utils/conversationState';
import { handleKeyboardActivate } from '../utils/a11y';
import { BUDDY_ANCHORS } from '../buddy/buddyAnchors';
import {
  groupIdFromSectionKey,
  isGroupSectionKey,
  isToolAvailable,
  type SidebarSectionKey,
  type SidebarToolKey,
} from '../utils/sidebarLayout';
import { groupToolKeys } from '../navigation/pageRegistry';
import { buildQuickConversations } from '../utils/quickConversations';
import { SIDEBAR_TOGGLE_KEY } from '../utils/sidebarShortcut';
import { useT } from '../i18n';
import { useSeenItems } from '../hooks/useSeenItems';
import { useDashboardList } from '../lib/dashboards/useDashboardList';
import {
  ChannelsSection,
  ContactGroupSection,
  ContactsSection,
  FavoritesSection,
  OwnedSection,
  type ChatSectionShared,
} from './sidebar/ChatSections';
import { ChatsEntry } from './sidebar/ChatsEntry';
import { CustomizeSidebarPanel } from './sidebar/CustomizeSidebarPanel';
import { SidebarConversationRow } from './sidebar/SidebarConversationRow';
import { SidebarRail } from './sidebar/SidebarRail';
import { SidebarSectionHeader } from './sidebar/SidebarSectionHeader';
import { DrawerToolsSection } from './sidebar/DrawerToolsSection';
import {
  FavoriteToolRows,
  ToolGroupRows,
  favoriteName,
  type ToolRowShared,
} from './sidebar/ToolRows';
import { SidebarResizeHandle } from './sidebar/SidebarResizeHandle';
import { nextSortOrder, type SectionSort } from './sidebar/sidebarSort';
import { loadInitialSectionSortOrders } from './sidebar/sidebarStorage';
import type { ConversationRow, SidebarProps } from './sidebar/sidebarTypes';
import { useSidebarCollapse } from './sidebar/useSidebarCollapse';
import { useSidebarContactGroups } from './sidebar/useSidebarContactGroups';
import { useSidebarLayout } from './sidebar/useSidebarLayout';
import { useSidebarLists } from './sidebar/useSidebarLists';
import { useSidebarRail } from './sidebar/useSidebarRail';
import { identitiesOf, useSidebarRows } from './sidebar/useSidebarRows';
import { Input } from './ui/input';
import { Button } from './ui/button';
import { cn } from '@/lib/utils';
import {
  setChatListWidth,
  setSidebarWidth,
  useReportSidebarRail,
  useSidebarResizing,
  useSidebarWidth,
} from '../utils/sidebarWidth';
import { nameListed } from '../utils/meshNames';
import { pageConversation } from '../navigation/pageRegistry';
import { useViewpoint } from '../stores/viewpointStore';
import { blockedContactKeys } from '../utils/blockedContacts';
import { requestBlockedView } from '../utils/blockedViewNavigation';
import { BlockedContactsEntry } from './sidebar/BlockedContactsEntry';
import { unmatchedBlocks } from '../utils/contactsTable';

// Rail: at most this many favourites (of tools and of chats) and recent conversations.
const RAIL_MAX_FAVORITES = 12;
const RAIL_MAX_RECENT = 8;

// Scroll distance (px) past the top before the back-to-top button appears.
const BACK_TO_TOP_THRESHOLD = 300;

/**
 * The navigation sidebar: tools, chat sections, search and Customize, or the
 * collapsed rail. Composition root: state and derivations live in the hooks of
 * `components/sidebar/`, the markup of rows and sections in its components.
 * It is a memo boundary (see frontend/AGENTS.md); the pieces below it are not.
 */
export const Sidebar = memo(function Sidebar({
  spamGuardEnabled = false,
  wardriveEnabled = false,
  contacts,
  channels,
  activeConversation,
  onSelectConversation,
  onNewMessage,
  lastMessageTimes,
  unreadCounts,
  mentions,
  showCracker,
  crackerRunning,
  onToggleCracker,
  onMarkAllRead,
  onMarkSectionRead,
  onOpenChannelImportExport,
  isConversationNotificationsEnabled,
  blockedKeys = [],
  blockedNames = [],
  sidebarSectionOrder = [],
  sidebarToolOrder = [],
  sidebarFavoritesOrder = [],
  ownPublicKey = null,
  ownedKeys,
  sidebarFavoriteSortOrders,
  sidebarHidden,
  contactGroups = [],
  onSaveSidebarOrder,
  forceExpanded = false,
  shellHead,
  shellFoot,
  sectionFilter,
  toolsLast = false,
  chatsInColumn = false,
  onOpenChats,
}: SidebarProps) {
  const t = useT();
  const isContactBlocked = useCallback(
    (c: Contact) =>
      blockedKeys.includes(c.public_key.toLowerCase()) || nameListed(blockedNames, c.name),
    [blockedKeys, blockedNames]
  );

  // The Contact Manager under an observer's viewpoint has no Blocked view.
  const { isOwn: isOwnViewpoint } = useViewpoint();
  const blockedCount = useMemo(
    () => blockedContactKeys(contacts, blockedKeys, blockedNames).size,
    [contacts, blockedKeys, blockedNames]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const query = searchQuery.toLowerCase().trim();
  const isSearching = query.length > 0;
  const dashboardList = useDashboardList();
  const initialSectionSortOrders = useMemo(loadInitialSectionSortOrders, []);
  const [sectionSortOrders, setSectionSortOrders] = useState(initialSectionSortOrders);

  const groupIds = useMemo(() => contactGroups.map((g) => g.id), [contactGroups]);
  const layout = useSidebarLayout({
    groupIds,
    sidebarSectionOrder,
    sidebarToolOrder,
    sidebarFavoritesOrder,
    sidebarFavoriteSortOrders,
    sidebarHidden,
    onSaveSidebarOrder,
  });
  const groupEditor = useSidebarContactGroups(contactGroups, onSaveSidebarOrder);
  const [showSettings, setShowSettings] = useState(false);

  // Back-to-top affordance for the expanded conversation list. Appears once the
  // list is scrolled past BACK_TO_TOP_THRESHOLD and jumps the list back to top.
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const handleListScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    setShowBackToTop(event.currentTarget.scrollTop > BACK_TO_TOP_THRESHOLD);
  }, []);
  const scrollListToTop = useCallback(() => {
    listScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);
  useRevealActiveRow(listScrollRef, `${activeConversation?.type}:${activeConversation?.id}`);

  const { isRail, railToolsMode, toggleRail, resetRail } = useSidebarRail(forceExpanded);
  const sidebarWidth = useSidebarWidth();
  const isResizing = useSidebarResizing();
  // Not from the phone drawer: the fixed sidebar is the one that takes room.
  useReportSidebarRail(forceExpanded ? null : isRail);
  const handleResetLayout = () => {
    layout.handleResetLayout();
    resetRail();
    setSidebarWidth(null);
    setChatListWidth(null);
  };

  // Track which sidebar items have been seen so newly discovered ones can be
  // surfaced. Identity is the canonical conversation key. Uses the full prop
  // arrays so the baseline covers every item regardless of section.
  const allIdentities = useMemo(
    () => [
      ...channels.map((channel) => getStateKey('channel', channel.key)),
      ...contacts.map((contact) => getStateKey('contact', contact.public_key)),
    ],
    [channels, contacts]
  );
  const { isNew, countNew, markSeen } = useSeenItems(allIdentities, activeConversation);

  const handleSortToggle = (section: SidebarSortableSection) => {
    setSectionSortOrders((prev) => {
      const nextOrder = nextSortOrder(section, prev[section]);
      const updated = { ...prev, [section]: nextOrder };
      saveLocalStorageSidebarSectionSortOrders(updated);
      return updated;
    });
  };

  const handleSelectConversation = useCallback(
    (conversation: Conversation) => {
      setSearchQuery('');
      onSelectConversation(conversation);
    },
    [onSelectConversation]
  );

  const { collapsed, toggle: toggleCollapsed } = useSidebarCollapse(isSearching);
  const lists = useSidebarLists({
    channels,
    contacts,
    contactGroups,
    lastMessageTimes,
    unreadCounts,
    sectionSortOrders,
    favoriteSortOrders: layout.favoriteSortOrders,
    isContactBlocked,
    query,
  });
  const rows = useSidebarRows({
    lists,
    unreadCounts,
    mentions,
    isConversationNotificationsEnabled,
    ownPublicKey,
    ownedKeys,
    // The pill goes where the Contacts section goes: hidden with it.
    listBlocked: isOwnViewpoint && !(layout.hidden.sections as string[]).includes('contacts'),
  });
  const unmatchedBlockCount = useMemo(() => {
    const unmatched = unmatchedBlocks(contacts, blockedKeys, blockedNames);
    return unmatched.keys.length + unmatched.names.length;
  }, [contacts, blockedKeys, blockedNames]);

  // Clear a section: mark its unread conversations read and all its items seen.
  const clearSection = (sectionRows: ConversationRow[]) => {
    const readItems = sectionRows
      .filter((row) => row.unreadCount > 0)
      .map((row) => ({ type: row.type, id: row.id }));
    onMarkSectionRead?.(readItems);
    markSeen(identitiesOf(sectionRows));
  };

  const { toolOrder, toolGroupOrder, hidden, favoritesOrder, favoriteTools, favoriteSortOrders } =
    layout;
  // Memoised for RailToolGroups, which is a memo boundary.
  const visibleToolGroups = useMemo(
    () =>
      groupToolKeys(
        toolOrder.filter(
          (k) =>
            isToolAvailable(k, { spamGuardEnabled, wardriveEnabled }) && !hidden.tools.includes(k)
        ),
        toolGroupOrder
      ),
    [toolOrder, toolGroupOrder, hidden.tools, spamGuardEnabled, wardriveEnabled]
  );
  // Favorite menu entries. A tool hidden under Tools still shows here; one whose
  // feature is off does not, and comes back with the feature.
  const shownFavoriteTools =
    hidden.favorites.includes('tools') || (hidden.sections as string[]).includes('favorites')
      ? []
      : favoriteTools.filter((k) => isToolAvailable(k, { spamGuardEnabled, wardriveEnabled }));
  // With the chats elsewhere the search box is for the tools; in the sidebar that
  // also holds the chats they are left out of a search.
  const toolsOnly = sectionFilter === 'tools';
  const matchesQuery = (k: SidebarToolKey) =>
    !isSearching || (toolsOnly && favoriteName(k, t).toLowerCase().includes(query));
  const listedToolGroups = isSearching
    ? visibleToolGroups
        .map(({ group, keys }) => ({ group, keys: keys.filter(matchesQuery) }))
        .filter(({ keys }) => keys.length > 0)
    : visibleToolGroups;
  const listedFavoriteTools = shownFavoriteTools.filter(matchesQuery);
  const toolRow: ToolRowShared = {
    activeConversation,
    onSelect: handleSelectConversation,
    showCracker,
    crackerRunning,
    onToggleCracker,
    dashboards: dashboardList,
    favorites: favoriteTools,
    onToggleFavorite: layout.handleToggleFavoriteTool,
  };

  // Rail chats: favourites, then recent conversations, capped so the rail
  // never holds more than a short list (it also scrolls on its own). Not while
  // the chat list column carries the chats.
  const showRailChats = isRail && !chatsInColumn;
  const railLists = useMemo(
    () =>
      showRailChats
        ? buildQuickConversations({
            contacts,
            channels,
            lastMessageTimes,
            unreadCounts,
            mentions,
            blockedKeys,
            blockedNames,
            sidebarHidden: hidden,
            sidebarFavoritesOrder: favoritesOrder,
            sidebarFavoriteSortOrders: favoriteSortOrders,
            maxFavorites: RAIL_MAX_FAVORITES,
            maxRecent: RAIL_MAX_RECENT,
          })
        : null,
    [
      showRailChats,
      contacts,
      channels,
      lastMessageTimes,
      unreadCounts,
      mentions,
      blockedKeys,
      blockedNames,
      hidden,
      favoritesOrder,
      favoriteSortOrders,
    ]
  );

  // Collapse/expand control, at the top of the sidebar in both states: in the
  // shell's own head when it has one, where it is a bare icon.
  const railToggle = !forceExpanded ? (
    <button
      type="button"
      className={cn(
        'h-8 w-8 shrink-0 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-accent',
        shellHead ? 'rounded-md' : 'rounded border border-border'
      )}
      onClick={toggleRail}
      aria-label={isRail ? t('nav_expand_sidebar') : t('nav_collapse_sidebar')}
      aria-keyshortcuts={SIDEBAR_TOGGLE_KEY}
      title={isRail ? t('nav_expand_sidebar_shortcut') : t('nav_collapse_sidebar_shortcut')}
      data-testid="sidebar-rail-toggle"
      data-buddy-anchor={isRail ? BUDDY_ANCHORS.sidebarExpand : undefined}
    >
      {isRail ? (
        <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
      ) : (
        <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  ) : null;

  const chatsEntry = onOpenChats && (
    <ChatsEntry
      channels={channels}
      contacts={contacts}
      unreadCounts={unreadCounts}
      mentions={mentions}
      isContactBlocked={isContactBlocked}
      activeConversation={activeConversation}
      onOpen={() => {
        setSearchQuery('');
        onOpenChats();
      }}
      iconOnly={isRail}
    />
  );

  // The rail has no pills: its icon leads to the Contact Manager.
  const showBlockedEntry =
    blockedCount > 0 && isOwnViewpoint && !(hidden.sections as string[]).includes('contacts');
  const openBlockedView = () => {
    requestBlockedView();
    handleSelectConversation(pageConversation('contacts', t));
  };

  const chatSection: ChatSectionShared = {
    isSearching,
    renderRow: (row) => (
      <SidebarConversationRow
        key={row.key}
        row={row}
        active={activeConversation?.type === row.type && activeConversation?.id === row.id}
        isNew={!row.blocked && isNew(getStateKey(row.type, row.id))}
        onSelect={handleSelectConversation}
      />
    ),
    countNew,
    onClear: clearSection,
    typeGroupCollapsed: layout.typeGroupCollapsed,
    onToggleTypeGroup: layout.toggleTypeGroup,
  };
  const sectionSort = (section: SidebarSortableSection): SectionSort => ({
    order: sectionSortOrders[section],
    next: nextSortOrder(section, sectionSortOrders[section]),
    onToggle: () => handleSortToggle(section),
  });

  const toolGroupRows = (
    <ToolGroupRows
      groups={listedToolGroups}
      collapsedGroups={layout.toolGroupCollapsed}
      onToggleGroup={layout.toggleToolGroup}
      isSearching={isSearching}
      shared={toolRow}
    />
  );

  const renderSection = (key: SidebarSectionKey): ReactNode => {
    if ((hidden.sections as string[]).includes(key)) return null;
    // The chats are elsewhere; of the favorites only the tools are left.
    if (toolsOnly && key !== 'tools' && key !== 'favorites') return null;
    if (isGroupSectionKey(key)) {
      const group = contactGroups.find((g) => g.id === groupIdFromSectionKey(key));
      return group ? (
        <ContactGroupSection
          key={`sec-${key}`}
          group={group}
          rows={rows}
          shared={chatSection}
          collapsed={groupEditor.groupCollapsed[group.id] ?? false}
          onToggle={() => groupEditor.handleToggleGroupCollapse(group.id)}
          onToggleSort={() => groupEditor.handleGroupSortToggle(group.id)}
        />
      ) : null;
    }
    switch (key) {
      case 'tools':
        // Tools are shown under their group.
        if (listedToolGroups.length === 0) return null;
        if (toolsLast) {
          return (
            <DrawerToolsSection
              key="sec-tools"
              title={t('nav_tools_heading')}
              listRef={listScrollRef}
              collapsed={collapsed.tools}
              onToggle={() => toggleCollapsed('tools')}
            >
              {toolGroupRows}
            </DrawerToolsSection>
          );
        }
        return (
          <div key="sec-tools" data-buddy-anchor={BUDDY_ANCHORS.sidebarTools}>
            <SidebarSectionHeader
              title={t('nav_tools_heading')}
              collapsed={collapsed.tools}
              // The tools-only view has nothing else to show: a plain title there.
              onToggle={toolsOnly ? undefined : () => toggleCollapsed('tools')}
              isSearching={isSearching}
            />
            {(toolsOnly || !collapsed.tools) && toolGroupRows}
          </div>
        );
      case 'favorites': {
        const toolCount = listedFavoriteTools.length;
        return toolCount > 0 || (!toolsOnly && lists.favoriteItems.length > 0) ? (
          <FavoritesSection
            key="sec-favorites"
            rows={rows}
            shared={chatSection}
            order={favoritesOrder}
            hidden={hidden.favorites}
            sortOrders={favoriteSortOrders}
            onToggleSort={layout.handleFavoriteGroupSortToggle}
            collapsed={collapsed}
            onToggle={toggleCollapsed}
            chatsElsewhere={toolsOnly}
            toolCount={toolCount}
            renderTools={() => <FavoriteToolRows keys={listedFavoriteTools} shared={toolRow} />}
          />
        ) : null;
      }
      case 'channels':
        return lists.nonFavoriteChannels.length > 0 ? (
          <ChannelsSection
            key="sec-channels"
            rows={rows}
            shared={chatSection}
            collapsed={collapsed.channels}
            onToggle={() => toggleCollapsed('channels')}
            sort={sectionSort('channels')}
            onOpenChannelImportExport={onOpenChannelImportExport}
          />
        ) : null;
      case 'contacts':
        return rows.allContactRows.length > 0 || rows.blockedRows.length > 0 ? (
          <ContactsSection
            key="sec-contacts"
            rows={rows}
            shared={chatSection}
            collapsed={collapsed.contacts}
            onToggle={() => toggleCollapsed('contacts')}
            sort={sectionSort('contacts')}
            unmatchedBlocks={unmatchedBlockCount}
            onManageBlocked={openBlockedView}
          />
        ) : null;
      case 'owned':
        return rows.ownedRows.length > 0 ? (
          <OwnedSection
            key="sec-owned"
            rows={rows}
            shared={chatSection}
            collapsed={collapsed.owned}
            onToggle={() => toggleCollapsed('owned')}
          />
        ) : null;
      default:
        return null;
    }
  };

  const showChatsEntry = !query || t('nav_tab_chats').toLowerCase().includes(query);
  const noToolFound =
    toolsOnly &&
    isSearching &&
    (listedToolGroups.length === 0 || (hidden.sections as string[]).includes('tools')) &&
    listedFavoriteTools.length === 0 &&
    !(chatsEntry && showChatsEntry);

  // The phone drawer has its own width, the rail its fixed one.
  const resizable = !isRail && !forceExpanded;

  const sidebar = (
    <nav
      className={cn(
        'sidebar h-full min-h-0 overflow-hidden bg-card border-r border-border flex flex-col',
        // No easing during a drag: the width has to keep up with the pointer.
        !isResizing && 'transition-[width] duration-200',
        isRail ? (shellHead ? 'w-14' : 'w-12') : 'w-60'
      )}
      style={resizable ? { width: sidebarWidth } : undefined}
      aria-label={t('a11y_conversations_nav')}
    >
      {shellHead?.(isRail, railToggle)}
      {isRail ? (
        <SidebarRail
          railToggle={shellHead ? null : railToggle}
          chatsEntry={chatsEntry}
          toolsMode={railToolsMode}
          toolGroups={visibleToolGroups}
          toolRow={toolRow}
          favoriteTools={shownFavoriteTools.slice(0, RAIL_MAX_FAVORITES)}
          chats={railLists}
          blockedEntry={
            showBlockedEntry &&
            !chatsInColumn && <BlockedContactsEntry count={blockedCount} onOpen={openBlockedView} />
          }
        />
      ) : (
        <>
          {/* Header */}
          <div
            className="px-3 py-2 border-b border-border flex items-center gap-2"
            data-buddy-anchor={BUDDY_ANCHORS.sidebarHead}
          >
            {!shellHead && railToggle}
            <Button
              variant="outline"
              size="sm"
              onClick={onNewMessage}
              title={t('a11y_add_channel_or_contact')}
              aria-label={t('a11y_add_channel_or_contact')}
              className="h-8 min-w-0 flex-1 justify-start gap-2 border-primary/20 bg-primary/5 px-3 text-compact text-primary hover:bg-primary/10 hover:text-primary"
            >
              <SquarePen className="h-4 w-4 shrink-0" />
              <span className="truncate">{t('nav_add_channel_contact')}</span>
            </Button>
            <button
              type="button"
              className="h-8 w-8 flex items-center justify-center rounded border border-border text-muted-foreground hover:text-foreground hover:bg-accent"
              onClick={() => setShowSettings((p) => !p)}
              aria-label={t('nav_customize_sidebar')}
              aria-expanded={showSettings}
              title={t('nav_customize_sidebar')}
            >
              <Settings2 className="h-4 w-4" />
            </button>
          </div>

          {/* List */}
          <div className="relative flex-1 min-h-0" data-buddy-anchor={BUDDY_ANCHORS.sidebarList}>
            <div
              ref={listScrollRef}
              data-testid="sidebar-list"
              onScroll={handleListScroll}
              className={cn(
                'h-full overflow-y-auto contain-[layout_paint]',
                // Room for the Tools heading that stays at the bottom edge.
                toolsLast && 'scroll-pb-12'
              )}
            >
              <div className="px-3 py-2 border-b border-border/60">
                <div className="relative min-w-0">
                  <Input
                    type="text"
                    placeholder={
                      chatsInColumn ? t('nav_search_tools') : t('common_search_channels_contacts')
                    }
                    aria-label={
                      chatsInColumn ? t('nav_search_tools') : t('a11y_search_conversations')
                    }
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className={cn(
                      'h-7 text-compact bg-background/50',
                      searchQuery ? 'pr-8' : 'pr-3'
                    )}
                  />
                  {searchQuery && (
                    <button
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-lg leading-none transition-colors rounded"
                      onClick={() => setSearchQuery('')}
                      title={t('a11y_clear_search')}
                      aria-label={t('a11y_clear_search')}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {showSettings && (
                <CustomizeSidebarPanel
                  layout={layout}
                  groupEditor={groupEditor}
                  contactGroups={contactGroups}
                  spamGuardEnabled={spamGuardEnabled}
                  wardriveEnabled={wardriveEnabled}
                  chatsInColumn={chatsInColumn}
                  onResetLayout={handleResetLayout}
                />
              )}

              {/* Mark All Read */}
              {!toolsOnly && !query && Object.values(unreadCounts).some((c) => c > 0) && (
                <div
                  className="px-3 py-2 cursor-pointer flex items-center gap-2 border-l-2 border-transparent hover:bg-accent transition-colors text-compact"
                  role="button"
                  tabIndex={0}
                  onKeyDown={handleKeyboardActivate}
                  onClick={onMarkAllRead}
                >
                  <CheckCheck className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  <span className="flex-1 truncate text-muted-foreground">
                    {t('chat_mark_all_read')}
                  </span>
                </div>
              )}

              {showChatsEntry && chatsEntry}

              {/* Sections in user order */}
              {layout.sectionOrder.map((sectionKey) =>
                toolsLast && sectionKey === 'tools' ? null : renderSection(sectionKey)
              )}

              {/* Empty state */}
              {noToolFound && (
                <div className="p-5 text-center text-muted-foreground">
                  {t('common_no_matches_found')}
                </div>
              )}
              {!toolsOnly &&
                lists.nonFavoriteContacts.length === 0 &&
                lists.nonFavoriteRooms.length === 0 &&
                lists.nonFavoriteChannels.length === 0 &&
                lists.nonFavoriteRepeaters.length === 0 &&
                lists.favoriteItems.length === 0 &&
                rows.blockedRows.length === 0 && (
                  <div className="p-5 text-center text-muted-foreground">
                    {query ? t('common_no_matches_found') : t('common_no_conversations_yet')}
                  </div>
                )}

              {toolsLast && renderSection('tools')}
            </div>
            {showBackToTop && (
              <button
                type="button"
                onClick={scrollListToTop}
                aria-label={t('nav_back_to_top')}
                title={t('nav_back_to_top')}
                className={cn(
                  'absolute bottom-4 right-4 h-8 w-8 flex items-center justify-center rounded-full border border-border bg-card/90 text-muted-foreground shadow-md backdrop-blur-sm transition-colors hover:text-foreground hover:bg-accent',
                  toolsLast && 'bottom-14'
                )}
              >
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </>
      )}

      {shellFoot?.(isRail)}
    </nav>
  );

  if (forceExpanded) return sidebar;
  return (
    <>
      {sidebar}
      {resizable && <SidebarResizeHandle width={sidebarWidth} />}
    </>
  );
});

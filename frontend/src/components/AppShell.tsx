import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { useSwipeable } from 'react-swipeable';
import { TempRadioBanner } from './TempRadioBanner';
import { DatabaseUpdateBanner } from './DatabaseUpdateBanner';
import { HaImportBanner } from './HaImportBanner';
import { OwnRadioOnly } from './viewpoint/OwnRadioOnly';
import { useViewpoint } from '../stores/viewpointStore';
import { ViewpointBanner } from './viewpoint/ViewpointBanner';

import { StatusBar } from './StatusBar';
import { SidebarResizeHandle } from './sidebar/SidebarResizeHandle';
import { Sidebar } from './Sidebar';
import { ConversationPane } from './ConversationPane';
import { NewMessageModal } from './NewMessageModal';
import { BulkAddChannelResultModal } from './BulkAddChannelResultModal';
import { ContactInfoPane } from './ContactInfoPane';
import { ChannelInfoPane } from './ChannelInfoPane';
import { MentionTicker, type MentionEvent } from './MentionTicker';
import { CommandPalette } from './CommandPalette';
import { ShortcutHelpDialog } from './ShortcutHelpDialog';
import { RadioIdentityPrompt } from './RadioIdentityPrompt';
import { BuddyHost } from '../buddy/BuddyHost';
import { CockpitHost } from '../cockpit/CockpitHost';
import { BUDDY_ANCHORS } from '../buddy/buddyAnchors';
import { Toaster } from './ui/sonner';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from './ui/sheet';
import {
  SETTINGS_SECTION_ICONS,
  SETTINGS_SECTION_ORDER,
  settingsSectionLabel,
  type SettingsSection,
} from './settings/settingsConstants';
import { getContrastTextColor, type LocalLabel } from '../utils/localLabel';
import { requestSettingsSection } from '../utils/settingsNavigation';
import { PageLeadingContext } from './ui/page-leading';
import { useT } from '../i18n';
import { useThemeLayout } from '../hooks/useThemeLayout';
import { MessageLayoutProvider } from '../contexts/MessageLayoutContext';
import { useIsChatListColumnWidth, useIsMobile } from '../map/controls/breakpoints';
import { ChatListColumn } from './chatlist/ChatListColumn';
import {
  getSavedChatListHidden,
  getSavedChatListSort,
  getSavedLastChat,
  isOpenChat,
  setSavedChatListHidden,
  setSavedLastChat,
  useChatListMode,
  useChatListCollapsed,
  useChatListHidden,
} from '../utils/chatListPreference';
import { resolveChatToOpen } from '../utils/chatListRows';
import { useOpenTapGuard } from '../hooks/useOpenTapGuard';
import { useLeaveBlockedFilter } from '../hooks/useLeaveBlockedFilter';
import { PhoneDrawerHead } from './shell/PhoneDrawerHead';
import { AtlasSidebarFoot, AtlasSidebarHead } from './shell/AtlasSidebar';
import { ThemeSettingsDialog } from './shell/ThemeSettingsDialog';
import type { CrackerPanelProps } from './CrackerPanel';
import type { SearchViewProps } from './SearchView';
import type { SettingsModalProps } from './SettingsModal';
import { pageConversation, supportsViewpoints } from '../navigation/pageRegistry';
import { closeSettingsThen } from '../utils/closeSettingsThen';
import type { Contact, Conversation } from '../types';
import { requestSpamGuardTab } from '../utils/spamGuardNavigation';
import { requestBlockedView } from '../utils/blockedViewNavigation';
import { useReportChatList, useSidebarWidth } from '../utils/sidebarWidth';
import { cn } from '@/lib/utils';
import { PageErrorBoundary } from './PageErrorBoundary';
import { PaneSkeleton } from './ui/skeleton';
import {
  SettingsUnsavedProvider,
  useSettingsHistoryGuard,
  useSettingsLeaveGuard,
} from './settings/settingsUnsavedGuard';
import { QuickSwitchButton, QuickSwitcherSheet } from './QuickSwitcher';
import { getStateKey } from '../utils/conversationState';
import { summarizeChatsUnread } from '../utils/chatsUnread';
import { Button } from './ui/button';
import { nameListed } from '../utils/meshNames';

const SettingsModal = lazy(() =>
  import('./SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const CrackerPanel = lazy(() =>
  import('./CrackerPanel').then((m) => ({ default: m.CrackerPanel }))
);
const SearchView = lazy(() => import('./SearchView').then((m) => ({ default: m.SearchView })));
const ViewpointSearch = lazy(() =>
  import('./viewpoint/ViewpointSearch').then((m) => ({ default: m.ViewpointSearch }))
);

type SidebarProps = ComponentProps<typeof Sidebar>;
type ConversationPaneProps = ComponentProps<typeof ConversationPane>;
type NewMessageModalProps = Omit<ComponentProps<typeof NewMessageModal>, 'open' | 'onClose'>;
type BulkAddChannelResultModalProps = Omit<
  ComponentProps<typeof BulkAddChannelResultModal>,
  'open' | 'onClose'
>;
type ContactInfoPaneProps = ComponentProps<typeof ContactInfoPane>;
type ChannelInfoPaneProps = ComponentProps<typeof ChannelInfoPane>;

interface AppShellProps {
  localLabel: LocalLabel;
  showNewMessage: boolean;
  showBulkAddResults: boolean;
  showSettings: boolean;
  settingsSection: SettingsSection;
  sidebarOpen: boolean;
  showCracker: boolean;
  disabledSettingsSections?: SettingsSection[];
  onSettingsSectionChange: (section: SettingsSection) => void;
  onSidebarOpenChange: (open: boolean) => void;
  onCrackerRunningChange: (running: boolean) => void;
  onToggleSettingsView: () => void;
  onCloseSettingsView: () => void;
  onCloseNewMessage: () => void;
  onCloseBulkAddResults: () => void;
  onLocalLabelChange: (label: LocalLabel) => void;
  /** The contacts and channels of the page load are in; the buddy's what's-new card waits for them. */
  initialDataLoaded?: boolean;
  statusProps: Pick<
    ComponentProps<typeof StatusBar>,
    'health' | 'config' | 'brandName' | 'brandHidden' | 'brandIcon'
  >;
  sidebarProps: SidebarProps;
  conversationPaneProps: ConversationPaneProps;
  searchProps: SearchViewProps;
  settingsProps: Omit<
    SettingsModalProps,
    | 'open'
    | 'pageMode'
    | 'externalSidebarNav'
    | 'desktopSection'
    | 'onClose'
    | 'onLocalLabelChange'
    | 'onOpenContactsPage'
  >;
  crackerProps: Omit<CrackerPanelProps, 'visible' | 'onRunningChange'>;
  newMessageModalProps: NewMessageModalProps;
  bulkAddChannelResultModalProps: BulkAddChannelResultModalProps;
  contactInfoPaneProps: ContactInfoPaneProps;
  channelInfoPaneProps: ChannelInfoPaneProps;
  showMentionTicker?: boolean;
  mentionTickerEvents?: MentionEvent[];
  onNavigateMentionToMessage?: (channelKey: string, messageId: number) => void;
  onDismissMention?: (key: number) => void;
  /** Distress alerts banner, shown above the mention ticker. */
  distressBanner?: ReactNode;
  /** Open the chat-only popup window (status bar button). */
  onOpenChatWindow?: () => void;
}

export function AppShell(props: AppShellProps) {
  // Around the settings navigation and the settings page, so leaving a section
  // with unsaved edits asks first.
  return (
    <SettingsUnsavedProvider>
      <AppShellInner {...props} />
    </SettingsUnsavedProvider>
  );
}

function AppShellInner({
  localLabel,
  showNewMessage,
  showBulkAddResults,
  showSettings,
  settingsSection,
  sidebarOpen,
  showCracker,
  disabledSettingsSections = [],
  onSettingsSectionChange: changeSettingsSection,
  onSidebarOpenChange,
  onCrackerRunningChange,
  onToggleSettingsView: toggleSettingsView,
  onCloseSettingsView: closeSettingsView,
  onCloseNewMessage,
  onCloseBulkAddResults,
  onLocalLabelChange,
  initialDataLoaded = false,
  statusProps,
  sidebarProps,
  conversationPaneProps,
  searchProps,
  settingsProps,
  crackerProps,
  newMessageModalProps,
  bulkAddChannelResultModalProps,
  contactInfoPaneProps,
  channelInfoPaneProps,
  showMentionTicker = true,
  mentionTickerEvents = [],
  onNavigateMentionToMessage,
  onDismissMention,
  distressBanner,
  onOpenChatWindow,
}: AppShellProps) {
  // Every way out of a settings section goes through the unsaved-edits guard.
  const leaveSettingsGuard = useSettingsLeaveGuard();
  useSettingsHistoryGuard(showSettings ? settingsSection : null);
  const onSettingsSectionChange = useCallback(
    (section: SettingsSection) => {
      if (!showSettings || section === settingsSection) {
        changeSettingsSection(section);
        return;
      }
      void leaveSettingsGuard().then((ok) => {
        if (ok) changeSettingsSection(section);
      });
    },
    [changeSettingsSection, leaveSettingsGuard, settingsSection, showSettings]
  );
  const onCloseSettingsView = useCallback(() => {
    void leaveSettingsGuard().then((ok) => {
      if (ok) closeSettingsView();
    });
  }, [closeSettingsView, leaveSettingsGuard]);
  const onToggleSettingsView = useCallback(() => {
    if (showSettings) onCloseSettingsView();
    else toggleSettingsView();
  }, [onCloseSettingsView, showSettings, toggleSettingsView]);
  const t = useT();
  const sidebarWidth = useSidebarWidth();
  // Themes with `layout: 'atlas'` get the analyzer's shell on desktop: the
  // brand and the app controls sit in a full-height sidebar and the top bar
  // shrinks to a radio-status bar inside the content column. On phones a bar
  // with the menu, radio status, chats and search stays on top, and one drawer
  // holds the brand, the chats, the tools and the app controls.
  const themeLayout = useThemeLayout();
  const isMobile = useIsMobile();
  const atlasShell = themeLayout === 'atlas' && !isMobile;
  const atlasPhone = themeLayout === 'atlas' && isMobile;
  // Setting "Chat list": as its own column from CHAT_LIST_COLUMN_QUERY up (the
  // sidebar then shows navigation only); narrower screens keep it in the
  // sidebar, the rail and the drawer. Settings has its own navigation instead.
  // "Only with chats" keeps the column mounted and parks it on every other
  // page, and when "Chats" in the sidebar hides it, so its search, scroll
  // position and fold survive.
  const chatListMode = useChatListMode();
  const chatListColumnWidth = useIsChatListColumnWidth();
  const chatListInColumn = chatListMode !== 'sidebar' && chatListColumnWidth;
  const chatsOnly = chatListMode === 'column-chats';
  const chatListFolded = useChatListCollapsed();
  useReportChatList(chatListInColumn ? (chatListFolded ? 'folded' : 'open') : 'none');
  const openType = conversationPaneProps.activeConversation?.type;
  // No page yet (still loading) counts as a chat, so the column does not pop in.
  const onChatPage =
    !openType || openType === 'channel' || openType === 'contact' || openType === 'contact-info';
  const chatListColumn = chatListInColumn && (chatsOnly || !showSettings);
  const chatListHidden = useChatListHidden();
  const chatListParked = chatsOnly && (showSettings || !onChatPage || chatListHidden);
  // Owned here, not by the bar or the sidebar foot that opens it: picking a
  // theme with another layout unmounts whichever of the two opened it.
  const [themeSettingsOpen, setThemeSettingsOpen] = useState(false);
  const openThemeSettings = useCallback(() => setThemeSettingsOpen(true), []);
  // Phone "Switch chat" sheet (button in the conversation header).
  const [quickSwitchOpen, setQuickSwitchOpen] = useState(false);
  const swipeHandlers = useSwipeable({
    onSwipedRight: ({ initial }) => {
      if (initial[0] < 30 && !sidebarOpen && (atlasPhone || window.innerWidth < 768)) {
        onSidebarOpenChange(true);
      }
    },
    trackTouch: true,
    trackMouse: false,
    preventScrollOnSwipe: true,
  });

  // A fast second tap on the menu button would land on whatever the drawer
  // puts under the finger ("Add Channel/Contact"), so taps are ignored while
  // the drawer slides in.
  const drawerTapGuard = useOpenTapGuard(sidebarOpen);

  const closeSwipeHandlers = useSwipeable({
    onSwipedLeft: () => onSidebarOpenChange(false),
    trackTouch: true,
    trackMouse: false,
    preventScrollOnSwipe: false,
  });

  const handleOpenSettings = useCallback(
    (section: SettingsSection) => {
      // Phones list the sections folded; unfold the one that was asked for.
      requestSettingsSection(section);
      onSettingsSectionChange(section);
      if (!showSettings) onToggleSettingsView();
    },
    [onSettingsSectionChange, onToggleSettingsView, showSettings]
  );

  // Desktop buddy click-to-jump and the Atlas phone drawer: leave the
  // settings page when opening a conversation.
  const selectConversation = sidebarProps.onSelectConversation;
  const selectConversationRef = useRef(selectConversation);
  selectConversationRef.current = selectConversation;
  const selectAfterClosingSettings = useCallback(
    (conv: Conversation) =>
      closeSettingsThen(closeSettingsView, () => selectConversationRef.current(conv)),
    [closeSettingsView]
  );
  const selectLeavingSettings = useCallback(
    (conv: Conversation) => {
      if (!showSettings) {
        selectConversation(conv);
        return;
      }
      void leaveSettingsGuard().then((ok) => {
        if (ok) selectAfterClosingSettings(conv);
      });
    },
    [leaveSettingsGuard, selectAfterClosingSettings, selectConversation, showSettings]
  );
  const handleBuddyMention = useCallback(
    (channelKey: string, messageId: number) => {
      if (!showSettings) {
        onNavigateMentionToMessage?.(channelKey, messageId);
        return;
      }
      void leaveSettingsGuard().then((ok) => {
        if (!ok) return;
        closeSettingsThen(closeSettingsView, () =>
          onNavigateMentionToMessage?.(channelKey, messageId)
        );
      });
    },
    [closeSettingsView, leaveSettingsGuard, onNavigateMentionToMessage, showSettings]
  );

  // Settings links to the Bot lists tab of the Spam Guard page.
  const openBotLists = useCallback(() => {
    requestSpamGuardTab('bot-lists');
    selectLeavingSettings({ type: 'spam-guard', id: 'spam-guard', name: 'Spam Guard' });
  }, [selectLeavingSettings]);

  // Settings > Node watch links to the Watches page.
  const openWatches = useCallback(() => {
    selectLeavingSettings({ type: 'watches', id: 'watches', name: t('nav_watches') });
  }, [selectLeavingSettings, t]);
  const openContactsPage = useCallback(() => {
    selectLeavingSettings(pageConversation('contacts', t));
  }, [selectLeavingSettings, t]);

  // "Blocked (n)" in the chat list column: the Contact Manager's blocked view.
  const openBlockedContacts = useCallback(() => {
    requestBlockedView();
    selectLeavingSettings(pageConversation('contacts', t));
  }, [selectLeavingSettings, t]);

  // Settings > Node watch links to a watched node's contact page.
  const openContactInfo = useCallback(
    (publicKey: string, name: string) => {
      selectLeavingSettings({ type: 'contact-info', id: publicKey, name });
    },
    [selectLeavingSettings]
  );

  const searchMounted = useRef(false);
  if (conversationPaneProps.activeConversation?.type === 'search') {
    searchMounted.current = true;
  }

  const crackerMounted = useRef(false);
  if (showCracker) {
    crackerMounted.current = true;
  }

  // Position toasts below the conversation header when in chat, otherwise below the status bar
  const TOAST_TOP_PADDING = 10;
  const [toastTopOffset, setToastTopOffset] = useState<number | undefined>(undefined);
  const hasLocalLabel = !!localLabel.text;
  const activeType = conversationPaneProps.activeConversation?.type;
  const { isOwn: isOwnViewpoint, view: viewpointView } = useViewpoint();
  const snmpViewpoint = viewpointView.kind === 'snmp';
  useLeaveBlockedFilter(sidebarProps.contacts, sidebarProps.blockedKeys, sidebarProps.blockedNames);
  const activeId = conversationPaneProps.activeConversation?.id;
  useEffect(() => {
    const measure = () => {
      const anchor =
        document.querySelector('[data-toast-anchor="conversation"]') ??
        document.querySelector('[data-toast-anchor="statusbar"]');
      setToastTopOffset(
        anchor ? anchor.getBoundingClientRect().top + TOAST_TOP_PADDING : undefined
      );
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [hasLocalLabel, activeType, activeId, showSettings]);

  // The chat the sidebar's "Chats" entry goes back to.
  useEffect(() => {
    if ((activeType === 'channel' || activeType === 'contact') && activeId) {
      setSavedLastChat({ type: activeType, id: activeId });
    }
  }, [activeType, activeId]);
  const sidebarPropsRef = useRef(sidebarProps);
  sidebarPropsRef.current = sidebarProps;

  // Stable references: the Sidebar is a memo boundary and takes these as props.
  // "Chats": on an open chat it hides or shows the column; from any other page it
  // goes to a chat, always with the column.
  const openChats = useCallback(() => {
    const props = sidebarPropsRef.current;
    if (isOpenChat(props.activeConversation)) {
      setSavedChatListHidden(!getSavedChatListHidden());
      return;
    }
    setSavedChatListHidden(false);
    const chat = resolveChatToOpen(
      {
        contacts: props.contacts,
        channels: props.channels,
        lastMessageTimes: props.lastMessageTimes,
        unreadCounts: props.unreadCounts,
        mentions: props.mentions,
        blockedKeys: props.blockedKeys ?? [],
        blockedNames: props.blockedNames ?? [],
      },
      getSavedLastChat(),
      getSavedChatListSort()
    );
    if (chat) props.onSelectConversation(chat);
  }, []);
  // The Cockpit page covers the window; leaving it goes back to where the user was.
  const beforeCockpitRef = useRef<Conversation | null>(null);
  const activeConversation = conversationPaneProps.activeConversation;
  useEffect(() => {
    if (activeConversation && activeConversation.type !== 'cockpit') {
      beforeCockpitRef.current = activeConversation;
    }
  }, [activeConversation]);
  const closeCockpit = useCallback(() => {
    const before = beforeCockpitRef.current;
    if (before) sidebarPropsRef.current.onSelectConversation(before);
    else sidebarPropsRef.current.onSelectConversation(pageConversation('map', t));
  }, [t]);
  const cockpitData = useMemo(
    () => ({
      contacts: sidebarProps.contacts,
      channels: sidebarProps.channels,
      health: statusProps.health,
      config: statusProps.config,
      unreadCounts: sidebarProps.unreadCounts,
      mentions: sidebarProps.mentions,
      blockedKeys: sidebarProps.blockedKeys,
      blockedNames: sidebarProps.blockedNames,
      activeConversation: conversationPaneProps.activeConversation,
    }),
    [
      sidebarProps.contacts,
      sidebarProps.channels,
      statusProps.health,
      statusProps.config,
      sidebarProps.unreadCounts,
      sidebarProps.mentions,
      sidebarProps.blockedKeys,
      sidebarProps.blockedNames,
      conversationPaneProps.activeConversation,
    ]
  );
  const { brandName, brandHidden, brandIcon } = statusProps;
  const atlasHead = useCallback(
    (rail: boolean, railToggle?: ReactNode) => (
      <AtlasSidebarHead
        rail={rail}
        railToggle={railToggle}
        brandName={brandName}
        brandHidden={brandHidden}
        brandIcon={brandIcon}
      />
    ),
    [brandName, brandHidden, brandIcon]
  );
  const atlasFoot = useCallback(
    (rail: boolean) => (
      <AtlasSidebarFoot
        form={rail ? 'rail' : 'icons'}
        settingsMode={showSettings}
        onSettingsClick={onToggleSettingsView}
        onOpenChatWindow={onOpenChatWindow}
        onOpenThemeSettings={openThemeSettings}
      />
    ),
    [showSettings, onToggleSettingsView, onOpenChatWindow, openThemeSettings]
  );
  const openSidebar = useCallback(() => onSidebarOpenChange(true), [onSidebarOpenChange]);
  const openQuickSwitch = useCallback(() => setQuickSwitchOpen(true), []);

  // The unread total on the Atlas phone bar.
  const {
    channels: chatChannels,
    contacts: chatContacts,
    unreadCounts: chatUnreadCounts,
    mentions: chatMentions,
    blockedKeys,
    blockedNames,
  } = sidebarProps;
  const chatsUnread = useMemo(
    () =>
      atlasPhone
        ? summarizeChatsUnread({
            channels: chatChannels,
            contacts: chatContacts,
            unreadCounts: chatUnreadCounts,
            mentions: chatMentions,
            isContactBlocked: (c: Contact) =>
              blockedKeys?.includes(c.public_key.toLowerCase()) === true ||
              nameListed(blockedNames, c.name),
          })
        : undefined,
    [
      atlasPhone,
      chatChannels,
      chatContacts,
      chatUnreadCounts,
      chatMentions,
      blockedKeys,
      blockedNames,
    ]
  );

  const statusBar = (
    <>
      <StatusBar
        health={statusProps.health}
        config={statusProps.config}
        brandName={statusProps.brandName}
        brandHidden={statusProps.brandHidden}
        brandIcon={statusProps.brandIcon}
        settingsMode={showSettings}
        onSettingsClick={onToggleSettingsView}
        onOpenChatWindow={onOpenChatWindow}
        // The Atlas drawer has no settings half: it leads back out of settings.
        onMenuClick={showSettings && !atlasPhone ? undefined : openSidebar}
        onChatsClick={atlasPhone ? openQuickSwitch : undefined}
        chatsUnread={chatsUnread}
        variant={atlasShell ? 'topbar' : atlasPhone ? 'phonebar' : 'bar'}
        onOpenThemeSettings={openThemeSettings}
      />
      <DatabaseUpdateBanner />
      <TempRadioBanner />
      <HaImportBanner
        haAddon={statusProps.health?.ha_addon === true}
        onOpen={() => handleOpenSettings('data')}
      />
      <ViewpointBanner />
      <div data-toast-anchor="statusbar" aria-hidden="true" />
    </>
  );

  // The phone drawer ends in the same foot as the desktop sidebar. What opens a
  // window or a dialog leaves the drawer.
  const drawerFoot = () => (
    <AtlasSidebarFoot
      form="icons"
      settingsMode={showSettings}
      onSettingsClick={onToggleSettingsView}
      onOpenChatWindow={
        onOpenChatWindow &&
        (() => {
          onSidebarOpenChange(false);
          onOpenChatWindow();
        })
      }
      onOpenThemeSettings={() => {
        onSidebarOpenChange(false);
        openThemeSettings();
      }}
    />
  );

  // Dot on the "Switch chat" button: another conversation has unread messages
  // (muted channels do not count, as in the sidebar).
  const activeStateKey =
    activeType === 'channel' || activeType === 'contact'
      ? getStateKey(activeType, activeId ?? '')
      : null;
  const mutedChannelKeys = new Set(
    sidebarProps.channels.filter((c) => c.muted).map((c) => getStateKey('channel', c.key))
  );
  const otherUnread = Object.entries(sidebarProps.unreadCounts).some(
    ([key, count]) => count > 0 && key !== activeStateKey && !mutedChannelKeys.has(key)
  );
  // One element per otherUnread value: ChatHeader is a memo boundary and takes it as a prop.
  const quickSwitchButton = useMemo(
    () => <QuickSwitchButton onClick={openQuickSwitch} otherUnread={otherUnread} />,
    [openQuickSwitch, otherUnread]
  );
  // The Atlas phone bar has the chats button on every page.
  const headLeading = atlasPhone ? null : quickSwitchButton;

  // `desktop` is the fixed sidebar; the classic mobile drawer gets no Atlas parts.
  const settingsSidebarContent = (desktop: boolean) => (
    <nav
      className="sidebar w-60 h-full min-h-0 overflow-hidden bg-card border-r border-border flex flex-col"
      // The same width as the conversation sidebar, so opening settings moves
      // nothing: the chat list's room stays reserved while it is not shown.
      style={desktop ? { width: sidebarWidth } : undefined}
      aria-label={t('a11y_settings_nav')}
      data-buddy-anchor={BUDDY_ANCHORS.settingsNav}
    >
      {desktop && atlasShell && atlasHead(false)}
      <div className="flex justify-between items-center px-3 py-2.5 border-b border-border">
        <h2 className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
          {t('nav_settings_heading')}
        </h2>
        {/* The Atlas foot already has a "Back" row. */}
        {!(desktop && atlasShell) && (
          <Button
            variant="outline"
            size="2xs"
            type="button"
            onClick={onCloseSettingsView}
            className="flex gap-1 bg-status-connected/15 border-status-connected/30 text-status-connected hover:bg-status-connected/25"
          >
            &larr; {t('common_back')}
          </Button>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto py-1 contain-[layout_paint]">
        {SETTINGS_SECTION_ORDER.filter(
          (section) =>
            (section !== 'openhop' || statusProps.health?.radio_device_info?.is_openhop === true) &&
            (section !== 'wardrive' || statusProps.health?.wardrive_enabled === true)
        ).map((section) => {
          const Icon = SETTINGS_SECTION_ICONS[section];
          const disabled = disabledSettingsSections.includes(section);
          return (
            <button
              key={section}
              type="button"
              disabled={disabled}
              className={cn(
                'w-full px-3 py-2 text-left text-compact border-l-2 border-transparent transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:cursor-not-allowed disabled:opacity-50',
                !disabled && 'hover:bg-accent',
                settingsSection === section && !disabled && 'bg-accent border-l-primary'
              )}
              aria-current={settingsSection === section ? 'true' : undefined}
              onClick={() => onSettingsSectionChange(section)}
            >
              <span className="flex items-center gap-2">
                <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <span>{settingsSectionLabel(section, t)}</span>
              </span>
            </button>
          );
        })}
      </div>
      {desktop && atlasShell && atlasFoot(false)}
    </nav>
  );

  const renderSidebar = (forceExpanded: boolean) => {
    const desktop = !forceExpanded;
    if (forceExpanded && atlasPhone) {
      // Always the conversation sidebar, also while settings are open: picking
      // anything here leaves settings.
      return (
        <Sidebar
          {...sidebarProps}
          onSelectConversation={selectLeavingSettings}
          forceExpanded
          toolsLast
          shellFoot={drawerFoot}
        />
      );
    }
    return showSettings ? (
      desktop ? (
        <>
          {settingsSidebarContent(true)}
          <SidebarResizeHandle width={sidebarWidth} />
        </>
      ) : (
        settingsSidebarContent(false)
      )
    ) : (
      <Sidebar
        {...sidebarProps}
        forceExpanded={forceExpanded}
        shellHead={desktop && atlasShell ? atlasHead : undefined}
        shellFoot={desktop && atlasShell ? atlasFoot : undefined}
        sectionFilter={desktop && chatListInColumn ? 'tools' : undefined}
        chatsInColumn={desktop && chatListInColumn}
        onOpenChats={desktop && chatListInColumn && chatsOnly ? openChats : undefined}
      />
    );
  };

  return (
    <div className="flex flex-col h-full" {...swipeHandlers}>
      <div className="page-stripe" aria-hidden="true" />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:p-2 focus:bg-primary focus:text-primary-foreground"
      >
        {t('nav_skip_to_content')}
      </a>
      {localLabel.text && (
        <div
          style={{
            backgroundColor: localLabel.color,
            color: getContrastTextColor(localLabel.color),
          }}
          className="px-4 py-1 text-center text-sm font-medium"
        >
          {localLabel.text}
        </div>
      )}

      {!atlasShell && statusBar}

      <div className="flex flex-1 overflow-hidden">
        {/* Not beside the Atlas phone bar, whose drawer it would repeat: at 768px
            that bar is on while `md` already applies. */}
        <div className={cn('hidden min-h-0 shrink-0 overflow-hidden', !atlasPhone && 'md:flex')}>
          {renderSidebar(false)}
        </div>
        {chatListColumn && (
          // Parked, not unmounted: no width, invisible and out of reach.
          <div
            className={cn(
              'flex min-h-0 shrink-0 overflow-hidden',
              chatListParked && 'invisible w-0'
            )}
            inert={chatListParked}
          >
            <ChatListColumn
              contacts={sidebarProps.contacts}
              channels={sidebarProps.channels}
              activeConversation={sidebarProps.activeConversation}
              onSelectConversation={sidebarProps.onSelectConversation}
              lastMessageTimes={sidebarProps.lastMessageTimes}
              unreadCounts={sidebarProps.unreadCounts}
              mentions={sidebarProps.mentions}
              onMarkAllRead={sidebarProps.onMarkAllRead}
              isConversationNotificationsEnabled={sidebarProps.isConversationNotificationsEnabled}
              blockedKeys={sidebarProps.blockedKeys}
              blockedNames={sidebarProps.blockedNames}
              contactGroups={sidebarProps.contactGroups}
              onOpenBlocked={isOwnViewpoint ? openBlockedContacts : undefined}
            />
          </div>
        )}

        <Sheet open={sidebarOpen} onOpenChange={onSidebarOpenChange}>
          <SheetContent
            side="left"
            className={cn(
              'p-0 flex flex-col',
              atlasPhone ? 'atlas-drawer w-[min(84vw,320px)] gap-0' : 'w-[280px]'
            )}
            hideCloseButton
            onOpenAutoFocus={(event) => {
              event.preventDefault();
            }}
            {...drawerTapGuard}
          >
            <SheetHeader className="sr-only">
              <SheetTitle>{t('a11y_navigation')}</SheetTitle>
              <SheetDescription>{t('a11y_sidebar_navigation')}</SheetDescription>
            </SheetHeader>
            <PhoneDrawerHead
              brandName={statusProps.brandName}
              brandHidden={statusProps.brandHidden}
              brandIcon={statusProps.brandIcon}
              onClose={() => onSidebarOpenChange(false)}
            />
            <div className="flex-1 overflow-hidden" {...closeSwipeHandlers}>
              {renderSidebar(true)}
            </div>
          </SheetContent>
        </Sheet>

        <main id="main-content" className="flex-1 flex flex-col bg-background min-w-0">
          {atlasShell && statusBar}
          {distressBanner}
          <MentionTicker
            enabled={showMentionTicker}
            mentions={mentionTickerEvents}
            onNavigateToMessage={onNavigateMentionToMessage ?? (() => {})}
            onDismiss={onDismissMention}
          />
          <div
            className={cn(
              'flex-1 flex flex-col min-h-0',
              (showSettings || conversationPaneProps.activeConversation?.type === 'search') &&
                'hidden'
            )}
          >
            {/* Chat rows are cards under the Atlas layout, bubbles otherwise. */}
            <MessageLayoutProvider value={themeLayout === 'atlas' ? 'cards' : 'bubbles'}>
              <PageErrorBoundary resetKey={`${activeType ?? ''}:${activeId ?? ''}`}>
                <PageLeadingContext.Provider value={headLeading}>
                  <OwnRadioOnly supported={supportsViewpoints(activeType, snmpViewpoint)}>
                    <ConversationPane
                      {...conversationPaneProps}
                      sidebarOpen={sidebarOpen}
                      chatHeaderLeading={headLeading}
                    />
                  </OwnRadioOnly>
                </PageLeadingContext.Provider>
              </PageErrorBoundary>
            </MessageLayoutProvider>
          </div>

          {searchMounted.current && (
            <div
              className={cn(
                'flex-1 flex flex-col min-h-0',
                (conversationPaneProps.activeConversation?.type !== 'search' || showSettings) &&
                  'hidden'
              )}
            >
              <PageErrorBoundary resetKey="search">
                <Suspense fallback={<PaneSkeleton label={t('common_loading_search')} />}>
                  {isOwnViewpoint ? (
                    <SearchView {...searchProps} />
                  ) : snmpViewpoint ? (
                    <OwnRadioOnly>{null}</OwnRadioOnly>
                  ) : (
                    <ViewpointSearch
                      channels={conversationPaneProps.channels}
                      contacts={conversationPaneProps.contacts}
                      blockedNames={conversationPaneProps.blockedNames}
                      blockedKeys={conversationPaneProps.blockedKeys}
                      onOpenChannel={({ key, name }) =>
                        conversationPaneProps.onSelectConversation({
                          type: 'channel',
                          id: key,
                          name,
                        })
                      }
                    />
                  )}
                </Suspense>
              </PageErrorBoundary>
            </div>
          )}

          {showSettings && (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="flex-1 min-h-0 overflow-hidden">
                <PageErrorBoundary resetKey="settings">
                  <Suspense fallback={<PaneSkeleton label={t('common_loading_settings')} />}>
                    <OwnRadioOnly>
                      <SettingsModal
                        {...settingsProps}
                        open={showSettings}
                        pageMode
                        externalSidebarNav
                        desktopSection={settingsSection}
                        onSectionChange={onSettingsSectionChange}
                        onClose={onCloseSettingsView}
                        onLocalLabelChange={onLocalLabelChange}
                        onOpenBotLists={openBotLists}
                        onOpenContactInfo={openContactInfo}
                        onOpenWatches={openWatches}
                        onOpenContactsPage={openContactsPage}
                      />
                    </OwnRadioOnly>
                  </Suspense>
                </PageErrorBoundary>
              </div>
            </div>
          )}
        </main>
      </div>

      <div
        className={cn(
          'border-t border-border bg-background transition-all duration-200 overflow-hidden',
          showCracker ? 'h-[275px]' : 'h-0'
        )}
      >
        {crackerMounted.current && (
          <PageErrorBoundary resetKey="cracker">
            <Suspense
              fallback={
                <div className="flex items-center justify-center h-full text-muted-foreground">
                  {t('common_loading_channel_finder')}
                </div>
              }
            >
              <CrackerPanel
                {...crackerProps}
                visible={showCracker}
                onRunningChange={onCrackerRunningChange}
              />
            </Suspense>
          </PageErrorBoundary>
        )}
      </div>

      {/* Its tour offer is a bar at the end of this column, not an overlay. */}
      <BuddyHost
        health={statusProps.health}
        contacts={sidebarProps.contacts}
        channels={sidebarProps.channels}
        dataLoaded={initialDataLoaded}
        activePage={showSettings ? 'settings' : (activeType ?? null)}
        onSelectConversation={selectLeavingSettings}
        onOpenSettings={handleOpenSettings}
        onNavigateMentionToMessage={handleBuddyMention}
      />

      {/* A sibling layer over the app: nothing above is moved or remounted by it. */}
      <CockpitHost
        data={cockpitData}
        pageOpen={!showSettings && activeType === 'cockpit'}
        onClosePage={closeCockpit}
      />

      <QuickSwitcherSheet
        open={quickSwitchOpen}
        onOpenChange={setQuickSwitchOpen}
        contacts={sidebarProps.contacts}
        channels={sidebarProps.channels}
        lastMessageTimes={sidebarProps.lastMessageTimes}
        unreadCounts={sidebarProps.unreadCounts}
        mentions={sidebarProps.mentions}
        blockedKeys={sidebarProps.blockedKeys}
        blockedNames={sidebarProps.blockedNames}
        sidebarHidden={sidebarProps.sidebarHidden}
        sidebarFavoritesOrder={sidebarProps.sidebarFavoritesOrder}
        sidebarFavoriteSortOrders={sidebarProps.sidebarFavoriteSortOrders}
        activeConversation={conversationPaneProps.activeConversation}
        onSelect={selectLeavingSettings}
        onOpenAllChats={openSidebar}
      />
      <NewMessageModal
        {...newMessageModalProps}
        open={showNewMessage}
        onClose={onCloseNewMessage}
      />
      <BulkAddChannelResultModal
        {...bulkAddChannelResultModalProps}
        open={showBulkAddResults}
        onClose={onCloseBulkAddResults}
      />

      <ShortcutHelpDialog />
      <CommandPalette
        contacts={sidebarProps.contacts}
        channels={sidebarProps.channels}
        onSelectConversation={sidebarProps.onSelectConversation}
        onOpenSettings={handleOpenSettings}
        showCracker={sidebarProps.showCracker}
        onToggleCracker={sidebarProps.onToggleCracker}
        spamGuardEnabled={sidebarProps.spamGuardEnabled}
        sidebarToolOrder={sidebarProps.sidebarToolOrder}
        blockedKeys={sidebarProps.blockedKeys}
        blockedNames={sidebarProps.blockedNames}
        isOpenHop={statusProps.health?.radio_device_info?.is_openhop === true}
        isWardrive={statusProps.health?.wardrive_enabled === true}
      />
      <ThemeSettingsDialog open={themeSettingsOpen} onOpenChange={setThemeSettingsOpen} />
      <RadioIdentityPrompt health={statusProps.health} />
      <ContactInfoPane {...contactInfoPaneProps} />
      <ChannelInfoPane {...channelInfoPaneProps} />
      <Toaster
        position="top-right"
        offset={toastTopOffset !== undefined ? { top: toastTopOffset } : undefined}
        mobileOffset={toastTopOffset !== undefined ? { top: toastTopOffset } : undefined}
      />
    </div>
  );
}

import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { SETTINGS_SECTION_EVENT, takeSettingsSection } from '../utils/settingsNavigation';
import { Search, X } from 'lucide-react';
import type {
  AppSettings,
  AppSettingsUpdate,
  Channel,
  Contact,
  HealthStatus,
  RadioAdvertMode,
  RadioConfig,
  RadioConfigUpdate,
} from '../types';
import { CONTACT_TYPE_REPEATER } from '../types';
import type { LocalLabel } from '../utils/localLabel';
import { useT } from '../i18n';
import { cn } from '../lib/utils';
import { Input } from './ui/input';
import {
  SETTINGS_SECTION_ICONS,
  SETTINGS_SECTION_ORDER,
  isSettingsSectionAvailable,
  settingsSectionLabel,
  type SettingsSection,
} from './settings/settingsConstants';
import {
  searchSettings,
  settingsBlocksFor,
  settingsHostsFor,
  type SettingsHost,
  type SettingsSearchHit,
} from './settings/settingsRegistry';
import {
  SettingsBlock,
  SettingsBlockFilter,
  settingsBlockElementId,
} from './settings/SettingsBlock';
import { SettingsSaveIndicator, useSettingsSaveTracker } from './settings/settingsSaveStatus';
import { useSettingsLeaveGuard } from './settings/settingsUnsavedGuard';

// Each section loads when it is shown. Search reads settingsRegistry, which
// holds no section code, so it covers every section without loading them.
const SettingsRadioSection = lazy(() =>
  import('./settings/SettingsRadioSection').then((m) => ({ default: m.SettingsRadioSection }))
);
const RadioIdentitiesSettings = lazy(() =>
  import('./settings/RadioIdentitiesSettings').then((m) => ({
    default: m.RadioIdentitiesSettings,
  }))
);
const SettingsLocalSection = lazy(() =>
  import('./settings/SettingsLocalSection').then((m) => ({ default: m.SettingsLocalSection }))
);
const SettingsRadioAppSection = lazy(() =>
  import('./settings/SettingsRadioAppSection').then((m) => ({
    default: m.SettingsRadioAppSection,
  }))
);
const SettingsMapSection = lazy(() =>
  import('./settings/SettingsMapSection').then((m) => ({ default: m.SettingsMapSection }))
);
const SettingsFanoutSection = lazy(() =>
  import('./settings/SettingsFanoutSection').then((m) => ({ default: m.SettingsFanoutSection }))
);
const SettingsWardriveSection = lazy(() =>
  import('./settings/SettingsWardriveSection').then((m) => ({
    default: m.SettingsWardriveSection,
  }))
);
const SettingsDatabaseSection = lazy(() =>
  import('./settings/SettingsDatabaseSection').then((m) => ({
    default: m.SettingsDatabaseSection,
  }))
);
const SettingsAboutSection = lazy(() =>
  import('./settings/SettingsAboutSection').then((m) => ({ default: m.SettingsAboutSection }))
);
const SettingsHandyInfoSection = lazy(() =>
  import('./settings/SettingsHandyInfoSection').then((m) => ({
    default: m.SettingsHandyInfoSection,
  }))
);
const SettingsOpenHopSection = lazy(() =>
  import('./settings/openhop/SettingsOpenHopSection').then((m) => ({
    default: m.SettingsOpenHopSection,
  }))
);
const HostRepeaterSettings = lazy(() =>
  import('./settings/hostRepeater/HostRepeaterSettings').then((m) => ({
    default: m.HostRepeaterSettings,
  }))
);
import { radioFloodScopeRegions } from './settings/hostRepeater/floodScopeRegions';

interface SettingsModalBaseProps {
  open: boolean;
  pageMode?: boolean;
  config: RadioConfig | null;
  health: HealthStatus | null;
  appSettings: AppSettings | null;
  onClose: () => void;
  onSave: (update: RadioConfigUpdate) => Promise<void>;
  onSaveAppSettings: (update: AppSettingsUpdate) => Promise<void>;
  onSetPrivateKey: (key: string) => Promise<void>;
  onReboot: () => Promise<void>;
  onDisconnect: () => Promise<void>;
  onReconnect: () => Promise<void>;
  onAdvertise: (mode: RadioAdvertMode) => Promise<void>;
  onHealthRefresh: () => Promise<void>;
  onRefreshAppSettings: () => Promise<void>;
  onLocalLabelChange?: (label: LocalLabel) => void;
  /** Leave Settings and open the Contacts page. */
  onOpenContactsPage?: () => void;
  contacts?: Contact[];
  channels?: Channel[];
  onBulkDeleteChannels?: (deletedKeys: string[]) => void;
  trackedTelemetryRepeaters?: string[];
  onToggleTrackedTelemetry?: (publicKey: string) => Promise<void>;
  trackedTelemetryContacts?: string[];
  onToggleTrackedTelemetryContact?: (publicKey: string) => Promise<void>;
  newNodeNotificationsSupported?: boolean;
  newNodeNotificationsPermission?: NotificationPermission | 'unsupported';
  newNodeNotificationsEnabled?: boolean;
  newNodeNotificationTypes?: number[];
  onSetNewNodeNotificationsEnabled?: (enabled: boolean) => Promise<void>;
  onSetNewNodeNotificationType?: (type: number, checked: boolean) => void;
  /** Leaves Settings for the Bot lists tab of the Spam Guard page. */
  onOpenBotLists?: () => void;
  /** Leaves Settings for a node's contact page (Node watch list). */
  onOpenContactInfo?: (publicKey: string, name: string) => void;
  /** Opens the Watches page (Settings > Node watch). */
  onOpenWatches?: () => void;
}

export type SettingsModalProps = SettingsModalBaseProps &
  (
    | {
        externalSidebarNav: true;
        desktopSection: SettingsSection;
        /** Opens another section (a search hit), through the unsaved-edits guard. */
        onSectionChange?: (section: SettingsSection) => void;
      }
    | { externalSidebarNav?: false; desktopSection?: never; onSectionChange?: never }
  );

/** Sections whose hosts all need the app settings before they can render. */
const SECTIONS_WITHOUT_APP_SETTINGS: ReadonlySet<SettingsSection> = new Set(['about']);

export function SettingsModal(props: SettingsModalProps) {
  const t = useT();
  const {
    open,
    pageMode = false,
    config,
    health,
    appSettings,
    onClose,
    onSave,
    onSaveAppSettings,
    onSetPrivateKey,
    onReboot,
    onDisconnect,
    onReconnect,
    onAdvertise,
    onHealthRefresh,
    onRefreshAppSettings,
    onLocalLabelChange,
    onOpenContactsPage,
    contacts,
    channels,
    onBulkDeleteChannels,
    trackedTelemetryRepeaters,
    onToggleTrackedTelemetry,
    trackedTelemetryContacts,
    onToggleTrackedTelemetryContact,
    newNodeNotificationsSupported,
    newNodeNotificationsPermission,
    newNodeNotificationsEnabled,
    newNodeNotificationTypes,
    onSetNewNodeNotificationsEnabled,
    onSetNewNodeNotificationType,
    onOpenBotLists,
    onOpenContactInfo,
    onOpenWatches,
  } = props;
  const externalSidebarNav = props.externalSidebarNav === true;
  const desktopSection = props.externalSidebarNav ? props.desktopSection : undefined;
  const onSectionChange = props.externalSidebarNav ? props.onSectionChange : undefined;

  const getIsMobileLayout = () => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 767px)').matches;
  };

  const [isMobileLayout, setIsMobileLayout] = useState(getIsMobileLayout);
  const externalDesktopSidebarMode = externalSidebarNav && !isMobileLayout;
  const [expandedSections, setExpandedSections] = useState<ReadonlySet<SettingsSection>>(
    () => new Set()
  );
  const [query, setQuery] = useState('');
  const [scrollTarget, setScrollTarget] = useState<string | null>(null);
  const leaveGuard = useSettingsLeaveGuard();

  const isOpenHop = health?.radio_device_info?.is_openhop === true;
  const isWardrive = health?.wardrive_enabled === true;
  const isAvailable = useCallback(
    (section: SettingsSection) => isSettingsSectionAvailable(section, { isOpenHop, isWardrive }),
    [isOpenHop, isWardrive]
  );

  // Saves made on this page drive one shared saving / saved / failed line.
  // The wrappers hand the original promise back, so callers behave as before.
  const { state: saveState, track } = useSettingsSaveTracker();
  const trackedSaveAppSettings = useCallback(
    (update: AppSettingsUpdate) => track(onSaveAppSettings(update)),
    [onSaveAppSettings, track]
  );
  const trackedSave = useCallback(
    (update: RadioConfigUpdate) => track(onSave(update)),
    [onSave, track]
  );
  const trackedSetPrivateKey = useCallback(
    (key: string) => track(onSetPrivateKey(key)),
    [onSetPrivateKey, track]
  );

  // Refresh settings from server when modal opens
  useEffect(() => {
    if (open || pageMode) {
      onRefreshAppSettings();
    }
  }, [open, pageMode, onRefreshAppSettings]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const query = window.matchMedia('(max-width: 767px)');
    const onChange = (event: MediaQueryListEvent) => {
      setIsMobileLayout(event.matches);
    };

    setIsMobileLayout(query.matches);

    if (typeof query.addEventListener === 'function') {
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    }

    query.addListener(onChange);
    return () => query.removeListener(onChange);
  }, []);

  // A section asked for from outside (the buddy's tours) is unfolded in the
  // phone list; the wide layout already shows the section it was opened with.
  useEffect(() => {
    const unfold = () => {
      const section = takeSettingsSection();
      if (section) setExpandedSections((prev) => new Set(prev).add(section));
    };
    unfold();
    window.addEventListener(SETTINGS_SECTION_EVENT, unfold);
    return () => window.removeEventListener(SETTINGS_SECTION_EVENT, unfold);
  }, []);

  // After a search hit opened its section, bring the block into view. The
  // section's code may still be loading, so look again on later frames.
  useEffect(() => {
    if (!scrollTarget) return;
    const giveUpAt = Date.now() + 5000;
    let frame = 0;
    const tryScroll = () => {
      const el = document.getElementById(settingsBlockElementId(scrollTarget));
      if (!el) {
        if (Date.now() < giveUpAt) frame = window.requestAnimationFrame(tryScroll);
        return;
      }
      el.scrollIntoView?.({ block: 'start' });
      el.classList.add('settings-block-flash');
      window.setTimeout(() => el.classList.remove('settings-block-flash'), 1600);
      setScrollTarget(null);
    };
    frame = window.requestAnimationFrame(tryScroll);
    return () => window.cancelAnimationFrame(frame);
  }, [scrollTarget, desktopSection, expandedSections, query]);

  const toggleSection = async (section: SettingsSection) => {
    // Collapsing unmounts the section, which drops its unsaved edits.
    if (expandedSections.has(section) && !(await leaveGuard())) return;
    setExpandedSections((prev) => {
      const next = new Set(prev);
      if (next.has(section)) next.delete(section);
      else next.add(section);
      return next;
    });
  };

  const hits = useMemo(() => searchSettings(query, t, isAvailable), [query, t, isAvailable]);

  const openHit = (hit: SettingsSearchHit) => {
    const section = hit.block.section;
    setQuery('');
    setScrollTarget(hit.block.id);
    if (externalDesktopSidebarMode) {
      if (section !== desktopSection) onSectionChange?.(section);
    } else {
      setExpandedSections((prev) => new Set(prev).add(section));
    }
  };

  if (!pageMode && !open) {
    return null;
  }

  const loading = (
    <div className="rounded-md border border-input bg-muted/20 px-4 py-3 text-sm text-muted-foreground">
      {t('settings_loading_app_settings')}
    </div>
  );

  const renderHost = (host: SettingsHost, section: SettingsSection): ReactNode => {
    switch (host) {
      case 'radio':
        if (config && appSettings) {
          return (
            <SettingsRadioSection
              config={config}
              health={health}
              appSettings={appSettings}
              pageMode={pageMode}
              onSave={trackedSave}
              onSaveAppSettings={trackedSaveAppSettings}
              onSetPrivateKey={trackedSetPrivateKey}
              onReboot={onReboot}
              onDisconnect={onDisconnect}
              onReconnect={onReconnect}
              onAdvertise={onAdvertise}
              onClose={onClose}
              className="contents"
            />
          );
        }
        if (section === 'map') return null;
        return (
          <>
            <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
              {t('settings_radio_unavailable')}
            </div>
            {/* Plan 18: earlier radios stay reviewable without a connected radio. */}
            {section === 'connection' && (
              <SettingsBlock id="radio-identities">
                <RadioIdentitiesSettings health={health} />
              </SettingsBlock>
            )}
          </>
        );
      case 'local':
        return (
          <SettingsLocalSection
            onLocalLabelChange={onLocalLabelChange}
            contacts={contacts}
            channels={channels}
            className="contents"
            appSettings={appSettings}
            onSaveAppSettings={trackedSaveAppSettings}
            newNodeNotificationsSupported={newNodeNotificationsSupported}
            newNodeNotificationsPermission={newNodeNotificationsPermission}
            newNodeNotificationsEnabled={newNodeNotificationsEnabled}
            newNodeNotificationTypes={newNodeNotificationTypes}
            onSetNewNodeNotificationsEnabled={onSetNewNodeNotificationsEnabled}
            onSetNewNodeNotificationType={onSetNewNodeNotificationType}
            onOpenBotLists={onOpenBotLists}
            onOpenContactInfo={onOpenContactInfo}
            onOpenWatches={onOpenWatches}
          />
        );
      case 'radio-app':
        return appSettings ? (
          <SettingsRadioAppSection
            appSettings={appSettings}
            onSaveAppSettings={trackedSaveAppSettings}
            onOpenContactsPage={onOpenContactsPage}
            contacts={contacts}
            channels={channels}
            onBulkDeleteChannels={onBulkDeleteChannels}
            trackedTelemetryRepeaters={trackedTelemetryRepeaters}
            onToggleTrackedTelemetry={onToggleTrackedTelemetry}
            trackedTelemetryContacts={trackedTelemetryContacts}
            onToggleTrackedTelemetryContact={onToggleTrackedTelemetryContact}
            className="contents"
          />
        ) : null;
      case 'map':
        return appSettings ? (
          <SettingsMapSection
            appSettings={appSettings}
            onSaveAppSettings={trackedSaveAppSettings}
            className="contents"
          />
        ) : null;
      case 'database':
        return appSettings ? (
          <SettingsDatabaseSection
            appSettings={appSettings}
            health={health}
            onSaveAppSettings={trackedSaveAppSettings}
            onHealthRefresh={onHealthRefresh}
            className="contents"
          />
        ) : null;
      case 'fanout':
        return (
          <SettingsBlock id="fanout">
            <SettingsFanoutSection
              health={health}
              onHealthRefresh={onHealthRefresh}
              className="space-y-4"
            />
          </SettingsBlock>
        );
      case 'host-repeater':
        return appSettings ? (
          <SettingsBlock id="host-repeater">
            <HostRepeaterSettings
              health={health}
              floodScopeRegions={radioFloodScopeRegions(appSettings.flood_scope, channels)}
              repeaters={(contacts ?? [])
                .filter((c) => c.type === CONTACT_TYPE_REPEATER)
                .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))}
            />
          </SettingsBlock>
        ) : null;
      case 'openhop':
        return appSettings ? (
          <SettingsBlock id="openhop">
            <SettingsOpenHopSection
              health={health}
              appSettings={appSettings}
              onSaveAppSettings={trackedSaveAppSettings}
            />
          </SettingsBlock>
        ) : null;
      case 'wardrive':
        return (
          <SettingsBlock id="wardrive">
            <SettingsWardriveSection className="space-y-4" />
          </SettingsBlock>
        );
      case 'handy-info':
        return (
          <SettingsBlock id="handy-info">
            <SettingsHandyInfoSection
              appSettings={appSettings}
              onSaveAppSettings={trackedSaveAppSettings}
              className="space-y-4"
            />
          </SettingsBlock>
        );
      case 'about':
        return (
          <SettingsBlock id="about">
            <SettingsAboutSection health={health} className="space-y-4" />
          </SettingsBlock>
        );
    }
  };

  const renderSectionBody = (section: SettingsSection): ReactNode => {
    if (!appSettings && !SECTIONS_WITHOUT_APP_SETTINGS.has(section)) {
      return <div className="p-4">{loading}</div>;
    }
    const blocks = new Set(settingsBlocksFor(section).map((b) => b.id));
    return (
      <SettingsBlockFilter blocks={blocks}>
        <div className="flex min-w-0 flex-col gap-6 p-4" data-settings-section={section}>
          <Suspense fallback={loading}>
            {settingsHostsFor(section).map((host) => (
              <Fragment key={host}>{renderHost(host, section)}</Fragment>
            ))}
          </Suspense>
        </div>
      </SettingsBlockFilter>
    );
  };

  const searchBar = (
    <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-background/95 px-4 py-2 backdrop-blur-sm">
      <div className="relative min-w-0 flex-1">
        <Search
          className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query) {
              e.preventDefault();
              setQuery('');
            }
          }}
          placeholder={t('settings_search_placeholder')}
          aria-label={t('settings_search_aria')}
          // The clear button below replaces the browser's own one.
          className="h-9 pl-8 pr-8 [&::-webkit-search-cancel-button]:appearance-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="absolute right-1 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={t('settings_search_clear')}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      <SettingsSaveIndicator state={saveState} className="shrink-0" />
    </div>
  );

  const searchResults = (
    <div className="space-y-2 p-4" data-testid="settings-search-results">
      <p className="text-xs text-muted-foreground" role="status">
        {hits.length > 0
          ? t('settings_search_result_count', { count: hits.length })
          : t('settings_search_no_results', { query: query.trim() })}
      </p>
      <ul className="space-y-2">
        {hits.map((hit) => {
          const Icon = SETTINGS_SECTION_ICONS[hit.block.section];
          const title = t(hit.block.titleKey);
          return (
            <li key={hit.block.id}>
              <button
                type="button"
                onClick={() => openHit(hit)}
                className="w-full min-w-0 rounded-md border border-border px-3 py-2 text-left transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex items-center gap-1.5 text-tiny uppercase tracking-wider text-muted-foreground">
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {settingsSectionLabel(hit.block.section, t)}
                </span>
                <span className="block break-words text-sm font-medium">{title}</span>
                {hit.match !== title && (
                  <span className="line-clamp-2 block break-words text-xs text-muted-foreground">
                    {hit.match}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );

  const visibleSections = SETTINGS_SECTION_ORDER.filter(isAvailable);
  const searching = query.trim().length > 0;

  return (
    <div className="w-full h-full min-w-0 overflow-x-hidden overflow-y-auto contain-[layout_paint]">
      {searchBar}
      {searching ? (
        searchResults
      ) : externalDesktopSidebarMode && desktopSection ? (
        <section aria-labelledby="settings-section-title">
          <h2
            id="settings-section-title"
            className="flex items-center gap-2 px-4 pt-4 text-lg font-semibold tracking-tight"
          >
            {(() => {
              const Icon = SETTINGS_SECTION_ICONS[desktopSection];
              return <Icon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />;
            })()}
            {settingsSectionLabel(desktopSection, t)}
          </h2>
          {renderSectionBody(desktopSection)}
        </section>
      ) : (
        <div className="space-y-1 py-2">
          {visibleSections.map((section) => {
            const Icon = SETTINGS_SECTION_ICONS[section];
            const expanded = expandedSections.has(section);
            return (
              <section key={section} className={cn(expanded && 'border-y border-border')}>
                <h2>
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center justify-between px-4 py-3 text-left hover:bg-muted/40 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                    aria-expanded={expanded}
                    onClick={() => void toggleSection(section)}
                  >
                    <span className="inline-flex min-w-0 items-center gap-2 font-medium">
                      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="truncate">{settingsSectionLabel(section, t)}</span>
                    </span>
                    <span className="text-muted-foreground" aria-hidden="true">
                      {expanded ? '−' : '+'}
                    </span>
                  </button>
                </h2>
                {expanded && renderSectionBody(section)}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

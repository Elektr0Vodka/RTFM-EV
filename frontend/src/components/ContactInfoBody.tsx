import { useCallback, useEffect, useState } from 'react';
import { Ban, ExternalLink, Mountain, Radar, Search, Star } from 'lucide-react';
import { contactTypeLabel } from '../utils/contactTypeLabel';
import { api } from '../api';
import { formatTime } from '../utils/messageParser';
import {
  getContactDisplayName,
  isPrefixOnlyContact,
  isUnknownFullKeyContact,
} from '../utils/pubkey';
import {
  isValidLocation,
  calculateDistance,
  formatDistance,
  formatRouteLabel,
  getDirectContactRoute,
  getEffectiveContactRoute,
  getEffectiveLocation,
  hasRoutingOverride,
  parsePathHops,
} from '../utils/pathUtils';
import { buildNodeLookupUrl } from '../utils/analyzerLink';
import { buildTriangulatorUrl } from '../utils/triangulatorLink';
import { getMapFocusHash } from '../utils/urlHash';
import { reachLinkAtSite } from '../reach/shareParams';
import { handleKeyboardActivate } from '../utils/a11y';
import { useT, type TFn } from '../i18n';
import { ContactRenameButton } from './contacts/ContactRename';
import { ContactAvatar } from './ContactAvatar';
import { ContactRadioResidencyControl } from './ContactRadioResidencyControl';
import { ContactTelemetryPermissionsControl } from './ContactTelemetryPermissionsControl';
import { CompanionCliConsole } from './CompanionCliConsole';
import { ContactRadioProfileSection } from './ContactRadioProfileSection';
import { isMeshcomodCommandContact } from '../utils/meshcomodContact';
import { ContactAdvertClockNotice } from './ContactAdvertClockNotice';
import { ContactKeepRoute } from './ContactKeepRoute';
import { ContactRemoteCliControl } from './ContactRemoteCliControl';
import { ContactLinkShare } from './ContactLinkShare';
import { ContactRouteSuggestionsSection } from './ContactRouteSuggestions';
import { ContactLoopsSection } from './ContactLoopsSection';
import { ContactScopeAuditSection } from './ContactScopeAuditSection';
import { ContactSnmpSection } from './snmp/ContactSnmpSection';
import { ContactFleetSection } from './fleet/ContactFleetSection';
import { ContactNodeWatchSection } from './nodeWatch/ContactNodeWatchSection';
import { ContactSpamRepeaterAction } from './spamGuard/ContactSpamRepeaterAction';
import { RoomClockNotice } from './RoomClockNotice';
import { formatContactShare } from '../utils/chatEntities';
import { formatDuration } from './repeater/repeaterPaneShared';
import { toast } from './ui/sonner';
import { useDistanceUnit } from '../contexts/DistanceUnitContext';
import { formatCoordinates, useCoordinateFormat } from '../utils/coordinateFormat';
import { LineOfSightDialog } from '../los/LineOfSightDialog';
import type { SearchNavigateTarget } from './SearchView';
import { CONTACT_TYPE_CLIENT, CONTACT_TYPE_REPEATER, CONTACT_TYPE_ROOM } from '../types';
import type {
  AnalyzerSite,
  Contact,
  ContactAnalytics,
  ContactGroup,
  PartialNodeResolution,
  RadioConfig,
  TelemetryHistoryEntry,
} from '../types';
import { copyText } from '../utils/clipboard';
import { InfoItem, SectionLabel } from './contactInfo/ContactInfoParts';
import { ContactTelemetrySection } from './contactInfo/ContactTelemetrySection';
import { ContactBlockedNotice } from './contactInfo/ContactBlockedNotice';
import { ContactGroupsSection } from './contactInfo/ContactGroupsSection';
import { ContactAnnotations } from './contactInfo/ContactAnnotations';
import { NearbyRepeatersSection } from './contactInfo/NearbyRepeatersSection';
import {
  ActivityChartsSection,
  ChannelAttributionWarning,
  MessageStatsSection,
  MostActiveChannelsSection,
} from './contactInfo/ContactActivitySections';
import {
  ContactBeaconHistorySection,
  ContactPositionsSection,
  ContactTrackerFixesSection,
} from './contactInfo/ContactLocationSections';
import { Button } from './ui/button';
import { NarrowHashMarker } from './NarrowHashMarker';
import { advertPathHashBytes, isNarrowerHash, ownHashBytes } from '../utils/hashWidth';
export { SectionLabel, InfoItem } from './contactInfo/ContactInfoParts';
export {
  ChannelAttributionWarning,
  MessageStatsSection,
  MostActiveChannelsSection,
  ActivityChartsSection,
} from './contactInfo/ContactActivitySections';
export {
  ContactBeaconHistorySection,
  ContactTrackerFixesSection,
} from './contactInfo/ContactLocationSections';
import { nameListed } from '../utils/meshNames';

// Lives in utils so code on the app's first load can use it without this module.
export { contactTypeLabel };

function formatPathHashMode(mode: number, t: TFn): string | null {
  if (mode < 0 || mode > 2) {
    return null;
  }
  return t('contact_hop_width_byte_ids', { n: mode + 1 });
}

/** Which curated region a section belongs to on the full-page desktop view. */
export type ContactInfoRegion = 'all' | 'identity' | 'data' | 'network';

export interface ContactInfoBodyProps {
  contact: Contact;
  contacts: Contact[];
  analytics: ContactAnalytics | null;
  config: RadioConfig | null;
  chartsReady: boolean;
  telemetryLoading: boolean;
  telemetryHistory: TelemetryHistoryEntry[];
  onFetchTelemetry: () => void;
  fromChannel?: boolean;
  onToggleFavorite: (type: 'channel' | 'contact', id: string) => void;
  onNavigateToChannel?: (channelKey: string) => void;
  /** Jump to a message in its conversation (beacon history rows). */
  onNavigateToMessage?: (target: SearchNavigateTarget) => void;
  onSearchMessagesByKey?: (publicKey: string) => void;
  onToggleBlockedKey?: (key: string) => void;
  onToggleBlockedName?: (name: string) => void;
  blockedKeys?: string[];
  blockedNames?: string[];
  trackedTelemetryContacts?: string[];
  onToggleTrackedTelemetryContact?: (publicKey: string) => Promise<void>;
  analyzerSites?: AnalyzerSite[];
  onOpenContactInfo?: (publicKey: string) => void;
  onOpenConversation?: (publicKey: string) => void;
  /** Opens a fleet asset's page (Tools > Fleet). */
  onOpenFleetAsset?: (assetId: number) => void;
  /** User-defined contact/channel groups (server-persisted); omit to hide the
   *  Groups section entirely (e.g. when the caller has no settings loaded). */
  contactGroups?: ContactGroup[];
  onUpdateContactGroups?: (next: ContactGroup[]) => void | Promise<void>;
  /** Which region to render. 'all' = the full single-column stack (mobile Sheet);
   *  'identity' | 'data' | 'network' = only that column's sections (desktop). */
  region?: ContactInfoRegion;
  /** When true, render the contact header (avatar/name/key/type). The desktop
   *  full-page view supplies its own top bar and sets this false. */
  showHeader?: boolean;
  /** The connected radio has the MeshCore 1.18 companion command line. */
  cliSupported?: boolean;
  /** Close what covers the page (the sheet) before a link leads elsewhere. */
  onLeave?: () => void;
}

/**
 * Renders the contact info section stack shared by the mobile Sheet
 * (`ContactInfoPane`) and the desktop full-page view (`ContactInfoView`).
 * With `region="all"` it emits every section in the original order (identical
 * DOM to the legacy pane). With a specific region it emits only that group's
 * sections so the full-page view can lay them out in columns.
 */
export function ContactInfoBody({
  contact,
  contacts,
  analytics,
  config,
  chartsReady,
  telemetryLoading,
  telemetryHistory,
  onFetchTelemetry,
  fromChannel = false,
  onToggleFavorite,
  onNavigateToChannel,
  onNavigateToMessage,
  onSearchMessagesByKey,
  onToggleBlockedKey,
  onToggleBlockedName,
  blockedKeys = [],
  blockedNames = [],
  trackedTelemetryContacts = [],
  onToggleTrackedTelemetryContact,
  analyzerSites = [],
  onOpenContactInfo,
  onOpenConversation,
  onOpenFleetAsset,
  contactGroups,
  onUpdateContactGroups,
  region = 'all',
  showHeader = true,
  cliSupported = false,
  onLeave,
}: ContactInfoBodyProps) {
  const t = useT();
  const { distanceUnit } = useDistanceUnit();
  const coordinateFormat = useCoordinateFormat();

  const show = (group: 'identity' | 'data' | 'network') => region === 'all' || region === group;

  // For a prefix-only contact, look up any soft resolution (a reversible link to a
  // full pubkey matched from the external map). It enriches the display without
  // ever having been written into the contact itself.
  const [softResolution, setSoftResolution] = useState<PartialNodeResolution | null>(null);
  const [losOpen, setLosOpen] = useState(false);
  const contactKey = contact.public_key;
  const contactIsPrefixOnly = isPrefixOnlyContact(contactKey);
  useEffect(() => {
    if (!contactIsPrefixOnly) {
      setSoftResolution(null);
      return;
    }
    let cancelled = false;
    const prefix = contactKey.toLowerCase();
    api
      .listPartialResolutions()
      .then((rows) => {
        if (!cancelled) setSoftResolution(rows.find((r) => r.prefix_hex === prefix) ?? null);
      })
      .catch(() => {
        if (!cancelled) setSoftResolution(null);
      });
    return () => {
      cancelled = true;
    };
  }, [contactKey, contactIsPrefixOnly]);

  const handleClearSoftResolution = useCallback(async () => {
    if (!softResolution) return;
    try {
      await api.deletePartialResolution(softResolution.prefix_hex);
      setSoftResolution(null);
      toast.success(t('partial_sync_resolved_cleared'));
    } catch (err) {
      toast.error(t('partial_sync_toast_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }, [softResolution, t]);

  const effectiveLocation = getEffectiveLocation(contact);
  const distFromUs =
    effectiveLocation && config && isValidLocation(config.lat, config.lon)
      ? calculateDistance(config.lat, config.lon, effectiveLocation.lat, effectiveLocation.lon)
      : null;
  const effectiveRoute = getEffectiveContactRoute(contact);
  const directRoute = getDirectContactRoute(contact);
  const routeHashMode =
    effectiveRoute && effectiveRoute.pathLen >= 0 ? effectiveRoute.pathHashMode : null;
  const routeLabel = routeHashMode !== null ? formatPathHashMode(routeHashMode, t) : null;
  // The node's own width shows in its adverts; a stored route's width need not be it,
  // so both are named when they differ. Only the adverts decide the warning.
  const ownBytes = ownHashBytes(config);
  const advertBytes = analytics ? advertPathHashBytes(analytics.advert_paths) : null;
  const narrowBytes = isNarrowerHash(advertBytes, ownBytes) ? advertBytes : null;
  // A direct route has no hop IDs, so its stored width says nothing next to the adverts'.
  const hopWidthLabel =
    advertBytes === null
      ? routeLabel
      : routeLabel &&
          effectiveRoute &&
          effectiveRoute.pathLen > 0 &&
          routeHashMode !== advertBytes - 1
        ? t('contact_hop_width_route_adverts', {
            route: effectiveRoute.pathHashMode + 1,
            adverts: advertBytes,
          })
        : formatPathHashMode(advertBytes - 1, t);
  const learnedRouteLabel = directRoute ? formatRouteLabel(directRoute.path_len, true) : null;
  const isPrefixOnlyResolvedContact = contactIsPrefixOnly;
  // The pubkey to hand an analyzer lookup: the contact's own full key, or, for a
  // prefix-only contact, the soft-resolved full key (when one exists).
  const analyzerLookupKey = isPrefixOnlyResolvedContact
    ? (softResolution?.resolved_pubkey ?? null)
    : contact.public_key;
  // meshcomod's command contact runs on the radio itself: it never adverts and is
  // not a node on the mesh, so the mesh, permission and sharing parts are hidden.
  const isLocalCommandContact = isMeshcomodCommandContact(contact.public_key);
  const isUnknownFullKeyResolvedContact =
    !isPrefixOnlyResolvedContact &&
    !isLocalCommandContact &&
    isUnknownFullKeyContact(contact.public_key, contact.last_advert);
  const isRepeater = contact.type === CONTACT_TYPE_REPEATER;

  return (
    <>
      {showHeader && region === 'all' && (
        <div className="px-5 pt-5 pb-4 border-b border-border">
          <div className="flex items-start gap-4">
            <ContactAvatar
              name={contact.name}
              publicKey={contact.public_key}
              size={56}
              contactType={contact.type}
            />
            <div className="flex-1 min-w-0">
              <div className="flex min-w-0 items-center gap-1">
                <h2 className="text-lg font-semibold truncate">
                  {getContactDisplayName(
                    contact.name,
                    contact.public_key,
                    contact.last_advert,
                    contact.nickname
                  )}
                </h2>
                <ContactRenameButton
                  contact={contact}
                  label={getContactDisplayName(
                    contact.name,
                    contact.public_key,
                    contact.last_advert,
                    contact.nickname
                  )}
                />
              </div>
              {contact.nickname?.trim() && contact.name && (
                <span className="block truncate text-xs text-muted-foreground">
                  {t('contacts_page_advertised_as', { name: contact.name })}
                </span>
              )}
              <span
                className="text-xs font-mono text-muted-foreground cursor-pointer hover:text-primary transition-colors block truncate"
                role="button"
                tabIndex={0}
                onKeyDown={handleKeyboardActivate}
                onClick={() => {
                  void copyText(contact.public_key).then(
                    () => {
                      toast.success(t('toast_public_key_copied'));
                    },
                    () => {}
                  );
                }}
                title={t('a11y_click_to_copy')}
              >
                {contact.public_key}
              </span>
              <div className="flex items-center gap-2 mt-1.5">
                <span className="text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium">
                  {contactTypeLabel(contact.type, t)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {region === 'all' && (
        <ContactBlockedNotice
          key={contact.public_key}
          contact={contact}
          blockedKeys={blockedKeys}
          blockedNames={blockedNames}
          onToggleBlockedKey={onToggleBlockedKey}
          onToggleBlockedName={onToggleBlockedName}
          className="mx-5 mt-4"
        />
      )}

      {show('identity') && isPrefixOnlyResolvedContact && (
        <div className="mx-5 mt-4 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {t('contact_prefix_only_banner')}
        </div>
      )}

      {show('identity') && isUnknownFullKeyResolvedContact && (
        <div className="mx-5 mt-4 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
          {t('contact_unknown_full_key_banner')}
        </div>
      )}

      {show('identity') && <ContactAdvertClockNotice contact={contact} />}

      {show('identity') && isLocalCommandContact && (
        <div className="mx-5 mt-4 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
          {t('meshcomod_contact_notice')}
        </div>
      )}

      {show('identity') && (
        <div className="px-5 py-3 border-b border-border">
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            {contact.last_seen && (
              <InfoItem label={t('contact_last_seen')} value={formatTime(contact.last_seen)} />
            )}
            {contact.first_seen && (
              <InfoItem label={t('contact_first_heard')} value={formatTime(contact.first_seen)} />
            )}
            {contact.last_contacted && (
              <InfoItem
                label={t('contact_last_contacted')}
                value={formatTime(contact.last_contacted)}
              />
            )}
            {distFromUs !== null && (
              <InfoItem
                label={t('contact_distance')}
                value={formatDistance(distFromUs, distanceUnit)}
              />
            )}
            {effectiveRoute && (
              <InfoItem
                label={t('contact_routing')}
                value={
                  effectiveRoute.forced ? (
                    <span>
                      {formatRouteLabel(effectiveRoute.pathLen, true)}{' '}
                      <span className="text-destructive">{t('contact_forced_suffix')}</span>
                      {effectiveRoute.pathLen > 0 && (
                        <span className="block break-words font-mono text-xs">
                          {parsePathHops(effectiveRoute.path, effectiveRoute.pathLen)
                            .join(' > ')
                            .toLowerCase()}
                        </span>
                      )}
                    </span>
                  ) : (
                    formatRouteLabel(effectiveRoute.pathLen, true)
                  )
                }
              />
            )}
            {hasRoutingOverride(contact) && learnedRouteLabel && (
              <InfoItem label={t('contact_learned_route')} value={learnedRouteLabel} />
            )}
            {hopWidthLabel && (
              <InfoItem
                label={t('contact_hop_width')}
                value={
                  narrowBytes !== null && ownBytes !== null ? (
                    <span className="inline-flex items-center gap-1">
                      {hopWidthLabel}
                      <NarrowHashMarker nodeBytes={narrowBytes} ownBytes={ownBytes} />
                    </span>
                  ) : (
                    hopWidthLabel
                  )
                }
              />
            )}
            {analytics?.clock && (
              <InfoItem
                label={t('contact_clock')}
                value={
                  <span
                    className={analytics.clock.state === 'in_sync' ? undefined : 'text-warning'}
                    title={t('contact_clock_title', {
                      time: formatTime(analytics.clock.measured_at),
                    })}
                  >
                    {analytics.clock.state === 'in_sync'
                      ? t('contact_clock_in_sync')
                      : t(
                          analytics.clock.state === 'ahead'
                            ? 'contact_clock_ahead'
                            : 'contact_clock_behind',
                          { duration: formatDuration(Math.abs(analytics.clock.offset_seconds)) }
                        )}
                  </span>
                }
              />
            )}
          </div>
          {!isPrefixOnlyResolvedContact && !isLocalCommandContact && (
            <ContactKeepRoute contact={contact} />
          )}
          {contact.type === CONTACT_TYPE_ROOM && (
            <RoomClockNotice contact={contact} className="mt-2" />
          )}
        </div>
      )}

      {show('identity') && effectiveLocation && (
        <div className="px-5 py-3 border-b border-border">
          <SectionLabel>{t('contact_location')}</SectionLabel>
          <span
            className="text-sm font-mono cursor-pointer hover:text-primary hover:underline transition-colors"
            role="button"
            tabIndex={0}
            onKeyDown={handleKeyboardActivate}
            onClick={() => {
              const url =
                window.location.origin +
                window.location.pathname +
                getMapFocusHash(contact.public_key);
              window.open(url, '_blank');
            }}
            title={t('contact_view_on_map')}
          >
            {formatCoordinates(effectiveLocation.lat, effectiveLocation.lon, coordinateFormat)}
          </span>
          {config && distFromUs !== null && (
            <>
              <button
                type="button"
                className="mt-2 text-sm flex items-center gap-2 hover:text-primary transition-colors"
                onClick={() => setLosOpen(true)}
                title={t('los_to_me_title')}
              >
                <Mountain className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                <span>{t('los_to_me')}</span>
              </button>
              <LineOfSightDialog
                open={losOpen}
                onClose={() => setLosOpen(false)}
                a={{ lat: config.lat, lon: config.lon, label: config.name }}
                b={{
                  ...effectiveLocation,
                  label: getContactDisplayName(
                    contact.name,
                    contact.public_key,
                    contact.last_advert,
                    contact.nickname
                  ),
                }}
                radioFreqMhz={config.radio?.freq ?? null}
              />
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-2 -ml-2 gap-2"
            data-testid="contact-reach-forecast"
            onClick={() => {
              const url = reachLinkAtSite(effectiveLocation, config);
              if (url) window.open(url, '_blank');
            }}
            title={t('contact_reach_forecast_title')}
          >
            <Radar className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            {t('reach_popup_from_here')}
          </Button>
        </div>
      )}

      {show('data') && !isLocalCommandContact && (
        <ContactTelemetrySection
          t={t}
          contact={contact}
          loading={telemetryLoading}
          onFetch={onFetchTelemetry}
          telemetryHistory={telemetryHistory}
          isTracked={trackedTelemetryContacts.includes(contact.public_key)}
          onToggleTracked={onToggleTrackedTelemetryContact}
        />
      )}

      {/* Observer firmware runs as a repeater or a room server; meshcomod companions
          serve the same OIDs. */}
      {show('data') &&
        !isPrefixOnlyResolvedContact &&
        (isRepeater ||
          contact.type === CONTACT_TYPE_ROOM ||
          contact.type === CONTACT_TYPE_CLIENT) && <ContactSnmpSection contact={contact} />}

      {show('identity') && (
        <div className="px-5 py-3 border-b border-border">
          <button
            type="button"
            className="text-sm flex items-center gap-2 hover:text-primary transition-colors"
            onClick={() => onToggleFavorite('contact', contact.public_key)}
            title={t('contact_favorite_ack_hint')}
          >
            {contact.favorite ? (
              <>
                <Star className="h-6 w-6 fill-current text-favorite" aria-hidden="true" />
                <span>{t('common_remove_from_favorites')}</span>
              </>
            ) : (
              <>
                <Star className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                <span>{t('common_add_to_favorites')}</span>
              </>
            )}
          </button>
        </div>
      )}

      {show('identity') && contactGroups && onUpdateContactGroups && (
        <ContactGroupsSection
          t={t}
          contactKey={contact.public_key}
          contactGroups={contactGroups}
          onUpdateContactGroups={onUpdateContactGroups}
        />
      )}

      {show('data') && (
        <ContactAnnotations
          contact={contact}
          contacts={contacts}
          ownPublicKey={config?.public_key ?? null}
          t={t}
          onOpenContact={onOpenContactInfo}
          onOpenConversation={onOpenConversation}
        />
      )}

      {show('identity') && !isPrefixOnlyResolvedContact && (
        <ContactFleetSection publicKey={contact.public_key} onOpenFleetAsset={onOpenFleetAsset} />
      )}

      {show('identity') && !isPrefixOnlyResolvedContact && !isLocalCommandContact && (
        <ContactNodeWatchSection publicKey={contact.public_key} />
      )}

      {show('identity') && !isPrefixOnlyResolvedContact && !isLocalCommandContact && (
        <ContactRadioResidencyControl contact={contact} />
      )}

      {show('identity') && !isPrefixOnlyResolvedContact && !isLocalCommandContact && (
        <ContactTelemetryPermissionsControl contact={contact} />
      )}

      {show('identity') &&
        !isPrefixOnlyResolvedContact &&
        !isLocalCommandContact &&
        contact.type === CONTACT_TYPE_CLIENT && <ContactRemoteCliControl contact={contact} />}

      {show('identity') && !isPrefixOnlyResolvedContact && !isLocalCommandContact && (
        <ContactLinkShare
          key={contact.public_key}
          load={() => api.getContactUri(contact.public_key)}
          hint={t('contact_link_contact_hint')}
          className="px-5 py-3 border-b border-border"
          shareTag={formatContactShare(
            contact.public_key,
            contact.type,
            contact.name || contact.public_key.slice(0, 8)
          )}
        />
      )}

      {show('identity') && (onToggleBlockedKey || onToggleBlockedName || isRepeater) && (
        <div className="px-5 py-3 border-b border-border space-y-2">
          {onToggleBlockedKey && (
            <button
              type="button"
              className="text-sm flex items-center gap-2 hover:text-primary transition-colors"
              onClick={() => onToggleBlockedKey(contact.public_key)}
            >
              {blockedKeys.includes(contact.public_key.toLowerCase()) ? (
                <>
                  <Ban className="h-6 w-6 text-destructive" aria-hidden="true" />
                  <span>{t('contact_unblock_key')}</span>
                </>
              ) : (
                <>
                  <Ban className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                  <span>{t('contact_block_key')}</span>
                </>
              )}
            </button>
          )}
          {onToggleBlockedName && contact.name && (
            <button
              type="button"
              className="text-sm flex items-center gap-2 hover:text-primary transition-colors"
              onClick={() => onToggleBlockedName(contact.name!)}
            >
              {nameListed(blockedNames, contact.name) ? (
                <>
                  <Ban className="h-6 w-6 text-destructive" aria-hidden="true" />
                  <span>{t('contact_unblock_name_named', { name: contact.name })}</span>
                </>
              ) : (
                <>
                  <Ban className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                  <span>{t('contact_block_name_named', { name: contact.name })}</span>
                </>
              )}
            </button>
          )}
          {isRepeater && (
            <ContactSpamRepeaterAction
              key={contact.public_key}
              contact={contact}
              contacts={contacts}
              onLeave={onLeave}
            />
          )}
        </div>
      )}

      {show('identity') && !isRepeater && onSearchMessagesByKey && (
        <div className="px-5 py-3 border-b border-border">
          <button
            type="button"
            className="text-sm flex items-center gap-2 hover:text-primary transition-colors"
            onClick={() => onSearchMessagesByKey(contact.public_key)}
          >
            <Search className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
            <span>{t('contact_search_messages_by_key')}</span>
          </button>
        </div>
      )}

      {show('identity') && isPrefixOnlyResolvedContact && softResolution && (
        <div className="px-5 py-3 border-b border-border space-y-1">
          <div className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
            {t('partial_sync_resolved_label')}
          </div>
          <div className="text-sm">
            <span className="font-medium">
              {softResolution.resolved_name || softResolution.resolved_pubkey.slice(0, 12)}
            </span>
            <span className="ml-2 font-mono text-xs text-muted-foreground">
              {softResolution.resolved_pubkey.slice(0, 16)}
            </span>
          </div>
          <div className="text-tiny text-muted-foreground">
            {t('partial_sync_resolved_soft_note')}
          </div>
          <Button
            variant="link"
            size="inline"
            type="button"
            className="text-xs text-muted-foreground hover:text-primary underline"
            onClick={handleClearSoftResolution}
          >
            {t('partial_sync_resolved_clear')}
          </Button>
        </div>
      )}

      {show('identity') &&
        analyzerLookupKey &&
        (() => {
          const url = buildTriangulatorUrl(analyzerLookupKey);
          if (!url) return null;
          return (
            <div className="px-5 py-3 border-b border-border">
              <button
                type="button"
                className="text-sm flex items-center gap-2 hover:text-primary transition-colors"
                onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
                title={t('contact_triangulate_title')}
              >
                <ExternalLink className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                <span>{t('contact_triangulate_label')}</span>
              </button>
            </div>
          );
        })()}

      {show('identity') && analyzerLookupKey && analyzerSites.length > 0 && (
        <div className="px-5 py-3 border-b border-border space-y-2">
          {analyzerSites.map((site) => {
            const url = buildNodeLookupUrl(site, analyzerLookupKey);
            if (!url) return null;
            return (
              <button
                key={site.name}
                type="button"
                className="text-sm flex items-center gap-2 hover:text-primary transition-colors"
                onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}
                title={t('contact_analyzer_lookup_title', { name: site.name })}
              >
                <ExternalLink className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                <span>{t('contact_analyzer_lookup_label', { name: site.name })}</span>
              </button>
            );
          })}
        </div>
      )}

      {show('identity') &&
        !isPrefixOnlyResolvedContact &&
        contact.public_key.length === 64 &&
        !contact.name && <ResolveNameButton publicKey={contact.public_key} t={t} />}

      {show('network') && !isPrefixOnlyResolvedContact && !isLocalCommandContact && (
        <div className="px-5 py-3 border-b border-border">
          <SectionLabel>{t('contact_radio_heading')}</SectionLabel>
          <ContactRadioProfileSection publicKey={contact.public_key} />
        </div>
      )}

      {show('network') &&
        contact.type === CONTACT_TYPE_CLIENT &&
        !isPrefixOnlyResolvedContact &&
        !isLocalCommandContact && (
          <div className="px-5 py-3 border-b border-border">
            <CompanionCliConsole
              target={{ kind: 'contact', publicKey: contact.public_key }}
              cliSupported={cliSupported}
            />
          </div>
        )}

      {show('network') &&
        analytics &&
        (() => {
          const sevenDaysAgo = Math.floor(Date.now() / 1000) - 7 * 86400;
          const recent = analytics.nearest_repeaters.filter((r) => r.last_seen >= sevenDaysAgo);
          if (recent.length === 0) return null;
          return (
            <div className="px-5 py-3 border-b border-border">
              <SectionLabel>{t('contact_nearest_repeaters_hops')}</SectionLabel>
              <div className="space-y-1">
                {recent.map((r) => (
                  <div key={r.public_key} className="flex justify-between items-center text-sm">
                    <span className="truncate">{r.name || r.public_key.slice(0, 12)}</span>
                    {/* eslint-disable i18next/no-literal-string */}
                    <span className="text-xs text-muted-foreground shrink-0 ml-2">
                      {r.path_len === 0
                        ? t('contact_direct')
                        : t('contact_hop_count', { count: r.path_len })}{' '}
                      · {r.heard_count}x
                    </span>
                    {/* eslint-enable i18next/no-literal-string */}
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

      {show('network') &&
        contact.public_key.length === 64 &&
        !isPrefixOnlyResolvedContact &&
        !isLocalCommandContact && (
          <ContactLoopsSection publicKey={contact.public_key} alwaysShow={isRepeater} />
        )}

      {show('network') &&
        isRepeater &&
        contact.public_key.length === 64 &&
        !isPrefixOnlyResolvedContact &&
        !isLocalCommandContact && <ContactScopeAuditSection publicKey={contact.public_key} />}

      {show('network') && isRepeater && isValidLocation(contact.lat, contact.lon) && (
        <NearbyRepeatersSection
          t={t}
          contact={contact}
          contacts={contacts}
          distanceUnit={distanceUnit}
        />
      )}

      {show('network') && analytics && analytics.advert_paths.length > 0 && (
        <div className="px-5 py-3 border-b border-border">
          <SectionLabel>{t('contact_recent_advert_paths')}</SectionLabel>
          <div className="space-y-1.5">
            {analytics.advert_paths.map((p) => (
              <div
                key={p.path + p.first_seen}
                className="flex justify-between items-start gap-2 text-sm"
              >
                <span className="font-mono text-xs break-all">
                  {p.path
                    ? parsePathHops(p.path, p.path_len).join(' → ')
                    : t('contact_direct_path')}
                </span>
                {/* eslint-disable i18next/no-literal-string */}
                <span className="text-xs text-muted-foreground shrink-0">
                  {p.heard_count}x · {formatTime(p.last_seen)}
                </span>
                {/* eslint-enable i18next/no-literal-string */}
              </div>
            ))}
          </div>
        </div>
      )}

      {show('network') && analytics && analytics.path_scores.length > 0 && (
        <div className="px-5 py-3 border-b border-border">
          <SectionLabel>{t('contact_path_scores')}</SectionLabel>
          <p className="text-xs text-muted-foreground mb-1.5">{t('contact_path_scores_hint')}</p>
          <div className="space-y-1.5">
            {analytics.path_scores.map((p) => (
              <div
                key={`${p.path_len}:${p.path}`}
                className="flex justify-between items-start gap-2 text-sm"
                data-testid="contact-path-score"
              >
                <span className="font-mono text-xs break-all">
                  {p.path_len < 0
                    ? t('contact_path_score_flood')
                    : p.path
                      ? parsePathHops(p.path, p.path_len).join(' → ')
                      : t('contact_direct_path')}
                </span>
                <span className="text-xs text-muted-foreground shrink-0 text-right">
                  {t('contact_path_score_detail', {
                    score: Math.round(p.score * 100),
                    ok: p.success_count,
                    attempts: p.attempt_count,
                    trip: p.last_trip_ms != null ? `${(p.last_trip_ms / 1000).toFixed(1)} s` : '-',
                  })}
                  {' · '}
                  {formatTime(p.last_used)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {show('network') &&
        contact.type === CONTACT_TYPE_CLIENT &&
        contact.public_key.length === 64 &&
        !isLocalCommandContact && <ContactRouteSuggestionsSection publicKey={contact.public_key} />}

      {show('network') && fromChannel && (
        <ChannelAttributionWarning
          t={t}
          includeAliasNote={Boolean(analytics && analytics.name_history.length > 1)}
        />
      )}

      {show('network') && analytics && analytics.name_history.length > 1 && (
        <div className="px-5 py-3 border-b border-border">
          <SectionLabel>{t('contact_also_known_as')}</SectionLabel>
          <div className="space-y-1">
            {analytics.name_history.map((h) => (
              <div key={h.name} className="flex justify-between items-center text-sm">
                <span className="font-medium truncate">{h.name}</span>
                <span className="text-xs text-muted-foreground shrink-0 ml-2">
                  {formatTime(h.first_seen)} &ndash; {formatTime(h.last_seen)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {show('network') && <ContactPositionsSection publicKey={contact.public_key} t={t} />}

      {show('network') && (
        <ContactBeaconHistorySection
          publicKey={contact.public_key}
          t={t}
          onNavigateToMessage={onNavigateToMessage}
        />
      )}

      {show('network') && <ContactTrackerFixesSection publicKey={contact.public_key} t={t} />}

      {show('network') && !isRepeater && (
        <>
          <MessageStatsSection
            t={t}
            dmMessageCount={analytics?.dm_message_count ?? 0}
            channelMessageCount={analytics?.channel_message_count ?? 0}
          />

          <ActivityChartsSection analytics={analytics} ready={chartsReady} t={t} />

          <MostActiveChannelsSection
            t={t}
            channels={analytics?.most_active_rooms ?? []}
            onNavigateToChannel={onNavigateToChannel}
          />
        </>
      )}
    </>
  );
}

function ResolveNameButton({ publicKey, t }: { publicKey: string; t: TFn }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const result = await api.resolveContactName(publicKey);
      const source = result.source ?? '';
      if (result.status === 'resolved') {
        toast.success(t('contact_resolve_name_resolved', { name: result.name ?? '', source }));
      } else if (result.status === 'not_found') {
        toast.info(t('contact_resolve_name_not_found', { source }));
      } else if (result.status === 'no_sources') {
        toast.info(t('contact_resolve_name_no_sources'));
      } else {
        toast.info(t('contact_resolve_name_already_named'));
      }
    } catch {
      toast.error(t('contact_resolve_name_failed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="px-5 py-3 border-b border-border">
      <button
        type="button"
        className="text-sm flex items-center gap-2 hover:text-primary transition-colors disabled:opacity-50"
        disabled={busy}
        onClick={() => void run()}
        title={t('contact_resolve_name_hint')}
      >
        <Search className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
        <span>{busy ? t('contact_resolve_name_busy') : t('contact_resolve_name_button')}</span>
      </button>
    </div>
  );
}

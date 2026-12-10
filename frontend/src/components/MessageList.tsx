import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useMemo,
  useState,
  lazy,
  Suspense,
  type ComponentProps,
  type ReactNode,
} from 'react';
import type {
  AnalyzerSite,
  Channel,
  Contact,
  Message,
  MessagePath,
  RadioConfig,
  RawPacket,
  VesselType,
} from '../types';
import { buildChannelLookupUrl, buildNodeLookupUrl } from '../utils/analyzerLink';
import { CONTACT_TYPE_ROOM, TXT_TYPE_CLI_COMMAND, TXT_TYPE_GROUP_DATA } from '../types';
import type { MessageImage } from '../types';
import { RemoteCliCommandRow } from './RemoteCliCommandRow';
import { api } from '../api';
import {
  findLinkedChannelReferences,
  formatTime,
  parseSenderFromText,
} from '../utils/messageParser';
import {
  giphyUrlForId,
  isReactionPayload,
  parseGifPayload,
  parseMeshCoreOneReaction,
  parseReaction,
  parseReactionV1,
  splitReplyMention,
  parseMarker,
  type ParsedMarker,
} from '../utils/meshcoreOpenPayloads';
import { parseSarMarker } from '../utils/sarPayloads';
import { groupDataOwner } from '../utils/groupDataTypes';
import { messageImageSrc } from '../utils/messageImage';
import {
  parseTeamPayload,
  teamBeaconIcon,
  teamWaypointIcon,
  type TeamCapabilityPayload,
  type TeamPayload,
} from '../utils/teamPayloads';
import { teamBeaconDetails, teamWaypointTypeName } from '../utils/teamPayloadText';
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  FileQuestion,
  Layers,
  ImageOff,
  ListFilter,
  MapPin,
  MapPinOff,
  Megaphone,
  Radio,
  Route,
  Shrink,
} from 'lucide-react';
import { SignatureBadge } from './SignatureBadge';
import { useRichPayloads } from '../contexts/RichPayloadContext';
import { useMessageLayout } from '../contexts/MessageLayoutContext';
import { useLocationPreview } from '../contexts/LocationPreviewContext';
import { usePathHopWidth } from '../contexts/PathHopWidthContext';
import {
  formatHopCounts,
  formatPathHopWidths,
  isDirectMessage,
  isMessageHiddenByHopWidth,
  type SenderInfo,
} from '../utils/pathUtils';
import { getDirectContactRoute, getEffectiveLocation } from '../utils/pathUtils';
import { classifyMessageScope, formatTransportCode } from '../utils/messageScope';
import { getSavedHideUnscoped, setSavedHideUnscoped } from '../utils/messageHopFilterPreference';
import { ContactAvatar } from './ContactAvatar';
import { hashString } from '../utils/contactAvatar';
import { PathModal } from './PathModal';
import { ShareCardDialog } from '../share/ShareCardDialog';
import { useMessageRouteBuild, type MessageShareTarget } from '../share/cards/useMessageRouteShare';
import { MessageListSkeleton } from './ui/skeleton';
import { RawPacketInspectorDialog } from './RawPacketDetailModal';
import { MessageRowActions } from './MessageRowActions';
import { MessageTranslationBlock, useMessageTranslations } from './MessageTranslation';
import { saveMessageBookmarkNote, toggleMessageBookmark } from '../utils/bookmarkActions';
import { ReactionTargetLink, type ReactionAnalyzerLookup } from './ReactionTargetLink';
import { toast } from './ui/sonner';
import { AddToBotListDialog } from './AddToBotListDialog';
import {
  botSenderName,
  getBotListsState,
  isBotMessage,
  isBotName,
  setBotListsState,
  useBotLists,
} from '../utils/botLists';
import { handleKeyboardActivate } from '../utils/a11y';
import { classifyHashtag, buildNameSet, type HashtagState } from '../lib/hashtagChannelState';
import { tokenizeMessageText, type ChatToken, type TokenizeOptions } from '../utils/chatEntities';
import { MentionPill } from './MentionPill';
import {
  hasMarkup,
  messageEntities,
  parseChatMarkup,
  plainMessageText,
  resolveReplyQuote,
  type MarkupNode,
  type MarkupSpanStyle,
  type QuoteCandidate,
  type ReplyAnchor,
} from '../utils/chatMarkup';
import { useChatMarkup } from '../utils/chatMarkupPreference';
import { formatCoordinates, useCoordinateFormat } from '../utils/coordinateFormat';
import { useVirtualizer } from '@tanstack/react-virtual';
import { cn } from '@/lib/utils';
import { useLocale, useT, type TFn } from '../i18n';
import { sfBucket } from '../utils/radioSf';
import { MessageSfPill } from './RadioSfPill';
import { useSmazIndicator } from '../utils/smazIndicatorPreference';
import {
  groupSplitMessages,
  useSplitGrouping,
  useSplitGroupingBare,
  type SplitGroup,
} from '../utils/splitMessages';
import { DistressBadge } from './DistressBadge';
import { useIsNarrowTouch } from '../map/controls/breakpoints';

// Narrow touch screens (#390): time and badges kept together as one unit; the
// gap before it lives on the preceding element so a wrapped unit has no indent.
const META_UNIT_CLASS = 'inline-flex flex-wrap items-baseline [&>*:first-child]:ml-0';

interface MessageListProps {
  messages: Message[];
  contacts: Contact[];
  channels?: Channel[];
  /** Second line under "No messages yet". */
  emptyHint?: string;
  loading: boolean;
  loadingOlder?: boolean;
  hasOlderMessages?: boolean;
  /** Id of the oldest unread message, from the server. Null when nothing is unread. */
  unreadMarkerMessageId?: number | null;
  /**
   * Per-hop byte widths (1/2/3) hidden by the "Hide by hop size" filter. Stored
   * server-side (app setting `hidden_hop_widths`); when omitted the filter is
   * kept in local component state only.
   */
  hiddenHopWidths?: readonly number[];
  /** Persist a new hidden-width selection (sorted, deduplicated). */
  onHiddenHopWidthsChange?: (widths: number[]) => void;
  /**
   * SFs (5-12; 0 = no stored settings) hidden by the SF filter. Stored
   * server-side (app setting `hidden_radio_sfs`); local state when omitted.
   */
  hiddenRadioSfs?: readonly number[];
  onHiddenRadioSfsChange?: (sfs: number[]) => void;
  /**
   * Whether the "Hide malformed" filter hides messages the server flagged as
   * malformed. Stored server-side (app setting `hide_malformed`); when omitted
   * the filter is kept in local component state only.
   */
  hideMalformed?: boolean;
  /** Persist the "Hide malformed" filter. */
  onHideMalformedChange?: (hide: boolean) => void;
  /** Hide messages whose sender matches a name pattern (app setting `hide_name_filtered`). */
  hideNameFiltered?: boolean;
  /** Persist the "Hide by name pattern" filter; without it the menu leaves the option out. */
  onHideNameFilteredChange?: (hide: boolean) => void;
  /**
   * Spam Guard master switch. While on, flagged messages carry a marker, the
   * filter menu offers "Hide spam" and each incoming channel message gets
   * "This is spam" / "Not spam".
   */
  spamGuardEnabled?: boolean;
  /** Whether "Hide spam" hides messages Spam Guard flagged (app setting `hide_spam`). */
  hideSpam?: boolean;
  onHideSpamChange?: (hide: boolean) => void;
  /** Whether "Hide duplicates" hides messages Spam Guard caught as a duplicate (app setting `hide_duplicates`). */
  hideDuplicates?: boolean;
  onHideDuplicatesChange?: (hide: boolean) => void;
  /** The user's answer on one message: true = this is spam, false = not spam. */
  onSpamFeedback?: (message: Message, spam: boolean) => void;
  /** Whether "Hide bots" hides senders on enabled bot lists (app setting `hide_bots`). */
  hideBots?: boolean;
  onHideBotsChange?: (hide: boolean) => void;
  onDismissUnreadMarker?: () => void;
  /** Called when the unread boundary is not in loaded history and must be jumped to. */
  onNavigateToUnread?: (messageId: number) => void;
  /** Scroll to (loading around if needed) a message in this conversation. */
  onJumpToMessage?: (messageId: number) => void;
  /** Send an emoji reaction to a message. */
  onReactToMessage?: (messageId: number, emoji: string) => void;
  /** Prefill the composer with a reply to a message. */
  onReplyToMessage?: (message: Message) => void;
  /** Hard-delete a message (row + linked raw packet + any reactions to it). */
  onDeleteMessage?: (message: Message) => void;
  /** Retry a failed outgoing DM (a new copy replaces the failed one). */
  onRetryDirectMessage?: (messageId: number) => void | Promise<void>;
  /** Mark the conversation unread from (and including) this message. */
  onMarkUnreadFromMessage?: (message: Message) => void;
  onSenderClick?: (sender: string) => void;
  onLoadOlder?: () => void;
  onResendChannelMessage?: (messageId: number, newTimestamp?: boolean) => void;
  onChannelReferenceClick?: (channelName: string) => void;
  registryNames?: Set<string>;
  autoAddMentionedChannels?: boolean;
  onHashtagAdded?: (channelName: string) => void;
  onCoordinateClick?: (lat: number, lon: number, label: string) => void;
  /** Parse 64-hex public keys into contact/analyzer lookups (server setting). */
  parsePubkeys?: boolean;
  /** Parse GPS coordinates into location cards (server setting). */
  parseCoordinates?: boolean;
  /** Render URLs as clickable links (server setting; default on). */
  linkifyUrls?: boolean;
  /** Configured external analyzer sites, for unknown-pubkey lookups. */
  analyzerSites?: AnalyzerSite[];
  /** Show a messenger-style preview card for the first URL in a message. */
  showUrlPreviews?: boolean;
  radioName?: string;
  config?: RadioConfig | null;
  onOpenContactInfo?: (publicKey: string, fromChannel?: boolean) => void;
  /** Add a contact shared inline as `<pubkey:type:Name>` (upstream issue #347). */
  onAddSharedContact?: (publicKey: string, name: string, type: number) => void | Promise<void>;
  targetMessageId?: number | null;
  onTargetReached?: () => void;
  hasNewerMessages?: boolean;
  loadingNewer?: boolean;
  onLoadNewer?: () => void;
  onJumpToBottom?: () => void;
  preSorted?: boolean;
  /**
   * Offer Translate on messages (Ollama on with a model set). The text is
   * translated into the UI language on the Ollama server, one message per click.
   */
  translateEnabled?: boolean;
}

/** An outgoing DM that ran out of retries without an ACK can be retried by hand. */
function isRetryable(msg: Message): boolean {
  return msg.outgoing && msg.type === 'PRIV' && msg.acked === 0 && msg.failed_at != null;
}

// Renders a MeshCore Open GIF payload, falling back to the raw text on load error.
function GifPayload({ gifId, rawText }: { gifId: string; rawText: string }) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <>{rawText}</>;
  }
  const url = giphyUrlForId(gifId);
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-block"
      title={t('chat_open_gif_on_giphy')}
    >
      <img
        src={url}
        alt={t('chat_gif_alt')}
        loading="lazy"
        onError={() => setFailed(true)}
        className="max-w-[240px] max-h-[240px] rounded-md"
      />
    </a>
  );
}

// Renders a reaction generically (emoji + "reacted"); the target message is not
// resolved (see issues #291 and #354). MeshCore One reactions name the target's
// sender, so show that when it is there.
function ReactionPayload({ emoji, targetSender }: { emoji: string; targetSender?: string }) {
  const t = useT();
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="text-xl leading-none">{emoji}</span>
      <span className="text-xs text-muted-foreground italic">
        {targetSender ? t('chat_reacted_to', { sender: targetSender }) : t('chat_reacted')}
      </span>
    </span>
  );
}

const BookmarksView = lazy(() =>
  import('./BookmarksView').then((m) => ({ default: m.BookmarksView }))
);
const LocationPreviewMap = lazy(() =>
  import('./LocationPreviewMap').then((m) => ({ default: m.LocationPreviewMap }))
);

const UrlPreviewCard = lazy(() =>
  import('./UrlPreviewCard').then((m) => ({ default: m.UrlPreviewCard }))
);

// Renders a MeshCore Open location marker (m:<lat>,<lon>|<label>|poi) as a
// clickable card. Clicking opens the built-in map centered on the point. When
// the inline-preview preference is on, a small map preview is shown below.
function MarkerMessage({
  marker,
  sourceText,
  mapLabel,
  details,
  onCoordinateClick,
}: {
  marker: ParsedMarker;
  /** Original text when it differs from the shown position (an MGRS reference). */
  sourceText?: string;
  /** Label handed to the map when it differs from the card's (default: the marker label). */
  mapLabel?: string;
  /** Extra lines shown under the card, above the map preview. */
  details?: ReactNode;
  onCoordinateClick?: (lat: number, lon: number, label: string) => void;
}) {
  const t = useT();
  const { showLocationPreview } = useLocationPreview();
  const coordinateFormat = useCoordinateFormat();
  const coords = formatCoordinates(marker.lat, marker.lon, coordinateFormat, 6);
  const inner = (
    <>
      <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="flex flex-col text-left">
        {marker.label && <span className="font-medium leading-tight">{marker.label}</span>}
        {sourceText && sourceText !== coords && (
          <span className="font-mono text-xs leading-tight">{sourceText}</span>
        )}
        <span className="font-mono text-xs text-muted-foreground">{coords}</span>
      </span>
    </>
  );
  const card = onCoordinateClick ? (
    <button
      type="button"
      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background/50 px-2 py-1 transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => onCoordinateClick(marker.lat, marker.lon, mapLabel ?? marker.label)}
      title={t('chat_location_show_on_map')}
      aria-label={t('chat_location_show_on_map_aria', { place: marker.label || coords })}
    >
      {inner}
    </button>
  ) : (
    <span className="inline-flex items-center gap-1.5">{inner}</span>
  );

  if (!showLocationPreview) {
    return details ? (
      <span className="inline-flex flex-col items-start gap-1">
        {card}
        {details}
      </span>
    ) : (
      card
    );
  }

  return (
    <span className="flex w-full max-w-sm flex-col gap-1">
      <span className="inline-flex flex-col items-start gap-1">
        {card}
        {details}
      </span>
      <Suspense
        fallback={
          <div className="mt-1 h-[140px] rounded border border-border bg-muted/30 animate-pulse" />
        }
      >
        <LocationPreviewMap
          lat={marker.lat}
          lon={marker.lon}
          ariaLabel={t('chat_location_preview_aria', { place: marker.label || coords })}
        />
      </Suspense>
    </span>
  );
}

// Status phrases under a MeshCore TEAM card.
function TeamDetails({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <span
      className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted-foreground"
      data-testid="team-payload-details"
    >
      {items.map((item, index) => (
        <span key={index}>{item}</span>
      ))}
    </span>
  );
}

// A MeshCore TEAM payload with no position to show: a titled card with details.
function TeamInfoCard({ icon, title, items }: { icon: ReactNode; title: string; items: string[] }) {
  return (
    <span
      className="inline-flex flex-col gap-0.5 rounded-md border border-border bg-background/50 px-2 py-1"
      data-testid="team-payload-card"
    >
      <span className="inline-flex items-center gap-1.5 font-medium">
        {icon}
        {title}
      </span>
      <TeamDetails items={items} />
    </span>
  );
}

function teamCapabilityDetails(capability: TeamCapabilityPayload, t: TFn): string[] {
  const items: string[] = [];
  if (capability.alias) items.push(t('team_cap_alias', { alias: capability.alias }));
  if (capability.customFirmware) items.push(t('team_cap_custom_firmware'));
  if (capability.forwardingCapable) items.push(t('team_cap_forwarding'));
  if (capability.autonomousEnabled) items.push(t('team_cap_autonomous_enabled'));
  else if (capability.autonomousCapable) items.push(t('team_cap_autonomous_capable'));
  if (capability.smartForwardingActive) items.push(t('team_cap_smart_forwarding'));
  return items;
}

// Renders a MeshCore TEAM payload (see utils/teamPayloads.ts). Beacons with a
// fix and waypoints reuse the location card, so they get the same map preview;
// the rest are small info cards instead of raw "#CAP:..." text.
function TeamPayloadMessage({
  payload,
  senderName,
  vesselType,
  onCoordinateClick,
}: {
  payload: TeamPayload;
  senderName: string | null;
  /** Vessel type set by hand on the sending contact, if any. */
  vesselType?: VesselType | null;
  onCoordinateClick?: (lat: number, lon: number, label: string) => void;
}) {
  const t = useT();
  const iconClass = 'h-4 w-4 shrink-0';
  switch (payload.type) {
    case 'beacon': {
      const name = t(payload.kind === 'topology' ? 'team_topology_beacon' : 'team_beacon');
      const title = `${teamBeaconIcon(payload, vesselType)} ${name}`;
      const items = teamBeaconDetails(payload, t);
      if (payload.lat === null || payload.lon === null) {
        return (
          <TeamInfoCard
            icon={<MapPinOff className={iconClass} aria-hidden="true" />}
            title={title}
            items={[t('team_no_fix'), ...items]}
          />
        );
      }
      return (
        <MarkerMessage
          marker={{ lat: payload.lat, lon: payload.lon, label: title, flags: '' }}
          mapLabel={senderName ?? name}
          details={<TeamDetails items={items} />}
          onCoordinateClick={onCoordinateClick}
        />
      );
    }
    case 'waypoint': {
      const items = [teamWaypointTypeName(payload.waypointType, t)];
      if (payload.description) items.push(payload.description);
      if (payload.partNum !== null && payload.totalParts !== null) {
        items.push(t('team_route_part', { part: payload.partNum, total: payload.totalParts }));
      }
      const label = `${teamWaypointIcon(payload.waypointType)} ${payload.name}`;
      return (
        <MarkerMessage
          marker={{ lat: payload.lat, lon: payload.lon, label, flags: '' }}
          mapLabel={payload.name}
          details={<TeamDetails items={items} />}
          onCoordinateClick={onCoordinateClick}
        />
      );
    }
    case 'routePart':
      return (
        <TeamInfoCard
          icon={<Route className={iconClass} aria-hidden="true" />}
          title={t('team_route_part', { part: payload.partNum, total: payload.totalParts })}
          items={[]}
        />
      );
    case 'capability':
      return (
        <TeamInfoCard
          icon={<Radio className={iconClass} aria-hidden="true" />}
          title={t('team_capabilities')}
          items={teamCapabilityDetails(payload, t)}
        />
      );
    case 'capabilityRequest':
      return (
        <TeamInfoCard
          icon={<Megaphone className={iconClass} aria-hidden="true" />}
          title={t('team_advert_request', { name: payload.targetRadioName })}
          items={[]}
        />
      );
  }
}

// A MeshCore TEAM payload as its card, or null. Always on: unlike GIFs these
// cards load nothing from outside, so they do not wait for the rich-payload
// preference.
function renderTeamPayload(
  content: string,
  senderName: string | null,
  vesselType: VesselType | null | undefined,
  onCoordinateClick?: (lat: number, lon: number, label: string) => void
): ReactNode | null {
  const payload = parseTeamPayload(content);
  if (!payload) return null;
  return (
    <TeamPayloadMessage
      payload={payload}
      senderName={senderName}
      vesselType={vesselType}
      onCoordinateClick={onCoordinateClick}
    />
  );
}

// Render a bare payload body (no reply prefix) into its rich node, or null.
/** Lets a hash-addressed reaction resolve and link to the message it reacts to. */
interface ReactionTargetCtx {
  messageId: number;
  onJumpToMessage?: (messageId: number) => void;
  analyzerLookup?: ReactionAnalyzerLookup;
}

function renderPayloadBody(
  body: string,
  onCoordinateClick?: (lat: number, lon: number, label: string) => void,
  reactionCtx?: ReactionTargetCtx
): ReactNode | null {
  const gifId = parseGifPayload(body);
  if (gifId) {
    return <GifPayload gifId={gifId} rawText={body} />;
  }
  // Every dialect is resolvable by the backend (meshcore-open r: v3/v1 and
  // the @[Name]emoji + hash-line form), so all of them get a target link.
  const reaction = parseReaction(body) ?? parseReactionV1(body) ?? parseMeshCoreOneReaction(body);
  if (reaction) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <ReactionPayload emoji={reaction.emoji} targetSender={reaction.targetSender} />
        {reactionCtx && (
          <ReactionTargetLink
            messageId={reactionCtx.messageId}
            onJump={reactionCtx.onJumpToMessage}
            analyzerLookup={reactionCtx.analyzerLookup}
          />
        )}
      </span>
    );
  }
  const marker = parseMarker(body) ?? parseSarMarker(body);
  if (marker) {
    return <MarkerMessage marker={marker} onCoordinateClick={onCoordinateClick} />;
  }
  return null;
}

// Context threaded through the text renderers so #hashtag channel references can
// be styled by state (followed / known / unknown) and offer inline capture.
export interface HashtagRenderCtx {
  onChannelReferenceClick?: (channelName: string) => void;
  followedNames: Set<string>;
  registryNames: Set<string>;
  onAdd?: (channelName: string) => void;
  addAriaLabel: (channel: string) => string;
  titleFor: (state: HashtagState, channel: string) => string;
}

const EMPTY_NAME_SET: Set<string> = new Set();
// Defaults with one reference: a fresh [] per render would rebuild every row.
const NO_CHANNELS: Channel[] = [];
const NO_ANALYZER_SITES: AnalyzerSite[] = [];

const GROUP_DATA_IMAGE_RE = /^\[image\] id=([0-9a-f]+) chunks=(\d+)$/;
const GROUP_DATA_BLOB_RE = /^\[data\] type=0x([0-9A-Fa-f]+)(?: sub=0x([0-9A-Fa-f]+))? len=(\d+)/;

// Placeholder for a GRP_DATA (channel datagram) row. The backend stores only
// chunk metadata for these (meshcore-open image chunks need a neural codec we
// do not ship), so the chat shows "image (not supported)" instead of the raw
// marker text. Returns null when the text is not a recognised marker.
function renderGroupDataPlaceholder(content: string, t: TFn): ReactNode | null {
  const image = GROUP_DATA_IMAGE_RE.exec(content);
  if (image) {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-muted-foreground/40 px-2 py-1 text-muted-foreground italic"
        data-testid="group-data-placeholder"
        title={t('chat_group_data_image_detail', { id: image[1], chunks: image[2] })}
      >
        <ImageOff className="h-4 w-4 shrink-0" aria-hidden="true" />
        {t('chat_group_data_image_placeholder')}
      </span>
    );
  }
  const blob = GROUP_DATA_BLOB_RE.exec(content);
  if (blob) {
    const owner = groupDataOwner(parseInt(blob[1], 16));
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-muted-foreground/40 px-2 py-1 text-muted-foreground italic"
        data-testid="group-data-placeholder"
        title={t('chat_group_data_detail', {
          type: blob[2] ? `${blob[1]}/0x${blob[2]}` : blob[1],
          len: blob[3],
        })}
      >
        <FileQuestion className="h-4 w-4 shrink-0" aria-hidden="true" />
        {owner
          ? t('chat_group_data_owner_placeholder', { owner })
          : t('chat_group_data_placeholder')}
      </span>
    );
  }
  return null;
}

// Largest side of a drawn MCOimg picture, in CSS pixels. Pictures are at most
// 256x256 but usually tiny, so they are scaled up by a whole number.
const MCOIMG_TARGET_PX = 160;

// MCOimg picture. The backend decodes the payload and sends a PNG at native
// size (v3, issue #391) or an SVG (v4, vector); a payload that does not decode
// arrives with ok=false and shows a placeholder instead of the raw bytes.
function renderMcoImg(image: MessageImage, t: TFn): ReactNode {
  const src = messageImageSrc(image);
  const version = image.format === 'mcoimg_v4' ? 'v4' : 'v3';
  if (!src || !image.width || !image.height) {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-muted-foreground/40 px-2 py-1 text-muted-foreground italic"
        data-testid="mcoimg-undecodable"
        title={t('chat_mcoimg_undecodable_detail', { version, bytes: image.byte_length })}
      >
        <ImageOff className="h-4 w-4 shrink-0" aria-hidden="true" />
        {t('chat_mcoimg_undecodable')}
      </span>
    );
  }
  const scale = Math.max(1, Math.floor(MCOIMG_TARGET_PX / Math.max(image.width, image.height)));
  const size = { width: image.width, height: image.height };
  const picture = (
    <img
      src={src}
      width={image.width * scale}
      height={image.height * scale}
      alt={t('chat_mcoimg_alt', size)}
      title={t('chat_mcoimg_detail', { ...size, version, bytes: image.byte_length })}
      data-testid="mcoimg-picture"
      className="block max-w-full h-auto rounded-sm"
      style={version === 'v3' ? { imageRendering: 'pixelated' } : undefined}
      draggable={false}
    />
  );
  if (!image.reply_to) return picture;
  return (
    <span className="flex flex-col items-start">
      <ReplyQuote name={image.reply_to} />
      {picture}
    </span>
  );
}

// Recognize a MeshCore Open payload and render it. Handles both a whole-message
// payload ("g:<id>") and a reply-prefixed one ("@[Name] g:<id>") - the form
// meshcore-open sends when a GIF/reaction is a reply, which otherwise renders as
// raw text (issue #291). Returns null when the content is not a recognized
// payload, so the caller renders normally.
function renderMeshcoreOpenPayload(
  content: string,
  radioName: string | undefined,
  ctx: HashtagRenderCtx,
  onCoordinateClick?: (lat: number, lon: number, label: string) => void,
  reactionCtx?: ReactionTargetCtx
): ReactNode | null {
  const whole = renderPayloadBody(content, onCoordinateClick, reactionCtx);
  if (whole) return whole;

  const split = splitReplyMention(content);
  if (split) {
    const body = renderPayloadBody(split.body, onCoordinateClick, reactionCtx);
    if (body) {
      // Preserve the reply mention (rendered as a normal @[Name] mention) so the
      // GIF/reaction still reads as a reply to that person.
      return (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          {renderTokens(split.mention, radioName, ctx, DEFAULT_ENTITY_OPTS, EMPTY_TOKEN_DEPS)}
          {body}
        </span>
      );
    }
  }
  return null;
}

/**
 * Starting guess for an unmeasured row: a single-line message with its header.
 * Rows are measured for real once they scroll into view.
 */
const ESTIMATED_MESSAGE_HEIGHT = 64;
// Classic-lines rows (the chat popup) are a single line of text by default.
const ESTIMATED_LINE_HEIGHT = 22;
// A card always carries its header and, for received messages, a chip row.
const ESTIMATED_CARD_HEIGHT = 92;

/** Stand-in viewport height for when the scroll container cannot be measured. */
const FALLBACK_VIEWPORT_HEIGHT = 800;
/**
 * Frames a pending bottom-pin may re-assert itself for. Row heights start as
 * estimates and converge over the first few measurement passes, so the pin has to
 * outlive them; the budget stops a list that can never reach the bottom (a
 * container stuck at zero height) from re-scrolling forever.
 */
const BOTTOM_SCROLL_FRAME_BUDGET = 20;

// Behavior-preserving default: URLs clickable, no pubkey/coordinate parsing.
// The real per-setting options are threaded from props at the call sites.
const DEFAULT_ENTITY_OPTS: TokenizeOptions = {
  parsePubkeys: false,
  parseCoordinates: false,
  linkifyUrls: true,
};

// State-specific token colours. "followed" keeps the original primary style;
// "known" (in registry, not followed) is muted with a dotted underline;
// "unknown" (in neither) uses a dashed accent underline and gets the inline "+".
const HASHTAG_STATE_CLASS: Record<HashtagState, string> = {
  followed: 'font-medium text-primary underline underline-offset-2 hover:text-primary/80',
  known:
    'text-muted-foreground underline underline-offset-2 decoration-dotted hover:text-foreground',
  unknown:
    'text-accent-foreground underline underline-offset-2 decoration-dashed hover:text-foreground',
};

// Render a single #hashtag channel reference token: the styled label (button or
// span) plus, for an unknown channel, a one-click "+" capture into the registry.
function renderHashtag(label: string, key: string, ctx: HashtagRenderCtx): ReactNode {
  const state = classifyHashtag(label, ctx.followedNames, ctx.registryNames);
  const className = cn('rounded px-0.5 transition-colors', HASHTAG_STATE_CLASS[state]);
  const title = ctx.titleFor(state, label);

  const token = ctx.onChannelReferenceClick ? (
    <button
      key={`${key}-tag`}
      type="button"
      title={title}
      className={cn(
        className,
        'inline border-0 bg-transparent p-0 align-baseline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'
      )}
      onClick={() => ctx.onChannelReferenceClick!(label)}
    >
      {label}
    </button>
  ) : (
    <span key={`${key}-tag`} className={className} title={title}>
      {label}
    </span>
  );

  if (state === 'unknown' && ctx.onAdd) {
    return (
      <span key={key} className="inline">
        {token}
        <button
          type="button"
          aria-label={ctx.addAriaLabel(label)}
          title={ctx.addAriaLabel(label)}
          onClick={() => ctx.onAdd!(label)}
          className="ml-0.5 inline-flex items-center rounded border border-border px-1 text-micro leading-none text-muted-foreground hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          +
        </button>
      </span>
    );
  }
  return token;
}

// Contact lookups by key and by name, built once per contacts array instead of a
// linear `contacts.find` per row and per token. First match wins, like find().
interface ContactIndex {
  byKey: Map<string, Contact>;
  byLowerKey: Map<string, Contact>;
  byName: Map<string, Contact>;
}
const contactIndexCache = new WeakMap<Contact[], ContactIndex>();
function getContactIndex(contacts: Contact[]): ContactIndex {
  let index = contactIndexCache.get(contacts);
  if (index) return index;
  index = { byKey: new Map(), byLowerKey: new Map(), byName: new Map() };
  for (const c of contacts) {
    if (!index.byKey.has(c.public_key)) index.byKey.set(c.public_key, c);
    const lower = c.public_key.toLowerCase();
    if (!index.byLowerKey.has(lower)) index.byLowerKey.set(lower, c);
    if (c.name && !index.byName.has(c.name)) index.byName.set(c.name, c);
  }
  contactIndexCache.set(contacts, index);
  return index;
}

// Extra dependencies the pubkey/coordinate token renderers need. Bundled so the
// module-level renderers stay parameterized rather than closing over component
// state.
interface TokenDeps {
  contacts: Contact[];
  onOpenContactInfo?: (publicKey: string, fromChannel?: boolean) => void;
  onCoordinateClick?: (lat: number, lon: number, label: string) => void;
  analyzerSites: AnalyzerSite[];
  /** Add a contact shared inline as `<pubkey:type:Name>` (local radio command, no RF). */
  onAddSharedContact?: (publicKey: string, name: string, type: number) => void | Promise<void>;
}

const CONTACT_SHARE_TYPE_KEYS: Record<number, string> = {
  1: 'common_client',
  2: 'common_repeater',
  3: 'common_room',
  4: 'common_sensor',
};

// The official app's inline contact share `<pubkey:type:Name>`: a known contact
// opens its info, an unknown one shows the name, type and short key with an
// "Add contact" button (upstream issue #347). Rendered whether or not bare
// pubkey parsing is on, because the form is explicit.
function ContactShareToken({
  publicKey,
  type,
  name,
  deps,
}: {
  publicKey: string;
  type: number;
  name: string;
  deps: TokenDeps;
}) {
  const t = useT();
  const [adding, setAdding] = useState(false);
  const known = getContactIndex(deps.contacts).byLowerKey.get(publicKey);
  const short = `${publicKey.slice(0, 6)}…${publicKey.slice(-6)}`;
  const typeKey = CONTACT_SHARE_TYPE_KEYS[type];
  const typeLabel = typeKey ? t(typeKey) : `#${type}`;
  const chipClass =
    'inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/40 px-1.5 py-0.5 align-baseline text-compact';

  if (known && deps.onOpenContactInfo) {
    return (
      <button
        type="button"
        className={cn(
          chipClass,
          'hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'
        )}
        title={t('chat_contact_share_open', { name: known.name || name, key: short })}
        onClick={() => deps.onOpenContactInfo!(publicKey)}
        data-testid="contact-share-known"
      >
        <span className="font-medium">{known.name || name}</span>
        <span className="font-mono text-muted-foreground">{short}</span>
      </button>
    );
  }
  return (
    <span className={chipClass} title={publicKey} data-testid="contact-share">
      <span className="font-medium">{name}</span>
      <span className="text-muted-foreground">{typeLabel}</span>
      <span className="font-mono text-muted-foreground">{short}</span>
      {deps.onAddSharedContact && !known && (
        <button
          type="button"
          disabled={adding}
          onClick={() => {
            setAdding(true);
            void Promise.resolve(deps.onAddSharedContact!(publicKey, name, type)).finally(() =>
              setAdding(false)
            );
          }}
          className="rounded border border-border px-1 text-tiny leading-tight text-foreground hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          title={t('chat_contact_share_add_title', { name, key: short })}
        >
          {t('chat_contact_share_add')}
        </button>
      )}
    </span>
  );
}

const EMPTY_TOKEN_DEPS: TokenDeps = { contacts: [], analyzerSites: [] };

// A 64-hex public key: a loaded contact (opens contact info) or, when unknown, a
// muted token plus a link to look it up on the first configured analyzer site.
function PubkeyToken({ value, deps }: { value: string; deps: TokenDeps }) {
  const t = useT();
  const known = getContactIndex(deps.contacts).byLowerKey.get(value.toLowerCase());
  const short = `${value.slice(0, 6)}…${value.slice(-6)}`;
  if (known && deps.onOpenContactInfo) {
    return (
      <button
        type="button"
        className="rounded px-0.5 font-mono text-primary underline hover:text-primary/80 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        title={t('chat_pubkey_open_contact', { name: known.name || short })}
        onClick={() => deps.onOpenContactInfo!(value)}
      >
        {known.name || short}
      </button>
    );
  }
  const site = deps.analyzerSites[0];
  const url = site ? buildNodeLookupUrl(site, value) : null;
  return (
    <span className="inline-flex items-center gap-1">
      <span className="font-mono text-muted-foreground" title={value}>
        {short}
      </span>
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded border border-border px-1 text-micro leading-none text-muted-foreground hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          title={t('chat_pubkey_lookup_analyzer', { site: site.name })}
          aria-label={t('chat_pubkey_lookup_analyzer', { site: site.name })}
        >
          {t('chat_pubkey_lookup_action')}
        </a>
      )}
    </span>
  );
}

// Render a single tokenized chat entity into a React node.
function renderToken(
  tok: ChatToken,
  i: number,
  radioName: string | undefined,
  ctx: HashtagRenderCtx,
  deps: TokenDeps
): ReactNode {
  switch (tok.kind) {
    case 'text':
      return tok.value;
    case 'mention':
      return (
        <MentionPill
          key={`mention-${i}`}
          name={tok.name}
          isOwn={radioName ? tok.name === radioName : false}
        />
      );
    case 'url':
      return (
        <a
          key={`url-${i}`}
          href={tok.value}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary underline hover:text-primary/80"
        >
          {tok.value}
        </a>
      );
    case 'hashtag':
      return renderHashtag(tok.label, `hashtag-${i}`, ctx);
    case 'pubkey':
      return <PubkeyToken key={`pubkey-${i}`} value={tok.value} deps={deps} />;
    case 'contact_share':
      return (
        <ContactShareToken
          key={`share-${i}`}
          publicKey={tok.publicKey}
          type={tok.type}
          name={tok.name}
          deps={deps}
        />
      );
    case 'coordinate':
      return (
        <MarkerMessage
          key={`coord-${i}`}
          marker={{ lat: tok.lat, lon: tok.lon, label: '', flags: '' }}
          sourceText={tok.mgrs ? tok.raw : undefined}
          onCoordinateClick={deps.onCoordinateClick}
        />
      );
    default:
      return null;
  }
}

// Render message text: tokenize into entities, then map each to a node. Keeps
// mention/url/hashtag output identical to the previous nested scanners.
function renderTokens(
  text: string,
  radioName: string | undefined,
  ctx: HashtagRenderCtx,
  entityOpts: TokenizeOptions,
  deps: TokenDeps
): ReactNode {
  const tokens = tokenizeMessageText(text, entityOpts);
  return tokens.map((tok, i) => renderToken(tok, i, radioName, ctx, deps));
}

// Message text line by line, entities only: what the chat showed before chat
// markup, and still shows with "Render chat formatting" off.
function renderPlainLines(
  text: string,
  radioName: string | undefined,
  ctx: HashtagRenderCtx,
  entityOpts: TokenizeOptions,
  deps: TokenDeps
): ReactNode {
  return text.split('\n').map((line, i, arr) => (
    <span key={i}>
      {renderTokens(line, radioName, ctx, entityOpts, deps)}
      {i < arr.length - 1 && <br />}
    </span>
  ));
}

const MARKUP_SPAN_CLASS: Record<Exclude<MarkupSpanStyle, 'colour'>, string> = {
  bold: 'font-bold',
  italic: 'italic',
  underline: 'underline underline-offset-2',
  strike: 'line-through',
};

// Message text with chat markup: entities stay entities (the parser never
// splits them), markers are dropped, spans become styled elements. Falls back
// to the plain line rendering when the text carries no markup.
function renderMarkupText(
  text: string,
  radioName: string | undefined,
  ctx: HashtagRenderCtx,
  entityOpts: TokenizeOptions,
  deps: TokenDeps
): ReactNode {
  const { tokens, ranges } = messageEntities(text, entityOpts);
  const nodes = parseChatMarkup(text, ranges);
  if (!hasMarkup(nodes)) return renderPlainLines(text, radioName, ctx, entityOpts, deps);
  let key = 0;
  const walk = (list: ReadonlyArray<MarkupNode>): ReactNode[] =>
    list.flatMap((node): ReactNode[] => {
      switch (node.type) {
        case 'text':
          return node.value
            .split('\n')
            .flatMap((part, i) => (i === 0 ? [part] : [<br key={`br-${key++}`} />, part]))
            .filter((part) => part !== '');
        case 'atom':
          return [renderToken(tokens[node.index], key++, radioName, ctx, deps)];
        case 'mono':
          return [
            <code
              key={`mono-${key++}`}
              className="rounded bg-muted px-1 font-mono text-[0.9em] whitespace-pre-wrap"
            >
              {node.value}
            </code>,
          ];
        case 'span':
          return node.style === 'colour'
            ? [
                <span
                  key={`span-${key++}`}
                  className="chat-markup-colour"
                  data-colour={node.colour}
                >
                  {walk(node.children)}
                </span>,
              ]
            : [
                <span key={`span-${key++}`} className={MARKUP_SPAN_CLASS[node.style]}>
                  {walk(node.children)}
                </span>,
              ];
      }
    });
  return <span data-testid="chat-markup">{walk(nodes)}</span>;
}

// The exact reply anchor of a message (reply_to_id), with the quoted text the
// server read alongside it (channel rows lose their "Sender: " prefix).
function replyAnchorOf(msg: Message): ReplyAnchor | null {
  if (msg.reply_to_id == null) return null;
  if (msg.reply_to_text == null) return { id: msg.reply_to_id, text: null, sender: null };
  const parsed =
    msg.type === 'CHAN'
      ? parseSenderFromText(msg.reply_to_text)
      : { sender: null, content: msg.reply_to_text };
  return { id: msg.reply_to_id, text: parsed.content, sender: parsed.sender };
}

// Quote above a reply: a quote reply's quoted message (or its fragment when the
// message is not found) and an MCOimg picture's reply_to name. A found message
// is a button that jumps to it.
function ReplyQuote({
  name,
  text,
  found,
  onJump,
}: {
  name: string;
  text?: string;
  found?: boolean;
  onJump?: () => void;
}) {
  const t = useT();
  const content = (
    <>
      <span className="block text-xs font-medium text-muted-foreground">@{name}</span>
      {text && (
        <span className="block line-clamp-2 text-xs text-foreground/80 wrap-break-word">
          {text}
        </span>
      )}
      {found === false && (
        <span className="block text-tiny italic text-muted-foreground">
          {t('chat_quote_not_found')}
        </span>
      )}
    </>
  );
  const className =
    'mb-1 block max-w-full rounded-r border-l-2 border-primary/60 bg-muted/40 px-2 py-0.5 text-left';
  if (found && onJump) {
    return (
      <span
        className={cn(className, 'cursor-pointer hover:bg-muted/70')}
        role="button"
        tabIndex={0}
        onKeyDown={handleKeyboardActivate}
        onClick={(e) => {
          e.stopPropagation();
          onJump();
        }}
        title={t('chat_quote_jump')}
        data-testid="reply-quote"
      >
        {content}
      </span>
    );
  }
  return (
    <span className={className} data-testid="reply-quote">
      {content}
    </span>
  );
}

// First http(s) URL in a message, for the (optional) link-preview card. URLs are
// detected regardless of the clickable-links setting.
function firstUrlIn(text: string): string | null {
  for (const tok of tokenizeMessageText(text, {
    parsePubkeys: false,
    parseCoordinates: false,
    linkifyUrls: true,
  })) {
    if (tok.kind === 'url') return tok.value;
  }
  return null;
}

// Clickable hop count badge that opens the path modal
interface HopCountBadgeProps {
  paths: MessagePath[];
  onClick: () => void;
  /** 'chip' is the cards layout: a pill with a route icon instead of brackets. */
  variant: 'header' | 'inline' | 'chip';
}

function HopCountBadge({ paths, onClick, variant }: HopCountBadgeProps) {
  const t = useT();
  const { showPathHopWidth } = usePathHopWidth();
  const hopInfo = formatHopCounts(paths);
  const widthLabel = showPathHopWidth ? formatPathHopWidths(paths) : null;
  const chip = variant === 'chip';
  const plainLabel = widthLabel ? `${hopInfo.display} · ${widthLabel}` : hopInfo.display;
  const label = chip ? plainLabel : `(${plainLabel})`;

  const className = chip
    ? 'inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-tiny font-medium text-muted-foreground cursor-pointer hover:text-primary'
    : variant === 'header'
      ? 'font-normal text-muted-foreground ml-1 text-tiny cursor-pointer hover:text-primary hover:underline'
      : 'text-micro text-muted-foreground ml-1 cursor-pointer hover:text-primary hover:underline';

  return (
    <span
      className={className}
      role="button"
      tabIndex={0}
      onKeyDown={handleKeyboardActivate}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      title={
        widthLabel
          ? t('chat_view_message_path_per_hop', { width: widthLabel })
          : t('chat_view_message_path')
      }
      aria-label={
        widthLabel
          ? t('a11y_hop_count_view_path_with_width', {
              display: hopInfo.display,
              width: widthLabel,
            })
          : t('a11y_hop_count_view_path', { display: hopInfo.display })
      }
    >
      {chip && <Route className="h-3 w-3" aria-hidden="true" />}
      {label}
    </span>
  );
}

// "Direct" badge for messages heard directly (0 hops) on every recorded path,
// i.e. the sender is within direct radio range of our node.
function DirectBadge() {
  const t = useT();
  return (
    <span
      className="ml-1.5 align-middle text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-status-connected/15 text-status-connected"
      title={t('chat_scope_direct_title')}
    >
      {t('chat_scope_direct')}
    </span>
  );
}

// Region scope badge. Shows the resolved region name, or an explicit "Unscoped" /
// "Scoped" (unknown region) marker so all three scope states are distinguishable.
function ScopeBadge({
  transportCode,
  region,
}: {
  transportCode: number | null | undefined;
  region: string | null | undefined;
}) {
  const t = useT();
  const scope = classifyMessageScope(transportCode, region);
  if (scope === 'named') {
    return (
      <span
        className="ml-1.5 align-middle text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground"
        title={t('a11y_regional_scope', { region: region! })}
      >
        {region}
      </span>
    );
  }
  if (scope === 'unknown') {
    return (
      <span
        className="ml-1.5 align-middle text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-warning/15 text-warning"
        title={t('chat_scope_unknown_title', { code: formatTransportCode(transportCode!) })}
      >
        {t('chat_scope_unknown')}
      </span>
    );
  }
  return (
    <span
      className="ml-1.5 align-middle text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted/60 text-muted-foreground"
      title={t('chat_scope_unscoped_title')}
    >
      {t('chat_scope_unscoped')}
    </span>
  );
}

export interface MessageCardBodyProps {
  message: Message;
  channels: Channel[];
  contacts: Contact[];
  radioName?: string;
  parsePubkeys?: boolean;
  parseCoordinates?: boolean;
  linkifyUrls?: boolean;
  analyzerSites?: AnalyzerSite[];
}

/**
 * A message body for a narrow card outside the chat (MeshDeck): the same rich
 * payloads, reply quote, chat markup and entities as a chat row, without the
 * row's actions. #hashtags are styled, not clickable; a quote does not jump.
 */
export function MessageCardBody({
  message,
  channels,
  contacts,
  radioName,
  parsePubkeys = false,
  parseCoordinates = false,
  linkifyUrls = true,
  analyzerSites = [],
}: MessageCardBodyProps) {
  const t = useT();
  const { renderRichPayloads } = useRichPayloads();
  const renderChatMarkup = useChatMarkup();
  const followedNames = useMemo(() => buildNameSet(channels.map((c) => c.name)), [channels]);
  const hashtagCtx = useMemo<HashtagRenderCtx>(
    () => ({
      followedNames,
      registryNames: EMPTY_NAME_SET,
      addAriaLabel: (channel) => t('chat_hashtag_add_to_registry_aria', { channel }),
      titleFor: (state, channel) =>
        state === 'followed'
          ? t('chat_hashtag_followed_title', { channel })
          : state === 'known'
            ? t('chat_hashtag_known_title', { channel })
            : t('chat_hashtag_unknown_title', { channel }),
    }),
    [followedNames, t]
  );
  const entityOpts = useMemo<TokenizeOptions>(
    () => ({ parsePubkeys, parseCoordinates, linkifyUrls }),
    [parsePubkeys, parseCoordinates, linkifyUrls]
  );
  const tokenDeps = useMemo<TokenDeps>(
    () => ({ contacts, analyzerSites }),
    [contacts, analyzerSites]
  );
  const { sender, content } =
    message.type === 'PRIV'
      ? { sender: null, content: message.text }
      : parseSenderFromText(message.text);
  const richPayload = message.mcoimg
    ? renderMcoImg(message.mcoimg, t)
    : message.txt_type === TXT_TYPE_GROUP_DATA
      ? renderGroupDataPlaceholder(content, t)
      : (renderTeamPayload(content, message.sender_name || sender, null) ??
        (renderRichPayloads ? renderMeshcoreOpenPayload(content, radioName, hashtagCtx) : null));
  if (richPayload) return <>{richPayload}</>;
  if (!renderChatMarkup) {
    return <>{renderPlainLines(content, radioName, hashtagCtx, entityOpts, tokenDeps)}</>;
  }
  const quote = resolveReplyQuote(
    content,
    { id: message.id, time: message.received_at },
    [],
    replyAnchorOf(message)
  );
  return (
    <>
      {quote && (
        <ReplyQuote name={quote.name} text={plainMessageText(quote.text)} found={quote.found} />
      )}
      {renderMarkupText(quote ? quote.body : content, radioName, hashtagCtx, entityOpts, tokenDeps)}
    </>
  );
}

const RESEND_WINDOW_SECONDS = 30;

function hasUnexpectedControlChars(text: string): boolean {
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (
      (code >= 0 && code <= 8) ||
      code === 11 ||
      code === 12 ||
      (code >= 14 && code <= 31) ||
      code === 127
    ) {
      return true;
    }
  }
  return false;
}

/** A rendered message row and the inputs it was built from. */
interface CachedRow {
  inputs: readonly unknown[];
  element: ReactNode;
}

function sameValues(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
}

export const MessageList = memo(function MessageList({
  messages,
  contacts,
  channels = NO_CHANNELS,
  emptyHint,
  loading,
  loadingOlder = false,
  hasOlderMessages = false,
  unreadMarkerMessageId: rawUnreadMarkerMessageId,
  hiddenHopWidths: hiddenHopWidthsProp,
  onHiddenHopWidthsChange,
  hiddenRadioSfs: hiddenRadioSfsProp,
  onHiddenRadioSfsChange,
  hideMalformed: hideMalformedProp,
  onHideMalformedChange,
  hideNameFiltered = false,
  onHideNameFilteredChange,
  spamGuardEnabled = false,
  hideSpam: hideSpamProp,
  onHideSpamChange,
  hideDuplicates: hideDuplicatesProp,
  onHideDuplicatesChange,
  onSpamFeedback,
  hideBots = false,
  onHideBotsChange,
  onDismissUnreadMarker,
  onNavigateToUnread,
  onJumpToMessage,
  onReactToMessage,
  onReplyToMessage,
  onDeleteMessage,
  onRetryDirectMessage,
  onMarkUnreadFromMessage,
  onSenderClick,
  onLoadOlder,
  onResendChannelMessage,
  onChannelReferenceClick,
  registryNames,
  autoAddMentionedChannels = false,
  onHashtagAdded,
  onCoordinateClick,
  parsePubkeys = false,
  parseCoordinates = false,
  linkifyUrls = true,
  analyzerSites = NO_ANALYZER_SITES,
  showUrlPreviews = false,
  radioName,
  config,
  onOpenContactInfo,
  onAddSharedContact,
  targetMessageId,
  onTargetReached,
  hasNewerMessages = false,
  loadingNewer = false,
  onLoadNewer,
  onJumpToBottom,
  preSorted = false,
  translateEnabled = false,
}: MessageListProps) {
  const t = useT();
  const { locale } = useLocale();
  const translations = useMessageTranslations(locale);
  const CORRUPT_SENDER_LABEL = t('chat_corrupt_sender_label');
  const ANALYZE_PACKET_NOTICE = t('chat_analyze_packet_notice');
  const { renderRichPayloads } = useRichPayloads();
  const showSmazIndicator = useSmazIndicator();
  const renderChatMarkup = useChatMarkup();
  const layout = useMessageLayout();
  // Phone in portrait: actions go under the message, only Reply stays beside it (#390).
  const narrowTouch = useIsNarrowTouch();
  const estimatedRowHeight =
    layout === 'lines'
      ? ESTIMATED_LINE_HEIGHT
      : layout === 'cards'
        ? ESTIMATED_CARD_HEIGHT
        : ESTIMATED_MESSAGE_HEIGHT;
  const listRef = useRef<HTMLDivElement>(null);
  const prevMessagesLengthRef = useRef<number>(0);
  const isInitialLoadRef = useRef<boolean>(true);
  // A pending request to pin the list to the newest message.
  //
  // Rows are measured lazily, so the total size at mount is a guess built from
  // estimates. A single scrollToIndex against that guess gets undone by the
  // measurement passes that follow - and under StrictMode's double-invoked
  // effects it is undone completely, leaving the view stranded at the top. So
  // the request is held open and re-asserted as measurements land, rather than
  // fired once and marked done.
  const pendingBottomScrollRef = useRef(false);
  const [bottomScrollNonce, setBottomScrollNonce] = useState(0);
  const virtualSpacerRef = useRef<HTMLDivElement>(null);
  // Rendered rows by message id with the inputs they were built from; see the
  // row loop. A new message then renders one row instead of every visible one.
  const rowCacheRef = useRef<{ shared: readonly unknown[]; rows: Map<number, CachedRow> }>({
    shared: [],
    rows: new Map(),
  });
  // Distance from the scroll container's content origin down to the first row.
  // Non-zero because the container carries p-4 and can show a loading/older
  // banner above the rows; see the scrollMargin note on the virtualizer.
  const [scrollMargin, setScrollMargin] = useState(0);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [selectedPath, setSelectedPath] = useState<{
    paths: MessagePath[];
    senderInfo: SenderInfo;
    messageId?: number;
    packetId?: number | null;
    isOutgoingChan?: boolean;
  } | null>(null);
  const [shareTarget, setShareTarget] = useState<MessageShareTarget | null>(null);
  const [resendableIds, setResendableIds] = useState<Set<number>>(new Set());
  const resendTimersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const packetCacheRef = useRef<Map<number, RawPacket>>(new Map());
  const packetSignalOverrideRef = useRef<{ rssi: number | null; snr: number | null } | undefined>(
    undefined
  );
  const [packetInspectorSource, setPacketInspectorSource] = useState<
    | { kind: 'packet'; packet: RawPacket }
    | { kind: 'loading'; message: string }
    | { kind: 'unavailable'; message: string }
    | null
  >(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<number | null>(null);
  const [showJumpToUnread, setShowJumpToUnread] = useState(false);
  const [jumpToUnreadDismissed, setJumpToUnreadDismissed] = useState(false);
  const targetScrolledRef = useRef(false);
  const unreadMarkerRef = useRef<HTMLButtonElement | HTMLDivElement | null>(null);
  // Per-hop byte widths (1/2/3) the user has chosen to hide from this list, e.g.
  // to suppress spam flooding a channel at a given path-hash mode. Controlled by
  // the server-side app setting when the parent passes it (so unread counts and
  // notifications honour the same filter); local state otherwise.
  const [localHiddenHopWidths, setLocalHiddenHopWidths] = useState<readonly number[]>([]);
  const hiddenHopWidthsSource = hiddenHopWidthsProp ?? localHiddenHopWidths;
  const hiddenHopWidthsKey = hiddenHopWidthsSource.join(',');
  const hiddenHopWidths = useMemo(
    () => new Set(hiddenHopWidthsKey ? hiddenHopWidthsKey.split(',').map(Number) : []),
    [hiddenHopWidthsKey]
  );
  // SFs to hide (0 = messages without stored settings), from the server-side
  // app setting when the parent passes it, else local state.
  const [localHiddenRadioSfs, setLocalHiddenRadioSfs] = useState<readonly number[]>([]);
  const hiddenRadioSfsKey = (hiddenRadioSfsProp ?? localHiddenRadioSfs).join(',');
  const hiddenRadioSfs = useMemo(
    () => new Set(hiddenRadioSfsKey ? hiddenRadioSfsKey.split(',').map(Number) : []),
    [hiddenRadioSfsKey]
  );
  const toggleRadioSf = useCallback(
    (sf: number) => {
      const next = new Set(hiddenRadioSfs);
      if (next.has(sf)) next.delete(sf);
      else next.add(sf);
      const sorted = [...next].sort((a, b) => a - b);
      if (onHiddenRadioSfsChange) onHiddenRadioSfsChange(sorted);
      else setLocalHiddenRadioSfs(sorted);
    },
    [hiddenRadioSfs, onHiddenRadioSfsChange]
  );
  // Hide messages that carry no regional flood-scope ("unscoped"), e.g. global
  // noise. Persisted like the hop-width filter.
  const [hideUnscoped, setHideUnscoped] = useState<boolean>(() => getSavedHideUnscoped());
  // Hide messages the server flagged as malformed (generated gibberish spam).
  // Controlled by the server-side app setting like the hop-width filter.
  const [localHideMalformed, setLocalHideMalformed] = useState(false);
  const hideMalformed = hideMalformedProp ?? localHideMalformed;
  // Hide messages Spam Guard flagged. Only while the feature is on: with it
  // off there is no way to see or undo a flag, so nothing may stay hidden.
  const hideSpam = spamGuardEnabled && (hideSpamProp ?? false);
  const hideDuplicates = spamGuardEnabled && (hideDuplicatesProp ?? false);
  const [hopFilterOpen, setHopFilterOpen] = useState(false);
  const hopFilterRef = useRef<HTMLDivElement>(null);
  // "Bookmarked only": shows this chat's bookmark list (server-side, so it is
  // not limited to the loaded window) over the message list. Not persisted,
  // and switched off when the conversation changes.
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);
  const bookmarkConversationKey = messages[0]?.conversation_key ?? null;
  useEffect(() => {
    setBookmarkedOnly(false);
  }, [bookmarkConversationKey]);
  const toggleHopWidth = useCallback(
    (width: number) => {
      const next = new Set(hiddenHopWidths);
      if (next.has(width)) {
        next.delete(width);
      } else {
        next.add(width);
      }
      const sorted = [...next].sort((a, b) => a - b);
      if (onHiddenHopWidthsChange) {
        onHiddenHopWidthsChange(sorted);
      } else {
        setLocalHiddenHopWidths(sorted);
      }
    },
    [hiddenHopWidths, onHiddenHopWidthsChange]
  );
  const toggleHideUnscoped = useCallback(() => {
    setHideUnscoped((prev) => {
      const next = !prev;
      setSavedHideUnscoped(next);
      return next;
    });
  }, []);
  // Spam feedback is offered on incoming channel text only: that is all the
  // detector reads.
  const spamFeedbackFor = (msg: Message) =>
    spamGuardEnabled && !!onSpamFeedback && msg.type === 'CHAN' && !msg.outgoing;
  // Re-render when a bot list changes; `isBotMessage` reads the same store.
  const botLists = useBotLists();
  const [botDialogFor, setBotDialogFor] = useState<Message | null>(null);
  const markNotABot = useCallback(
    async (msg: Message) => {
      const name = botSenderName(msg);
      if (!name) return;
      try {
        const exceptions = getBotListsState()?.exceptions ?? [];
        setBotListsState(await api.setBotListExceptions([...exceptions, name]));
        toast.success(t('bot_lists_not_a_bot_toast', { name }));
      } catch (err) {
        toast.error(t('common_action_failed'), {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [t]
  );
  const addToKnown = useCallback(
    async (msg: Message) => {
      const name = msg.sender_name;
      if (!name) return;
      try {
        await api.spamGuardAction('add_known', { sender: name });
        toast.success(t('chat_add_to_known_toast', { name }));
      } catch (err) {
        toast.error(t('common_action_failed'), {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [t]
  );
  const toggleHideMalformed = useCallback(() => {
    if (onHideMalformedChange) {
      onHideMalformedChange(!hideMalformed);
    } else {
      setLocalHideMalformed(!hideMalformed);
    }
  }, [hideMalformed, onHideMalformedChange]);

  // Close the hop-size filter panel on an outside click.
  useEffect(() => {
    if (!hopFilterOpen) return;
    const handler = (e: MouseEvent) => {
      if (hopFilterRef.current && !hopFilterRef.current.contains(e.target as Node)) {
        setHopFilterOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [hopFilterOpen]);

  // Capture scroll state in the scroll handler BEFORE any state updates
  const scrollStateRef = useRef({
    scrollTop: 0,
    scrollHeight: 0,
    clientHeight: 0,
    wasNearTop: false,
    wasNearBottom: true, // Default to true so initial messages scroll to bottom
  });

  // Track conversation key to detect when entire message set changes
  const prevConvKeyRef = useRef<string | null>(null);

  const handleAnalyzePacket = useCallback(
    async (message: Message) => {
      // Extract signal from the first path if available
      const firstPath = message.paths?.[0];
      packetSignalOverrideRef.current =
        firstPath && (firstPath.rssi != null || firstPath.snr != null)
          ? { rssi: firstPath.rssi ?? null, snr: firstPath.snr ?? null }
          : undefined;

      if (message.packet_id == null) {
        setPacketInspectorSource({
          kind: 'unavailable',
          message: t('chat_no_archival_packet'),
        });
        return;
      }

      const cached = packetCacheRef.current.get(message.packet_id);
      if (cached) {
        setPacketInspectorSource({ kind: 'packet', packet: cached });
        return;
      }

      setPacketInspectorSource({ kind: 'loading', message: t('chat_loading_packet_analysis') });

      try {
        const packet = await api.getPacket(message.packet_id);
        packetCacheRef.current.set(message.packet_id, packet);
        setPacketInspectorSource({ kind: 'packet', packet });
      } catch (error) {
        const description = error instanceof Error ? error.message : t('error_unknown');
        const isMissing = error instanceof Error && /not found/i.test(error.message);
        if (!isMissing) {
          toast.error(t('toast_failed_load_raw_packet'), { description });
        }
        setPacketInspectorSource({
          kind: 'unavailable',
          message: isMissing
            ? t('chat_archival_packet_purged')
            : t('chat_could_not_load_archival_packet', { description }),
        });
      }
    },
    [t]
  );

  // Sort messages by received_at ascending (oldest first)
  // Note: Deduplication is handled by useConversationMessages.observeMessage()
  // and the database UNIQUE constraint on (type, conversation_key, text, sender_timestamp)
  const allSortedMessages = useMemo(
    () =>
      preSorted
        ? messages
        : [...messages].sort((a, b) => a.received_at - b.received_at || a.id - b.id),
    [messages, preSorted]
  );
  const sfFilterOptions = useMemo(() => {
    const sfs = new Set<number>(hiddenRadioSfs);
    for (const m of allSortedMessages) {
      if (!m.outgoing) sfs.add(sfBucket(m.radio_stamp));
    }
    // Only worth offering once more than one bucket exists (or one is hidden).
    if (sfs.size < 2 && hiddenRadioSfs.size === 0) return [];
    return [...sfs].sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b));
  }, [allSortedMessages, hiddenRadioSfs]);
  const sortedMessages = useMemo(() => {
    if (
      hiddenHopWidths.size === 0 &&
      hiddenRadioSfs.size === 0 &&
      !hideUnscoped &&
      !hideMalformed &&
      !hideNameFiltered &&
      !hideSpam &&
      !hideDuplicates &&
      !hideBots
    ) {
      return allSortedMessages;
    }
    // Apply the view-only message filters. Two kinds of message are always
    // kept, so a filter can never make something of the user's own vanish or
    // strand navigation: their outgoing sends and the active jump target.
    // Pagination cursors are server-driven and read from raw `messages`, so
    // filtering the view here does not perturb hasOlder/hasNewer bookkeeping.
    return allSortedMessages.filter((m) => {
      if (m.outgoing || m.id === targetMessageId) {
        return true;
      }
      if (isMessageHiddenByHopWidth(m.paths, hiddenHopWidths)) {
        return false;
      }
      if (hiddenRadioSfs.has(sfBucket(m.radio_stamp))) {
        return false;
      }
      if (hideUnscoped && !m.region) {
        return false;
      }
      if (hideMalformed && m.malformed) {
        return false;
      }
      if (hideNameFiltered && m.name_filtered) {
        return false;
      }
      if (hideSpam && m.spam) {
        return false;
      }
      // The same messages that carry the DUPLICATE badge.
      if (hideDuplicates && m.duplicate && !m.spam) {
        return false;
      }
      // `botLists` is the store snapshot `isBotMessage` reads (null until
      // loaded), so a list change re-filters.
      if (hideBots && botLists !== null && isBotMessage(m)) {
        return false;
      }
      return true;
    });
  }, [
    allSortedMessages,
    hiddenHopWidths,
    hiddenRadioSfs,
    hideUnscoped,
    hideMalformed,
    hideNameFiltered,
    hideSpam,
    hideDuplicates,
    hideBots,
    botLists,
    targetMessageId,
  ]);

  // The unread divider sits on the first *visible* unread message. When the
  // server's boundary is a message the filters hide, move it forward to the
  // next visible one (or drop it when every unread message is hidden) instead
  // of forcing the hidden message into view. A boundary outside the loaded
  // window is passed through unchanged so "jump to unread" still works.
  const unreadMarkerMessageId = useMemo(() => {
    if (rawUnreadMarkerMessageId == null || sortedMessages === allSortedMessages) {
      return rawUnreadMarkerMessageId;
    }
    const start = allSortedMessages.findIndex((m) => m.id === rawUnreadMarkerMessageId);
    if (start === -1) return rawUnreadMarkerMessageId;
    const visibleIds = new Set(sortedMessages.map((m) => m.id));
    for (let i = start; i < allSortedMessages.length; i++) {
      if (visibleIds.has(allSortedMessages[i].id)) return allSortedMessages[i].id;
    }
    return null;
  }, [rawUnreadMarkerMessageId, allSortedMessages, sortedMessages]);

  // Split-message grouping (upstream #361): parts of one long message become
  // one row, display only. `rowMessages` is what the virtual list shows; it is
  // `sortedMessages` itself when nothing is grouped.
  const splitGroupingEnabled = useSplitGrouping();
  const splitGroupingBare = useSplitGroupingBare();
  const splitGrouping = useMemo(
    () =>
      groupSplitMessages(sortedMessages, {
        enabled: splitGroupingEnabled,
        bareSuffix: splitGroupingBare,
      }),
    [sortedMessages, splitGroupingEnabled, splitGroupingBare]
  );
  const rowMessages = splitGrouping.rows;
  // The row a message is shown in: its group's lead when it is a grouped part.
  const rowIdFor = useCallback(
    (messageId: number) => splitGrouping.leadOf.get(messageId) ?? messageId,
    [splitGrouping]
  );
  const [expandedSplitGroups, setExpandedSplitGroups] = useState<ReadonlySet<number>>(
    () => new Set()
  );
  const toggleSplitGroup = useCallback((leadId: number) => {
    setExpandedSplitGroups((prev) => {
      const next = new Set(prev);
      if (next.has(leadId)) next.delete(leadId);
      else next.add(leadId);
      return next;
    });
  }, []);

  // Followed radio-channel names and the (parent-provided) registry name set,
  // used to classify #hashtag references in message text.
  const followedNames = useMemo(() => buildNameSet(channels.map((c) => c.name)), [channels]);
  const registryNameSet = registryNames ?? EMPTY_NAME_SET;
  const hashtagCtx = useMemo<HashtagRenderCtx>(
    () => ({
      onChannelReferenceClick,
      followedNames,
      registryNames: registryNameSet,
      // Explicit "+" click: capture and confirm with a toast. The passive
      // auto-capture path calls onHashtagAdded directly (below) with no toast.
      onAdd: onHashtagAdded
        ? (channel) => {
            onHashtagAdded(channel);
            toast.success(t('toast_hashtag_added_to_registry', { channel }));
          }
        : undefined,
      addAriaLabel: (channel) => t('chat_hashtag_add_to_registry_aria', { channel }),
      titleFor: (state, channel) =>
        state === 'followed'
          ? t('chat_hashtag_followed_title', { channel })
          : state === 'known'
            ? t('chat_hashtag_known_title', { channel })
            : t('chat_hashtag_unknown_title', { channel }),
    }),
    [onChannelReferenceClick, followedNames, registryNameSet, onHashtagAdded, t]
  );

  // Entity-parsing options (from server settings) and the render dependencies the
  // pubkey/coordinate token renderers need.
  const entityOpts = useMemo<TokenizeOptions>(
    () => ({ parsePubkeys, parseCoordinates, linkifyUrls }),
    [parsePubkeys, parseCoordinates, linkifyUrls]
  );
  // Loaded messages as quote-reply candidates: who sent each (as a quote's
  // @[Name] names them) and its body. Only built while chat markup renders.
  const quoteCandidates = useMemo<QuoteCandidate[]>(() => {
    if (!renderChatMarkup) return [];
    const { byKey } = getContactIndex(contacts);
    return sortedMessages.map((m) => {
      const parsed =
        m.type === 'CHAN' ? parseSenderFromText(m.text) : { sender: null, content: m.text };
      const contact = m.type === 'PRIV' ? byKey.get(m.conversation_key) : null;
      const sender = m.outgoing
        ? (radioName ?? null)
        : m.type === 'CHAN'
          ? m.sender_name || parsed.sender
          : contact?.type === CONTACT_TYPE_ROOM
            ? m.sender_name || null
            : (contact?.name ?? null);
      return { id: m.id, sender, text: parsed.content, time: m.received_at };
    });
  }, [renderChatMarkup, sortedMessages, contacts, radioName]);
  // Where to look for a reaction target this client never received: the
  // channel page on the first analyzer site with a usable channel template.
  // Keyed on the channel, not the message array: one object while messages arrive.
  const lookupChannelKey = messages[0]?.type === 'CHAN' ? messages[0].conversation_key : null;
  const reactionAnalyzerLookup = useMemo<ReactionAnalyzerLookup | undefined>(() => {
    if (lookupChannelKey === null) return undefined;
    const channel = channels.find((c) => c.key === lookupChannelKey);
    if (!channel) return undefined;
    for (const site of analyzerSites) {
      const url = buildChannelLookupUrl(site, channel);
      if (url) return { url, siteName: site.name };
    }
    return undefined;
  }, [lookupChannelKey, channels, analyzerSites]);
  const tokenDeps = useMemo<TokenDeps>(
    () => ({ contacts, onOpenContactInfo, onCoordinateClick, analyzerSites, onAddSharedContact }),
    [contacts, onOpenContactInfo, onCoordinateClick, analyzerSites, onAddSharedContact]
  );

  // Opt-in passive capture: when enabled, record unknown #hashtag references seen
  // in the currently-rendered messages into the registry (registry only).
  useEffect(() => {
    if (!autoAddMentionedChannels || !onHashtagAdded) return;
    for (const msg of sortedMessages) {
      for (const ref of findLinkedChannelReferences(msg.text)) {
        if (classifyHashtag(ref.label, followedNames, registryNameSet) === 'unknown') {
          onHashtagAdded(ref.label);
        }
      }
    }
  }, [autoAddMentionedChannels, onHashtagAdded, sortedMessages, followedNames, registryNameSet]);
  /**
   * Only the visible window of messages is mounted. A long channel history otherwise
   * costs a full render of every message on any update - hundreds of milliseconds once
   * a conversation has a few thousand messages, which stalls everything else on the
   * main thread, typing included.
   *
   * Heights are measured, not assumed: messages vary wildly (one line, a wrapped
   * paragraph, path badges, the unread divider), so `estimateSize` is only the starting
   * guess for rows that have not been on screen yet.
   */
  const virtualizer = useVirtualizer({
    count: rowMessages.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => estimatedRowHeight,
    // Rows do not start at the scroll container's origin: the container has p-4
    // padding and may render an "older messages" banner above them. Without this
    // the virtualizer's offsets are short by that distance, so every
    // scrollToIndex with 'start'/'center' lands high by 16-48px - and the error
    // moves as the banner appears and disappears during pagination.
    scrollMargin,
    // String sentinel for the transient window past the end of a shrunken list:
    // a bare index would share the keyspace with message ids and poison the
    // measurement cache for whichever message happens to have that id.
    getItemKey: (index) => rowMessages[index]?.id ?? `__idx:${index}`,
    overscan: 8,
    // A row that measures zero has not really been laid out yet (hidden pane, images
    // still loading). Keep the estimate instead, or the window balloons to compensate.
    measureElement: (element) => element.getBoundingClientRect().height || estimatedRowHeight,
    // A viewport that measures zero (before first layout, a hidden tab, jsdom) would
    // otherwise collapse the window to nothing and render an empty list. Fall back to a
    // nominal height so we always mount a plausible screenful.
    observeElementRect: (instance, cb) => {
      const element = instance.scrollElement;
      if (!element) return;
      const report = () => {
        const rect = element.getBoundingClientRect();
        cb({ width: rect.width, height: rect.height || FALLBACK_VIEWPORT_HEIGHT });
      };
      report();
      const observer = new ResizeObserver(report);
      observer.observe(element);
      return () => observer.disconnect();
    },
  });
  const virtualRows = virtualizer.getVirtualItems();

  // Switching layout changes every row's height: drop the cached measurements.
  const measuredLayoutRef = useRef(layout);
  useEffect(() => {
    if (measuredLayoutRef.current === layout) return;
    measuredLayoutRef.current = layout;
    virtualizer.measure();
  }, [layout, virtualizer]);

  // Re-measured whenever something above the rows can change height.
  useLayoutEffect(() => {
    const spacer = virtualSpacerRef.current;
    const list = listRef.current;
    if (!spacer || !list) return;
    // Relative to the scroll container's *content* origin, so it is independent
    // of the current scroll position. offsetTop is not usable here: the two
    // elements can resolve to different offsetParents.
    const next = Math.round(
      spacer.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop
    );
    setScrollMargin((prev) => (prev === next ? prev : next));
  }, [loadingOlder, hasOlderMessages, messages.length]);

  const scrollToIndex = useCallback(
    (index: number, align: 'start' | 'center' | 'end') => {
      if (index < 0) return;
      virtualizer.scrollToIndex(index, { align });
    },
    [virtualizer]
  );

  const requestBottomScroll = useCallback(() => {
    pendingBottomScrollRef.current = true;
    setBottomScrollNonce((n) => n + 1);
  }, []);

  // Drives a pending bottom-pin across a bounded run of frames. Deliberately not
  // keyed on the virtualizer's total size: that churns on every measurement pass,
  // which would re-enter this effect continuously. A fixed frame budget converges
  // as rows are measured and then stops on its own.
  useEffect(() => {
    if (!pendingBottomScrollRef.current) return;
    if (rowMessages.length === 0) return;

    let frames = 0;
    let raf = 0;
    let lastAppliedTop: number | null = null;
    const step = () => {
      const list = listRef.current;
      if (!pendingBottomScrollRef.current || !list) return;

      // Something other than us moved the scroll (a programmatic scrollTop, a
      // restored position, assistive tech). Gesture handlers only catch a human
      // at the wheel, so also bail when the position we last set has been moved
      // upward - the pin must never fight another writer.
      if (lastAppliedTop !== null && list.scrollTop < lastAppliedTop - 1) {
        pendingBottomScrollRef.current = false;
        return;
      }

      scrollToIndex(rowMessages.length - 1, 'end');
      lastAppliedTop = list.scrollTop;

      const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight <= 1;
      if (atBottom || (frames += 1) >= BOTTOM_SCROLL_FRAME_BUDGET) {
        pendingBottomScrollRef.current = false;
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [bottomScrollNonce, rowMessages.length, scrollToIndex]);

  // Any deliberate scroll gesture cancels the pending pin, so the retry loop can
  // never fight a user who has started reading back through history.
  const cancelBottomScroll = useCallback(() => {
    pendingBottomScrollRef.current = false;
  }, []);

  // Handle scroll position AFTER render
  useLayoutEffect(() => {
    if (!listRef.current) return;

    const messagesAdded = messages.length - prevMessagesLengthRef.current;

    // Detect if messages are from a different conversation (handles the case where
    // the key prop remount consumes isInitialLoadRef on stale data from the previous
    // conversation before the cache restore effect sets the correct messages)
    const convKey = messages.length > 0 ? messages[0].conversation_key : null;
    const conversationChanged = convKey !== null && convKey !== prevConvKeyRef.current;
    if (convKey !== null) prevConvKeyRef.current = convKey;

    if ((isInitialLoadRef.current || conversationChanged) && messages.length > 0) {
      // Initial load or conversation switch - pin to the newest message. Requested
      // rather than performed here; see pendingBottomScrollRef.
      //
      // Unless we are loading *at* a specific message: jump-to-message and
      // jump-to-unread clear the list before fetching a window around their
      // target, which trips both the initial-load and conversation-changed
      // branches. Pinning to the bottom here would then discard the target scroll
      // a frame later, stranding the user at the newest message instead.
      if (!targetMessageId) {
        requestBottomScroll();
      }
      isInitialLoadRef.current = false;
    } else if (messagesAdded > 0 && prevMessagesLengthRef.current > 0) {
      if (scrollStateRef.current.wasNearTop) {
        // User was near top (loading older) - keep the message that was on top in place.
        // Prepended rows are unmeasured, so anchoring by index beats height arithmetic.
        scrollToIndex(messagesAdded, 'start');
      } else if (scrollStateRef.current.wasNearBottom && !hasNewerMessagesRef.current) {
        // User was near bottom - follow new messages (including sent).
        // Skip when browsing mid-history (hasNewerMessages) so that forward-pagination
        // appends in place instead of chasing the bottom in an infinite load loop.
        requestBottomScroll();
      }
    }

    prevMessagesLengthRef.current = messages.length;
  }, [messages, rowMessages.length, scrollToIndex, requestBottomScroll, targetMessageId]);

  // Jump from a reaction to the message it reacts to. A target that is already
  // loaded is scrolled to here: routing it through targetMessageId would clear the
  // list for an around-load that the immediate "target reached" then cancels.
  const jumpToMessageNow = useCallback(
    (messageId: number) => {
      const rowId = rowIdFor(messageId);
      const index = rowMessages.findIndex((msg) => msg.id === rowId);
      if (index !== -1) {
        scrollToIndex(index, 'center');
        setHighlightedMessageId(rowId);
        return;
      }
      onJumpToMessage?.(messageId);
    },
    [rowMessages, rowIdFor, scrollToIndex, onJumpToMessage]
  );
  // One reference for the rows: the cached ones keep the handler they were built with.
  const jumpToMessageRef = useRef(jumpToMessageNow);
  jumpToMessageRef.current = jumpToMessageNow;
  const jumpToMessage = useCallback((messageId: number) => jumpToMessageRef.current(messageId), []);

  // Scroll to target message and highlight it
  useLayoutEffect(() => {
    if (!targetMessageId || targetScrolledRef.current || messages.length === 0) return;
    const targetRowId = rowIdFor(targetMessageId);
    const targetIndex = rowMessages.findIndex((msg) => msg.id === targetRowId);
    if (targetIndex === -1) return;

    // Prevent the initial-load layout effect from overriding our scroll, and drop
    // any bottom pin already queued by an earlier pass over the same commit.
    isInitialLoadRef.current = false;
    pendingBottomScrollRef.current = false;
    scrollToIndex(targetIndex, 'center');
    setHighlightedMessageId(targetRowId);
    targetScrolledRef.current = true;
    onTargetReached?.();
  }, [messages, rowMessages, rowIdFor, targetMessageId, onTargetReached, scrollToIndex]);

  // Reset target scroll tracking when targetMessageId changes
  useEffect(() => {
    targetScrolledRef.current = false;
  }, [targetMessageId]);

  // Reset initial load flag when conversation changes (messages becomes empty then filled)
  useEffect(() => {
    if (messages.length === 0) {
      isInitialLoadRef.current = true;
      prevMessagesLengthRef.current = 0;
      prevConvKeyRef.current = null;
      scrollStateRef.current = {
        scrollTop: 0,
        scrollHeight: 0,
        clientHeight: 0,
        wasNearTop: false,
        wasNearBottom: true,
      };
    }
  }, [messages.length]);

  // Track resendable outgoing CHAN messages (within 30s window)
  useEffect(() => {
    if (!onResendChannelMessage) return;

    const now = Math.floor(Date.now() / 1000);
    const newResendable = new Set<number>();
    const timers = resendTimersRef.current;

    for (const msg of messages) {
      if (!msg.outgoing || msg.type !== 'CHAN' || msg.sender_timestamp === null) continue;
      const remaining = RESEND_WINDOW_SECONDS - (now - msg.sender_timestamp);
      if (remaining <= 0) continue;

      newResendable.add(msg.id);

      // Schedule removal if not already tracked
      if (!timers.has(msg.id)) {
        const timer = setTimeout(() => {
          setResendableIds((prev) => {
            const next = new Set(prev);
            next.delete(msg.id);
            return next;
          });
          timers.delete(msg.id);
        }, remaining * 1000);
        timers.set(msg.id, timer);
      }
    }

    setResendableIds((prev) => {
      if (prev.size === newResendable.size) {
        let changed = false;
        for (const id of newResendable) {
          if (!prev.has(id)) {
            changed = true;
            break;
          }
        }
        if (!changed) {
          return prev;
        }
      }

      return newResendable;
    });

    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, [messages, onResendChannelMessage]);

  /**
   * Located by message id, not by timestamp. The previous `received_at > boundary`
   * scan returned 0 - the top of the loaded window - whenever the real boundary was
   * further back than anything loaded, so the divider silently pointed at the wrong
   * message. Matching on identity returns -1 in that case, which is the truth: the
   * boundary is elsewhere, and `boundaryOutsideWindow` below offers to go to it.
   */
  const unreadMarkerIndex = useMemo(() => {
    if (unreadMarkerMessageId == null) return -1;
    const rowId = rowIdFor(unreadMarkerMessageId);
    return rowMessages.findIndex((msg) => msg.id === rowId);
  }, [rowMessages, rowIdFor, unreadMarkerMessageId]);

  // Unread exists, but the message it starts at has not been loaded.
  const boundaryOutsideWindow = unreadMarkerMessageId != null && unreadMarkerIndex === -1;

  const syncJumpToUnreadVisibility = useCallback(() => {
    if (jumpToUnreadDismissed) {
      setShowJumpToUnread(false);
      return;
    }
    // Boundary is real but out of the loaded window: always offer the jump.
    if (boundaryOutsideWindow) {
      setShowJumpToUnread(true);
      return;
    }
    if (unreadMarkerIndex === -1) {
      setShowJumpToUnread(false);
      return;
    }

    const marker = unreadMarkerRef.current;
    const list = listRef.current;
    if (!marker || !list) {
      setShowJumpToUnread(true);
      return;
    }

    const markerRect = marker.getBoundingClientRect();
    const listRect = list.getBoundingClientRect();

    if (
      markerRect.width === 0 ||
      markerRect.height === 0 ||
      listRect.width === 0 ||
      listRect.height === 0
    ) {
      setShowJumpToUnread(true);
      return;
    }

    const markerVisible =
      markerRect.top >= listRect.top &&
      markerRect.bottom <= listRect.bottom &&
      markerRect.left >= listRect.left &&
      markerRect.right <= listRect.right;

    setShowJumpToUnread(!markerVisible);
  }, [jumpToUnreadDismissed, unreadMarkerIndex, boundaryOutsideWindow]);

  // Refs for scroll handler to read without causing callback recreation
  const onLoadOlderRef = useRef(onLoadOlder);
  const loadingOlderRef = useRef(loadingOlder);
  const hasOlderMessagesRef = useRef(hasOlderMessages);
  const onLoadNewerRef = useRef(onLoadNewer);
  const loadingNewerRef = useRef(loadingNewer);
  const hasNewerMessagesRef = useRef(hasNewerMessages);
  onLoadOlderRef.current = onLoadOlder;
  loadingOlderRef.current = loadingOlder;
  hasOlderMessagesRef.current = hasOlderMessages;
  onLoadNewerRef.current = onLoadNewer;
  loadingNewerRef.current = loadingNewer;
  hasNewerMessagesRef.current = hasNewerMessages;

  const setUnreadMarkerElement = useCallback(
    (node: HTMLButtonElement | HTMLDivElement | null) => {
      unreadMarkerRef.current = node;
      syncJumpToUnreadVisibility();
    },
    [syncJumpToUnreadVisibility]
  );

  useEffect(() => {
    setJumpToUnreadDismissed(false);
  }, [unreadMarkerIndex]);

  useLayoutEffect(() => {
    syncJumpToUnreadVisibility();
  }, [messages, syncJumpToUnreadVisibility]);

  // Handle scroll - capture state and detect when user is near top/bottom
  // Stable callback: reads changing values from refs, never recreated.
  const handleScroll = useCallback(() => {
    if (!listRef.current) return;

    const { scrollTop, scrollHeight, clientHeight } = listRef.current;
    const distanceFromBottom = scrollHeight - scrollTop - clientHeight;

    scrollStateRef.current = {
      scrollTop,
      scrollHeight,
      clientHeight,
      wasNearTop: scrollTop < 150,
      wasNearBottom: distanceFromBottom < 100,
    };

    setShowScrollToBottom(distanceFromBottom > 100);

    if (!onLoadOlderRef.current || loadingOlderRef.current || !hasOlderMessagesRef.current) {
      // skip older load
    } else if (scrollTop < 100) {
      onLoadOlderRef.current();
    }

    if (
      onLoadNewerRef.current &&
      !loadingNewerRef.current &&
      hasNewerMessagesRef.current &&
      distanceFromBottom < 100
    ) {
      onLoadNewerRef.current();
    }
    syncJumpToUnreadVisibility();
  }, [syncJumpToUnreadVisibility]);

  // Scroll to bottom handler (or jump to bottom if viewing historical messages)
  const scrollToBottom = useCallback(() => {
    if (hasNewerMessages && onJumpToBottom) {
      onJumpToBottom();
      return;
    }
    scrollToIndex(rowMessages.length - 1, 'end');
  }, [hasNewerMessages, onJumpToBottom, scrollToIndex, rowMessages.length]);

  // Sender info for outgoing messages (used by path modal on own messages)
  const selfSenderInfo = useMemo<SenderInfo>(
    () => ({
      name: config?.name || t('common_unknown'),
      publicKeyOrPrefix: config?.public_key || '',
      lat: config?.lat ?? null,
      lon: config?.lon ?? null,
      pathHashMode: config?.path_hash_mode ?? null,
    }),
    [config?.name, config?.public_key, config?.lat, config?.lon, config?.path_hash_mode, t]
  );

  // Derive live so the byte-perfect button disables if the 30s window expires while modal is open
  const isSelectedMessageResendable =
    selectedPath?.messageId !== undefined && resendableIds.has(selectedPath.messageId);

  // Look up contact by public key
  const getContact = (conversationKey: string | null): Contact | null => {
    if (!conversationKey) return null;
    return getContactIndex(contacts).byKey.get(conversationKey) || null;
  };

  // The channel name, or the other party's name for a DM, for a share card.
  const shareLabelFor = (msg: Message): string =>
    msg.type === 'CHAN'
      ? (channels.find((c) => c.key === msg.conversation_key)?.name ?? msg.channel_name ?? '')
      : (getContact(msg.conversation_key)?.name ?? msg.conversation_key.slice(0, 12));
  const shareBuild = useMessageRouteBuild(shareTarget, contacts, config ?? null);

  // Look up contact by name (for channel messages where we parse sender from text)
  const getContactByName = (name: string): Contact | null => {
    return (name && getContactIndex(contacts).byName.get(name)) || null;
  };

  const isCorruptUnnamedChannelMessage = (msg: Message, parsedSender: string | null): boolean => {
    return (
      msg.type === 'CHAN' &&
      !msg.outgoing &&
      !msg.sender_name &&
      !msg.sender_key &&
      !parsedSender &&
      hasUnexpectedControlChars(msg.text)
    );
  };

  // Build sender info for path modal
  const getSenderInfo = (
    msg: Message,
    contact: Contact | null,
    parsedSender: string | null
  ): SenderInfo => {
    // Use the effective location (advertised-wins, manual-fallback) so a sender
    // placed only by a manual override still appears on the path/route screens.
    const effLatLon = (c: Contact): { lat: number | null; lon: number | null } => {
      const loc = getEffectiveLocation(c);
      return { lat: loc?.lat ?? null, lon: loc?.lon ?? null };
    };
    if (
      msg.type === 'PRIV' &&
      contact?.type === CONTACT_TYPE_ROOM &&
      (msg.sender_key || msg.sender_name)
    ) {
      const authorContact =
        (msg.sender_key ? getContactIndex(contacts).byKey.get(msg.sender_key) : null) ||
        (msg.sender_name ? getContactByName(msg.sender_name) : null);
      if (authorContact) {
        const directRoute = getDirectContactRoute(authorContact);
        return {
          name: authorContact.name || msg.sender_name || authorContact.public_key.slice(0, 12),
          publicKeyOrPrefix: authorContact.public_key,
          ...effLatLon(authorContact),
          pathHashMode: directRoute?.path_hash_mode ?? null,
        };
      }
      return {
        name: msg.sender_name || msg.sender_key || t('common_unknown'),
        publicKeyOrPrefix: msg.sender_key || '',
        lat: null,
        lon: null,
        pathHashMode: null,
      };
    }
    if (msg.type === 'PRIV' && contact) {
      const directRoute = getDirectContactRoute(contact);
      return {
        name: contact.name || contact.public_key.slice(0, 12),
        publicKeyOrPrefix: contact.public_key,
        ...effLatLon(contact),
        pathHashMode: directRoute?.path_hash_mode ?? null,
      };
    }
    if (msg.type === 'CHAN') {
      const senderName = msg.sender_name || parsedSender;
      const senderContact =
        (msg.sender_key ? getContactIndex(contacts).byKey.get(msg.sender_key) : null) ||
        (senderName ? getContactByName(senderName) : null);
      if (senderContact) {
        const directRoute = getDirectContactRoute(senderContact);
        return {
          name: senderContact.name || senderName || senderContact.public_key.slice(0, 12),
          publicKeyOrPrefix: senderContact.public_key,
          ...effLatLon(senderContact),
          pathHashMode: directRoute?.path_hash_mode ?? null,
        };
      }
      if (senderName || msg.sender_key) {
        return {
          name: senderName || msg.sender_key || t('common_unknown'),
          // For CHAN, conversation_key is the shared channel key, not the
          // sender's key. Falling back to it would render an identical prefix
          // for every sender in the channel, so leave the key unknown instead.
          publicKeyOrPrefix: msg.sender_key || '',
          lat: null,
          lon: null,
          pathHashMode: null,
        };
      }
    }

    // For channel messages, try to find contact by parsed sender name
    if (parsedSender) {
      const senderContact = getContactByName(parsedSender);
      if (senderContact) {
        const directRoute = getDirectContactRoute(senderContact);
        return {
          name: parsedSender,
          publicKeyOrPrefix: senderContact.public_key,
          ...effLatLon(senderContact),
          pathHashMode: directRoute?.path_hash_mode ?? null,
        };
      }
    }
    // Fallback: unknown sender. conversation_key is the sender's key for PRIV
    // but the shared channel key for CHAN, so never use it for channel messages.
    return {
      name: parsedSender || t('common_unknown'),
      publicKeyOrPrefix: msg.type === 'CHAN' ? '' : msg.conversation_key || '',
      lat: null,
      lon: null,
      pathHashMode: null,
    };
  };

  if (loading) {
    return <MessageListSkeleton label={t('common_loading_messages')} />;
  }

  if (messages.length === 0) {
    return (
      <div className="flex-1 overflow-y-auto p-5 text-center text-muted-foreground">
        {t('chat_no_messages_yet')}
        {emptyHint && <p className="mt-1 text-xs">{emptyHint}</p>}
      </div>
    );
  }

  // Helper to get a unique sender key for grouping messages
  const getSenderKey = (
    msg: Message,
    senderName: string | null,
    isCorruptChannelMessage: boolean
  ): string => {
    if (msg.outgoing) return '__outgoing__';
    if (msg.type === 'PRIV' && msg.sender_key) return `key:${msg.sender_key}`;
    if (msg.type === 'PRIV' && senderName) return `name:${senderName}`;
    if (msg.type === 'PRIV' && msg.conversation_key) return msg.conversation_key;
    if (msg.sender_key) return `key:${msg.sender_key}`;
    if (senderName) return `name:${senderName}`;
    if (isCorruptChannelMessage) return `corrupt:${msg.id}`;
    return '__unknown__';
  };

  // Every value of this component that a row reads, apart from the row's own
  // inputs below. The helpers above (getContact, getSenderInfo, ...) are new
  // functions each render but read only contacts, channels, config and t. When
  // any of these changes, every row is built again.
  const rowShared = [
    t,
    layout,
    narrowTouch,
    contacts,
    channels,
    config,
    radioName,
    renderRichPayloads,
    renderChatMarkup,
    showSmazIndicator,
    showUrlPreviews,
    spamGuardEnabled,
    translateEnabled,
    botLists,
    hashtagCtx,
    entityOpts,
    tokenDeps,
    reactionAnalyzerLookup,
    selfSenderInfo,
    translations.states,
    translations.translate,
    translations.hide,
    jumpToMessage,
    toggleSplitGroup,
    markNotABot,
    addToKnown,
    virtualizer.measureElement,
    onCoordinateClick,
    onOpenContactInfo,
    onSenderClick,
    onReactToMessage,
    onReplyToMessage,
    onRetryDirectMessage,
    onMarkUnreadFromMessage,
    onDeleteMessage,
    onSpamFeedback,
    onDismissUnreadMarker,
    onResendChannelMessage,
  ];
  const rowCache = rowCacheRef.current;
  const reuseRows = sameValues(rowCache.shared, rowShared);
  const builtRows = new Map<number, CachedRow>();
  rowCacheRef.current = { shared: rowShared, rows: builtRows };

  return (
    <div className="flex-1 overflow-hidden relative">
      {/* Hop-size filter: an overlay so it never affects the scroll container's
          layout or the virtualizer's scrollMargin. The column spans the pane so
          the open menu shrinks and scrolls instead of being clipped by it. */}
      <div
        ref={hopFilterRef}
        className="pointer-events-none absolute inset-y-2 right-2 z-20 flex flex-col items-end"
      >
        <button
          type="button"
          onClick={() => setHopFilterOpen((v) => !v)}
          aria-label={t('chat_hop_filter_button')}
          aria-expanded={hopFilterOpen}
          title={t('chat_hop_filter_button')}
          className={cn(
            'pointer-events-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-card/90 shadow-xs backdrop-blur-sm transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
            hiddenHopWidths.size > 0 ||
              hiddenRadioSfs.size > 0 ||
              hideUnscoped ||
              hideMalformed ||
              hideNameFiltered ||
              hideSpam ||
              hideDuplicates ||
              hideBots ||
              bookmarkedOnly
              ? 'text-status-connected'
              : 'text-muted-foreground'
          )}
        >
          <ListFilter className="h-4 w-4" aria-hidden="true" />
        </button>
        {hopFilterOpen && (
          <div
            data-testid="chat-filter-menu"
            className="pointer-events-auto mt-1 min-h-0 w-56 overflow-y-auto overscroll-contain rounded-md border border-border bg-popover p-2 shadow-lg"
          >
            <div className="mb-1 px-1 text-micro font-medium uppercase tracking-wider text-muted-foreground">
              {t('chat_hop_filter_heading')}
            </div>
            {(
              [
                [1, 'chat_hop_filter_1byte'],
                [2, 'chat_hop_filter_2byte'],
                [3, 'chat_hop_filter_3byte'],
              ] as const
            ).map(([width, labelKey]) => (
              <label
                key={width}
                className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-compact hover:bg-accent"
              >
                <input
                  type="checkbox"
                  className="accent-current"
                  checked={hiddenHopWidths.has(width)}
                  onChange={() => toggleHopWidth(width)}
                />
                {t(labelKey)}
              </label>
            ))}
            <div className="mt-1 px-1 text-tiny text-muted-foreground">
              {t('chat_hop_filter_hint')}
            </div>
            {sfFilterOptions.length > 0 && (
              <>
                <div className="my-1.5 h-px bg-border" />
                <div className="mb-1 px-1 text-micro font-medium uppercase tracking-wider text-muted-foreground">
                  {t('chat_sf_filter_heading')}
                </div>
                {sfFilterOptions.map((sf) => (
                  <label
                    key={sf}
                    className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-compact hover:bg-accent"
                  >
                    <input
                      type="checkbox"
                      className="accent-current"
                      checked={hiddenRadioSfs.has(sf)}
                      onChange={() => toggleRadioSf(sf)}
                    />
                    {sf === 0 ? t('chat_sf_filter_unknown') : t('chat_sf_filter_option', { sf })}
                  </label>
                ))}
              </>
            )}
            <div className="my-1.5 h-px bg-border" />
            <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-compact hover:bg-accent">
              <input
                type="checkbox"
                className="accent-current"
                checked={hideUnscoped}
                onChange={toggleHideUnscoped}
              />
              {t('chat_filter_hide_unscoped')}
            </label>
            <div className="mt-1 px-1 text-tiny text-muted-foreground">
              {t('chat_filter_unscoped_hint')}
            </div>
            <div className="my-1.5 h-px bg-border" />
            <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-compact hover:bg-accent">
              <input
                type="checkbox"
                className="accent-current"
                checked={hideMalformed}
                onChange={toggleHideMalformed}
              />
              {t('chat_filter_hide_malformed')}
            </label>
            <div className="mt-1 px-1 text-tiny text-muted-foreground">
              {t('chat_filter_malformed_hint')}
            </div>
            {onHideNameFilteredChange && (
              <>
                <div className="my-1.5 h-px bg-border" />
                <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-compact hover:bg-accent">
                  <input
                    type="checkbox"
                    className="accent-current"
                    checked={hideNameFiltered}
                    onChange={() => onHideNameFilteredChange(!hideNameFiltered)}
                  />
                  {t('chat_filter_hide_name_filtered')}
                </label>
                <div className="mt-1 px-1 text-tiny text-muted-foreground">
                  {t('chat_filter_name_filtered_hint')}
                </div>
              </>
            )}
            {spamGuardEnabled && onHideSpamChange && (
              <>
                <div className="my-1.5 h-px bg-border" />
                <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-compact hover:bg-accent">
                  <input
                    type="checkbox"
                    className="accent-current"
                    checked={hideSpam}
                    onChange={() => onHideSpamChange(!hideSpam)}
                  />
                  {t('chat_filter_hide_spam')}
                </label>
                <div className="mt-1 px-1 text-tiny text-muted-foreground">
                  {t('chat_filter_spam_hint')}
                </div>
              </>
            )}
            {spamGuardEnabled && onHideDuplicatesChange && (
              <>
                <div className="my-1.5 h-px bg-border" />
                <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-compact hover:bg-accent">
                  <input
                    type="checkbox"
                    className="accent-current"
                    checked={hideDuplicates}
                    onChange={() => onHideDuplicatesChange(!hideDuplicates)}
                  />
                  {t('chat_filter_hide_duplicates')}
                </label>
                <div className="mt-1 px-1 text-tiny text-muted-foreground">
                  {t('chat_filter_duplicates_hint')}
                </div>
              </>
            )}
            {onHideBotsChange && (
              <>
                <div className="my-1.5 h-px bg-border" />
                <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-compact hover:bg-accent">
                  <input
                    type="checkbox"
                    className="accent-current"
                    checked={hideBots}
                    onChange={() => onHideBotsChange(!hideBots)}
                  />
                  {t('chat_filter_hide_bots')}
                </label>
                <div className="mt-1 px-1 text-tiny text-muted-foreground">
                  {t('chat_filter_bots_hint')}
                </div>
              </>
            )}
            {bookmarkConversationKey && (
              <>
                <div className="my-1.5 h-px bg-border" />
                <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-compact hover:bg-accent">
                  <input
                    type="checkbox"
                    className="accent-current"
                    checked={bookmarkedOnly}
                    onChange={() => setBookmarkedOnly((on) => !on)}
                  />
                  {t('chat_filter_bookmarked_only')}
                </label>
                <div className="mt-1 px-1 text-tiny text-muted-foreground">
                  {t('chat_filter_bookmarked_only_hint')}
                </div>
              </>
            )}
          </div>
        )}
      </div>
      {bookmarkedOnly && bookmarkConversationKey && (
        <div className="absolute inset-0 z-10 bg-background pt-12" data-testid="chat-bookmarks">
          <Suspense fallback={null}>
            <BookmarksView
              embedded
              contacts={contacts}
              channels={channels}
              conversationKey={bookmarkConversationKey}
              onSelect={(message) => {
                setBookmarkedOnly(false);
                jumpToMessage(message.id);
              }}
            />
          </Suspense>
        </div>
      )}
      <div
        className="h-full overflow-y-auto p-4 flex flex-col"
        ref={listRef}
        onScroll={handleScroll}
        onWheel={cancelBottomScroll}
        onTouchStart={cancelBottomScroll}
        onKeyDown={cancelBottomScroll}
      >
        {loadingOlder && (
          <div className="text-center py-2 text-muted-foreground text-sm" role="status">
            {t('chat_loading_older_messages')}
          </div>
        )}
        {!loadingOlder && hasOlderMessages && (
          <div className="text-center py-2 text-muted-foreground text-xs">
            {t('chat_scroll_up_older')}
          </div>
        )}
        <div
          ref={virtualSpacerRef}
          className="relative w-full shrink-0"
          style={{ height: virtualizer.getTotalSize() }}
        >
          {virtualRows.map((virtualRow) => {
            const index = virtualRow.index;
            const msg = rowMessages[index];
            // The virtualizer can briefly hold indices from a longer previous list
            // (conversation switch, blocked-sender refilter). Rendering ahead of
            // that would dereference undefined and blank the whole chat pane.
            if (!msg) return null;
            // A command another companion sent to our radio: a compact line, not a bubble.
            if (msg.txt_type === TXT_TYPE_CLI_COMMAND && !msg.outgoing) {
              return (
                <div
                  key={msg.id}
                  data-index={index}
                  ref={virtualizer.measureElement}
                  className="absolute left-0 top-0 flex w-full flex-col pb-0.5"
                  style={{ transform: `translateY(${virtualRow.start - scrollMargin}px)` }}
                >
                  <RemoteCliCommandRow
                    message={msg}
                    senderName={getContact(msg.conversation_key)?.name ?? null}
                  />
                </div>
              );
            }
            // The row's own inputs. With these and rowShared unchanged the row
            // from the last render is reused as is.
            const rowSplitGroup = splitGrouping.groups.get(msg.id);
            const rowQuote = renderChatMarkup
              ? resolveReplyQuote(
                  rowSplitGroup
                    ? rowSplitGroup.text
                    : msg.type === 'PRIV'
                      ? msg.text
                      : parseSenderFromText(msg.text).content,
                  { id: msg.id, time: msg.received_at },
                  quoteCandidates,
                  replyAnchorOf(msg)
                )
              : null;
            const rowInputs = [
              msg,
              rowMessages[index - 1],
              index,
              virtualRow.start - scrollMargin,
              rowSplitGroup,
              expandedSplitGroups.has(msg.id),
              highlightedMessageId === msg.id,
              unreadMarkerIndex === index ? setUnreadMarkerElement : null,
              rowQuote ? JSON.stringify(rowQuote) : null,
            ];
            const cachedRow = reuseRows ? rowCache.rows.get(msg.id) : undefined;
            if (cachedRow && sameValues(cachedRow.inputs, rowInputs)) {
              builtRows.set(msg.id, cachedRow);
              return cachedRow.element;
            }
            // For DMs, look up contact; for channel messages, use parsed sender
            const contact = msg.type === 'PRIV' ? getContact(msg.conversation_key) : null;
            const isRoomServer = contact?.type === CONTACT_TYPE_ROOM;

            // Only parse "sender: text" prefix for channel messages - DMs never carry
            // an in-text sender prefix, so parsing them would incorrectly strip
            // user text that happens to contain a colon (e.g. "TEST1: TEST2").
            const { sender, content: ownContent } =
              msg.type === 'PRIV'
                ? { sender: null, content: msg.text }
                : parseSenderFromText(msg.text);
            // A split message's lead row shows the parts' joined text.
            const splitGroup = splitGrouping.groups.get(msg.id);
            const splitExpanded = !!splitGroup && expandedSplitGroups.has(msg.id);
            const content = splitGroup ? splitGroup.text : ownContent;
            // Computed once so the URL preview card below can be skipped when the
            // rich-payload renderer already turned this message into a GIF (a
            // Giphy URL form) or another card - it must not render twice.
            const richPayload = splitGroup
              ? null
              : msg.mcoimg
                ? renderMcoImg(msg.mcoimg, t)
                : msg.txt_type === TXT_TYPE_GROUP_DATA
                  ? renderGroupDataPlaceholder(content, t)
                  : (renderTeamPayload(
                      content,
                      msg.sender_name || sender,
                      msg.type === 'CHAN' ? getContact(msg.sender_key)?.vessel_type : null,
                      onCoordinateClick
                    ) ??
                    (renderRichPayloads
                      ? renderMeshcoreOpenPayload(
                          content,
                          radioName,
                          hashtagCtx,
                          onCoordinateClick,
                          {
                            messageId: msg.id,
                            onJumpToMessage: jumpToMessage,
                            analyzerLookup: reactionAnalyzerLookup,
                          }
                        )
                      : null));
            const previewUrl = showUrlPreviews && !richPayload ? firstUrlIn(content) : null;
            const directSenderName =
              msg.type === 'PRIV' && isRoomServer ? msg.sender_name || null : null;
            const channelSenderName = msg.type === 'CHAN' ? msg.sender_name || sender : null;
            const channelSenderContact =
              msg.type === 'CHAN' && channelSenderName ? getContactByName(channelSenderName) : null;
            const isCorruptChannelMessage = isCorruptUnnamedChannelMessage(msg, sender);
            // The name a click on the sender mentions: what the node advertises,
            // never a local nickname (mentions go over the air).
            const mentionSender = msg.outgoing
              ? t('common_you')
              : directSenderName ||
                (isRoomServer && msg.sender_key ? msg.sender_key.slice(0, 8) : null) ||
                contact?.name ||
                channelSenderName ||
                (isCorruptChannelMessage
                  ? CORRUPT_SENDER_LABEL
                  : // A channel's conversation_key is its secret, never a sender.
                    (msg.type !== 'CHAN' && msg.conversation_key?.slice(0, 8)) ||
                    t('common_unknown'));

            // What chat shows: a direct contact's local nickname when set.
            const contactNickname =
              !msg.outgoing && msg.type === 'PRIV' && !isRoomServer
                ? contact?.nickname?.trim()
                : undefined;
            const displaySender = contactNickname || mentionSender;
            const canClickSender =
              !msg.outgoing &&
              onSenderClick &&
              displaySender !== t('common_unknown') &&
              displaySender !== CORRUPT_SENDER_LABEL;

            // Determine if we should show avatar (first message in a chunk from same sender)
            const currentSenderKey = getSenderKey(
              msg,
              directSenderName || channelSenderName,
              isCorruptChannelMessage
            );
            const prevMsg = rowMessages[index - 1];
            const prevParsedSender =
              prevMsg && prevMsg.type === 'CHAN' ? parseSenderFromText(prevMsg.text).sender : null;
            const prevSenderKey = prevMsg
              ? getSenderKey(
                  prevMsg,
                  prevMsg.type === 'PRIV' &&
                    getContact(prevMsg.conversation_key)?.type === CONTACT_TYPE_ROOM
                    ? prevMsg.sender_name
                    : prevMsg.type === 'CHAN'
                      ? prevMsg.sender_name || prevParsedSender
                      : prevParsedSender,
                  isCorruptUnnamedChannelMessage(prevMsg, prevParsedSender)
                )
              : null;
            const isFirstInGroup = currentSenderKey !== prevSenderKey;
            const showAvatar = !msg.outgoing && isFirstInGroup;
            const isFirstMessage = index === 0;

            // Get avatar info for incoming messages
            let avatarName: string | null = null;
            let avatarKey: string = '';
            let avatarVariant: 'default' | 'corrupt' = 'default';
            if (!msg.outgoing) {
              if (msg.type === 'PRIV' && msg.conversation_key) {
                if (isRoomServer) {
                  avatarName = directSenderName;
                  avatarKey =
                    msg.sender_key || (avatarName ? `name:${avatarName}` : msg.conversation_key);
                } else {
                  avatarName = contact?.name || null;
                  avatarKey = msg.conversation_key;
                }
              } else if (isCorruptChannelMessage) {
                avatarName = CORRUPT_SENDER_LABEL;
                avatarKey = `corrupt:${msg.id}`;
                avatarVariant = 'corrupt';
              } else {
                // Channel message: use stored sender identity first, then parsed/fallback display name
                avatarName =
                  channelSenderName ||
                  (displaySender !== t('common_unknown') ? displaySender : null);
                avatarKey =
                  msg.sender_key ||
                  channelSenderContact?.public_key ||
                  (avatarName ? `name:${avatarName}` : `message:${msg.id}`);
              }
            }
            const avatarActionLabel =
              avatarName && avatarName !== t('common_unknown')
                ? t('a11y_view_info_for', { name: avatarName })
                : t('a11y_view_info_for', { name: avatarKey.slice(0, 12) });

            const openPathModal = () =>
              setSelectedPath({
                paths: msg.paths!,
                senderInfo: getSenderInfo(msg, contact, directSenderName || sender),
                messageId: msg.id,
                packetId: msg.packet_id,
              });
            // Same messages the hop badge and the ack mark open the path view for.
            const shareFor = (m: Message) =>
              m.paths && m.paths.length > 0 && (!m.outgoing || m.acked > 0)
                ? () =>
                    setShareTarget({
                      message: m,
                      paths: m.paths!,
                      senderInfo: m.outgoing
                        ? selfSenderInfo
                        : getSenderInfo(m, contact, directSenderName || sender),
                      conversationLabel: shareLabelFor(m),
                      isChannel: m.type === 'CHAN',
                    })
                : undefined;
            const openSenderInfo = () =>
              onOpenContactInfo?.(
                avatarKey,
                msg.type === 'CHAN' || (msg.type === 'PRIV' && isRoomServer)
              );
            // The row's content, shared by both layouts so they cannot drift apart:
            // each layout below only decides where these pieces go.
            const renderMeta = (variant: 'header' | 'inline' | 'chip') => (
              <>
                {!msg.outgoing && msg.paths && msg.paths.length > 0 && (
                  <HopCountBadge paths={msg.paths} variant={variant} onClick={openPathModal} />
                )}
                {!msg.outgoing && isDirectMessage(msg.paths) && <DirectBadge />}
                {!msg.outgoing && (
                  <ScopeBadge transportCode={msg.transport_code} region={msg.region} />
                )}
                {!msg.outgoing && <DistressBadge messageId={msg.id} />}
                {!msg.outgoing && (
                  <SignatureBadge status={msg.signature_status} signerKey={msg.signer_key} />
                )}
                <MessageSfPill stamp={msg.radio_stamp} />
                {showSmazIndicator && msg.smaz && (
                  <span
                    className="ml-1.5 inline-flex align-middle text-muted-foreground"
                    title={t('chat_smaz_indicator_title')}
                    aria-label={t('chat_smaz_indicator_title')}
                    role="img"
                    data-testid="smaz-indicator"
                  >
                    <Shrink className="h-3 w-3" aria-hidden="true" />
                  </span>
                )}
                {msg.bookmarked && (
                  <span
                    className="ml-1.5 inline-flex align-middle text-primary"
                    title={msg.bookmark_note || t('chat_bookmarked_title')}
                    aria-label={t('chat_bookmarked_title')}
                    role="img"
                  >
                    <Bookmark className="h-3 w-3 fill-current" aria-hidden="true" />
                  </span>
                )}
                {spamGuardEnabled && !msg.outgoing && msg.spam && (
                  <span
                    className="ml-1.5 align-middle text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-warning/15 text-warning"
                    title={t('chat_spam_badge_title')}
                  >
                    {t('chat_spam_badge')}
                  </span>
                )}
                {spamGuardEnabled && !msg.outgoing && msg.duplicate && !msg.spam && (
                  <span
                    className="ml-1.5 align-middle text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground"
                    title={t('chat_duplicate_badge_title')}
                  >
                    {t('chat_duplicate_badge')}
                  </span>
                )}
                {isBotMessage(msg) && (
                  <span
                    className="ml-1.5 align-middle text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground"
                    title={t('chat_bot_badge_title')}
                  >
                    {t('chat_bot_badge')}
                  </span>
                )}
                {splitGroup && (
                  <button
                    type="button"
                    className={cn(
                      'ml-1.5 inline-flex items-center gap-1 align-middle rounded px-1.5 py-0.5 text-micro uppercase tracking-wider hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                      splitGroup.missing.length > 0
                        ? 'bg-warning/15 text-warning'
                        : 'bg-muted text-muted-foreground'
                    )}
                    aria-expanded={splitExpanded}
                    title={t('chat_split_toggle_title')}
                    data-testid="split-group-toggle"
                    onClick={() => toggleSplitGroup(msg.id)}
                  >
                    <Layers className="h-3 w-3" aria-hidden="true" />
                    {splitGroup.missing.length > 0
                      ? t('chat_split_badge_partial', {
                          received: splitGroup.received,
                          total: splitGroup.total,
                        })
                      : t('chat_split_badge', { total: splitGroup.total })}
                    {splitExpanded ? (
                      <ChevronUp className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3 w-3" aria-hidden="true" />
                    )}
                  </button>
                )}
              </>
            );
            const renderSender = (label: string) =>
              canClickSender ? (
                <span
                  className="cursor-pointer hover:text-primary transition-colors"
                  role="button"
                  tabIndex={0}
                  onKeyDown={handleKeyboardActivate}
                  onClick={() => onSenderClick(mentionSender)}
                  title={t('a11y_mention_sender', { name: mentionSender })}
                >
                  {label}
                </span>
              ) : (
                label
              );
            const quote = !richPayload ? rowQuote : null;
            const body = (
              <>
                {richPayload ||
                  (renderChatMarkup ? (
                    <>
                      {quote && (
                        <ReplyQuote
                          name={quote.name}
                          text={plainMessageText(quote.text)}
                          found={quote.found}
                          onJump={
                            quote.jumpId !== null
                              ? () => jumpToMessage(quote.jumpId as number)
                              : undefined
                          }
                        />
                      )}
                      {renderMarkupText(
                        quote ? quote.body : content,
                        radioName,
                        hashtagCtx,
                        entityOpts,
                        tokenDeps
                      )}
                    </>
                  ) : (
                    renderPlainLines(content, radioName, hashtagCtx, entityOpts, tokenDeps)
                  ))}
              </>
            );
            const outgoingStatus = (
              <>
                {msg.outgoing && msg.acked === 0 && msg.send_status === 'unknown' && (
                  <span
                    className="msg-send-unconfirmed text-warning"
                    title={t('chat_send_unconfirmed_title')}
                    aria-label={t('chat_send_unconfirmed_title')}
                  >
                    {' '}
                    ⚠
                  </span>
                )}
                {msg.outgoing &&
                  (msg.acked > 0 ? (
                    msg.paths && msg.paths.length > 0 ? (
                      <span
                        className="msg-ack text-muted-foreground cursor-pointer hover:text-primary"
                        role="button"
                        tabIndex={0}
                        onKeyDown={handleKeyboardActivate}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedPath({
                            paths: msg.paths!,
                            senderInfo: selfSenderInfo,
                            messageId: msg.id,
                            packetId: msg.packet_id,
                            isOutgoingChan: msg.type === 'CHAN' && !!onResendChannelMessage,
                          });
                        }}
                        title={t('chat_view_echo_paths')}
                        aria-label={t('a11y_acknowledged_echoes', { count: msg.acked })}
                      >{` ✓${msg.acked > 1 ? msg.acked : ''}`}</span>
                    ) : (
                      <span className="msg-ack text-muted-foreground">{` ✓${msg.acked > 1 ? msg.acked : ''}`}</span>
                    )
                  ) : onResendChannelMessage && msg.type === 'CHAN' ? (
                    <span
                      className="text-muted-foreground cursor-pointer hover:text-primary"
                      role="button"
                      tabIndex={0}
                      onKeyDown={handleKeyboardActivate}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedPath({
                          paths: [],
                          senderInfo: selfSenderInfo,
                          messageId: msg.id,
                          packetId: msg.packet_id,
                          isOutgoingChan: true,
                        });
                      }}
                      title={t('chat_message_status')}
                      aria-label={t('a11y_no_echoes_view_status')}
                    >
                      {' '}
                      ?
                    </span>
                  ) : msg.failed_at != null ? (
                    <span
                      className="msg-ack-failed font-semibold text-destructive"
                      title={t('chat_message_failed_title')}
                      aria-label={t('chat_message_failed_title')}
                    >
                      {` ✕ ${t('chat_message_failed')}`}
                    </span>
                  ) : (
                    <span
                      className="msg-ack-pending text-muted-foreground"
                      title={t('chat_no_repeats_heard_yet')}
                    >
                      {' '}
                      ?
                    </span>
                  ))}
              </>
            );
            // A group row shows its parts' translations in the parts list only.
            const translationState = splitGroup ? undefined : translations.states[msg.id];
            const renderSplitParts = (group: SplitGroup) => {
              const items: ReactNode[] = [];
              let next = 1;
              const missingItem = (index: number) => (
                <li
                  key={`missing-${index}`}
                  className="rounded-md border border-dashed border-border/60 px-2 py-1 text-xs italic text-muted-foreground"
                >
                  {t('chat_split_part_missing', { index, total: group.total })}
                </li>
              );
              for (const part of group.parts) {
                for (; next < part.index; next++) items.push(missingItem(next));
                next = Math.max(next, part.index + 1);
                const m = part.message;
                const partContent =
                  m.type === 'PRIV' ? m.text : parseSenderFromText(m.text).content;
                const partTranslation = translations.states[m.id];
                items.push(
                  <li
                    key={m.id}
                    data-message-id={m.id}
                    data-testid="split-group-part"
                    className="rounded-md border border-border/60 px-2 py-1"
                  >
                    <div className="flex flex-wrap items-center gap-x-2 text-tiny text-muted-foreground">
                      <span className="font-semibold text-foreground">
                        {t('chat_split_part_label', { index: part.index, total: group.total })}
                      </span>
                      <span>{formatTime(m.received_at)}</span>
                      {m.paths && m.paths.length > 0 && (
                        <HopCountBadge
                          paths={m.paths}
                          variant="inline"
                          onClick={() =>
                            setSelectedPath({
                              paths: m.paths!,
                              senderInfo: getSenderInfo(m, contact, directSenderName || sender),
                              messageId: m.id,
                              packetId: m.packet_id,
                            })
                          }
                        />
                      )}
                      {isDirectMessage(m.paths) && <DirectBadge />}
                      {m.bookmarked && (
                        <Bookmark
                          className="h-3 w-3 fill-current text-primary"
                          aria-label={t('chat_bookmarked_title')}
                        />
                      )}
                      {part.duplicate && (
                        <span className="rounded bg-muted px-1.5 py-0.5 text-micro uppercase tracking-wider">
                          {t('chat_split_part_duplicate')}
                        </span>
                      )}
                      <MessageRowActions
                        {...actionPropsFor(m, partContent, true)}
                        touch={narrowTouch}
                        className={cn('ml-auto', !narrowTouch && 'opacity-100')}
                      />
                    </div>
                    <div className="wrap-break-word whitespace-pre-wrap text-compact">
                      {renderPlainLines(partContent, radioName, hashtagCtx, entityOpts, tokenDeps)}
                    </div>
                    {partTranslation && (
                      <MessageTranslationBlock
                        state={partTranslation}
                        onRetry={() => translations.translate(m.id)}
                        onHide={() => translations.hide(m.id)}
                      />
                    )}
                  </li>
                );
              }
              for (; next <= group.total; next++) items.push(missingItem(next));
              return (
                <ul
                  className="mt-1.5 flex flex-col gap-1"
                  aria-label={t('chat_split_parts_label')}
                  data-testid="split-group-parts"
                >
                  {items}
                </ul>
              );
            };
            // The actions of one message: the row's own, or one part of a split group.
            const actionPropsFor = (
              m: Message,
              mContent: string,
              translatable: boolean
            ): ComponentProps<typeof MessageRowActions> => ({
              onReact:
                m.sender_timestamp != null && !isReactionPayload(mContent) && onReactToMessage
                  ? (emoji) => onReactToMessage(m.id, emoji)
                  : undefined,
              onReply:
                m.sender_timestamp != null && !isReactionPayload(mContent) && onReplyToMessage
                  ? () => onReplyToMessage(m)
                  : undefined,
              onRetry:
                isRetryable(m) && onRetryDirectMessage
                  ? () => onRetryDirectMessage(m.id)
                  : undefined,
              onMarkUnread:
                m.sender_timestamp != null &&
                !isReactionPayload(mContent) &&
                !m.outgoing &&
                onMarkUnreadFromMessage
                  ? () => onMarkUnreadFromMessage(m)
                  : undefined,
              bookmarked: !!m.bookmarked,
              bookmarkNote: m.bookmark_note ?? null,
              onToggleBookmark: !isReactionPayload(mContent)
                ? () =>
                    void toggleMessageBookmark(m).catch((err: unknown) =>
                      toast.error(t('common_action_failed'), {
                        description: err instanceof Error ? err.message : undefined,
                      })
                    )
                : undefined,
              onSaveBookmarkNote: (note) =>
                void saveMessageBookmarkNote(m, note).catch((err: unknown) =>
                  toast.error(t('common_action_failed'), {
                    description: err instanceof Error ? err.message : undefined,
                  })
                ),
              onMarkSpam:
                spamFeedbackFor(m) && !m.spam ? () => onSpamFeedback?.(m, true) : undefined,
              onNotSpam:
                spamFeedbackFor(m) && m.spam ? () => onSpamFeedback?.(m, false) : undefined,
              onAddToBotList:
                !m.outgoing && !!botSenderName(m) && !isBotMessage(m)
                  ? () => setBotDialogFor(m)
                  : undefined,
              onNotABot:
                !m.outgoing && isBotName(botSenderName(m)) ? () => void markNotABot(m) : undefined,
              onAddToKnown:
                spamFeedbackFor(m) && !!m.sender_name ? () => void addToKnown(m) : undefined,
              onShare: shareFor(m),
              translationShown: !!translations.states[m.id],
              onTranslate:
                translateEnabled && translatable && !isReactionPayload(mContent) && mContent.trim()
                  ? () =>
                      translations.states[m.id]
                        ? translations.hide(m.id)
                        : translations.translate(m.id)
                  : undefined,
              onDelete: onDeleteMessage ? () => onDeleteMessage(m) : undefined,
            });
            // A split group's row offers no translation: it would cover the lead part only.
            const rowActionProps = actionPropsFor(msg, content, !richPayload && !splitGroup);
            const preview = (
              <>
                {translationState && (
                  <MessageTranslationBlock
                    state={translationState}
                    onRetry={() => translations.translate(msg.id)}
                    onHide={() => translations.hide(msg.id)}
                  />
                )}
                {splitGroup && splitExpanded && renderSplitParts(splitGroup)}
                {previewUrl && (
                  <Suspense fallback={null}>
                    <UrlPreviewCard url={previewUrl} />
                  </Suspense>
                )}
              </>
            );
            const rowActions = <MessageRowActions {...rowActionProps} />;
            // Narrow touch screens: Reply beside the message, the rest under it.
            const replyAction = <MessageRowActions touch onReply={rowActionProps.onReply} />;
            const actionsBelow = (
              <MessageRowActions
                {...rowActionProps}
                onReply={undefined}
                touch
                alignEnd={msg.outgoing}
                className="msg-actions-below"
              />
            );

            const headerMeta = (
              <>
                <span className="font-normal text-muted-foreground ml-2 text-tiny">
                  {formatTime(msg.received_at)}
                </span>
                {renderMeta('header')}
              </>
            );
            const inlineMeta = (
              <>
                <span className="text-micro text-muted-foreground ml-2">
                  {formatTime(msg.received_at)}
                </span>
                {renderMeta('inline')}
              </>
            );
            const bubbleBox = (
              <div
                className={cn(
                  'py-1.5 px-3 rounded-lg min-w-0',
                  msg.outgoing ? 'bg-msg-outgoing' : 'bg-msg-incoming',
                  highlightedMessageId === msg.id && 'message-highlight'
                )}
              >
                {showAvatar && (
                  <div
                    className={cn(
                      'text-compact font-semibold text-foreground mb-0.5',
                      narrowTouch && 'wrap-break-word'
                    )}
                  >
                    {narrowTouch ? (
                      <>
                        {/* The gap sits on the name, so a wrapped unit starts flush left. */}
                        <span className="mr-2">{renderSender(displaySender)}</span>
                        {/* Time and badges move to the next line as one unit
                            instead of breaking inside "07:52" or a badge. */}
                        <span className={META_UNIT_CLASS}>{headerMeta}</span>
                      </>
                    ) : (
                      <>
                        {renderSender(displaySender)}
                        {headerMeta}
                      </>
                    )}
                  </div>
                )}
                <div className="wrap-break-word whitespace-pre-wrap">
                  {body}
                  {!showAvatar &&
                    (narrowTouch ? (
                      <>
                        <span className="mr-2" />
                        <span className={META_UNIT_CLASS}>{inlineMeta}</span>
                      </>
                    ) : (
                      inlineMeta
                    ))}
                  {outgoingStatus}
                </div>
                {preview}
              </div>
            );

            const rowElement = (
              // Absolutely positioned so the scroll container keeps a stable total height
              // while only the visible window is mounted. `flex flex-col` matters: it makes
              // child margins (group spacing, the unread divider) part of the measured height.
              <div
                key={msg.id}
                data-index={index}
                ref={virtualizer.measureElement}
                className="absolute left-0 top-0 flex w-full flex-col pb-0.5"
                // start is measured from the scroll container's origin, which
                // scrollMargin accounts for; the spacer already sits that far
                // down, so subtract it back out when positioning within it.
                style={{ transform: `translateY(${virtualRow.start - scrollMargin}px)` }}
              >
                {unreadMarkerIndex === index &&
                  (onDismissUnreadMarker ? (
                    <button
                      ref={setUnreadMarkerElement}
                      type="button"
                      className="my-2 flex w-full items-center gap-3 text-left text-xs font-medium text-primary transition-colors hover:text-primary/80 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={onDismissUnreadMarker}
                    >
                      <span className="h-px flex-1 bg-border" />
                      <span className="rounded-full border border-primary/30 bg-primary/10 px-3 py-1">
                        {t('chat_unread_messages_divider')}
                      </span>
                      <span className="h-px flex-1 bg-border" />
                    </button>
                  ) : (
                    <div
                      ref={setUnreadMarkerElement}
                      className="my-2 flex w-full items-center gap-3 text-xs font-medium text-primary"
                    >
                      <span className="h-px flex-1 bg-border" />
                      <span className="rounded-full border border-primary/30 bg-primary/10 px-3 py-1">
                        {t('chat_unread_messages_divider')}
                      </span>
                      <span className="h-px flex-1 bg-border" />
                    </div>
                  ))}
                {layout === 'lines' ? (
                  <div
                    data-message-id={msg.id}
                    className={cn(
                      'group relative flex w-full items-start gap-1.5 px-1 leading-snug',
                      highlightedMessageId === msg.id && 'message-highlight'
                    )}
                  >
                    <span className="shrink-0 text-muted-foreground">
                      {`[${formatTime(msg.received_at)}]`}
                    </span>
                    {!msg.outgoing && avatarKey && onOpenContactInfo && (
                      <button
                        type="button"
                        className="avatar-action-button mt-0.5 shrink-0 rounded-full border-none bg-transparent p-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label={avatarActionLabel}
                        onClick={openSenderInfo}
                      >
                        <ContactAvatar
                          name={avatarName}
                          publicKey={avatarKey}
                          size={14}
                          clickable
                          variant={avatarVariant}
                        />
                      </button>
                    )}
                    <span
                      className={cn(
                        'max-w-[45%] shrink-0 truncate font-semibold',
                        msg.outgoing && 'text-primary'
                      )}
                      style={
                        msg.outgoing
                          ? undefined
                          : {
                              color: `hsl(${hashString(avatarKey || displaySender) % 360} 70% var(--nick-l, 55%))`,
                            }
                      }
                    >
                      {'<'}
                      {renderSender(msg.outgoing ? radioName || displaySender : displaySender)}
                      {'>'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="wrap-break-word whitespace-pre-wrap">
                        {body}
                        {renderMeta('inline')}
                        {outgoingStatus}
                      </div>
                      {preview}
                    </div>
                    {/* Floated over the line's end on hover so the hidden buttons do
                        not take width away from the text; touch has no hover, so
                        there they stay in the flow. */}
                    <div className="absolute right-0 top-0 z-10 rounded bg-card opacity-0 shadow-xs empty:hidden group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:bg-transparent [@media(hover:none)]:opacity-100 [@media(hover:none)]:shadow-none">
                      {rowActions}
                    </div>
                  </div>
                ) : layout === 'cards' ? (
                  // Every message is a full-width card with its own header, so
                  // there is no sender grouping here. Outgoing cards stay on the
                  // left like the rest and differ by their tint.
                  <div
                    data-message-id={msg.id}
                    // A tap focuses the message, which shows its actions.
                    tabIndex={narrowTouch ? -1 : undefined}
                    className={cn(
                      'msg-card group relative w-full max-w-3xl rounded-xl px-3.5 py-2.5',
                      narrowTouch && 'msg-tap-row outline-hidden',
                      msg.outgoing ? 'bg-msg-outgoing' : 'bg-msg-incoming',
                      !isFirstMessage && 'mt-1.5',
                      highlightedMessageId === msg.id && 'message-highlight'
                    )}
                  >
                    <div className="flex min-h-6 items-center gap-2">
                      {!msg.outgoing &&
                        avatarKey &&
                        (onOpenContactInfo ? (
                          <button
                            type="button"
                            className="avatar-action-button shrink-0 rounded-full border-none bg-transparent p-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                            aria-label={avatarActionLabel}
                            onClick={openSenderInfo}
                          >
                            <ContactAvatar
                              name={avatarName}
                              publicKey={avatarKey}
                              size={20}
                              clickable
                              variant={avatarVariant}
                            />
                          </button>
                        ) : (
                          <span className="shrink-0">
                            <ContactAvatar
                              name={avatarName}
                              publicKey={avatarKey}
                              size={20}
                              variant={avatarVariant}
                            />
                          </span>
                        ))}
                      <span className="min-w-0 truncate text-compact font-semibold text-primary">
                        {renderSender(displaySender)}
                      </span>
                      <span className="shrink-0 text-tiny text-muted-foreground">
                        {formatTime(msg.received_at)}
                      </span>
                      <div className="ml-auto shrink-0">
                        {narrowTouch ? replyAction : rowActions}
                      </div>
                    </div>
                    <div className="mt-0.5 wrap-break-word whitespace-pre-wrap">{body}</div>
                    {/* The badges carry their own left margin for the other layouts. */}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 empty:hidden [&>*]:ml-0">
                      {renderMeta('chip')}
                      {outgoingStatus}
                      {/* Phone in portrait: the actions close the chip row on the right. */}
                      {narrowTouch && (
                        <MessageRowActions
                          {...rowActionProps}
                          onReply={undefined}
                          touch
                          alignEnd
                          className="msg-actions-below ml-auto!"
                        />
                      )}
                    </div>
                    {preview}
                  </div>
                ) : (
                  <div
                    data-message-id={msg.id}
                    tabIndex={narrowTouch ? -1 : undefined}
                    className={cn(
                      'group flex items-start',
                      narrowTouch ? 'msg-tap-row max-w-[95%] outline-hidden' : 'max-w-[85%]',
                      msg.outgoing && 'flex-row-reverse self-end',
                      isFirstInGroup && !isFirstMessage && 'mt-3'
                    )}
                  >
                    {!msg.outgoing && (
                      <div className="w-10 shrink-0 flex items-start pt-0.5">
                        {showAvatar &&
                          avatarKey &&
                          (onOpenContactInfo ? (
                            <button
                              type="button"
                              className="avatar-action-button rounded-full border-none bg-transparent p-0 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                              aria-label={avatarActionLabel}
                              onClick={() =>
                                onOpenContactInfo(
                                  avatarKey,
                                  msg.type === 'CHAN' || (msg.type === 'PRIV' && isRoomServer)
                                )
                              }
                            >
                              <ContactAvatar
                                name={avatarName}
                                publicKey={avatarKey}
                                size={32}
                                clickable
                                variant={avatarVariant}
                              />
                            </button>
                          ) : (
                            <span>
                              <ContactAvatar
                                name={avatarName}
                                publicKey={avatarKey}
                                size={32}
                                variant={avatarVariant}
                              />
                            </span>
                          ))}
                      </div>
                    )}
                    {narrowTouch ? (
                      <>
                        {/* Under the bubble, lined up with its edge. */}
                        <div
                          className={cn(
                            'flex min-w-0 flex-col gap-0.5',
                            msg.outgoing ? 'items-end' : 'items-start'
                          )}
                        >
                          {bubbleBox}
                          {actionsBelow}
                        </div>
                        <div className="shrink-0 self-start">{replyAction}</div>
                      </>
                    ) : (
                      <>
                        {bubbleBox}
                        {/* Renders nothing when no action applies to this row. */}
                        {rowActions}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
            builtRows.set(msg.id, { inputs: rowInputs, element: rowElement });
            return rowElement;
          })}
        </div>
        {loadingNewer && (
          <div className="text-center py-2 text-muted-foreground text-sm" role="status">
            {t('chat_loading_newer_messages')}
          </div>
        )}
        {!loadingNewer && hasNewerMessages && (
          <div className="text-center py-2 text-muted-foreground text-xs">
            {t('chat_scroll_down_newer')}
          </div>
        )}
      </div>

      {/* Scroll to bottom button */}
      {showJumpToUnread && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2">
          <div className="pointer-events-auto flex h-9 items-center overflow-hidden rounded-full border border-border bg-card shadow-lg transition-all hover:scale-105">
            <button
              type="button"
              onClick={() => {
                if (boundaryOutsideWindow && unreadMarkerMessageId != null) {
                  // Not in loaded history: hand off to the jump-to-message path,
                  // which loads a window around the boundary instead of paging
                  // everything between here and there.
                  onNavigateToUnread?.(unreadMarkerMessageId);
                } else if (unreadMarkerRef.current?.scrollIntoView) {
                  unreadMarkerRef.current.scrollIntoView({ block: 'center' });
                } else {
                  // The marker row is outside the rendered window - scroll by index.
                  scrollToIndex(unreadMarkerIndex, 'center');
                }
                setJumpToUnreadDismissed(true);
                setShowJumpToUnread(false);
              }}
              className="h-full px-3 text-sm font-medium hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('chat_jump_to_unread')}
            </button>
            <button
              type="button"
              onClick={() => {
                setJumpToUnreadDismissed(true);
                setShowJumpToUnread(false);
              }}
              className="flex h-full w-9 items-center justify-center border-l border-border text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={t('a11y_dismiss_jump_to_unread')}
              title={t('a11y_dismiss_jump_to_unread')}
            >
              ×
            </button>
          </div>
        </div>
      )}
      {showScrollToBottom && (
        <button
          onClick={scrollToBottom}
          className="absolute bottom-4 right-4 w-9 h-9 rounded-full bg-card hover:bg-accent border border-border flex items-center justify-center shadow-lg transition-all hover:scale-105 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          title={t('a11y_scroll_to_bottom')}
          aria-label={t('a11y_scroll_to_bottom')}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-muted-foreground"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
      )}

      {/* Path modal */}
      {selectedPath && (
        <PathModal
          open={true}
          onClose={() => setSelectedPath(null)}
          paths={selectedPath.paths}
          senderInfo={selectedPath.senderInfo}
          contacts={contacts}
          config={config ?? null}
          messageId={selectedPath.messageId}
          packetId={selectedPath.packetId}
          isOutgoingChan={selectedPath.isOutgoingChan}
          isResendable={isSelectedMessageResendable}
          onResend={onResendChannelMessage}
          onAnalyzePacket={
            selectedPath.packetId != null
              ? () => {
                  const message = messages.find((entry) => entry.id === selectedPath.messageId);
                  if (message) {
                    void handleAnalyzePacket(message);
                  }
                }
              : undefined
          }
          onShare={
            selectedPath.paths.length > 0 && selectedPath.messageId != null
              ? () => {
                  const message = messages.find((entry) => entry.id === selectedPath.messageId);
                  if (!message) return;
                  // One modal at a time: the share dialog replaces the path view.
                  setSelectedPath(null);
                  setShareTarget({
                    message,
                    paths: selectedPath.paths,
                    senderInfo: selectedPath.senderInfo,
                    conversationLabel: shareLabelFor(message),
                    isChannel: message.type === 'CHAN',
                  });
                }
              : undefined
          }
          message={messages.find((entry) => entry.id === selectedPath.messageId)}
        />
      )}
      {shareTarget && shareBuild && (
        <ShareCardDialog
          key={shareTarget.message.id}
          open
          onClose={() => setShareTarget(null)}
          title={t('share_dialog_title')}
          supportsHidePosition
          build={shareBuild}
        />
      )}
      {packetInspectorSource && (
        <RawPacketInspectorDialog
          open={packetInspectorSource !== null}
          onOpenChange={(isOpen) => {
            if (!isOpen) {
              setPacketInspectorSource(null);
              packetSignalOverrideRef.current = undefined;
            }
          }}
          channels={channels}
          source={packetInspectorSource}
          title={t('chat_analyze_packet_title')}
          description={t('chat_analyze_packet_description')}
          notice={ANALYZE_PACKET_NOTICE}
          signalOverride={packetSignalOverrideRef.current}
        />
      )}
      <AddToBotListDialog message={botDialogFor} onClose={() => setBotDialogFor(null)} />
    </div>
  );
});

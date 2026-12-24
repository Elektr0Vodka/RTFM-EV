import { useState, lazy, Suspense, type ReactNode } from 'react';
import type { AnalyzerSite, Contact, VesselType } from '../../types';
import { buildNodeLookupUrl } from '../../utils/analyzerLink';
import type { MessageImage } from '../../types';
import {
  giphyUrlForId,
  parseGifPayload,
  parseMeshCoreOneReaction,
  parseReaction,
  parseReactionV1,
  splitReplyMention,
  parseMarker,
  type ParsedMarker,
} from '../../utils/meshcoreOpenPayloads';
import { parseSarMarker } from '../../utils/sarPayloads';
import { groupDataOwner } from '../../utils/groupDataTypes';
import { messageImageSrc } from '../../utils/messageImage';
import {
  parseTeamPayload,
  teamBeaconIcon,
  teamWaypointIcon,
  type TeamCapabilityPayload,
  type TeamPayload,
} from '../../utils/teamPayloads';
import { teamBeaconDetails, teamWaypointTypeName } from '../../utils/teamPayloadText';
import { FileQuestion, ImageOff, MapPin, MapPinOff, Megaphone, Radio, Route } from 'lucide-react';
import { useLocationPreview } from '../../contexts/LocationPreviewContext';
import { ReactionTargetLink, type ReactionAnalyzerLookup } from '../ReactionTargetLink';
import { classifyHashtag, type HashtagState } from '../../lib/hashtagChannelState';
import {
  tokenizeMessageText,
  type ChatToken,
  type TokenizeOptions,
} from '../../utils/chatEntities';
import { MentionPill } from '../MentionPill';
import { ChannelLinkToken } from '../ChannelLinkToken';
import {
  hasMarkup,
  messageEntities,
  parseChatMarkup,
  type MarkupNode,
  type MarkupSpanStyle,
} from '../../utils/chatMarkup';
import { formatCoordinates, useCoordinateFormat } from '../../utils/coordinateFormat';
import { cn } from '@/lib/utils';
import { useT, type TFn } from '../../i18n';
import { ReplyQuote } from './messageReply';
import { Button } from '../ui/button';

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
const LocationPreviewMap = lazy(() =>
  import('../LocationPreviewMap').then((m) => ({ default: m.LocationPreviewMap }))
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
      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background/50 px-2 py-1 transition-colors hover:bg-accent"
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
export function renderTeamPayload(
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

export const EMPTY_NAME_SET: Set<string> = new Set();

const GROUP_DATA_IMAGE_RE = /^\[image\] id=([0-9a-f]+) chunks=(\d+)$/;
const GROUP_DATA_BLOB_RE = /^\[data\] type=0x([0-9A-Fa-f]+)(?: sub=0x([0-9A-Fa-f]+))? len=(\d+)/;

// Placeholder for a GRP_DATA (channel datagram) row. The backend stores only
// chunk metadata for these (meshcore-open image chunks need a neural codec we
// do not ship), so the chat shows "image (not supported)" instead of the raw
// marker text. Returns null when the text is not a recognised marker.
export function renderGroupDataPlaceholder(content: string, t: TFn): ReactNode | null {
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
export function renderMcoImg(image: MessageImage, t: TFn): ReactNode {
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
export function renderMeshcoreOpenPayload(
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
      className={cn(className, 'inline border-0 bg-transparent p-0 align-baseline')}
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
          className="ml-0.5 inline-flex items-center rounded border border-border px-1 text-micro leading-none text-muted-foreground hover:bg-accent"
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
export function getContactIndex(contacts: Contact[]): ContactIndex {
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
export interface TokenDeps {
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
        className={cn(chipClass, 'hover:bg-accent')}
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
          className="rounded border border-border px-1 text-tiny leading-tight text-foreground hover:bg-accent disabled:opacity-50"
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
      <Button
        variant="link"
        size="inline"
        type="button"
        className="rounded px-0.5 font-mono underline hover:text-primary/80"
        title={t('chat_pubkey_open_contact', { name: known.name || short })}
        onClick={() => deps.onOpenContactInfo!(value)}
      >
        {known.name || short}
      </Button>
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
          className="rounded border border-border px-1 text-micro leading-none text-muted-foreground hover:bg-accent"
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
    case 'channel_link':
      return <ChannelLinkToken key={`channel-link-${i}`} share={tok.share} />;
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
export function renderPlainLines(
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
export function renderMarkupText(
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

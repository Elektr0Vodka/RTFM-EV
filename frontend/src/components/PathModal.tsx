import { useState, lazy, Suspense, type ReactNode } from 'react';
import { Share2 } from 'lucide-react';
import type { Contact, RadioConfig, Message, MessagePath, PartialNodeResolution } from '../types';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';
import { Button } from './ui/button';
import {
  resolvePath,
  parsePathHops,
  calculateDistance,
  isValidLocation,
  formatDistance,
  type SenderInfo,
  type ResolvedPath,
  type PathHop,
  pathHopWidths,
  reversePathForOverride,
} from '../utils/pathUtils';
import { formatTime } from '../utils/messageParser';
import { formatDateTime } from '../utils/dateTimeFormat';
import { classifyMessageScope, formatTransportCode } from '../utils/messageScope';
import {
  CLOCK_OFFSET_NOTE_SECONDS,
  formatOffsetDuration,
  pathHopCounts,
  senderClockOffset,
} from '../utils/messageDetails';
import { getMapFocusHash } from '../utils/urlHash';
import { useDistanceUnit } from '../contexts/DistanceUnitContext';
import type { DistanceUnit } from '../utils/distanceUnits';
import { useT, type TFn } from '../i18n';
import { formatCoordinates, useCoordinateFormat } from '../utils/coordinateFormat';
import { useSoftResolutions, type SoftResolutionMap } from '../hooks/useSoftResolutions';
import { toast } from './ui/sonner';
import { copyText } from '../utils/clipboard';
import { LineOfSightDialog } from '../los/LineOfSightDialog';
import type { LosEndpoint } from '../los/LineOfSightPanel';
import { api } from '../api';
import { routeFromPath } from './routeWatch/routeWatchShared';
import { emitRouteWatchEvent } from '../utils/routeWatchEvents';
import { hiddenInName, shownName } from '../utils/meshNames';
import { botSenderName } from '../utils/botLists';

const PathRouteMap = lazy(() =>
  import('./PathRouteMap').then((m) => ({ default: m.PathRouteMap }))
);

interface PathModalProps {
  open: boolean;
  onClose: () => void;
  paths: MessagePath[];
  senderInfo: SenderInfo;
  contacts: Contact[];
  config: RadioConfig | null;
  messageId?: number;
  packetId?: number | null;
  isOutgoingChan?: boolean;
  isResendable?: boolean;
  onResend?: (messageId: number, newTimestamp?: boolean) => void;
  onAnalyzePacket?: () => void;
  /** Opens the share-as-image dialog for this message. */
  onShare?: () => void;
  /** The message itself, for the Details block (times, hops, path hash, region). */
  message?: MessageDetailsFields;
}

/** How many hidden characters of a sender name Details writes out. */
const HIDDEN_LISTED = 12;

/** The message fields the Details block reads. */
export type MessageDetailsFields = Pick<
  Message,
  'sender_timestamp' | 'received_at' | 'outgoing' | 'transport_code' | 'region'
> &
  Partial<
    Pick<
      Message,
      'type' | 'sender_name' | 'sender_key' | 'signature_status' | 'signer_key' | 'text'
    >
  >;

export function PathModal({
  open,
  onClose,
  paths,
  senderInfo,
  contacts,
  config,
  messageId,
  packetId,
  isOutgoingChan,
  isResendable,
  onResend,
  onAnalyzePacket,
  onShare,
  message,
}: PathModalProps) {
  const t = useT();
  const { distanceUnit } = useDistanceUnit();
  const [mapModalIndex, setMapModalIndex] = useState<number | 'all' | null>(null);
  const softLinks = useSoftResolutions(open);
  // Line of sight for one hop (from the previous node to this one).
  const [losSegment, setLosSegment] = useState<{ a: LosEndpoint; b: LosEndpoint } | null>(null);
  const hasResendActions = isOutgoingChan && messageId !== undefined && onResend;
  const hasPaths = paths.length > 0;
  const showAnalyzePacket = hasPaths && packetId != null && onAnalyzePacket;
  // Echoes of our own message describe a loop out and back, not a route to a
  // sender, so there is nothing to reverse for outgoing messages.
  const showCopyReverse = !isOutgoingChan && !message?.outgoing;

  const copyReversePath = (route: string) => {
    void copyText(route).then(
      () => toast.success(t('path_modal_copy_reverse_copied', { route })),
      () => toast.error(t('path_modal_copy_reverse_failed'))
    );
  };

  // Route watch: watch the relays of a received path as a route (passive).
  const watchRoute = (resolved: ResolvedPath) => {
    const route = routeFromPath(resolved.hops);
    if (!route) return;
    api
      .createRouteWatch(route)
      .then((created) => {
        emitRouteWatchEvent(null);
        toast.success(t('path_modal_watch_route_added', { name: created.name }));
      })
      .catch((err) =>
        toast.error(
          t('route_watch_failed', { error: err instanceof Error ? err.message : String(err) })
        )
      );
  };

  // Resolve all paths
  const resolvedPaths = hasPaths
    ? paths.map((p) => ({
        ...p,
        resolved: resolvePath(p.path, senderInfo, contacts, config, p.path_len),
      }))
    : [];

  const hasSinglePath = paths.length === 1;
  const detailsBlock = message ? <MessageDetails message={message} paths={paths} t={t} /> : null;

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent size="xl" className="max-h-[85dvh] flex flex-col p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>
            {hasPaths
              ? t('path_modal_title', { count: paths.length })
              : t('path_modal_title_status')}
          </DialogTitle>
          <DialogDescription>
            {!hasPaths ? (
              <>{t('path_modal_no_echoes')}</>
            ) : hasSinglePath ? (
              <>
                {t('path_modal_single_route_prefix')}
                <em>{t('path_modal_single_route_emphasis')}</em>
                {t('path_modal_single_route_suffix')}
              </>
            ) : (
              <>
                {t('path_modal_multi_route_prefix')}
                <strong>{t('path_modal_multi_route_count', { count: paths.length })}</strong>
                {t('path_modal_multi_route_suffix')}
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {!hasPaths && detailsBlock}

        {hasPaths && (
          <div className="flex-1 overflow-y-auto py-2 space-y-4">
            {detailsBlock}
            {onShare ? (
              <Button type="button" variant="outline" className="w-full gap-2" onClick={onShare}>
                <Share2 className="h-4 w-4" aria-hidden="true" />
                {t('share_action')}
              </Button>
            ) : null}
            {showAnalyzePacket ? (
              <Button type="button" variant="outline" className="w-full" onClick={onAnalyzePacket}>
                {t('chat_analyze_packet_title')}
              </Button>
            ) : null}

            {/* Raw path summary */}
            <div className="text-sm space-y-1">
              {paths.map((p, index) => {
                const hops = parsePathHops(p.path, p.path_len);
                const rawPath = hops.length > 0 ? hops.join('->') : t('contact_direct');
                const hasSignal = p.rssi != null || p.snr != null;
                return (
                  <div key={index}>
                    <div>
                      <span className="text-foreground/70 font-semibold">
                        {t('path_modal_path_number', { n: index + 1 })}:
                      </span>{' '}
                      <span className="font-mono text-muted-foreground">{rawPath}</span>
                    </div>
                    {hasSignal && (
                      <div className="text-tiny text-muted-foreground ml-4">
                        {t('path_modal_last_hop_label')}{' '}
                        {/* eslint-disable-next-line i18next/no-literal-string */}
                        {p.rssi != null && <span>{p.rssi} dBm RSSI</span>}
                        {p.rssi != null && p.snr != null && <span> · </span>}
                        {/* eslint-disable-next-line i18next/no-literal-string */}
                        {p.snr != null && <span>{p.snr.toFixed(1)} dB SNR</span>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Straight-line distance (sender to receiver, same for all routes) */}
            {resolvedPaths.length > 0 &&
              isValidLocation(
                resolvedPaths[0].resolved.sender.lat,
                resolvedPaths[0].resolved.sender.lon
              ) &&
              isValidLocation(
                resolvedPaths[0].resolved.receiver.lat,
                resolvedPaths[0].resolved.receiver.lon
              ) && (
                <div className="text-sm pb-2 border-b border-border">
                  <span className="text-muted-foreground">
                    {t('path_modal_straight_line_distance')}{' '}
                  </span>
                  <span className="font-medium">
                    {formatDistance(
                      calculateDistance(
                        resolvedPaths[0].resolved.sender.lat,
                        resolvedPaths[0].resolved.sender.lon,
                        resolvedPaths[0].resolved.receiver.lat,
                        resolvedPaths[0].resolved.receiver.lon
                      )!,
                      distanceUnit
                    )}
                  </span>
                </div>
              )}

            {/* Overlay all resolved routes on one map (only when there are several) */}
            {!hasSinglePath && (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => setMapModalIndex('all')}
              >
                {t('path_modal_map_all_routes_button', { count: paths.length })}
              </Button>
            )}

            {resolvedPaths.map((pathData, index) => (
              <div key={index}>
                <div className="flex items-center justify-between mb-2 pb-1 border-b border-border">
                  {!hasSinglePath ? (
                    <div className="text-sm text-foreground/70 font-semibold">
                      {t('path_modal_path_number', { n: index + 1 })}{' '}
                      <span className="font-normal text-muted-foreground">
                        {t('path_modal_received_at_suffix', {
                          time: formatTime(pathData.received_at),
                        })}
                      </span>
                    </div>
                  ) : (
                    <div />
                  )}
                  <div className="flex items-center gap-3 shrink-0 ml-2">
                    {pathData.resolved.hops.length >= 2 && (
                      <Button
                        variant="link"
                        size="inline"
                        type="button"
                        onClick={() => watchRoute(pathData.resolved)}
                        title={t('path_modal_watch_route_title')}
                        className="text-xs cursor-pointer"
                      >
                        {t('path_modal_watch_route_button')}
                      </Button>
                    )}
                    {showCopyReverse && (
                      <CopyReversePathButton
                        path={pathData.path}
                        pathLen={pathData.path_len}
                        onCopy={copyReversePath}
                        t={t}
                      />
                    )}
                    <Button
                      variant="link"
                      size="inline"
                      onClick={() => setMapModalIndex(index)}
                      className="text-xs cursor-pointer"
                    >
                      {t('path_modal_map_route_button')}
                    </Button>
                  </div>
                </div>
                <PathVisualization
                  resolved={pathData.resolved}
                  senderInfo={senderInfo}
                  distanceUnit={distanceUnit}
                  softLinks={softLinks}
                  onLineOfSight={(a, b) => setLosSegment({ a, b })}
                  t={t}
                />
              </div>
            ))}

            {/* Map modal - opens when a "Map route" button is clicked */}
            <Dialog
              open={mapModalIndex !== null}
              onOpenChange={(open) => !open && setMapModalIndex(null)}
            >
              <DialogContent
                size="2xl"
                className="flex flex-col h-[85dvh] max-h-[85dvh] p-4 sm:p-6"
              >
                <DialogHeader className="shrink-0">
                  <DialogTitle>
                    {mapModalIndex === 'all'
                      ? t('path_modal_route_map_title_all', { count: paths.length })
                      : mapModalIndex !== null && !hasSinglePath
                        ? t('path_modal_route_map_title_numbered', { n: mapModalIndex + 1 })
                        : t('path_modal_route_map_title')}
                  </DialogTitle>
                  <DialogDescription>
                    {mapModalIndex === 'all'
                      ? t('path_modal_route_map_all_description')
                      : t('path_modal_route_map_dialog_description')}
                  </DialogDescription>
                </DialogHeader>
                {mapModalIndex !== null && (
                  <div className="flex-1 min-h-0">
                    <Suspense
                      fallback={
                        <div className="h-full rounded border border-border bg-muted/30 animate-pulse" />
                      }
                    >
                      {mapModalIndex === 'all' ? (
                        <PathRouteMap
                          routes={resolvedPaths.map((p) => p.resolved)}
                          senderInfo={senderInfo}
                          fill
                        />
                      ) : (
                        <PathRouteMap
                          resolved={resolvedPaths[mapModalIndex].resolved}
                          senderInfo={senderInfo}
                          fill
                        />
                      )}
                    </Suspense>
                  </div>
                )}
              </DialogContent>
            </Dialog>
          </div>
        )}

        <div className="flex flex-col gap-2 pt-2">
          {hasResendActions && (
            <div className="flex gap-2">
              {isResendable && (
                <Button
                  variant="outline"
                  className="flex-1 min-w-0 h-auto py-2"
                  onClick={() => {
                    onResend(messageId);
                    onClose();
                  }}
                >
                  <span className="flex flex-col items-center leading-tight">
                    {/* eslint-disable-next-line i18next/no-literal-string */}
                    <span>↻ {t('path_modal_resend_button')}</span>
                    <span className="text-micro font-normal opacity-80">
                      {t('path_modal_resend_hint')}
                    </span>
                  </span>
                </Button>
              )}
              <Button
                variant="destructive"
                className="flex-1 min-w-0 h-auto py-2"
                onClick={() => {
                  onResend(messageId, true);
                  onClose();
                }}
              >
                <span className="flex flex-col items-center leading-tight">
                  {/* eslint-disable-next-line i18next/no-literal-string */}
                  <span>↻ {t('path_modal_resend_as_new_button')}</span>
                  <span className="text-micro font-normal opacity-80">
                    {t('path_modal_resend_as_new_hint')}
                  </span>
                </span>
              </Button>
            </div>
          )}
          <Button variant="secondary" className="h-auto py-2" onClick={onClose}>
            {t('common_close')}
          </Button>
        </div>
        {losSegment && (
          <LineOfSightDialog
            open
            onClose={() => setLosSegment(null)}
            a={losSegment.a}
            b={losSegment.b}
            radioFreqMhz={config?.radio?.freq ?? null}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

const FULL_TIME: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
};

function formatFullTime(unixSeconds: number): string {
  return formatDateTime(unixSeconds * 1000, FULL_TIME);
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-2">
      <dt className="text-muted-foreground">{label}:</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

/**
 * Per-message facts next to the routes: the sender's own stamp next to our
 * receive time (a clock that is off shows here, the stamp is never corrected),
 * hop count, path hash size and region scope.
 */
function MessageDetails({
  message,
  paths,
  t,
}: {
  message: MessageDetailsFields;
  paths: MessagePath[];
  t: TFn;
}) {
  const incoming = !message.outgoing;
  const sentAt = message.sender_timestamp ?? (incoming ? null : message.received_at);
  const offset = incoming ? senderClockOffset(message.sender_timestamp, message.received_at) : null;
  const hops = incoming ? pathHopCounts(paths) : [];
  const widths = pathHopWidths(paths);
  const scope = classifyMessageScope(message.transport_code, message.region);

  // A channel message carries a name and no proof of it. Say so where the name
  // is tied to one of the user's contacts; a valid signature is the exception.
  let senderNote: string | null = null;
  if (incoming && message.type === 'CHAN' && message.sender_name && message.sender_key) {
    // "Signed" only when the key that signed is the key of the contact named here.
    const signedByThisContact =
      message.signature_status === 'valid' &&
      !!message.signer_key &&
      message.signer_key.toLowerCase() === message.sender_key.toLowerCase();
    senderNote = t(
      signedByThisContact ? 'message_details_sender_signed' : 'message_details_sender_name_match',
      { name: shownName(message.sender_name) || message.sender_name }
    );
  }
  // A name is shown without what cannot be seen. Say what was left out, so a
  // name that only looks like another one can be told apart.
  // The name chat shows: for a name with brackets that is the prefix of the text.
  const shownSender =
    incoming && message.type === 'CHAN'
      ? botSenderName({
          type: 'CHAN',
          sender_name: message.sender_name ?? null,
          text: message.text ?? '',
        })
      : null;
  const hidden = hiddenInName(shownSender);
  const listed = hidden.slice(0, HIDDEN_LISTED).join(' ');
  const hiddenChars =
    hidden.length > HIDDEN_LISTED
      ? t('message_details_sender_hidden_more', {
          chars: listed,
          count: hidden.length - HIDDEN_LISTED,
        })
      : listed;
  const shownAs = shownName(shownSender);
  const hiddenNote =
    hidden.length === 0
      ? null
      : shownAs
        ? t('message_details_sender_hidden', { name: shownAs, chars: hiddenChars })
        : t('message_details_sender_hidden_only', { chars: hiddenChars });

  let offsetNote: string | null = null;
  if (offset != null && Math.abs(offset) >= CLOCK_OFFSET_NOTE_SECONDS) {
    const duration = formatOffsetDuration(offset);
    offsetNote =
      offset > 0
        ? t('message_details_clock_ahead', { offset: duration })
        : t('message_details_clock_behind', { offset: duration });
  }

  return (
    <section
      className="text-sm pb-2 border-b border-border"
      aria-label={t('message_details_title')}
    >
      <h3 className="text-foreground/70 font-semibold mb-1">{t('message_details_title')}</h3>
      <dl className="space-y-0.5">
        {(senderNote || hiddenNote) && (
          <DetailRow label={t('message_details_sender')}>
            {senderNote && <span data-testid="message-details-sender">{senderNote}</span>}
            {hiddenNote && (
              <span className="block" data-testid="message-details-sender-hidden">
                {hiddenNote}
              </span>
            )}
          </DetailRow>
        )}
        {sentAt != null && (
          <DetailRow label={t('message_details_sent')}>
            <span title={t('message_details_sent_title')}>{formatFullTime(sentAt)}</span>
            {offsetNote && (
              <span
                className={
                  offset! > 0
                    ? 'ml-1.5 text-warning font-normal'
                    : 'ml-1.5 text-muted-foreground font-normal'
                }
              >
                ({offsetNote})
              </span>
            )}
          </DetailRow>
        )}
        {incoming && (
          <DetailRow label={t('message_details_received')}>
            {formatFullTime(message.received_at)}
          </DetailRow>
        )}
        {hops.length > 0 && (
          <DetailRow label={t('message_details_hops')}>
            {hops.map((n) => (n === 0 ? t('chat_scope_direct') : String(n))).join(' / ')}
          </DetailRow>
        )}
        {widths.length > 0 && (
          <DetailRow label={t('message_details_path_hash')}>
            {widths.map((w) => t('message_details_bytes', { count: w })).join(' / ')}
          </DetailRow>
        )}
        {incoming && (
          <DetailRow label={t('message_details_region')}>
            {scope === 'named'
              ? message.region
              : scope === 'unknown'
                ? `${t('chat_scope_unknown')} (${formatTransportCode(message.transport_code!)})`
                : t('chat_scope_unscoped')}
          </DetailRow>
        )}
      </dl>
    </section>
  );
}

interface PathVisualizationProps {
  resolved: ResolvedPath;
  senderInfo: SenderInfo;
  distanceUnit: DistanceUnit;
  softLinks: SoftResolutionMap;
  /** Opens Line of sight for one hop; omitted hides the hop buttons. */
  onLineOfSight?: (a: LosEndpoint, b: LosEndpoint) => void;
  t: TFn;
}

/** A Line of sight button on a path node: from the previous node to this one. */
interface HopLineOfSight {
  onOpen: () => void;
  title: string;
}

function PathVisualization({
  resolved,
  senderInfo,
  distanceUnit,
  softLinks,
  onLineOfSight,
  t,
}: PathVisualizationProps) {
  // Where a path node is, when it is one known node with a location: -1 is the
  // sender, 0..n-1 the hops, n the receiver.
  const endpointOf = (i: number): LosEndpoint | null => {
    if (i < 0) {
      const { lat, lon, name } = resolved.sender;
      return isValidLocation(lat, lon) ? { lat: lat!, lon: lon!, label: name } : null;
    }
    if (i >= resolved.hops.length) {
      const { lat, lon, name } = resolved.receiver;
      return isValidLocation(lat, lon) ? { lat: lat!, lon: lon!, label: name } : null;
    }
    const hop = resolved.hops[i];
    if (hop.matches.length !== 1) return null;
    const c = hop.matches[0];
    return isValidLocation(c.lat, c.lon)
      ? { lat: c.lat!, lon: c.lon!, label: c.name || c.public_key.slice(0, 12) }
      : null;
  };
  const lineOfSightTo = (i: number): HopLineOfSight | undefined => {
    const a = endpointOf(i - 1);
    const b = endpointOf(i);
    if (!onLineOfSight || !a || !b) return undefined;
    return {
      onOpen: () => onLineOfSight(a, b),
      title: t('los_hop_title', { from: a.label ?? '', to: b.label ?? '' }),
    };
  };

  // Track previous location for each hop to calculate distances
  // Returns null if previous hop was ambiguous or has invalid location
  const getPrevLocation = (hopIndex: number): { lat: number | null; lon: number | null } | null => {
    if (hopIndex === 0) {
      // Check if sender has valid location
      if (!isValidLocation(resolved.sender.lat, resolved.sender.lon)) {
        return null;
      }
      return { lat: resolved.sender.lat, lon: resolved.sender.lon };
    }
    const prevHop = resolved.hops[hopIndex - 1];
    // If previous hop was ambiguous, we can't show meaningful distances
    if (prevHop.matches.length > 1) {
      return null;
    }
    // If previous hop was unknown, we also can't calculate
    if (prevHop.matches.length === 0) {
      return null;
    }
    // Check if previous hop has valid location
    if (isValidLocation(prevHop.matches[0].lat, prevHop.matches[0].lon)) {
      return { lat: prevHop.matches[0].lat, lon: prevHop.matches[0].lon };
    }
    return null;
  };

  return (
    <div className="space-y-0">
      {/* Sender */}
      <PathNode
        label={t('path_modal_sender_label')}
        name={resolved.sender.name}
        prefix={resolved.sender.prefix}
        distance={null}
        distanceUnit={distanceUnit}
        isFirst
        lat={resolved.sender.lat}
        lon={resolved.sender.lon}
        publicKey={senderInfo.publicKeyOrPrefix}
        t={t}
      />

      {/* Hops */}
      {resolved.hops.map((hop, index) => (
        <HopNode
          key={index}
          hop={hop}
          hopNumber={index + 1}
          prevLocation={getPrevLocation(index)}
          distanceUnit={distanceUnit}
          softLink={softLinks.get(hop.prefix.toLowerCase())}
          lineOfSight={lineOfSightTo(index)}
          t={t}
        />
      ))}

      {/* Receiver */}
      <PathNode
        label={t('path_modal_receiver_label')}
        name={resolved.receiver.name}
        prefix={resolved.receiver.prefix}
        distance={calculateReceiverDistance(resolved)}
        distanceUnit={distanceUnit}
        isLast
        lat={resolved.receiver.lat}
        lon={resolved.receiver.lon}
        publicKey={resolved.receiver.publicKey ?? undefined}
        lineOfSight={lineOfSightTo(resolved.hops.length)}
        t={t}
      />

      {/* Total distance */}
      {resolved.totalDistances && resolved.totalDistances.length > 0 && (
        <div className="pt-3 mt-3 border-t border-border">
          <span className="text-sm text-muted-foreground">
            {t('path_modal_presumed_distance')}{' '}
          </span>
          <span className="text-sm font-medium">
            {resolved.hasGaps ? '>' : ''}
            {formatDistance(resolved.totalDistances[0], distanceUnit)}
          </span>
        </div>
      )}
    </div>
  );
}

interface PathNodeProps {
  label: string;
  name: string;
  prefix: string;
  distance: number | null;
  distanceUnit: DistanceUnit;
  isFirst?: boolean;
  isLast?: boolean;
  /** Optional coordinates for map link */
  lat?: number | null;
  lon?: number | null;
  /** Public key for map focus link (required if lat/lon provided) */
  publicKey?: string;
  lineOfSight?: HopLineOfSight;
  t: TFn;
}

function PathNode({
  label,
  name,
  prefix,
  distance,
  distanceUnit,
  isFirst,
  isLast,
  lat,
  lon,
  publicKey,
  lineOfSight,
  t,
}: PathNodeProps) {
  const hasLocation = isValidLocation(lat ?? null, lon ?? null) && publicKey;

  return (
    <div className="flex gap-3">
      {/* Vertical line and dot column */}
      <div className="flex flex-col items-center w-4 shrink-0">
        {!isFirst && <div className="w-0.5 h-3 bg-border" />}
        <div className="w-3 h-3 rounded-full bg-primary shrink-0" />
        {!isLast && <div className="w-0.5 flex-1 bg-border" />}
      </div>

      {/* Content */}
      <div className="pb-3 flex-1 min-w-0">
        <div className="text-sm font-semibold">
          <span className="text-primary">{label}:</span>{' '}
          <span className="text-primary font-mono">{prefix}</span>
        </div>
        <div className="font-medium truncate">
          {name}
          {distance !== null && (
            <span className="text-xs text-muted-foreground ml-1">
              - {formatDistance(distance, distanceUnit)}
            </span>
          )}
          {hasLocation && <CoordinateLink lat={lat!} lon={lon!} publicKey={publicKey!} t={t} />}
          {lineOfSight && <LineOfSightLink {...lineOfSight} t={t} />}
        </div>
      </div>
    </div>
  );
}

interface HopNodeProps {
  hop: PathHop;
  hopNumber: number;
  prevLocation: { lat: number | null; lon: number | null } | null;
  distanceUnit: DistanceUnit;
  /** Soft link the user applied to this hop prefix (plan 16); shown for unknown/ambiguous hops. */
  softLink?: PartialNodeResolution;
  lineOfSight?: HopLineOfSight;
  t: TFn;
}

const AMBIGUOUS_MATCH_PREVIEW_LIMIT = 3;

function HopNode({
  hop,
  hopNumber,
  prevLocation,
  distanceUnit,
  softLink,
  lineOfSight,
  t,
}: HopNodeProps) {
  const isAmbiguous = hop.matches.length > 1;
  const isUnknown = hop.matches.length === 0;
  const [expanded, setExpanded] = useState(false);

  // Calculate distance from previous location for a contact
  // Returns null if prev location unknown/ambiguous or contact has no valid location
  const getDistanceForContact = (contact: {
    lat: number | null;
    lon: number | null;
  }): number | null => {
    if (!prevLocation || prevLocation.lat === null || prevLocation.lon === null) {
      return null;
    }
    // Check if contact has valid location
    if (!isValidLocation(contact.lat, contact.lon)) {
      return null;
    }
    return calculateDistance(prevLocation.lat, prevLocation.lon, contact.lat, contact.lon);
  };

  return (
    <div className="flex gap-3">
      {/* Vertical line and dot column */}
      <div className="flex flex-col items-center w-4 shrink-0">
        <div className="w-0.5 h-3 bg-border" />
        <div className="w-3 h-3 rounded-full bg-primary/50 shrink-0" />
        <div className="w-0.5 flex-1 bg-border" />
      </div>

      {/* Content */}
      <div className="pb-3 flex-1 min-w-0">
        <div className="text-sm font-semibold">
          <span className="text-foreground/80">{t('path_modal_hop_label', { n: hopNumber })}:</span>{' '}
          <span className="text-primary font-mono">{hop.prefix}</span>
          {isAmbiguous && (
            <span className="text-warning ml-1 font-normal">
              ({t('path_modal_ambiguous_suffix')})
            </span>
          )}
        </div>

        {softLink && (isUnknown || isAmbiguous) && (
          <div className="text-xs text-muted-foreground truncate" data-testid="hop-soft-link">
            {t('path_modal_soft_link', {
              name: softLink.resolved_name || softLink.resolved_pubkey.slice(0, 12),
            })}
          </div>
        )}
        {isUnknown ? (
          softLink ? null : (
            <div className="font-medium text-muted-foreground">{t('path_modal_unknown_node')}</div>
          )
        ) : isAmbiguous ? (
          <div>
            {(expanded ? hop.matches : hop.matches.slice(0, AMBIGUOUS_MATCH_PREVIEW_LIMIT)).map(
              (contact) => {
                const dist = getDistanceForContact(contact);
                const hasLocation = isValidLocation(contact.lat, contact.lon);
                return (
                  <div key={contact.public_key} className="font-medium truncate">
                    {contact.name || contact.public_key.slice(0, 12)}
                    {dist !== null && (
                      <span className="text-xs text-muted-foreground ml-1">
                        - {formatDistance(dist, distanceUnit)}
                      </span>
                    )}
                    {hasLocation && (
                      <CoordinateLink
                        lat={contact.lat!}
                        lon={contact.lon!}
                        publicKey={contact.public_key}
                        t={t}
                      />
                    )}
                  </div>
                );
              }
            )}
            {!expanded && hop.matches.length > AMBIGUOUS_MATCH_PREVIEW_LIMIT && (
              <Button
                variant="link"
                size="inline"
                type="button"
                className="text-xs cursor-pointer"
                onClick={() => setExpanded(true)}
              >
                {t('path_modal_and_more', {
                  count: hop.matches.length - AMBIGUOUS_MATCH_PREVIEW_LIMIT,
                })}
              </Button>
            )}
          </div>
        ) : (
          <div className="font-medium truncate">
            {hop.matches[0].name || hop.matches[0].public_key.slice(0, 12)}
            {hop.distanceFromPrev !== null && (
              <span className="text-xs text-muted-foreground ml-1">
                - {formatDistance(hop.distanceFromPrev, distanceUnit)}
              </span>
            )}
            {isValidLocation(hop.matches[0].lat, hop.matches[0].lon) && (
              <CoordinateLink
                lat={hop.matches[0].lat!}
                lon={hop.matches[0].lon!}
                publicKey={hop.matches[0].public_key}
                t={t}
              />
            )}
            {lineOfSight && <LineOfSightLink {...lineOfSight} t={t} />}
          </div>
        )}
        {hop.ignored && hop.ignored.length > 0 && (
          <div
            className="text-xs text-muted-foreground"
            data-testid="hop-ignored-matches"
            title={hop.ignored.map((c) => c.name || c.public_key.slice(0, 12)).join(', ')}
          >
            {t('path_modal_ignored_far_matches', { count: hop.ignored.length })}
          </div>
        )}
      </div>
    </div>
  );
}

/** Opens Line of sight from the previous path node to this one. */
function LineOfSightLink({ onOpen, title, t }: HopLineOfSight & { t: TFn }) {
  return (
    <Button
      variant="link"
      size="inline"
      type="button"
      className="ml-1 text-xs cursor-pointer"
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      {t('los_hop_button')}
    </Button>
  );
}

/**
 * Render clickable coordinates that open the map focused on the contact
 */
function CoordinateLink({
  lat,
  lon,
  publicKey,
  t,
}: {
  lat: number;
  lon: number;
  publicKey: string;
  t: TFn;
}) {
  const coordinateFormat = useCoordinateFormat();
  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    // Open map in new tab with focus on this contact
    const url = window.location.origin + window.location.pathname + getMapFocusHash(publicKey);
    window.open(url, '_blank');
  };

  return (
    <span
      className="text-xs text-muted-foreground font-mono cursor-pointer hover:text-primary hover:underline ml-1"
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          (e.currentTarget as HTMLElement).click();
        }
      }}
      onClick={handleClick}
      title={t('contact_view_on_map')}
    >
      ({formatCoordinates(lat, lon, coordinateFormat, 4)})
    </span>
  );
}

function calculateReceiverDistance(resolved: ResolvedPath): number | null {
  // Get last hop's location (if any)
  let prevLat: number | null = null;
  let prevLon: number | null = null;

  if (resolved.hops.length > 0) {
    const lastHop = resolved.hops[resolved.hops.length - 1];
    // Only use last hop if it's unambiguous and has valid location
    if (
      lastHop.matches.length === 1 &&
      isValidLocation(lastHop.matches[0].lat, lastHop.matches[0].lon)
    ) {
      prevLat = lastHop.matches[0].lat;
      prevLon = lastHop.matches[0].lon;
    }
  } else {
    // No hops, calculate from sender to receiver (if sender has valid location)
    if (isValidLocation(resolved.sender.lat, resolved.sender.lon)) {
      prevLat = resolved.sender.lat;
      prevLon = resolved.sender.lon;
    }
  }

  if (prevLat === null || prevLon === null) {
    return null;
  }

  // Check receiver has valid location
  if (!isValidLocation(resolved.receiver.lat, resolved.receiver.lon)) {
    return null;
  }

  return calculateDistance(prevLat, prevLon, resolved.receiver.lat, resolved.receiver.lon);
}

/**
 * Copies a received path in reverse hop order (the route back to the sender)
 * in the routing override input format. Disabled, with the reason as a
 * tooltip, when the path is direct or its hop width cannot be derived.
 */
function CopyReversePathButton({
  path,
  pathLen,
  onCopy,
  t,
}: {
  path: string | null | undefined;
  pathLen: number | null | undefined;
  onCopy: (route: string) => void;
  t: TFn;
}) {
  const result = reversePathForOverride(path, pathLen);
  const title = result.ok
    ? t('path_modal_copy_reverse_title', { route: result.route })
    : result.reason === 'direct'
      ? t('path_modal_copy_reverse_disabled_direct')
      : t('path_modal_copy_reverse_disabled_width');
  return (
    // The tooltip sits on a wrapper: some browsers show no title on a disabled button.
    <span title={title}>
      <Button
        variant="link"
        size="inline"
        type="button"
        disabled={!result.ok}
        aria-label={t('path_modal_copy_reverse_button')}
        aria-description={title}
        onClick={() => result.ok && onCopy(result.route)}
        className="text-xs cursor-pointer disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline"
      >
        {t('path_modal_copy_reverse_button')}
      </Button>
    </span>
  );
}

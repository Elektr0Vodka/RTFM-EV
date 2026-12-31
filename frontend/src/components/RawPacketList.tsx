import {
  Fragment,
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { ChevronsDown, ChevronsUp } from 'lucide-react';
import type { Channel, Contact, RawPacket } from '../types';
import { getRawPacketObservationKey } from '../utils/rawPacketIdentity';
import { foldPacketsByContent } from '../utils/rawPacketContent';
import {
  createDecoderOptions,
  decodePacketSummary,
  type RawPacketSummary,
} from '../utils/rawPacketInspector';
import { resolvePathHopNames } from '../utils/pathHopNames';
import {
  formatDateTime,
  getActiveDateTimeFormat,
  type ResolvedDateTimeFormat,
} from '../utils/dateTimeFormat';
import { isDamaged } from '../utils/damagedFrames';
import { cn } from '@/lib/utils';
import { useT, type TFn } from '../i18n';
import { hertz } from '../utils/frequencyError';
import { MessageSfPill } from './RadioSfPill';
import { Checkbox } from './ui/checkbox';

/** A ready-made row that is not a packet of our own radio, placed by its time. */
export interface ExtraPacketRow {
  key: string;
  timestamp: number;
  node: ReactNode;
}

const NO_EXTRA_ROWS: ExtraPacketRow[] = [];

interface RawPacketListProps {
  packets: RawPacket[];
  /** Rows to mix in. They have no checkbox and are never part of a selection. */
  extraRows?: ExtraPacketRow[];
  /** What to say when there is nothing at all. */
  emptyText?: string;
  channels?: Channel[];
  /** Known contacts, used to resolve path-hop hex prefixes to names. */
  contacts?: Contact[];
  onPacketClick?: (packet: RawPacket) => void;
  /** When true (default), the feed sticks to the newest packet. */
  autoScroll?: boolean;
  /**
   * When true, order newest packet first (top). Default false = oldest first
   * (bottom), the historical behavior.
   */
  newestFirst?: boolean;
  /**
   * Observation keys (see getRawPacketObservationKey) of packets heard directly
   * (decoded, 0 hops). Rendered with a "Direct" marker to flag a nearby sender.
   */
  directPacketKeys?: Set<string>;
  /**
   * When true, collapse packets that share content (the same packet heard across
   * different paths) into one row, badged with the number of copies. Off by
   * default so the raw stream shows every reception.
   */
  groupByContent?: boolean;
  /**
   * When true, render floating "scroll to top / bottom" buttons over the list,
   * shown only while the list overflows. Off by default so other consumers
   * (e.g. the live feed) are unaffected.
   */
  showScrollToEnds?: boolean;
  /**
   * When true, show the calendar date alongside the time on each row. Off by
   * default (the live feed is "now"-oriented); the history view sets it because
   * it can span days.
   */
  showDate?: boolean;
  /** When true, render a selection checkbox on each row (for CSV export). */
  selectable?: boolean;
  /** Observation keys of currently-selected packets. */
  selectedKeys?: Set<string>;
  /** Toggle selection for a packet (required when selectable). */
  onToggleSelect?: (packet: RawPacket) => void;
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  return formatDateTime(date, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatDate(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  return formatDateTime(date, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Day, month and year in figures, for the live feed's date and time stamp. */
function formatNumericDate(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  return formatDateTime(date, { year: 'numeric', month: '2-digit', day: '2-digit' });
}

const POLICY_KEYS = {
  drop: 'packet_policy_drop',
  allow: 'packet_policy_allow',
  log_only: 'packet_policy_log_only',
} as const;

function formatSignalInfo(packet: RawPacket, t: TFn): string {
  const parts: string[] = [];
  if (packet.snr !== null && packet.snr !== undefined) {
    parts.push(`SNR: ${packet.snr.toFixed(1)} dB`);
  }
  if (packet.rssi !== null && packet.rssi !== undefined) {
    parts.push(`RSSI: ${packet.rssi} dBm`);
  }
  if (packet.freq_error != null) {
    parts.push(`${t('freq_error')}: ${hertz(packet.freq_error)}`);
  }
  return parts.join(' | ');
}

// Get route type badge color
function getRouteTypeColor(routeType: string): string {
  switch (routeType) {
    case 'Flood':
      return 'bg-info/20 text-info';
    case 'Direct':
      return 'bg-success/20 text-success';
    case 'TransportFlood':
      return 'bg-cat-purple/20 text-cat-purple-text';
    case 'TransportDirect':
      return 'bg-cat-orange/20 text-cat-orange-text'; // cvd-decorative: labelled route-type badge
    default:
      return 'bg-muted text-muted-foreground';
  }
}

// Get short route type label
function getRouteTypeLabel(routeType: string): string {
  switch (routeType) {
    case 'Flood':
      return 'F';
    case 'Direct':
      return 'D';
    case 'TransportFlood':
      return 'TF';
    case 'TransportDirect':
      return 'TD';
    default:
      return '?';
  }
}

interface PacketCardContentProps {
  packet: RawPacket;
  decoded: RawPacketSummary;
  contacts?: Contact[];
  isDirect: boolean;
  copies: number;
  showDate: boolean;
  /** Not read here: a new one redraws the stamps after the setting changed. */
  dateFormat: ResolvedDateTimeFormat;
}

/** What one card shows. Memoized: a new packet must not write the other rows again. */
const PacketCardContent = memo(function PacketCardContent({
  packet,
  decoded,
  contacts,
  isDirect,
  copies,
  showDate,
}: PacketCardContentProps) {
  const t = useT();
  return (
    <>
      <div className="flex items-center gap-2">
        {/* Route type badge */}
        <span
          className={`text-micro font-mono px-1.5 py-0.5 rounded ${getRouteTypeColor(decoded.routeType)}`}
          title={decoded.routeType}
        >
          {getRouteTypeLabel(decoded.routeType)}
        </span>

        {/* Copy count when folding repeats of the same content together */}
        {copies > 1 && (
          <span
            className="text-micro font-mono px-1.5 py-0.5 rounded bg-primary/15 text-primary"
            title={t('packet_fold_copies', { count: copies })}
          >
            ×{copies}
          </span>
        )}

        {/* Direct (0-hop) marker: sender is within direct radio range */}
        {isDirect && (
          <span
            className="text-micro uppercase tracking-wider px-1.5 py-0.5 rounded bg-status-connected/15 text-status-connected"
            title={t('chat_scope_direct_title')}
          >
            {t('chat_scope_direct')}
          </span>
        )}

        {/* Encryption status */}
        {!packet.decrypted &&
          !isDamaged(packet) &&
          (decoded.notEncrypted ? (
            <span className="sr-only">{t('packet_status_not_encrypted')}</span>
          ) : (
            <>
              <span aria-hidden="true">🔒</span>
              <span className="sr-only">{t('packet_status_encrypted')}</span>
            </>
          ))}

        {/* Summary */}
        <span
          className={cn(
            'text-compact',
            packet.decrypted
              ? 'text-primary'
              : isDamaged(packet)
                ? 'text-muted-foreground'
                : 'text-foreground'
          )}
        >
          {decoded.summary}
        </span>

        {/* Date and time (the history view, which can span days, names the month) */}
        <span className="text-muted-foreground ml-auto text-xs tabular-nums">
          {showDate
            ? `${formatDate(packet.timestamp)} ${formatTime(packet.timestamp)}`
            : `${formatNumericDate(packet.timestamp)} ${formatTime(packet.timestamp)}`}
        </span>
      </div>

      {/* Heard on settings other than the normal ones (temporary radio settings) */}
      {packet.radio_stamp && (
        <div className="mt-0.5 text-right">
          <MessageSfPill stamp={packet.radio_stamp} />
        </div>
      )}

      {/* The OpenHop policy rule that decides this packet (an indication) */}
      {packet.policy && (
        <div
          className={cn(
            'mt-0.5 text-right text-tiny wrap-break-word',
            packet.policy.action === 'drop'
              ? 'font-medium text-destructive'
              : 'text-muted-foreground'
          )}
          title={t('packet_policy_title')}
          data-testid="packet-policy"
        >
          {packet.policy.rule === null
            ? t('packet_policy_default_drop')
            : t(POLICY_KEYS[packet.policy.action], { rule: packet.policy.rule })}
        </div>
      )}

      {/* Signal info */}
      {(packet.snr !== null || packet.rssi !== null) && (
        <div className="text-tiny text-muted-foreground mt-0.5 tabular-nums">
          {formatSignalInfo(packet, t)}
        </div>
      )}

      {/* Resolved path: hop hex prefixes with known contacts named. */}
      {decoded.pathTokens && decoded.pathTokens.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-1 text-micro">
          {resolvePathHopNames(decoded.pathTokens, contacts ?? []).map((hop, i) => (
            <span
              key={`${hop.hex}-${i}`}
              title={hop.resolved ? hop.hex : undefined}
              className={cn(
                'max-w-40 truncate rounded px-1 py-0.5 font-mono',
                hop.resolved
                  ? 'bg-primary/15 text-primary'
                  : 'bg-background/60 text-muted-foreground'
              )}
            >
              {hop.resolved ? hop.name : hop.hex.toUpperCase()}
            </span>
          ))}
        </div>
      )}

      {/* Raw hex data (always visible) */}
      <div className="font-mono text-micro break-all text-muted-foreground mt-1.5 p-1.5 bg-background/60 rounded">
        {packet.data.toUpperCase()}
      </div>
    </>
  );
});

export function RawPacketList({
  packets,
  extraRows = NO_EXTRA_ROWS,
  emptyText,
  channels,
  contacts,
  onPacketClick,
  autoScroll = true,
  newestFirst = false,
  groupByContent = false,
  directPacketKeys,
  showScrollToEnds = false,
  showDate = false,
  selectable = false,
  selectedKeys,
  onToggleSelect,
}: RawPacketListProps) {
  const t = useT();
  const dateFormat = getActiveDateTimeFormat();
  const listRef = useRef<HTMLDivElement>(null);
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);
  const decoderOptions = useMemo(() => createDecoderOptions(channels), [channels]);

  // When folding, collapse same-content packets to one representative row and
  // remember each group's copy count (keyed by the representative's observation
  // key). Otherwise every reception is its own row with an implicit count of 1.
  const { basePackets, copyCounts } = useMemo(() => {
    if (!groupByContent) {
      return { basePackets: packets, copyCounts: null as Map<string, number> | null };
    }
    const folded = foldPacketsByContent(packets);
    const counts = new Map<string, number>();
    for (const group of folded) {
      counts.set(getRawPacketObservationKey(group.packet), group.count);
    }
    return { basePackets: folded.map((group) => group.packet), copyCounts: counts };
  }, [groupByContent, packets]);

  // Decode each packet once: the list is a new array for every packet that comes in,
  // the packets in it are the same objects. New channel keys start over.
  const summaries = useMemo(() => {
    void decoderOptions;
    return new WeakMap<RawPacket, RawPacketSummary>();
  }, [decoderOptions]);
  const decodedPackets = useMemo(() => {
    return basePackets.map((packet) => {
      let decoded = summaries.get(packet);
      if (!decoded) {
        decoded = decodePacketSummary(packet, decoderOptions);
        summaries.set(packet, decoded);
      }
      return { packet, decoded };
    });
  }, [decoderOptions, basePackets, summaries]);

  // Sort packets by timestamp: ascending (oldest first) by default, descending
  // (newest first) when newestFirst is set.
  const sortedRows = useMemo(() => {
    const own = decodedPackets.map((row) => ({ time: row.packet.timestamp, row, extra: null }));
    const extra = extraRows.map((row) => ({ time: row.timestamp, row: null, extra: row }));
    return [...own, ...extra].sort((a, b) => (newestFirst ? b.time - a.time : a.time - b.time));
  }, [decodedPackets, extraRows, newestFirst]);

  // Keep the viewport anchored as the packet set changes.
  // - Autoscroll on: stick to the newest packet. It sits at the bottom for
  //   oldest-first and at the top for newest-first, so scroll to that edge.
  // - Autoscroll off with newest-first: new packets are prepended at the top,
  //   which would otherwise push the rows the user is reading downward (they
  //   keep seeing new packets appear even with autoscroll off). Compensate by
  //   the height the list grew so the same rows stay in place. Oldest-first
  //   needs no compensation because new rows append below the current view.
  // Runs before paint (useLayoutEffect) so the adjustment is never visible.
  const prevScrollHeightRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    if (autoScroll) {
      el.scrollTop = newestFirst ? 0 : el.scrollHeight;
    } else if (newestFirst && prevScrollHeightRef.current !== null) {
      const delta = el.scrollHeight - prevScrollHeightRef.current;
      if (delta !== 0) el.scrollTop += delta;
    }
    prevScrollHeightRef.current = el.scrollHeight;
  }, [packets, extraRows, autoScroll, newestFirst]);

  // Track whether the list overflows and where the viewport sits, so the
  // floating scroll buttons appear only when useful (and each end hides when
  // already there). Recomputes on scroll, on resize, and when rows change.
  useEffect(() => {
    if (!showScrollToEnds) return;
    const el = listRef.current;
    if (!el) return;
    const update = () => {
      const overflow = el.scrollHeight > el.clientHeight + 1;
      setCanScrollUp(overflow && el.scrollTop > 1);
      setCanScrollDown(overflow && el.scrollTop + el.clientHeight < el.scrollHeight - 1);
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(update);
      ro.observe(el);
    }
    return () => {
      el.removeEventListener('scroll', update);
      ro?.disconnect();
    };
  }, [showScrollToEnds, sortedRows]);

  const scrollToTop = () => {
    if (listRef.current) listRef.current.scrollTop = 0;
  };
  const scrollToBottom = () => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  };

  if (packets.length === 0 && extraRows.length === 0) {
    return (
      <div className="h-full overflow-y-auto p-5 text-center text-muted-foreground contain-[layout_paint]">
        {emptyText ?? t('packet_list_empty')}
      </div>
    );
  }

  const listEl = (
    <div
      data-slot="packet-list"
      className="h-full overflow-y-auto p-4 flex flex-col gap-2 contain-[layout_paint]"
      ref={listRef}
    >
      {sortedRows.map(({ row, extra }) => {
        if (extra) return <Fragment key={extra.key}>{extra.node}</Fragment>;
        const { packet, decoded } = row;
        const isDirect = directPacketKeys?.has(getRawPacketObservationKey(packet)) ?? false;
        const copies = copyCounts?.get(getRawPacketObservationKey(packet)) ?? 1;
        const cardContent = (
          <PacketCardContent
            packet={packet}
            decoded={decoded}
            contacts={contacts}
            isDirect={isDirect}
            copies={copies}
            showDate={showDate}
            dateFormat={dateFormat}
          />
        );

        const key = getRawPacketObservationKey(packet);
        const className = cn(
          'rounded-md border border-border/50 bg-card px-3 py-2 text-left',
          selectable && 'min-w-0 flex-1',
          onPacketClick && 'cursor-pointer transition-colors hover:bg-accent/40'
        );

        const cardEl = onPacketClick ? (
          <button
            key={key}
            type="button"
            data-slot="packet-card"
            onClick={() => onPacketClick(packet)}
            className={className}
          >
            {cardContent}
          </button>
        ) : (
          <div key={key} data-slot="packet-card" className={className}>
            {cardContent}
          </div>
        );

        // The checkbox is a sibling of the card (not nested in the button) so
        // toggling selection never triggers the row's open-detail click.
        if (selectable) {
          return (
            <div key={key} data-slot="packet-row" className="flex items-start gap-2">
              <Checkbox
                size="sm"
                checked={selectedKeys?.has(key) ?? false}
                onChange={() => onToggleSelect?.(packet)}
                aria-label={t('packet_select_row_aria')}
                className="mt-2.5"
              />
              {cardEl}
            </div>
          );
        }

        return cardEl;
      })}
    </div>
  );

  if (!showScrollToEnds) return listEl;

  const buttonClass =
    'pointer-events-auto rounded-full border border-border bg-card/90 p-1.5 text-muted-foreground shadow-xs backdrop-blur-sm transition-colors hover:bg-accent/60 hover:text-foreground';

  return (
    <div className="relative h-full min-h-0">
      {listEl}
      {(canScrollUp || canScrollDown) && (
        <div className="pointer-events-none absolute bottom-3 right-3 flex flex-col gap-1.5">
          {canScrollUp && (
            <button
              type="button"
              onClick={scrollToTop}
              aria-label={t('packet_scroll_top_aria')}
              className={buttonClass}
            >
              <ChevronsUp className="h-4 w-4" />
            </button>
          )}
          {canScrollDown && (
            <button
              type="button"
              onClick={scrollToBottom}
              aria-label={t('packet_scroll_bottom_aria')}
              className={buttonClass}
            >
              <ChevronsDown className="h-4 w-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

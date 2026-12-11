/**
 * MeshLoopsPanel.tsx
 *
 * The "Loops" view of the Mesh Health page (plan 37, Loop finder): stored
 * packet paths that pass the same relay id more than once. Each repeat is a
 * Loop (one known node has the id), Probable (one candidate is left after the
 * distance check) or Possible (short id, unknown, or several candidates).
 * Read-only: it analyses the stored copies (`packet_receptions`), nothing is
 * sent.
 *
 * Rendered inside the MeshHealthView shell (header, tab pill, shared time
 * window, refresh); this panel returns only its content blocks.
 */

import { Badge } from './ui/badge';
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useT, type TFn } from '../i18n';
import { api } from '../api';
import { formatDateTime } from '../utils/dateTimeFormat';
import { type TimeWindow, relTime, StatTile } from './meshHealthShared';
import { RawPacketDetailModal } from './RawPacketDetailModal';
import { toast } from './ui/sonner';
import type { Channel, RawPacket } from '../types';
import { Select } from './ui/select';
import { Table, TableBody, TableCell, TableHeader, TableRow, TableScroll } from './ui/table';

// ─── Types (mirror app/routers/analysis.py) ─────────────────────────────────

export type LoopKind = 'loop' | 'probable' | 'possible';

export interface LoopRepeat {
  hop: string;
  positions: number[];
  kind: LoopKind;
  public_key: string | null;
  name: string | null;
  candidates: number;
  plausible: number;
}
export interface LoopPacket {
  payload_hash: string;
  payload_type: string;
  route_type: string;
  kind: LoopKind;
  first_seen: number;
  last_seen: number;
  looped_copies: number;
  raw_packet_id: number | null;
  path_hex: string;
  hash_size: number;
  hop_count: number;
  repeats: LoopRepeat[];
  preview: string | null;
  message_id: number | null;
}
export interface LoopNode {
  public_key: string | null;
  hop: string;
  name: string | null;
  loop: number;
  probable: number;
  possible: number;
  last_seen: number;
}
export interface LoopKindCounts {
  loop: number;
  probable: number;
  possible: number;
}
export interface LoopFinderResponse {
  start_ts: number;
  end_ts: number;
  min_hash: number;
  max_hop_km: number;
  raw_since: number | null;
  scanned_copies: number;
  scanned_packets: number;
  looped_copies: number;
  kinds: LoopKindCounts;
  packets: LoopPacket[];
  packet_offset: number;
  packet_total: number;
  nodes: LoopNode[];
}
export interface NodeLoopsResponse {
  public_key: string;
  start_ts: number;
  end_ts: number;
  min_hash: number;
  max_hop_km: number;
  raw_since: number | null;
  kinds: LoopKindCounts;
  last_seen: number | null;
  packets: LoopPacket[];
}

// ─── Settings (browser-local; no server setting in phase 1) ────────────────

export interface LoopFinderSettings {
  minHash: number;
  maxHopKm: number;
}
export const LOOP_FINDER_DEFAULTS: LoopFinderSettings = { minHash: 2, maxHopKm: 80 };
const SETTINGS_KEY = 'rtfm-loop-finder-settings';

export function loadLoopFinderSettings(): LoopFinderSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as Partial<
      Record<keyof LoopFinderSettings, unknown>
    > | null;
    const minHash = Number(raw?.minHash);
    const maxHopKm = Number(raw?.maxHopKm);
    return {
      minHash: [1, 2, 3].includes(minHash) ? minHash : LOOP_FINDER_DEFAULTS.minHash,
      maxHopKm:
        Number.isFinite(maxHopKm) && maxHopKm > 0 && maxHopKm <= 1000
          ? maxHopKm
          : LOOP_FINDER_DEFAULTS.maxHopKm,
    };
  } catch {
    return LOOP_FINDER_DEFAULTS;
  }
}

function saveLoopFinderSettings(settings: LoopFinderSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* ignore unavailable storage */
  }
}

// ─── Shared bits (also used by the contact page section) ───────────────────

const KIND_CLASSES: Record<LoopKind, string> = {
  loop: 'bg-destructive/15 text-destructive',
  probable: 'bg-warning/15 text-warning',
  possible: 'bg-muted text-muted-foreground',
};

export function loopKindLabel(kind: LoopKind, t: TFn): string {
  if (kind === 'loop') return t('loop_finder_kind_loop');
  if (kind === 'probable') return t('loop_finder_kind_probable');
  return t('loop_finder_kind_possible');
}

function loopKindHint(kind: LoopKind, t: TFn): string {
  if (kind === 'loop') return t('loop_finder_kind_loop_hint');
  if (kind === 'probable') return t('loop_finder_kind_probable_hint');
  return t('loop_finder_kind_possible_hint');
}

export function LoopKindChip({ kind }: { kind: LoopKind }) {
  const t = useT();
  return (
    <Badge className={KIND_CLASSES[kind]} title={loopKindHint(kind, t)}>
      {loopKindLabel(kind, t)}
    </Badge>
  );
}

/** The path as hop ids, with every repeated id marked in the colour of its kind. */
export function LoopPath({ packet }: { packet: LoopPacket }) {
  const t = useT();
  const step = packet.hash_size * 2;
  const hops: string[] = [];
  for (let i = 0; i + step <= packet.path_hex.length; i += step) {
    hops.push(packet.path_hex.slice(i, i + step));
  }
  const repeatAt = new Map<number, LoopRepeat>();
  for (const repeat of packet.repeats) {
    for (const pos of repeat.positions) repeatAt.set(pos, repeat);
  }
  return (
    <span className="font-mono text-tiny break-all" data-testid="loop-path">
      {hops.map((hop, i) => {
        const repeat = repeatAt.get(i);
        const label = repeat ? (repeat.name ?? repeat.hop) : null;
        return (
          <span key={i}>
            {i > 0 ? <span className="text-muted-foreground/60"> › </span> : null}
            {repeat ? (
              <mark
                className={`rounded px-0.5 ${KIND_CLASSES[repeat.kind]}`}
                title={t('loop_finder_repeat_title', {
                  name: label ?? hop,
                  kind: loopKindLabel(repeat.kind, t),
                  candidates: repeat.candidates,
                })}
              >
                {hop}
              </mark>
            ) : (
              hop
            )}
          </span>
        );
      })}
    </span>
  );
}

export function fmtLoopStamp(ts: number): string {
  return formatDateTime(new Date(ts * 1000), {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// ─── Panel ──────────────────────────────────────────────────────────────────

interface Props {
  selectedWindow: TimeWindow;
  /** Incremented by the shell's refresh button to force a re-fetch. */
  refreshKey: number;
  /** Reports loading state up to the shell so the refresh spinner can reflect it. */
  onLoadingChange?: (loading: boolean) => void;
  /** Opens a contact's info page (resolved nodes are clickable). */
  onOpenNode?: (publicKey: string, name: string | null) => void;
  /** Channels, so the packet inspector can decrypt channel messages. */
  channels?: Channel[];
}

const PAGE_SIZE = 50;
type KindFilter = LoopKind | 'all';

export function MeshLoopsPanel({
  selectedWindow,
  refreshKey,
  onLoadingChange,
  onOpenNode,
  channels = [],
}: Props) {
  const t = useT();
  const [settings, setSettings] = useState<LoopFinderSettings>(loadLoopFinderSettings);
  const [hopKmDraft, setHopKmDraft] = useState(String(settings.maxHopKm));
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [page, setPage] = useState(0);
  const [data, setData] = useState<LoopFinderResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openPacket, setOpenPacket] = useState<RawPacket | null>(null);
  // One window end per window choice and refresh, so paging, the kind filter
  // and the settings reuse the server's one-minute scan cache.
  const windowEndRef = useRef<{ key: string; endTs: number } | null>(null);

  // A new window, kind filter or setting starts on the first page (reset while
  // rendering, so the fetch effect never runs with the old page).
  const [pageKey, setPageKey] = useState({ selectedWindow, kindFilter, settings });
  if (
    pageKey.selectedWindow !== selectedWindow ||
    pageKey.kindFilter !== kindFilter ||
    pageKey.settings !== settings
  ) {
    setPageKey({ selectedWindow, kindFilter, settings });
    setPage(0);
  }

  const updateSettings = (next: LoopFinderSettings) => {
    setSettings(next);
    saveLoopFinderSettings(next);
  };

  const commitHopKm = () => {
    const value = Number(hopKmDraft);
    if (Number.isFinite(value) && value > 0 && value <= 1000) {
      if (value !== settings.maxHopKm) updateSettings({ ...settings, maxHopKm: value });
    } else {
      setHopKmDraft(String(settings.maxHopKm));
    }
  };

  useEffect(() => {
    onLoadingChange?.(loading);
  }, [loading, onLoadingChange]);

  useEffect(() => {
    const windowKey = `${selectedWindow.key}|${refreshKey}`;
    if (windowEndRef.current?.key !== windowKey) {
      windowEndRef.current = { key: windowKey, endTs: Math.floor(Date.now() / 1000) };
    }
    const endTs = windowEndRef.current.endTs;
    const startTs = endTs - selectedWindow.hours * 3600;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    api
      .getLoops(
        {
          startTs,
          endTs,
          minHash: settings.minHash,
          maxHopKm: settings.maxHopKm,
          kind: kindFilter === 'all' ? undefined : kindFilter,
          limit: PAGE_SIZE,
          offset: page * PAGE_SIZE,
        },
        controller.signal
      )
      .then((d) => {
        setData(d);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : t('mesh_health_error_failed_to_load'));
        setLoading(false);
      });
    return () => controller.abort();
  }, [selectedWindow, refreshKey, settings, kindFilter, page, t]);

  const openRawPacket = (id: number) => {
    api
      .getPacket(id)
      .then(setOpenPacket)
      .catch(() => toast.error(t('loop_finder_packet_gone')));
  };

  if (error) {
    return <div className="text-sm text-destructive">{error}</div>;
  }
  if (!data) {
    return <div className="text-sm text-muted-foreground">{t('mesh_health_loading')}</div>;
  }

  const looped = data.kinds.loop + data.kinds.probable + data.kinds.possible;
  const pageCount = Math.max(1, Math.ceil(data.packet_total / PAGE_SIZE));
  const pageFrom = data.packet_total === 0 ? 0 : data.packet_offset + 1;
  const pageTo = data.packet_offset + data.packets.length;
  const filters: [KindFilter, string, number][] = [
    ['all', t('loop_finder_filter_all'), looped],
    ['loop', t('loop_finder_kind_loop'), data.kinds.loop],
    ['probable', t('loop_finder_kind_probable'), data.kinds.probable],
    ['possible', t('loop_finder_kind_possible'), data.kinds.possible],
  ];

  return (
    <div className="space-y-6" data-testid="mesh-loops-panel">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label={t('loop_finder_tile_scanned')} value={data.scanned_copies} />
        <StatTile label={t('loop_finder_tile_looped')} value={looped} />
        <StatTile label={t('loop_finder_kind_loop')} value={data.kinds.loop} />
        <StatTile label={t('loop_finder_kind_probable')} value={data.kinds.probable} />
      </div>

      <p className="text-compact text-muted-foreground">{t('loop_finder_intro')}</p>
      <p className="text-compact text-muted-foreground" data-testid="loop-finder-stored-note">
        {data.raw_since != null
          ? t('loop_finder_stored_note', { since: fmtLoopStamp(data.raw_since) })
          : t('loop_finder_stored_none')}
      </p>

      <div className="flex flex-wrap items-end gap-4 text-xs">
        <label className="flex flex-col gap-1">
          <span className="text-muted-foreground">{t('loop_finder_setting_min_hash')}</span>
          <Select
            fieldSize="xs"
            value={settings.minHash}
            onChange={(e) => updateSettings({ ...settings, minHash: Number(e.target.value) })}
            className="w-auto"
            data-testid="loop-finder-min-hash"
          >
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {t('loop_finder_setting_bytes', { count: n })}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-muted-foreground">{t('loop_finder_setting_max_hop')}</span>
          <input
            type="number"
            min={1}
            max={1000}
            step={1}
            value={hopKmDraft}
            onChange={(e) => setHopKmDraft(e.target.value)}
            onBlur={commitHopKm}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitHopKm();
            }}
            className="h-8 w-24 rounded-md border border-input bg-background px-2 text-xs"
            data-testid="loop-finder-max-hop"
          />
        </label>
        {(settings.minHash !== LOOP_FINDER_DEFAULTS.minHash ||
          settings.maxHopKm !== LOOP_FINDER_DEFAULTS.maxHopKm) && (
          <button
            type="button"
            onClick={() => {
              updateSettings(LOOP_FINDER_DEFAULTS);
              setHopKmDraft(String(LOOP_FINDER_DEFAULTS.maxHopKm));
            }}
            className="h-8 rounded-md border border-input px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            {t('loop_finder_setting_reset')}
          </button>
        )}
      </div>
      {settings.minHash === 1 && (
        <p className="text-compact text-warning">{t('loop_finder_one_byte_warning')}</p>
      )}

      <div className="flex flex-wrap gap-1 rounded-md bg-muted p-0.5 w-fit">
        {filters.map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            onClick={() => setKindFilter(key)}
            aria-pressed={kindFilter === key}
            className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
              kindFilter === key
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {label}
            <span className="ml-1 tabular-nums opacity-80">{count}</span>
          </button>
        ))}
      </div>

      {data.packet_total === 0 ? (
        <div className="text-sm text-muted-foreground">{t('loop_finder_empty')}</div>
      ) : (
        <div className="overflow-x-auto">
          <Table className="w-full text-xs" data-testid="loop-finder-packets">
            <TableHeader>
              <TableRow className="text-left text-muted-foreground">
                <th className="py-1 pr-2">{t('loop_finder_col_packet')}</th>
                <th className="py-1 pr-2">{t('loop_finder_col_kind')}</th>
                <th className="py-1 pr-2">{t('loop_finder_col_path')}</th>
                <th className="py-1 pr-2">{t('loop_finder_col_repeated')}</th>
                <th className="py-1 pl-2 text-right">{t('loop_finder_col_copies')}</th>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.packets.map((p) => (
                <TableRow key={p.payload_hash} className="border-t border-border/60 align-top">
                  <td className="py-1 pr-2">
                    <div className="font-medium">
                      {p.raw_packet_id != null ? (
                        <button
                          type="button"
                          className="hover:text-primary hover:underline"
                          title={t('loop_finder_open_packet')}
                          onClick={() => openRawPacket(p.raw_packet_id as number)}
                        >
                          {p.payload_type}
                        </button>
                      ) : (
                        p.payload_type
                      )}
                      <span className="ml-1 text-muted-foreground">{p.route_type}</span>
                    </div>
                    <div className="text-muted-foreground">
                      {fmtLoopStamp(p.last_seen)}
                      {p.preview ? ` · ${p.preview}` : ''}
                    </div>
                  </td>
                  <td className="py-1 pr-2">
                    <LoopKindChip kind={p.kind} />
                  </td>
                  <td className="py-1 pr-2">
                    <LoopPath packet={p} />
                    <div className="text-muted-foreground">
                      {t('loop_finder_hops', { count: p.hop_count, bytes: p.hash_size })}
                    </div>
                  </td>
                  <td className="py-1 pr-2">
                    {p.repeats.map((r) => (
                      <div key={r.hop}>
                        {r.public_key && onOpenNode ? (
                          <button
                            type="button"
                            className="hover:text-primary hover:underline"
                            onClick={() => onOpenNode(r.public_key as string, r.name)}
                          >
                            {r.name ?? r.hop}
                          </button>
                        ) : (
                          <span className="font-mono">{r.hop}</span>
                        )}
                        <span className="ml-1 text-muted-foreground">
                          {t('loop_finder_repeat_detail', {
                            times: r.positions.length,
                            candidates: r.candidates,
                          })}
                        </span>
                      </div>
                    ))}
                  </td>
                  <td className="py-1 pl-2 text-right tabular-nums">{p.looped_copies}</td>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {pageCount > 1 && (
            <div className="mt-2 flex items-center justify-end gap-2 text-tiny text-muted-foreground">
              <span className="tabular-nums">
                {t('relay_reception_page_range', {
                  from: pageFrom,
                  to: pageTo,
                  total: data.packet_total,
                })}
              </span>
              <button
                type="button"
                aria-label={t('relay_reception_page_prev')}
                title={t('relay_reception_page_prev')}
                disabled={page === 0}
                onClick={() => setPage((n) => Math.max(0, n - 1))}
                className="h-7 rounded-md border border-input px-1.5 text-foreground disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label={t('relay_reception_page_next')}
                title={t('relay_reception_page_next')}
                disabled={page >= pageCount - 1}
                onClick={() => setPage((n) => Math.min(pageCount - 1, n + 1))}
                className="h-7 rounded-md border border-input px-1.5 text-foreground disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {data.nodes.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold mb-2">{t('loop_finder_nodes_heading')}</h3>
          <TableScroll>
            <Table className="w-full text-xs" data-testid="loop-finder-nodes">
              <TableHeader>
                <TableRow className="text-left text-muted-foreground">
                  <th className="py-1 pr-2">{t('loop_finder_col_node')}</th>
                  <th className="py-1 px-2">{t('loop_finder_col_id')}</th>
                  <th className="py-1 px-2 text-right">{t('loop_finder_kind_loop')}</th>
                  <th className="py-1 px-2 text-right">{t('loop_finder_kind_probable')}</th>
                  <th className="py-1 px-2 text-right">{t('loop_finder_kind_possible')}</th>
                  <th className="py-1 pl-2 text-right">{t('loop_finder_col_last_seen')}</th>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.nodes.map((n) => (
                  <TableRow key={n.public_key ?? n.hop} className="border-t border-border/60">
                    <td className="py-1 pr-2">
                      {n.public_key && onOpenNode ? (
                        <button
                          type="button"
                          className="text-left hover:text-primary hover:underline"
                          onClick={() => onOpenNode(n.public_key as string, n.name)}
                        >
                          {n.name ?? n.public_key.slice(0, 12)}
                        </button>
                      ) : (
                        <span className="text-muted-foreground">
                          {n.name ?? t('loop_finder_unknown_node')}
                        </span>
                      )}
                    </td>
                    <TableCell className="py-1 px-2 font-mono">{n.hop}</TableCell>
                    <TableCell className="py-1 px-2 text-right tabular-nums">{n.loop}</TableCell>
                    <TableCell className="py-1 px-2 text-right tabular-nums">
                      {n.probable}
                    </TableCell>
                    <TableCell className="py-1 px-2 text-right tabular-nums">
                      {n.possible}
                    </TableCell>
                    <td className="py-1 pl-2 text-right">{relTime(n.last_seen, t)}</td>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableScroll>
        </div>
      )}

      <RawPacketDetailModal
        packet={openPacket}
        channels={channels}
        onClose={() => setOpenPacket(null)}
      />
    </div>
  );
}

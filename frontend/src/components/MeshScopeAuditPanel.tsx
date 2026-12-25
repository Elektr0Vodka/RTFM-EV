/**
 * MeshScopeAuditPanel.tsx
 *
 * The "Scope audit" view of the Mesh Health page (plan 37): per repeater, the
 * regions it says it floods (its last stored region answer) next to the
 * regions of the transport-flood copies we heard it forward. Flags a declared
 * region that was never heard, a heard region that is not declared, and the
 * share of copies whose region is not in Known Regions.
 *
 * Read-only. Declared lists come only from region answers the user already
 * fetched (Regions pane, `region` CLI command, Discover Regions); nothing
 * here asks a repeater for anything.
 *
 * Rendered inside the MeshHealthView shell (header, tab pill, shared time
 * window, refresh); this panel returns only its content blocks.
 */

import { Badge } from './ui/badge';
import { useEffect, useRef, useState } from 'react';
import { useT, type TFn } from '../i18n';
import { api } from '../api';
import { type TimeWindow, relTime, StatTile } from './meshHealthShared';
import { fmtLoopStamp } from './MeshLoopsPanel';
import { Table, TableBody, TableCell, TableHeader, TableRow, TableScroll } from './ui/table';
import { Checkbox } from './ui/checkbox';

// ─── Types (mirror app/routers/analysis.py) ─────────────────────────────────

export type ScopeStatus = 'unknown' | 'no_traffic' | 'ok' | 'mismatch';

export interface ScopeDeclared {
  name: string;
  flood_allowed: boolean;
  is_home: boolean;
  copies: number;
  known: boolean;
}
export interface ScopeObserved {
  name: string;
  copies: number;
  packets: number;
  last_seen: number;
  declared: boolean;
  blocked: boolean;
}
export interface RepeaterScopeAudit {
  public_key: string;
  name: string | null;
  status: ScopeStatus;
  source: 'cli' | 'anon' | null;
  fetched_at: number | null;
  truncated: boolean;
  declared: ScopeDeclared[];
  observed: ScopeObserved[];
  copies: number;
  unknown_copies: number;
  unknown_share: number | null;
  last_seen: number | null;
  declared_not_seen: string[];
  seen_not_declared: string[];
  not_checkable: string[];
}
export interface ScopeAuditTotals {
  scanned_copies: number;
  attributed_copies: number;
  ambiguous_copies: number;
  unattributed_copies: number;
  wildcard_copies: number;
  missing_packet_copies: number;
}
export interface ScopeAuditResponse {
  start_ts: number;
  end_ts: number;
  min_hash: number;
  raw_since: number | null;
  known_regions: number;
  declared_repeaters: number;
  totals: ScopeAuditTotals;
  repeaters: RepeaterScopeAudit[];
}
export interface NodeScopeAuditResponse {
  start_ts: number;
  end_ts: number;
  min_hash: number;
  raw_since: number | null;
  known_regions: number;
  audit: RepeaterScopeAudit;
}

// ─── Shared bits (also used by the contact page section) ───────────────────

const STATUS_CLASSES: Record<ScopeStatus, string> = {
  mismatch: 'bg-warning/15 text-warning',
  ok: 'bg-success/15 text-success',
  no_traffic: 'bg-muted text-muted-foreground',
  unknown: 'bg-muted text-muted-foreground',
};

function statusLabel(status: ScopeStatus, t: TFn): string {
  if (status === 'mismatch') return t('scope_audit_status_mismatch');
  if (status === 'ok') return t('scope_audit_status_ok');
  if (status === 'no_traffic') return t('scope_audit_status_no_traffic');
  return t('scope_audit_status_unknown');
}

function statusHint(status: ScopeStatus, t: TFn): string {
  if (status === 'mismatch') return t('scope_audit_status_mismatch_hint');
  if (status === 'ok') return t('scope_audit_status_ok_hint');
  if (status === 'no_traffic') return t('scope_audit_status_no_traffic_hint');
  return t('scope_audit_status_unknown_hint');
}

export function ScopeStatusChip({ status }: { status: ScopeStatus }) {
  const t = useT();
  return (
    <Badge
      className={STATUS_CLASSES[status]}
      title={statusHint(status, t)}
      data-testid="scope-status"
    >
      {statusLabel(status, t)}
    </Badge>
  );
}

const CHIP = 'inline-block rounded px-1.5 py-0.5 text-tiny font-mono';

/** The declared list: heard, never heard, not checkable, or blocked. */
export function DeclaredChips({ audit }: { audit: RepeaterScopeAudit }) {
  const t = useT();
  if (audit.declared.length === 0) {
    return <span className="text-muted-foreground">{t('scope_audit_no_list')}</span>;
  }
  return (
    <span className="flex flex-wrap gap-1" data-testid="scope-declared">
      {audit.declared.map((d) => {
        let cls = 'bg-muted text-foreground';
        let title = t('scope_audit_declared_seen', { count: d.copies });
        if (d.name === '*') {
          cls = 'bg-muted text-muted-foreground';
          title = t('scope_audit_declared_wildcard');
        } else if (!d.flood_allowed) {
          cls = 'bg-muted text-muted-foreground line-through';
          title = t('scope_audit_declared_blocked');
        } else if (!d.known) {
          cls = 'border border-dashed border-border text-muted-foreground';
          title = t('scope_audit_declared_not_checkable');
        } else if (d.copies === 0) {
          cls = 'bg-warning/15 text-warning';
          title = t('scope_audit_declared_not_seen');
        }
        return (
          <span key={d.name} className={`${CHIP} ${cls}`} title={title}>
            {d.name}
            {d.is_home ? '^' : ''}
          </span>
        );
      })}
    </span>
  );
}

/** The regions heard from the repeater; red when it is not in its flood-allowed list. */
export function ObservedChips({ audit }: { audit: RepeaterScopeAudit }) {
  const t = useT();
  if (audit.observed.length === 0) {
    return <span className="text-muted-foreground">{t('scope_audit_none_heard')}</span>;
  }
  const checkDeclared = audit.status !== 'unknown';
  return (
    <span className="flex flex-wrap gap-1" data-testid="scope-observed">
      {audit.observed.map((o) => {
        const flagged = checkDeclared && !o.declared;
        const title = flagged
          ? o.blocked
            ? t('scope_audit_observed_blocked', { count: o.copies })
            : t('scope_audit_observed_not_declared', { count: o.copies })
          : t('scope_audit_observed_title', { count: o.copies, packets: o.packets });
        return (
          <span
            key={o.name}
            className={`${CHIP} ${flagged ? 'bg-destructive/15 text-destructive' : 'bg-muted text-foreground'}`}
            title={title}
          >
            {o.name}
            <span className="ml-1 opacity-70 tabular-nums">{o.copies}</span>
          </span>
        );
      })}
    </span>
  );
}

export function fmtShare(share: number | null): string {
  return share == null ? '-' : `${Math.round(share * 100)}%`;
}

export function sourceLabel(source: RepeaterScopeAudit['source'], t: TFn): string {
  if (source === 'anon') return t('scope_audit_source_anon');
  return t('scope_audit_source_cli');
}

// ─── Panel ──────────────────────────────────────────────────────────────────

interface Props {
  selectedWindow: TimeWindow;
  /** Incremented by the shell's refresh button to force a re-fetch. */
  refreshKey: number;
  /** Reports loading state up to the shell so the refresh spinner can reflect it. */
  onLoadingChange?: (loading: boolean) => void;
  /** Opens a contact's info page. */
  onOpenNode?: (publicKey: string, name: string | null) => void;
}

export function MeshScopeAuditPanel({
  selectedWindow,
  refreshKey,
  onLoadingChange,
  onOpenNode,
}: Props) {
  const t = useT();
  const [data, setData] = useState<ScopeAuditResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showUnknown, setShowUnknown] = useState(false);
  // One window end per window choice and refresh, so a re-render reuses the
  // server's one-minute cache.
  const windowEndRef = useRef<{ key: string; endTs: number } | null>(null);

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
      .getScopeAudit({ startTs, endTs }, controller.signal)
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
  }, [selectedWindow, refreshKey, t]);

  if (error) {
    return <div className="text-sm text-destructive">{error}</div>;
  }
  if (!data) {
    return <div className="text-sm text-muted-foreground">{t('mesh_health_loading')}</div>;
  }

  const mismatches = data.repeaters.filter((r) => r.status === 'mismatch').length;
  const unknownRows = data.repeaters.filter((r) => r.status === 'unknown');
  const listed = showUnknown
    ? data.repeaters
    : data.repeaters.filter((r) => r.status !== 'unknown');
  const unknownCopies = data.repeaters.reduce((sum, r) => sum + r.unknown_copies, 0);
  const unknownShare =
    data.totals.attributed_copies > 0 ? unknownCopies / data.totals.attributed_copies : null;

  return (
    <div className="space-y-6" data-testid="mesh-scope-audit-panel">
      <div data-slot="stat-strip" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label={t('scope_audit_tile_with_list')} value={data.declared_repeaters} />
        <StatTile label={t('scope_audit_status_mismatch')} value={mismatches} />
        <StatTile label={t('scope_audit_tile_copies')} value={data.totals.attributed_copies} />
        <StatTile label={t('scope_audit_tile_unknown_share')} value={fmtShare(unknownShare)} />
      </div>

      <p className="text-compact text-muted-foreground">{t('scope_audit_intro')}</p>
      <p className="text-compact text-muted-foreground">{t('scope_audit_sources')}</p>
      <p className="text-compact text-muted-foreground" data-testid="scope-audit-stored-note">
        {data.raw_since != null
          ? t('loop_finder_stored_note', { since: fmtLoopStamp(data.raw_since) })
          : t('loop_finder_stored_none')}
      </p>
      {data.known_regions === 0 && (
        <p className="text-compact text-warning" data-testid="scope-audit-no-known">
          {t('scope_audit_no_known_regions')}
        </p>
      )}
      <p className="text-tiny text-muted-foreground">
        {t('scope_audit_totals', {
          scanned: data.totals.scanned_copies,
          attributed: data.totals.attributed_copies,
          ambiguous: data.totals.ambiguous_copies,
          unattributed: data.totals.unattributed_copies,
        })}
      </p>

      {unknownRows.length > 0 && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <Checkbox
            size="sm"
            checked={showUnknown}
            onChange={(e) => setShowUnknown(e.target.checked)}
            data-testid="scope-audit-show-unknown"
          />
          {t('scope_audit_show_unknown', { count: unknownRows.length })}
        </label>
      )}

      {listed.length === 0 ? (
        <div className="text-sm text-muted-foreground" data-testid="scope-audit-empty">
          {data.declared_repeaters === 0 ? t('scope_audit_empty_no_lists') : t('scope_audit_empty')}
        </div>
      ) : (
        <TableScroll>
          <Table className="w-full text-xs" data-testid="scope-audit-table">
            <TableHeader>
              <TableRow className="text-left text-muted-foreground">
                <th className="py-1 pr-2">{t('scope_audit_col_repeater')}</th>
                <th className="py-1 pr-2">{t('scope_audit_col_status')}</th>
                <th className="py-1 pr-2">{t('scope_audit_col_declared')}</th>
                <th className="py-1 pr-2">{t('scope_audit_col_heard')}</th>
                <th className="py-1 px-2 text-right">{t('scope_audit_col_unknown')}</th>
                <th className="py-1 pl-2 text-right">{t('scope_audit_col_last_heard')}</th>
              </TableRow>
            </TableHeader>
            <TableBody>
              {listed.map((r) => (
                <TableRow key={r.public_key} className="border-t border-border/60 align-top">
                  <td className="py-1 pr-2">
                    {onOpenNode ? (
                      <button
                        type="button"
                        className="text-left hover:text-primary hover:underline"
                        onClick={() => onOpenNode(r.public_key, r.name)}
                      >
                        {r.name ?? r.public_key.slice(0, 12)}
                      </button>
                    ) : (
                      (r.name ?? r.public_key.slice(0, 12))
                    )}
                    {r.fetched_at != null && (
                      <div className="text-muted-foreground">
                        {t('scope_audit_list_from', {
                          when: fmtLoopStamp(r.fetched_at),
                          source: sourceLabel(r.source, t),
                        })}
                      </div>
                    )}
                  </td>
                  <td className="py-1 pr-2">
                    <ScopeStatusChip status={r.status} />
                  </td>
                  <td className="py-1 pr-2">
                    <DeclaredChips audit={r} />
                  </td>
                  <td className="py-1 pr-2">
                    <ObservedChips audit={r} />
                  </td>
                  <TableCell className="py-1 px-2 text-right tabular-nums">
                    {fmtShare(r.unknown_share)}
                  </TableCell>
                  <td className="py-1 pl-2 text-right">
                    {r.last_seen != null ? relTime(r.last_seen, t) : '-'}
                  </td>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableScroll>
      )}
      <p className="text-tiny text-muted-foreground">{t('scope_audit_legend')}</p>
    </div>
  );
}

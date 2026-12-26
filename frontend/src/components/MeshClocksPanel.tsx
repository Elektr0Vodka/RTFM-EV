/**
 * MeshClocksPanel.tsx
 *
 * Mesh Health "Clocks" tab: how far each node's clock is from the server, from
 * the newest advert of each node in the last 7 days. Passive, except for the
 * confirmed "Sync clocks" action on tracked repeaters.
 */

import { useEffect, useState } from 'react';

import { api, isAbortError } from '../api';
import { useT } from '../i18n';
import { clockOffsetText, type ClockState } from '../utils/clockOffset';
import { contactTypeLabel } from '../utils/contactTypeLabel';
import { ClockHistogram } from './ClockHistogram';
import { ClockSyncDialog, type ClockSyncTarget } from './ClockSyncDialog';
import { relTime, StatTile } from './meshHealthShared';
import { Button } from './ui/button';
import {
  SortableTableHead,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
  type TableSortDirection,
} from './ui/table';
import { ToggleChip } from './ui/toggle-chip';

export interface ClockReportNode {
  public_key: string;
  name: string | null;
  type: number;
  offset_seconds: number | null;
  last_advert: number | null;
  state: ClockState | null;
  clock_never_set: boolean;
  tracked: boolean;
  auto_sync: boolean;
}

export interface ClockReport {
  start_ts: number;
  in_sync_seconds: number;
  host_clock: 'ok' | 'disagrees' | 'unverified';
  nodes: ClockReportNode[];
}

const WINDOW_DAYS = 7;
const CONTACT_TYPE_REPEATER = 2;

type SortColumn = 'name' | 'type' | 'offset' | 'advert';

const nodeName = (node: ClockReportNode) => node.name || node.public_key.slice(0, 12);

function OffsetText({ node }: { node: ClockReportNode }) {
  const t = useT();
  if (node.offset_seconds === null || node.state === null) {
    return <span className="text-muted-foreground">{t('clocks_no_reading')}</span>;
  }
  const text = clockOffsetText(node.offset_seconds, node.state, t);
  if (node.clock_never_set) {
    return <span className="text-destructive">{t('clocks_never_set', { offset: text })}</span>;
  }
  const color = { behind: 'text-info', in_sync: 'text-success-text', ahead: 'text-warning' };
  return <span className={color[node.state]}>{text}</span>;
}

function NameCell({ node }: { node: ClockReportNode }) {
  return (
    <TableCell className="font-medium">
      {/* The row's click opens the node; the button makes it reachable by keyboard. */}
      <Button
        type="button"
        variant="link"
        size="inline"
        className="text-foreground"
        data-testid="clock-node-name"
      >
        {nodeName(node)}
      </Button>
    </TableCell>
  );
}

interface Props {
  refreshKey: number;
  onLoadingChange?: (loading: boolean) => void;
  /** Opens a contact's info page. */
  onOpenNode?: (publicKey: string, name: string | null) => void;
}

export function MeshClocksPanel({ refreshKey, onLoadingChange, onOpenNode }: Props) {
  const t = useT();
  const [data, setData] = useState<ClockReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [repeatersOnly, setRepeatersOnly] = useState(false);
  const [sort, setSort] = useState<{ column: SortColumn; dir: TableSortDirection }>({
    column: 'offset',
    dir: 'desc',
  });
  const [syncTargets, setSyncTargets] = useState<ClockSyncTarget[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const startTs = Math.floor(Date.now() / 1000) - WINDOW_DAYS * 86400;
    onLoadingChange?.(true);
    setError(null);
    api
      .getClockReport(startTs, controller.signal)
      .then((report) => {
        setData(report);
        onLoadingChange?.(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        setError(err instanceof Error ? err.message : t('mesh_health_error_failed_to_load'));
        onLoadingChange?.(false);
      });
    return () => controller.abort();
  }, [refreshKey, onLoadingChange, t]);

  if (error) return <div className="text-sm text-destructive">{error}</div>;
  if (!data) {
    return <div className="text-sm text-muted-foreground">{t('mesh_health_loading')}</div>;
  }

  const read = data.nodes.filter((n) => n.offset_seconds !== null);
  const inState = (state: ClockState) => read.filter((n) => n.state === state);
  const largest = (state: 'behind' | 'ahead') => {
    const offsets = inState(state).map((n) => Math.abs(n.offset_seconds ?? 0));
    if (offsets.length === 0) return undefined;
    const signed = state === 'ahead' ? Math.max(...offsets) : -Math.max(...offsets);
    return t('clocks_tile_largest', { offset: clockOffsetText(signed, state, t) });
  };

  const tracked = data.nodes.filter((n) => n.tracked);
  // Ahead cannot be set back and in sync needs nothing.
  const toSync = tracked.filter((n) => n.state === 'behind' || n.state === null);

  const sortValue = (n: ClockReportNode): number | string => {
    if (sort.column === 'name') return nodeName(n).toLowerCase();
    if (sort.column === 'type') return contactTypeLabel(n.type, t);
    if (sort.column === 'advert') return n.last_advert ?? 0;
    return Math.abs(n.offset_seconds ?? 0);
  };
  const others = data.nodes
    .filter((n) => !n.tracked && n.state !== null && n.state !== 'in_sync')
    .filter((n) => !repeatersOnly || n.type === CONTACT_TYPE_REPEATER)
    .sort((a, b) => {
      const x = sortValue(a);
      const y = sortValue(b);
      const order = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number);
      return sort.dir === 'asc' ? order : -order;
    });

  const sortHead = (column: SortColumn, label: string) => (
    <SortableTableHead
      sort={sort.column === column ? sort.dir : null}
      onSort={() =>
        setSort((prev) => ({
          column,
          dir:
            prev.column === column
              ? prev.dir === 'asc'
                ? 'desc'
                : 'asc'
              : column === 'name' || column === 'type'
                ? 'asc'
                : 'desc',
        }))
      }
    >
      {label}
      {sort.column === column && <span aria-hidden="true">{sort.dir === 'asc' ? ' ▲' : ' ▼'}</span>}
    </SortableTableHead>
  );

  const rowProps = (node: ClockReportNode) => ({
    className: 'cursor-pointer border-t border-border hover:bg-accent/40',
    onClick: () => onOpenNode?.(node.public_key, node.name),
  });

  return (
    <div className="space-y-4" data-testid="mesh-clocks-panel">
      <p className="text-compact text-muted-foreground">{t('clocks_intro')}</p>

      <div data-slot="stat-strip" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div data-testid="clock-tile-total">
          <StatTile
            label={t('clocks_tile_total')}
            value={read.length}
            sub={t('clocks_tile_total_sub', { count: WINDOW_DAYS })}
          />
        </div>
        <div data-testid="clock-tile-in_sync">
          <StatTile
            label={t('contact_clock_in_sync')}
            value={inState('in_sync').length}
            sub={t('clocks_tile_in_sync_sub', { count: data.in_sync_seconds / 60 })}
          />
        </div>
        <div data-testid="clock-tile-behind">
          <StatTile
            label={t('clocks_tile_behind')}
            value={inState('behind').length}
            sub={largest('behind')}
          />
        </div>
        <div data-testid="clock-tile-ahead">
          <StatTile
            label={t('clocks_tile_ahead')}
            value={inState('ahead').length}
            sub={largest('ahead')}
          />
        </div>
      </div>

      <ClockHistogram offsets={read.map((n) => n.offset_seconds ?? 0)} />

      <section className="rounded border border-border p-3" data-testid="clock-tracked-table">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-micro font-medium uppercase tracking-wide text-muted-foreground">
            {t('clocks_tracked_title', { count: tracked.length })}
          </h3>
          {tracked.length > 0 && (
            <Button
              type="button"
              size="sm"
              disabled={toSync.length === 0}
              title={toSync.length === 0 ? t('clocks_sync_none') : undefined}
              onClick={() =>
                setSyncTargets(toSync.map((n) => ({ public_key: n.public_key, name: nodeName(n) })))
              }
            >
              {t('clocks_sync_button')}
            </Button>
          )}
        </div>
        {tracked.length === 0 ? (
          <p className="mt-2 text-compact text-muted-foreground">{t('clocks_tracked_empty')}</p>
        ) : (
          <>
            <TableScroll outerClassName="mt-2">
              <Table>
                <TableHeader>
                  <TableRow className="text-left text-muted-foreground">
                    <TableHead>{t('clocks_col_node')}</TableHead>
                    <TableHead>{t('clocks_col_offset')}</TableHead>
                    <TableHead>{t('clocks_col_last_advert')}</TableHead>
                    <TableHead>{t('clocks_col_auto_set')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tracked.map((node) => (
                    <TableRow key={node.public_key} {...rowProps(node)}>
                      <NameCell node={node} />
                      <TableCell>
                        <OffsetText node={node} />
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {relTime(node.last_advert, t)}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {t(node.auto_sync ? 'clocks_on' : 'clocks_off')}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableScroll>
            <p className="mt-2 text-tiny text-muted-foreground">{t('clocks_sync_hint')}</p>
          </>
        )}
      </section>

      <section className="rounded border border-border p-3" data-testid="clock-others-table">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-micro font-medium uppercase tracking-wide text-muted-foreground">
            {t('clocks_others_title', { count: others.length })}
          </h3>
          <ToggleChip pressed={repeatersOnly} onClick={() => setRepeatersOnly((v) => !v)}>
            {t('clocks_repeaters_only')}
          </ToggleChip>
        </div>
        {others.length === 0 ? (
          <p className="mt-2 text-compact text-muted-foreground">{t('clocks_others_empty')}</p>
        ) : (
          <TableScroll outerClassName="mt-2">
            <Table>
              <TableHeader>
                <TableRow className="text-left text-muted-foreground">
                  {sortHead('name', t('clocks_col_node'))}
                  {sortHead('type', t('clocks_col_type'))}
                  {sortHead('offset', t('clocks_col_offset'))}
                  {sortHead('advert', t('clocks_col_last_advert'))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {others.map((node) => (
                  <TableRow key={node.public_key} {...rowProps(node)}>
                    <NameCell node={node} />
                    <TableCell className="text-muted-foreground">
                      {contactTypeLabel(node.type, t)}
                    </TableCell>
                    <TableCell>
                      <OffsetText node={node} />
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {relTime(node.last_advert, t)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableScroll>
        )}
      </section>

      {syncTargets && (
        <ClockSyncDialog
          targets={syncTargets}
          hostClock={data.host_clock}
          onClose={() => setSyncTargets(null)}
        />
      )}
    </div>
  );
}

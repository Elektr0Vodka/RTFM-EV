import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRight, Trash2, Trophy } from 'lucide-react';

import { api } from '../../api';
import { useDistanceUnit } from '../../contexts/DistanceUnitContext';
import { useT, type TFn } from '../../i18n';
import type {
  CompletedTrace,
  CompletedTraceHop,
  Contact,
  RadioConfig,
  RadioTraceNode,
  TraceRecord,
  TraceRecordBoard,
  TraceRecords,
} from '../../types';
import { formatDateTime } from '../../utils/dateTimeFormat';
import type { DistanceUnit } from '../../utils/distanceUnits';
import { formatDistance } from '../../utils/pathUtils';
import { getContactDisplayName } from '../../utils/pubkey';
import { formatSNR } from '../../utils/traceMapUtils';
import { Button } from '../ui/button';
import { useConfirm } from '../ui/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { EmptyState } from '../ui/empty-state';
import { Loading } from '../ui/loading';
import { toast } from '../ui/sonner';

const TraceRouteMap = lazy(() =>
  import('../TraceRouteMap').then((m) => ({ default: m.TraceRouteMap }))
);

const BOARDS: TraceRecordBoard[] = [
  'longest_distance',
  'farthest_node',
  'longest_leg',
  'most_hops',
  'weakest_link',
  'largest_loop',
];
/** Boards scored from positions, so their trace can always be drawn. */
const MAPPED_BOARDS: ReadonlySet<TraceRecordBoard> = new Set<TraceRecordBoard>([
  'longest_distance',
  'farthest_node',
  'longest_leg',
  'largest_loop',
]);

// A longer walk folds its middle hops away until asked for.
const MAX_CHIPS = 8;
const CHIPS_BEFORE_FOLD = 4;
const CHIPS_AFTER_FOLD = 2;

const KM2_PER_MI2 = 2.589988;

function formatDecimal(value: number, digits: number): string {
  return value.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** `formatDistance` cut into its number and its unit, which the card sets apart. */
function distanceParts(km: number, unit: DistanceUnit): [string, string] {
  const text = formatDistance(km, unit);
  const at = text.search(/[a-z]/i);
  return [text.slice(0, at).trim(), text.slice(at)];
}

function areaParts(km2: number, unit: DistanceUnit): [string, string] {
  const value = unit === 'imperial' ? km2 / KM2_PER_MI2 : km2;
  const digits = value >= 100 ? 0 : value >= 1 ? 1 : 3;
  return [formatDecimal(value, digits), unit === 'imperial' ? 'mi²' : 'km²'];
}

function valueParts(record: TraceRecord, unit: DistanceUnit, t: TFn): [string, string] {
  switch (record.board) {
    case 'longest_distance': {
      const [value, name] = distanceParts(record.value, unit);
      return [value, t('trace_records_unit_round_trip', { unit: name })];
    }
    case 'farthest_node': {
      const [value, name] = distanceParts(record.value, unit);
      return [value, t('trace_records_unit_from_you', { unit: name })];
    }
    case 'longest_leg':
      return distanceParts(record.value, unit);
    case 'most_hops':
      return [String(record.value), t('trace_records_unit_hops', { count: record.value })];
    case 'weakest_link':
      return [`${record.value > 0 ? '+' : ''}${formatDecimal(record.value, 1)}`, 'dB SNR'];
    case 'largest_loop': {
      const [value, name] = areaParts(record.value, unit);
      return [value, t('trace_records_unit_enclosed', { unit: name })];
    }
  }
}

/** SNR of a leg: what its receiving end reported. */
function legSnr(trace: CompletedTrace, leg: number): number | null {
  return leg < trace.hops.length ? trace.hops[leg].snr : trace.home_snr;
}

/** The part of the walk a record is about, as chips. */
function recordChips(
  record: TraceRecord,
  radioName: string,
  hopName: (hop: CompletedTraceHop) => string
): string[] {
  const walk = [radioName, ...record.trace.hops.map(hopName), radioName];
  if (record.leg !== null && record.leg !== undefined) {
    return walk.slice(record.leg, record.leg + 2);
  }
  if (record.hop !== null && record.hop !== undefined) return walk.slice(0, record.hop + 2);
  return walk;
}

function formatRecordDate(unixSeconds: number, withYear: boolean): string {
  return formatDateTime(unixSeconds * 1000, {
    ...(withYear ? { year: 'numeric' } : {}),
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function HopChips({ names }: { names: string[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const folded = !open && names.length > MAX_CHIPS;
  const hidden = names.length - CHIPS_BEFORE_FOLD - CHIPS_AFTER_FOLD;
  const chip = (name: string, index: number) => (
    <li key={index} className="flex min-w-0 max-w-full items-center gap-1">
      {index > 0 ? (
        <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
      ) : null}
      <span className="truncate rounded border border-border px-1.5 py-0.5 text-xs">{name}</span>
    </li>
  );
  return (
    <ol className="flex flex-wrap items-center gap-1">
      {folded ? (
        <>
          {names.slice(0, CHIPS_BEFORE_FOLD).map(chip)}
          <li className="flex items-center gap-1">
            <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
            <Button
              type="button"
              variant="outline"
              size="xs"
              aria-label={t('trace_records_show_hidden_hops', { count: hidden })}
              title={t('trace_records_show_hidden_hops', { count: hidden })}
              onClick={() => setOpen(true)}
            >
              ...
            </Button>
          </li>
          {names
            .slice(-CHIPS_AFTER_FOLD)
            .map((name, i) => chip(name, names.length - CHIPS_AFTER_FOLD + i))}
        </>
      ) : (
        names.map(chip)
      )}
    </ol>
  );
}

function RecordCard({
  board,
  record,
  chips,
  onShowMap,
  onDelete,
}: {
  board: TraceRecordBoard;
  record: TraceRecord | undefined;
  chips: string[];
  onShowMap: (record: TraceRecord) => void;
  onDelete: (record: TraceRecord) => void;
}) {
  const t = useT();
  const { distanceUnit } = useDistanceUnit();
  const title = t(`trace_records_board_${board}`);
  const titleId = `trace-record-${board}`;

  let body = <p className="text-xs text-muted-foreground">{t('trace_records_board_empty')}</p>;
  if (record) {
    const { trace } = record;
    const [value, unit] = valueParts(record, distanceUnit, t);
    const snr = record.leg !== null ? formatSNR(legSnr(trace, record.leg)) : null;
    const note = {
      longest_distance: t('trace_records_note_hops', { count: trace.hops.length }),
      farthest_node: chips[chips.length - 1],
      longest_leg: snr ? t('trace_records_note_leg_snr', { snr }) : null,
      most_hops: t('trace_records_note_no_repeat'),
      weakest_link: t('trace_records_note_leg', {
        leg: (record.leg ?? 0) + 1,
        total: trace.hops.length + 1,
      }),
      largest_loop: null,
    }[board];
    body = (
      <>
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-2xl font-semibold tabular-nums">{value}</span>
          <span className="text-sm text-muted-foreground">{unit}</span>
        </p>
        <HopChips key={trace.id} names={chips} />
        <div className="mt-auto flex min-h-8 items-center gap-2 text-xs text-muted-foreground">
          {note ? <span className="min-w-0 truncate">{note}</span> : null}
          {MAPPED_BOARDS.has(board) ? (
            <Button
              type="button"
              variant="link"
              size="inline"
              className="shrink-0"
              aria-label={t('trace_records_show_map_aria', { board: title })}
              onClick={() => onShowMap(record)}
            >
              {t('trace_records_show_map')}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="ml-auto h-8 w-8 shrink-0"
            aria-label={t('trace_records_delete_aria', { board: title })}
            title={t('trace_records_delete')}
            onClick={() => onDelete(record)}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </>
    );
  }

  return (
    <li
      aria-labelledby={titleId}
      className="flex min-w-0 flex-col gap-2 rounded-md border border-border bg-background p-3"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h4
          id={titleId}
          className="text-tiny font-semibold uppercase tracking-wide text-muted-foreground"
        >
          {title}
        </h4>
        {record ? (
          <time
            className="shrink-0 text-xs text-muted-foreground"
            dateTime={new Date(record.trace.completed_at * 1000).toISOString()}
            title={formatRecordDate(record.trace.completed_at, true)}
          >
            {formatRecordDate(
              record.trace.completed_at,
              new Date(record.trace.completed_at * 1000).getFullYear() !== new Date().getFullYear()
            )}
          </time>
        ) : null}
      </div>
      {body}
    </li>
  );
}

/** The whole trace on a map, at the positions it was scored with. */
function RecordMap({
  trace,
  radioName,
  hopName,
}: {
  trace: CompletedTrace;
  radioName: string;
  hopName: (hop: CompletedTraceHop) => string;
}) {
  const { nodes, places, home } = useMemo(() => {
    const radio = (snr: number | null): RadioTraceNode => ({
      role: 'local',
      public_key: trace.radio_public_key,
      name: radioName,
      observed_hash: null,
      snr,
    });
    return {
      nodes: [
        radio(null),
        ...trace.hops.map((hop): RadioTraceNode => ({
          role: hop.public_key ? 'repeater' : 'custom',
          public_key: hop.public_key,
          name: hopName(hop),
          observed_hash: hop.hash,
          snr: hop.snr,
        })),
        radio(trace.home_snr),
      ],
      places: trace.hops.flatMap((hop) =>
        hop.public_key ? [{ public_key: hop.public_key, lat: hop.lat, lon: hop.lon }] : []
      ),
      home:
        trace.radio_lat !== null && trace.radio_lon !== null
          ? { lat: trace.radio_lat, lon: trace.radio_lon }
          : null,
    };
  }, [trace, radioName, hopName]);
  return <TraceRouteMap nodes={nodes} contacts={places} config={home} height={360} />;
}

/**
 * Trace page, Records tab: the best completed trace on each board. Passive: it
 * reads and deletes stored traces and never sends one.
 */
export function TraceRecordsPanel({
  contacts,
  config,
}: {
  contacts: Contact[];
  config: RadioConfig | null;
}) {
  const t = useT();
  const confirm = useConfirm();
  const [data, setData] = useState<TraceRecords | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mapped, setMapped] = useState<TraceRecord | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.getTraceRecords());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const contactsByKey = useMemo(() => new Map(contacts.map((c) => [c.public_key, c])), [contacts]);
  const hopName = useCallback(
    (hop: CompletedTraceHop) => {
      if (!hop.public_key) return hop.hash?.toUpperCase() ?? t('trace_unknown_key');
      const contact = contactsByKey.get(hop.public_key);
      return getContactDisplayName(
        contact?.name ?? hop.name,
        hop.public_key,
        contact?.last_advert ?? null,
        contact?.nickname
      );
    },
    [contactsByKey, t]
  );
  const radioName = (trace: CompletedTrace) =>
    trace.radio_name || config?.name || t('trace_local_radio_default');

  const deleteTrace = async (record: TraceRecord) => {
    const ok = await confirm({
      description: t('trace_records_delete_confirm'),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.deleteCompletedTrace(record.trace.id);
    } catch (err) {
      toast.error(
        t('trace_records_delete_failed', {
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
    await load();
  };

  return (
    <div className="flex-1 p-4 lg:min-h-0 lg:overflow-y-auto">
      <section className="space-y-4 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold">{t('trace_records_heading')}</h3>
            <p className="text-sm text-muted-foreground">{t('trace_records_description')}</p>
          </div>
          {data ? (
            <span className="shrink-0 text-xs text-muted-foreground">
              {t('trace_records_scored', { count: data.trace_count })}
            </span>
          ) : null}
        </div>

        {error ? (
          <p className="text-sm text-destructive">{t('trace_records_load_failed', { error })}</p>
        ) : null}
        {!data && !error ? <Loading /> : null}
        {data && data.trace_count === 0 ? (
          <EmptyState
            icon={Trophy}
            title={t('trace_records_empty')}
            description={t('trace_records_empty_hint')}
          />
        ) : null}
        {data && data.trace_count > 0 ? (
          <>
            <ul className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {BOARDS.map((board) => {
                const record = data.records.find((entry) => entry.board === board);
                return (
                  <RecordCard
                    key={board}
                    board={board}
                    record={record}
                    chips={record ? recordChips(record, radioName(record.trace), hopName) : []}
                    onShowMap={setMapped}
                    onDelete={(entry) => void deleteTrace(entry)}
                  />
                );
              })}
            </ul>
            <div className="space-y-1 text-xs text-muted-foreground">
              <p>{t('trace_records_rule_positions', { count: data.unplaced_count })}</p>
              <p>{t('trace_records_rule_repeat', { count: data.repeated_link_count })}</p>
              <p>{t('trace_records_rule_sources')}</p>
            </div>
          </>
        ) : null}
      </section>

      <Dialog open={mapped !== null} onOpenChange={(open) => !open && setMapped(null)}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>
              {mapped ? t(`trace_records_board_${mapped.board}`) : t('trace_records_heading')}
            </DialogTitle>
            <DialogDescription>
              {mapped ? formatRecordDate(mapped.trace.completed_at, true) : null}
            </DialogDescription>
          </DialogHeader>
          {mapped ? (
            <Suspense fallback={<Loading />}>
              <RecordMap
                trace={mapped.trace}
                radioName={radioName(mapped.trace)}
                hopName={hopName}
              />
            </Suspense>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

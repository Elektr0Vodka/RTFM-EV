import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../../api';
import { useT } from '../../i18n';
import type { DeviceConfigHistoryEntry, DeviceConfigKind, PaneState } from '../../types';
import { formatDateTime } from '../../utils/dateTimeFormat';
import {
  buildConfigHistory,
  configListItems,
  diffConfigLists,
  formatConfigValue,
  type ConfigFieldChange,
  type ConfigListItem,
  type ConfigSnapshotView,
} from '../../utils/deviceConfigHistory';
import { RepeaterPane } from './repeaterPaneShared';
import { Button } from '../ui/button';

const KIND_TITLE_KEYS: Record<DeviceConfigKind, string> = {
  node_info: 'repeater_node_info_title',
  radio_settings: 'repeater_radio_settings_title',
  advert_intervals: 'repeater_advert_intervals_title',
  owner_info: 'repeater_owner_info_title',
  regions: 'repeater_regions_title',
  acl: 'repeater_config_history_kind_acl',
};

/** Snapshots shown per kind before "Show all". */
const COLLAPSED_COUNT = 5;

function snapshotTime(timestamp: number): string {
  return formatDateTime(new Date(timestamp * 1000), {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** A stored field: a list of regions or ACL entries has a line for each. */
function FieldValue({ field, value }: { field: string; value: unknown }) {
  const t = useT();
  const items = configListItems(field, value, t);
  if (!items || items.length === 0) {
    return <FieldLine field={field}>{formatConfigValue(items ? null : value)}</FieldLine>;
  }
  return (
    <FieldList field={field}>
      {items.map((item, i) => (
        <li key={i} style={{ paddingLeft: `${item.depth * 0.9}rem` }}>
          {item.name}{' '}
          <span className="font-sans text-muted-foreground">{item.details.join(' · ')}</span>
        </li>
      ))}
    </FieldList>
  );
}

/** What changed in a field. Of a list only the entries that are new, gone or different. */
function FieldChange({ change: { field, before, after } }: { change: ConfigFieldChange }) {
  const t = useT();
  const old = configListItems(field, before ?? [], t);
  const now = configListItems(field, after ?? [], t);
  if (!old || !now) {
    return (
      <FieldLine field={field}>
        <span className="text-destructive line-through">{formatConfigValue(before)}</span>
        {' → '}
        <span className="text-success">{formatConfigValue(after)}</span>
      </FieldLine>
    );
  }
  const changes = diffConfigLists(old, now);
  // The place of a region only counts when it moved.
  const text = (item: ConfigListItem, moved: boolean) =>
    [
      ...item.details,
      ...(moved && item.parent
        ? [t('repeater_config_history_region_under', { name: item.parent })]
        : []),
    ].join(' · ');
  return (
    <FieldList field={field}>
      {changes.length === 0 && (
        <li className="font-sans text-muted-foreground">
          {t('repeater_config_history_order_changed')}
        </li>
      )}
      {changes.map((change, i) => {
        const item = (change.after ?? change.before)!;
        const { before: was, after: is } = change;
        if (was && is) {
          const moved = was.parent !== is.parent;
          return (
            <li key={i}>
              {item.name}{' '}
              <span className="font-sans">
                <span className="text-destructive line-through">{text(was, moved)}</span>
                {' → '}
                <span className="text-success">{text(is, moved)}</span>
              </span>
            </li>
          );
        }
        return (
          <li key={i} className={is ? 'text-success' : 'text-destructive'}>
            <span className="font-sans">
              {t(is ? 'repeater_config_history_added' : 'repeater_config_history_removed')}
            </span>{' '}
            <span className={is ? undefined : 'line-through'}>{item.name}</span>{' '}
            <span className="font-sans">{text(item, false)}</span>
          </li>
        );
      })}
    </FieldList>
  );
}

function FieldLine({ field, children }: { field: string; children: ReactNode }) {
  return (
    <div>
      <span className="text-muted-foreground">{field}:</span> {children}
    </div>
  );
}

function FieldList({ field, children }: { field: string; children: ReactNode }) {
  return (
    <div>
      <span className="text-muted-foreground">{field}:</span>
      <ul className="space-y-0.5 pl-3">{children}</ul>
    </div>
  );
}

function SnapshotRow({ snapshot }: { snapshot: ConfigSnapshotView }) {
  const t = useT();
  const firstFields = Object.entries(snapshot.data);
  return (
    <li className="py-1.5 border-t border-border/60 first:border-t-0">
      <div className="text-xs text-muted-foreground">
        {snapshotTime(snapshot.timestamp)}
        {snapshot.changes === null && ` · ${t('repeater_config_history_first')}`}
      </div>
      <div className="mt-0.5 space-y-0.5 text-xs font-mono break-all">
        {snapshot.changes === null ? (
          firstFields.map(([field, value]) => (
            <FieldValue key={field} field={field} value={value} />
          ))
        ) : snapshot.changes.length === 0 ? (
          <div className="text-muted-foreground font-sans">
            {t('repeater_config_history_no_changes')}
          </div>
        ) : (
          snapshot.changes.map((c) => <FieldChange key={c.field} change={c} />)
        )}
      </div>
    </li>
  );
}

/**
 * Read-only history of the repeater dashboard panes (plan 14): stored snapshots
 * per pane, each diffed against the previous one. Reads
 * `GET /contacts/{key}/repeater/config-history` only (the room dashboard passes
 * `api.roomConfigHistory`); never touches the radio.
 * `reloadKey` changes when a pane fetch completes, so a new snapshot shows up.
 */
export function RepeaterConfigHistoryPane({
  publicKey,
  reloadKey,
  loadHistory = api.repeaterConfigHistory,
  noteKey = 'repeater_config_history_note',
}: {
  publicKey: string;
  reloadKey?: string;
  loadHistory?: (publicKey: string) => Promise<DeviceConfigHistoryEntry[]>;
  noteKey?: string;
}) {
  const t = useT();
  const [entries, setEntries] = useState<DeviceConfigHistoryEntry[] | null>(null);
  const [state, setState] = useState<PaneState>({ loading: false, attempt: 0, error: null });
  const [expanded, setExpanded] = useState<Set<DeviceConfigKind>>(new Set());

  const load = useCallback(async () => {
    setState({ loading: true, attempt: 1, error: null });
    try {
      const rows = await loadHistory(publicKey);
      setEntries(rows);
      setState({ loading: false, attempt: 0, error: null, fetched_at: Date.now() });
    } catch (err) {
      setState({
        loading: false,
        attempt: 0,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }, [publicKey, loadHistory]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const history = useMemo(() => buildConfigHistory(entries ?? []), [entries]);

  const toggle = (kind: DeviceConfigKind) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });

  return (
    <RepeaterPane
      title={t('repeater_config_history_title')}
      headerNote={t(noteKey)}
      state={state}
      onRefresh={() => void load()}
    >
      {entries !== null && history.length === 0 ? (
        <p className="text-sm text-muted-foreground italic">{t('repeater_config_history_empty')}</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {history.map(({ kind, snapshots }) => {
            const open = expanded.has(kind);
            const shown = open ? snapshots : snapshots.slice(0, COLLAPSED_COUNT);
            return (
              <div key={kind} data-testid={`config-history-${kind}`}>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t(KIND_TITLE_KEYS[kind])}
                </h4>
                <ul>
                  {shown.map((s, i) => (
                    <SnapshotRow key={`${s.timestamp}-${i}`} snapshot={s} />
                  ))}
                </ul>
                {snapshots.length > COLLAPSED_COUNT && (
                  <Button
                    variant="link"
                    size="inline"
                    type="button"
                    className="mt-1 text-xs"
                    onClick={() => toggle(kind)}
                  >
                    {open
                      ? t('repeater_config_history_show_less')
                      : t('repeater_config_history_show_all', { count: snapshots.length })}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </RepeaterPane>
  );
}

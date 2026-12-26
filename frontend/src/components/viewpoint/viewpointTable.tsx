/** What the lists of a viewpoint share: sorting by a column, and what an answer misses. */
import { useState, type ReactNode } from 'react';

import { useT, type TFn } from '../../i18n';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { errorText } from '../../utils/localizedError';
import { SortableTableHead, type TableSortDirection } from '../ui/table';

type Value = string | number | null;

/** Rows in the order of the chosen column; what has no value goes last either way. */
export function useColumnSort<Row, Column extends string>(
  values: Record<Column, (row: Row) => Value>,
  start: Column
) {
  const [sort, setSort] = useState<{ column: Column; dir: TableSortDirection }>({
    column: start,
    dir: 'desc',
  });
  const sorted = (rows: Row[]): Row[] => {
    const valueOf = values[sort.column];
    const { compare } = new Intl.Collator(undefined, { sensitivity: 'base' });
    return [...rows].sort((x, y) => {
      const [a, b] = [valueOf(x), valueOf(y)];
      if (a === null || b === null) return Number(a === null) - Number(b === null);
      const order = typeof a === 'string' ? compare(a, String(b)) : a - Number(b);
      return sort.dir === 'asc' ? order : -order;
    });
  };
  const head = (column: Column, label: ReactNode, title?: string) => (
    <SortableTableHead
      title={title}
      sort={sort.column === column ? sort.dir : null}
      onSort={() =>
        setSort({
          column,
          dir:
            sort.column === column
              ? sort.dir === 'asc'
                ? 'desc'
                : 'asc'
              : column === 'name'
                ? 'asc'
                : 'desc',
        })
      }
    >
      {label}
      {sort.column === column && <span aria-hidden="true">{sort.dir === 'asc' ? ' ▲' : ' ▼'}</span>}
    </SortableTableHead>
  );
  return { sorted, head };
}

const stamp = (seconds: number) =>
  formatDateTime(seconds * 1000, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

/** Packets are stored less long than the window: say from when there are any. */
export const sinceNote = (since: number, start: number, t: TFn) =>
  since > start && t('viewpoint_packets_since', { time: stamp(since) });

export function ViewpointNotes({
  error,
  notes,
}: {
  error?: unknown;
  notes: (string | false | null | undefined)[];
}) {
  const t = useT();
  return (
    <>
      {error != null && (
        <p className="text-xs text-destructive" role="alert">
          {errorText(error, t)}
        </p>
      )}
      {notes.filter(Boolean).map((note) => (
        <p key={note as string} className="text-xs text-muted-foreground" role="status">
          {note}
        </p>
      ))}
    </>
  );
}

import { memo, useEffect, useMemo, useRef, useState } from 'react';

import { cn } from '@/lib/utils';
import { useT, type TFn } from '../../i18n';
import type { Contact } from '../../types';
import { contactTypeLabel } from '../../utils/contactTypeLabel';
import { Button } from '../ui/button';
import { Table, TableBody, TableCell, TableHeader, TableRow, TableScroll } from '../ui/table';
import { useColumnSort } from '../viewpoint/viewpointTable';
import { meshNodes, type MeshNode, type ShownMesh } from './meshNodes';
import { formatRelativeTime, getSceneNodeLabel } from './shared';

/** Live changes with every packet; the list follows it this often. */
const LIVE_REFRESH_MS = 2000;

/** The latest value, but not more often than once per `ms`; 0 is always the latest. */
function useThrottled<T>(value: T, ms: number): T {
  const [shown, setShown] = useState(value);
  const lastRef = useRef(0);
  const latestRef = useRef(value);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    latestRef.current = value;
    if (!ms || timerRef.current) return;
    timerRef.current = setTimeout(
      () => {
        timerRef.current = null;
        lastRef.current = Date.now();
        setShown(latestRef.current);
      },
      Math.max(0, lastRef.current + ms - Date.now())
    );
  }, [value, ms]);
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
    },
    []
  );
  return ms ? shown : value;
}

function roleOf({ node, contact }: MeshNode, t: TFn): string {
  if (node.type === 'self') return t('common_you');
  if (contact?.type === 1) return t('node_type_companion');
  if (contact) return contactTypeLabel(contact.type, t);
  return t(node.type === 'repeater' ? 'common_repeater' : 'common_unknown');
}

const Row = memo(function Row({
  label,
  role,
  hops,
  neighbours,
  packets,
  heard,
  folded,
  active,
  id,
  onPick,
}: {
  label: string;
  role: string;
  hops: string;
  neighbours: number;
  packets: number;
  heard: string;
  folded: string | null;
  active: boolean;
  id: string;
  onPick: (id: string) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);
  return (
    <TableRow
      className={cn('border-t border-border/50', active && 'bg-accent text-accent-foreground')}
    >
      <TableCell className="min-w-32 max-w-40">
        <Button
          ref={ref}
          variant="link"
          size="inline"
          aria-pressed={active}
          onClick={() => onPick(id)}
          className="block w-full truncate whitespace-nowrap text-left text-foreground pointer-coarse:min-h-8"
        >
          {label}
        </Button>
        {folded && <span className="block text-tiny text-muted-foreground">{folded}</span>}
      </TableCell>
      <TableCell>{role}</TableCell>
      <TableCell className="text-right tabular-nums">{hops}</TableCell>
      <TableCell className="text-right tabular-nums">{neighbours}</TableCell>
      <TableCell className="text-right tabular-nums">{packets}</TableCell>
      <TableCell className="whitespace-nowrap">{heard}</TableCell>
    </TableRow>
  );
});

/** The graph as a table: the same nodes, for the keyboard, a screen reader and a phone. */
export function NodeList({
  shown,
  live,
  folded,
  contacts,
  activeId,
  onPick,
}: {
  shown: ShownMesh;
  live: boolean;
  folded: Map<string, string[]>;
  contacts: Contact[];
  activeId: string | null;
  onPick: (id: string) => void;
}) {
  const t = useT();
  const now = useThrottled(shown, live ? LIVE_REFRESH_MS : 0);
  const rows = useMemo(() => meshNodes(now, folded, contacts), [now, folded, contacts]);
  const names = useMemo(
    () => new Map(rows.map((row) => [row.id, getSceneNodeLabel(row.node)])),
    [rows]
  );
  const { sorted, head } = useColumnSort<
    MeshNode,
    'name' | 'role' | 'hops' | 'neighbours' | 'packets' | 'heard'
  >(
    {
      name: (row) => names.get(row.id)!,
      role: (row) => roleOf(row, t),
      hops: (row) => row.hops,
      neighbours: (row) => row.neighbours,
      packets: (row) => row.packets,
      heard: (row) => row.lastHeard,
    },
    'packets'
  );

  return (
    <TableScroll outerClassName="h-full" className="h-full overflow-y-auto">
      <Table>
        <caption className="px-2 py-1.5 text-left text-muted-foreground">
          {t('visualizer_list_caption', { nodes: rows.length, links: now.links.length })}
        </caption>
        <TableHeader className="sticky top-0 z-1 bg-background text-left [&_th]:whitespace-nowrap">
          <TableRow>
            {head('name', t('common_name'))}
            {head('role', t('visualizer_list_role'))}
            {head('hops', t('visualizer_list_hops'), t('visualizer_list_hops_title'))}
            {head('neighbours', t('visualizer_list_neighbours'))}
            {head('packets', t('visualizer_list_packets'), t('visualizer_list_packets_title'))}
            {head('heard', t('mesh_health_col_last_heard'))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {sorted(rows).map((row) => (
            <Row
              key={row.id}
              id={row.id}
              label={names.get(row.id)!}
              role={roleOf(row, t)}
              hops={row.hops === null ? '-' : String(row.hops)}
              neighbours={row.neighbours}
              packets={row.packets}
              heard={row.lastHeard === null ? '-' : formatRelativeTime(t, row.lastHeard)}
              folded={
                row.foldedInto &&
                t('visualizer_list_folded', {
                  name: names.get(row.foldedInto) ?? row.foldedInto.slice(0, 8),
                })
              }
              active={row.id === activeId}
              onPick={onPick}
            />
          ))}
        </TableBody>
      </Table>
    </TableScroll>
  );
}

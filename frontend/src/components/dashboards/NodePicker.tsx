import { useId, useState } from 'react';
import { cn } from '@/lib/utils';
import { useT } from '../../i18n';

/** Rows shown at once; the search narrows a long node list. */
export const PICKER_MAX_ROWS = 50;

/** What the picker needs of a node; contacts and SNMP nodes both fit. */
export interface PickableNode {
  public_key: string;
  name: string | null;
  /** Contact type (1 companion, 2 repeater, 3 room, 4 sensor), shown when known. */
  type?: number | null;
}

const TYPE_KEYS: Record<number, string> = {
  1: 'dashboards_entity_type_client',
  2: 'dashboards_entity_type_repeater',
  3: 'dashboards_entity_type_room',
  4: 'dashboards_entity_type_sensor',
};

function matches(node: PickableNode, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (node.name ?? '').toLowerCase().includes(q) || node.public_key.toLowerCase().startsWith(q);
}

const rowClass =
  'flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring';

/**
 * Pick one node by name or key prefix, for any dashboard card. A list of
 * buttons rather than a `<select>`: a stored key that is not in the list then
 * marks no row as chosen (a controlled select would show the first one).
 */
export function NodePicker<T extends PickableNode>({
  nodes,
  error = false,
  value,
  onChange,
  own,
  nameHint,
}: {
  /** `undefined` while loading. */
  nodes: T[] | undefined;
  /** Loading the list failed. */
  error?: boolean;
  /** Key of the chosen node, or null. */
  value: string | null;
  onChange: (node: T) => void;
  /** Adds an "Own radio" row above the list. */
  own?: { selected: boolean; onSelect: () => void };
  /**
   * Name the chosen node had when it was picked. When given, the search starts
   * with it, and a key that is not in the list gets a notice.
   */
  nameHint?: string;
}) {
  const t = useT();
  const searchId = useId();
  const [query, setQuery] = useState(() => (value ? (nameHint ?? '') : ''));
  const key = value?.toLowerCase() ?? null;
  const unknown =
    key !== null &&
    nameHint !== undefined &&
    nodes !== undefined &&
    !nodes.some((n) => n.public_key.toLowerCase() === key);

  const found = (nodes ?? [])
    .filter((n) => matches(n, query))
    .sort((a, b) => (a.name ?? a.public_key).localeCompare(b.name ?? b.public_key));
  const shown = found.slice(0, PICKER_MAX_ROWS);

  return (
    <div className="space-y-2">
      {own && (
        <button
          type="button"
          aria-pressed={own.selected}
          onClick={own.onSelect}
          className={cn(rowClass, 'border border-border', own.selected && 'bg-accent')}
        >
          {t('dashboards_entity_own_radio')}
        </button>
      )}
      {unknown && (
        <p className="text-sm text-warning">
          {t('dashboards_entity_unknown_node', { name: nameHint || '?' })}
        </p>
      )}
      <label htmlFor={searchId} className="text-sm font-medium">
        {t('dashboards_entity_search_nodes')}
      </label>
      <input
        id={searchId}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('dashboards_app_node_filter')}
        className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm"
      />
      {nodes === undefined ? (
        <p className="text-sm text-muted-foreground">
          {error ? t('dashboards_card_error') : t('common_loading')}
        </p>
      ) : nodes.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('dashboards_app_node_none')}</p>
      ) : (
        <ul className="max-h-48 space-y-0.5 overflow-y-auto rounded-md border border-border p-1">
          {shown.map((node) => {
            const selected = key !== null && node.public_key.toLowerCase() === key;
            const typeKey = node.type != null ? TYPE_KEYS[node.type] : undefined;
            return (
              <li key={node.public_key} data-testid="node-picker-option">
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onChange(node)}
                  className={cn(rowClass, selected && 'bg-accent')}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {node.name || node.public_key.slice(0, 12)}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {typeKey ? t(typeKey) : ''}
                  </span>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {node.public_key.slice(0, 8)}
                  </span>
                </button>
              </li>
            );
          })}
          {shown.length === 0 && (
            <li className="px-2 py-1 text-sm text-muted-foreground">
              {t('dashboards_entity_picker_none')}
            </li>
          )}
        </ul>
      )}
      {found.length > shown.length && (
        <p className="text-xs text-muted-foreground">
          {t('dashboards_entity_picker_more', { shown: shown.length, total: found.length })}
        </p>
      )}
    </div>
  );
}

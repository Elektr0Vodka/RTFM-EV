import { useId, useMemo, useState } from 'react';
import { useT } from '../../../../i18n';
import type { NodeRef } from './nodeRef';

/** Rows shown at once; the filter narrows a long contact list. */
const MAX_SHOWN = 200;

export interface PickableNode {
  public_key: string;
  name: string | null;
}

/**
 * Pick one node by name or key prefix. Local to app cards for now; a later
 * dedupe candidate with the entity cards' picker.
 */
export function NodePicker({
  nodes,
  value,
  onChange,
}: {
  nodes: PickableNode[];
  value: string | null;
  onChange: (ref: NodeRef) => void;
}) {
  const t = useT();
  const id = useId();
  const [filter, setFilter] = useState('');
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const sorted = [...nodes].sort((a, b) =>
      (a.name ?? a.public_key).localeCompare(b.name ?? b.public_key)
    );
    const hits = f
      ? sorted.filter(
          (n) =>
            (n.name ?? '').toLowerCase().includes(f) || n.public_key.toLowerCase().startsWith(f)
        )
      : sorted;
    return hits.slice(0, MAX_SHOWN);
  }, [nodes, filter]);
  const current = value ? nodes.find((n) => n.public_key === value) : undefined;

  return (
    <div className="space-y-1">
      <label htmlFor={`${id}-list`} className="text-sm font-medium">
        {t('dashboards_app_node_label')}
      </label>
      <input
        type="search"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder={t('dashboards_app_node_filter')}
        aria-label={t('dashboards_app_node_filter')}
        className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm"
      />
      <select
        id={`${id}-list`}
        size={8}
        value={current ? current.public_key : ''}
        onChange={(e) => {
          const node = nodes.find((n) => n.public_key === e.target.value);
          if (node) onChange({ public_key: node.public_key, name_hint: node.name ?? '' });
        }}
        className="w-full rounded-md border border-input bg-background px-2 py-1 text-sm"
      >
        {/* Holds the empty value: without it React marks the first node as chosen,
            and picking that node would then fire no change. */}
        <option value="" disabled>
          {t('dashboards_app_node_not_chosen')}
        </option>
        {shown.map((n) => (
          <option key={n.public_key} value={n.public_key}>
            {`${n.name ?? t('common_unknown')} (${n.public_key.slice(0, 8)})`}
          </option>
        ))}
      </select>
      {nodes.length === 0 && (
        <p className="text-xs text-muted-foreground">{t('dashboards_app_node_none')}</p>
      )}
    </div>
  );
}

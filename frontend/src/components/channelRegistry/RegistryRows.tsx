import { ChevronDown, ChevronUp, ChevronsUpDown, Edit2, Lock, Trash2 } from 'lucide-react';
import { type RegistryChannel } from '../../lib/channelManager';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { Checkbox } from '../ui/checkbox';
import {
  COL_TEMPLATE,
  type SortDir,
  type SortField,
  fmtDatetime,
  sourceBadge,
  statusBadge,
} from './registryViewUtils';
import { Button } from '../ui/button';

// ── Sort header component ─────────────────────────────────────────────────────

export function SortHeader({
  label,
  field,
  sortField,
  sortDir,
  onSort,
}: {
  label: string;
  field: SortField;
  sortField: SortField;
  sortDir: SortDir;
  onSort: (f: SortField) => void;
}) {
  const active = sortField === field;
  return (
    <button
      className={cn(
        'flex items-center gap-0.5 text-micro uppercase tracking-wider font-medium hover:text-foreground transition-colors select-none',
        active ? 'text-foreground' : 'text-muted-foreground'
      )}
      onClick={() => onSort(field)}
    >
      {label}
      {active ? (
        sortDir === 'asc' ? (
          <ChevronUp className="h-3 w-3" />
        ) : (
          <ChevronDown className="h-3 w-3" />
        )
      ) : (
        <ChevronsUpDown className="h-3 w-3 opacity-40" />
      )}
    </button>
  );
}

// ── Row component ─────────────────────────────────────────────────────────────

export function ChannelRow({
  entry,
  liveCount,
  selected,
  onToggleSelect,
  onEdit,
  onDelete,
}: {
  entry: RegistryChannel;
  liveCount: number;
  selected: boolean;
  onToggleSelect: (name: string) => void;
  onEdit: (e: RegistryChannel) => void;
  onDelete: (name: string) => void;
}) {
  const t = useT();
  return (
    <div
      className={cn(
        'grid gap-x-2 items-center px-3 py-2 hover:bg-accent/30 transition-colors group',
        selected && 'bg-accent/20'
      )}
      style={{ gridTemplateColumns: COL_TEMPLATE }}
    >
      <Checkbox
        size="sm"
        aria-label={t('a11y_select_item', { name: entry.channel })}
        checked={selected}
        onChange={() => onToggleSelect(entry.channel)}
        onClick={(e) => e.stopPropagation()}
      />
      <span className="font-medium text-sm truncate flex items-center gap-1" title={entry.channel}>
        {entry.private && (
          <Lock
            className="h-3 w-3 text-destructive shrink-0"
            aria-label={t('channel_registry_private_badge_aria')}
          />
        )}
        {entry.channel}
      </span>
      <span
        className="text-xs text-muted-foreground truncate"
        title={entry.subcategory ? `${entry.category} / ${entry.subcategory}` : entry.category}
      >
        {entry.category || '-'}
        {entry.subcategory && (
          <span className="text-muted-foreground/60"> / {entry.subcategory}</span>
        )}
      </span>
      <span className="text-xs text-muted-foreground truncate">{entry.country || '-'}</span>
      <span className="text-xs text-muted-foreground truncate">{entry.region || '-'}</span>
      <span className="text-xs text-muted-foreground truncate">
        {entry.language.length > 0 ? entry.language.join(', ') : '-'}
      </span>
      <span>{statusBadge(entry.status, t)}</span>
      <span>{sourceBadge(entry.source, t)}</span>
      <span className="text-xs text-muted-foreground tabular-nums">
        {fmtDatetime(entry.lastHeard, t)}
      </span>
      <span className="text-xs text-muted-foreground tabular-nums text-right">
        {liveCount > 0 ? liveCount : '-'}
      </span>
      <span className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:text-foreground"
          onClick={() => onEdit(entry)}
          title={t('channel_registry_edit_title')}
        >
          <Edit2 className="h-3 w-3" />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
          onClick={() => onDelete(entry.channel)}
          title={t('channel_registry_remove_title')}
        >
          <Trash2 className="h-3 w-3" />
        </Button>
      </span>
    </div>
  );
}

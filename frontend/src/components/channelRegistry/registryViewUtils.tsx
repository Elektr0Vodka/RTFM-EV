import { downloadBlob } from '../../utils/download';
import { type RegistryChannel } from '../../lib/channelManager';
import { type TFn } from '../../i18n';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { cn } from '@/lib/utils';

// ── Types ─────────────────────────────────────────────────────────────────────

export type SortField =
  | 'channel'
  | 'category'
  | 'status'
  | 'source'
  | 'lastHeard'
  | 'packets'
  | 'added'
  | 'country'
  | 'region';
export type SortDir = 'asc' | 'desc';

// ── Helpers ───────────────────────────────────────────────────────────────────

export function fmtDatetime(iso: string | null, t: TFn): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '-';
  const diffMs = Date.now() - d.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return t('channel_registry_just_now');
  if (diffMin < 60) return t('channel_registry_minutes_ago', { count: diffMin });
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return t('channel_registry_hours_ago', { count: diffH });
  const diffD = Math.floor(diffH / 24);
  if (diffD < 30) return t('channel_registry_days_ago', { count: diffD });
  return formatDateTime(d, { year: 'numeric', month: 'numeric', day: 'numeric' });
}

export const SOURCE_LABEL_KEYS: Record<RegistryChannel['source'], string> = {
  finder: 'channel_registry_source_finder_lc',
  manual: 'channel_registry_source_manual_lc',
  imported: 'channel_registry_source_imported_lc',
  radio: 'channel_registry_source_radio_lc',
  mention: 'channel_registry_source_mention_lc',
};

export const STATUS_LABEL_KEYS: Record<RegistryChannel['status'], string> = {
  active: 'channel_registry_status_active_lc',
  inactive: 'channel_registry_status_inactive_lc',
  dormant: 'channel_registry_status_dormant_lc',
  experimental: 'channel_registry_status_experimental_lc',
};

export function sourceBadge(source: RegistryChannel['source'], t: TFn) {
  const styles: Record<RegistryChannel['source'], string> = {
    finder: 'bg-primary/10 text-primary',
    manual: 'bg-muted text-muted-foreground',
    imported: 'bg-muted text-muted-foreground',
    radio: 'bg-blue-500/10 text-blue-600',
    mention: 'bg-accent text-accent-foreground',
  };
  return (
    <span
      className={cn('text-micro uppercase tracking-wider px-1.5 py-0.5 rounded', styles[source])}
      data-source={source}
    >
      {t(SOURCE_LABEL_KEYS[source])}
    </span>
  );
}

export function statusBadge(status: RegistryChannel['status'], t: TFn) {
  const styles: Record<RegistryChannel['status'], string> = {
    active: 'bg-green-500/10 text-green-600 cvd:bg-success/10 cvd:text-success',
    inactive: 'bg-muted text-muted-foreground',
    dormant: 'bg-yellow-500/10 text-yellow-600 cvd:bg-warning/10 cvd:text-warning',
    experimental: 'bg-blue-500/10 text-blue-600',
  };
  return (
    <span
      className={cn('text-micro uppercase tracking-wider px-1.5 py-0.5 rounded', styles[status])}
      data-status={status}
    >
      {t(STATUS_LABEL_KEYS[status])}
    </span>
  );
}

export function triggerDownload(content: string, filename: string): void {
  downloadBlob(new Blob([content], { type: 'application/json; charset=utf-8' }), filename);
}

export function parseCSV(s: string): string[] {
  return s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

/**
 * Merge geo scopes into an existing comma-separated scopes string.
 * Existing scopes are preserved; only geo scopes not already present are appended.
 */
export function mergeScopes(existingCsv: string, geoScopes: string[]): string {
  const existing = parseCSV(existingCsv);
  const existingLower = new Set(existing.map((s) => s.toLowerCase()));
  const toAdd = geoScopes.filter((s) => !existingLower.has(s.toLowerCase()));
  return [...existing, ...toAdd].join(', ');
}

// ── Sort logic ────────────────────────────────────────────────────────────────

export function sortRegistry(
  arr: RegistryChannel[],
  field: SortField,
  dir: SortDir
): RegistryChannel[] {
  const d = dir === 'asc' ? 1 : -1;
  return [...arr].sort((a, b) => {
    let cmp = 0;
    switch (field) {
      case 'channel':
        cmp = a.channel.localeCompare(b.channel, undefined, { sensitivity: 'base' });
        break;
      case 'category':
        cmp = (a.category || '').localeCompare(b.category || '', undefined, {
          sensitivity: 'base',
        });
        break;
      case 'status':
        cmp = a.status.localeCompare(b.status);
        break;
      case 'source':
        cmp = a.source.localeCompare(b.source);
        break;
      case 'lastHeard':
        cmp = (a.lastHeard || '').localeCompare(b.lastHeard || '');
        break;
      case 'packets':
        cmp = (a.packets ?? 0) - (b.packets ?? 0);
        break;
      case 'added':
        cmp = (a.added || '').localeCompare(b.added || '');
        break;
      case 'country':
        cmp = (a.country || '').localeCompare(b.country || '', undefined, { sensitivity: 'base' });
        break;
      case 'region':
        cmp = (a.region || '').localeCompare(b.region || '', undefined, { sensitivity: 'base' });
        break;
    }
    return cmp !== 0 ? d * cmp : a.channel.localeCompare(b.channel);
  });
}

// ── Add channel form state ─────────────────────────────────────────────────────

export interface AddFormState {
  channel: string;
  category: string;
  subcategory: string;
  region: string;
  language: string;
  country: string;
  notes: string;
  status: RegistryChannel['status'];
}

export const EMPTY_ADD_FORM: AddFormState = {
  channel: '',
  category: '',
  subcategory: '',
  region: '',
  language: '',
  country: '',
  notes: '',
  status: 'active',
};

// ── Grid columns (shared between header and rows) ─────────────────────────────

export const COL_TEMPLATE = '28px minmax(140px, 1fr) 130px 90px 80px 90px 80px 80px 60px 44px 52px';
// Fixed columns, the name column's minimum, gaps and row padding. Below this the
// table scrolls sideways inside its own box.
export const TABLE_MIN_WIDTH_CLASS = 'min-w-[920px]';

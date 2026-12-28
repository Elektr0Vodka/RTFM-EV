// Contacts page (Library): every contact in one table, with search, filters,
// sort, bulk actions, rename and export. Nothing here transmits over RF:
// trace, path discovery, telemetry and login stay on the contact info page.
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDown,
  ArrowUp,
  BookUser,
  Copy,
  Download,
  Link2,
  Pencil,
  ShieldBan,
  Star,
  Tags,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';

import { api } from '../../api';
import { useLocale, useT, type TFn } from '../../i18n';
import type {
  AppSettings,
  AppSettingsUpdate,
  Contact,
  ContactDeleteOptions,
  ContactGroup,
  RadioPolicy,
} from '../../types';
import { prefersReducedMotion } from '../../utils/a11y';
import { copyText } from '../../utils/clipboard';
import { contactMarks } from '../../utils/contactMarks';
import { runBulkInChunks, type BulkFailure, type BulkProgress } from '../../utils/contactsBulk';
import {
  buildContactRows,
  contactExportRecords,
  contactsToCsv,
  contactsToJson,
  DEFAULT_CONTACT_FILTERS,
  filterContactRows,
  sortContactRows,
  unmatchedBlocks,
  type ContactFilters,
  type ContactRow,
  type ContactSortField,
  type ContactStateFilter,
  type ContactTypeFilter,
  type SortDir,
} from '../../utils/contactsTable';
import { BLOCKED_VIEW_EVENT, takeBlockedViewRequest } from '../../utils/blockedViewNavigation';
import { downloadBlob } from '../../utils/download';
import { useListRailEnabled } from '../../utils/listRailPreference';
import { formatTime } from '../../utils/messageParser';
import { fileStamp } from '../../utils/timeStamp';
import { useThemeLayout } from '../../hooks/useThemeLayout';
import { useIsListRailScreen, useIsMobile } from '../../map/controls/breakpoints';
import { cn } from '@/lib/utils';
import { DEFAULT_DELETE_OPTIONS, DeleteScopeOptions } from '../DeleteScopeOptions';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { useConfirm } from '../ui/confirm-dialog';
import { Input } from '../ui/input';
import { ListRail } from '../ui/list-rail';
import { PageBody, PageHeader, PageShell } from '../ui/page';
import { Select } from '../ui/select';
import { toast } from '../ui/sonner';
import { ContactGroupsDialog } from './ContactGroupsDialog';
import { contactMarkText, typeLabel } from './contactMarkText';
import { ContactsMaintenanceDialog } from './ContactsMaintenance';
import { ContactRenameDialog } from './ContactRename';
import { withoutName } from '../../utils/meshNames';

const EMPTY_LIST: string[] = [];
const EMPTY_GROUPS: ContactGroup[] = [];
/** Keys per request in a bulk run: progress moves, no request gets huge. */
const BULK_CHUNK = 100;
const DELETE_CHUNK = 25;
const ROW_HEIGHT = 40;
/** Rows are windowed, so the MCEU themes' taller row cannot come from CSS. */
const ATLAS_ROW_HEIGHT = 60;
const CARD_HEIGHT = 84;
const BLOCKED_CARD_HEIGHT = 124;
// Fixed columns, so the virtual rows line up with the header.
const GRID_COLUMNS =
  '2.25rem minmax(12rem,1.6fr) 6rem 9.5rem 8.5rem 8.5rem 4rem 7rem 3rem 4.5rem minmax(8rem,1fr) 2.75rem';
// The blocked view: "Blocked by" with Unblock right after the name, so it is on
// screen without scrolling sideways, and no separate Blocked icon column.
const BLOCKED_GRID_COLUMNS =
  '2.25rem minmax(12rem,1.6fr) 14rem 6rem 9.5rem 8.5rem 8.5rem 4rem 7rem 3rem minmax(8rem,1fr) 2.75rem';

export interface ContactsViewProps {
  contacts: Contact[];
  appSettings: AppSettings | null;
  onSaveAppSettings: (update: AppSettingsUpdate) => Promise<void>;
  /** Single unblock from the blocked list (also reloads the hidden messages). */
  onToggleBlockedKey: (key: string) => Promise<void> | void;
  onToggleBlockedName: (name: string) => Promise<void> | void;
  /** After a bulk block/unblock: reload what blocking hides. */
  onVisibilityPolicyChanged: () => void;
  onContactsDeleted: (keys: string[]) => void;
  /** Refetch the contact list after a bulk run. */
  onRefreshContacts: () => Promise<unknown>;
  onOpenContact: (publicKey: string) => void;
  onAddContact: () => void;
  onImportLink: () => void;
}

function policyLabel(t: TFn, policy: RadioPolicy): string {
  if (policy === 'pinned') return t('contacts_page_policy_pinned');
  if (policy === 'excluded') return t('contacts_page_policy_excluded');
  return t('contacts_page_policy_auto');
}

interface BulkResult {
  label: string;
  total: number;
  failed: BulkFailure[];
  /** Names at the start of the run: a failed contact may be gone afterwards. */
  names: Map<string, string>;
}

/** The delete scope picker inside the confirm question; writes its choice to a ref. */
function DeleteConfirmBody({
  text,
  optionsRef,
}: {
  text: string;
  optionsRef: { current: ContactDeleteOptions };
}) {
  const [value, setValue] = useState<ContactDeleteOptions>(DEFAULT_DELETE_OPTIONS);
  return (
    <div className="space-y-3">
      <p>{text}</p>
      <DeleteScopeOptions
        value={value}
        onChange={(next) => {
          optionsRef.current = next;
          setValue(next);
        }}
      />
    </div>
  );
}

export function ContactsView({
  contacts,
  appSettings,
  onSaveAppSettings,
  onToggleBlockedKey,
  onToggleBlockedName,
  onVisibilityPolicyChanged,
  onContactsDeleted,
  onRefreshContacts,
  onOpenContact,
  onAddContact,
  onImportLink,
}: ContactsViewProps) {
  const t = useT();
  const confirm = useConfirm();
  const { locale } = useLocale();
  const isMobile = useIsMobile();
  const railWanted = useListRailEnabled();
  const railFits = useIsListRailScreen();
  const rowHeight = useThemeLayout() === 'atlas' ? ATLAS_ROW_HEIGHT : ROW_HEIGHT;
  const blockedKeys = appSettings?.blocked_keys ?? EMPTY_LIST;
  const blockedNames = appSettings?.blocked_names ?? EMPTY_LIST;
  const groups = appSettings?.contact_groups ?? EMPTY_GROUPS;

  const [filters, setFilters] = useState<ContactFilters>(DEFAULT_CONTACT_FILTERS);
  const [sortField, setSortField] = useState<ContactSortField>('last_heard');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [progress, setProgress] = useState<(BulkProgress & { label: string }) | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [renameRow, setRenameRow] = useState<ContactRow | null>(null);
  const [maintenanceOpen, setMaintenanceOpen] = useState(false);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const blockedToggleRef = useRef<HTMLButtonElement>(null);
  const busy = progress !== null;
  const showingBlocked = filters.state === 'blocked';
  const gridColumns = showingBlocked ? BLOCKED_GRID_COLUMNS : GRID_COLUMNS;

  const groupNames = useMemo(() => new Map(groups.map((g) => [g.id, g.name])), [groups]);
  const allRows = useMemo(
    () => buildContactRows(contacts, blockedKeys, blockedNames, groups),
    [contacts, blockedKeys, blockedNames, groups]
  );
  const rowByKey = useMemo(() => new Map(allRows.map((r) => [r.key, r])), [allRows]);
  const blockedCount = useMemo(() => allRows.filter((r) => r.blocked).length, [allRows]);
  const unmatched = useMemo(
    () => unmatchedBlocks(contacts, blockedKeys, blockedNames),
    [contacts, blockedKeys, blockedNames]
  );
  const unmatchedCount = unmatched.keys.length + unmatched.names.length;
  const rows = useMemo(
    () => sortContactRows(filterContactRows(allRows, filters), sortField, sortDir, groupNames),
    [allRows, filters, sortField, sortDir, groupNames]
  );

  // Drop selected keys whose contact is gone (deleted here or elsewhere).
  useEffect(() => {
    setSelected((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const key of prev) {
        if (rowByKey.has(key)) next.add(key);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [rowByKey]);

  // A group that was deleted or merged away no longer filters the list.
  useEffect(() => {
    setFilters((prev) =>
      prev.group === 'all' || prev.group === 'none' || groupNames.has(prev.group)
        ? prev
        : { ...prev, group: 'all' }
    );
  }, [groupNames]);

  // "Blocked (n)" elsewhere in the app leads here: the blocked list, with no
  // other filter narrowing what the count named.
  useEffect(() => {
    const showBlocked = () => {
      if (takeBlockedViewRequest()) setFilters({ ...DEFAULT_CONTACT_FILTERS, state: 'blocked' });
    };
    showBlocked();
    window.addEventListener(BLOCKED_VIEW_EVENT, showBlocked);
    return () => window.removeEventListener(BLOCKED_VIEW_EVENT, showBlocked);
  }, []);

  const selectedKeys = useMemo(() => [...selected], [selected]);
  const visibleSelected = rows.reduce((n, r) => n + (selected.has(r.key) ? 1 : 0), 0);
  const allVisibleSelected = rows.length > 0 && visibleSelected === rows.length;

  // The row whose box was clicked last: where a shift-click range starts.
  const rangeAnchorRef = useRef<string | null>(null);
  const toggleRow = (key: string, shiftKey: boolean) => {
    const anchor = rangeAnchorRef.current;
    rangeAnchorRef.current = key;
    const from = shiftKey ? rows.findIndex((r) => r.key === anchor) : -1;
    const to = rows.findIndex((r) => r.key === key);
    const range =
      from >= 0 && to >= 0
        ? rows.slice(Math.min(from, to), Math.max(from, to) + 1).map((r) => r.key)
        : [key];
    setSelected((prev) => {
      const next = new Set(prev);
      // The whole range takes the state the clicked box gets.
      const select = !prev.has(key);
      for (const k of range) {
        if (select) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  };
  const onRowCheckbox = (key: string) => (e: ChangeEvent<HTMLInputElement>) =>
    toggleRow(key, (e.nativeEvent as MouseEvent).shiftKey === true);

  const toggleAllVisible = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) rows.forEach((r) => next.delete(r.key));
      else rows.forEach((r) => next.add(r.key));
      return next;
    });
  };

  const handleSort = (field: ContactSortField) => {
    if (field === sortField) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'name' || field === 'key' || field === 'groups' ? 'asc' : 'desc');
    }
  };

  const setFilter = <K extends keyof ContactFilters>(key: K, value: ContactFilters[K]) =>
    setFilters((prev) => ({ ...prev, [key]: value }));

  // --- Bulk runs ---

  const finishRun = async (label: string, total: number, failed: BulkFailure[]) => {
    setProgress(null);
    const names = new Map(
      failed.map((f) => [f.key, rowByKey.get(f.key)?.label ?? f.key.slice(0, 12)])
    );
    setResult({ label, total, failed, names });
    if (failed.length === 0) {
      toast.success(t('contacts_page_bulk_done', { action: label, count: total }));
    } else {
      toast.warning(
        t('contacts_page_bulk_partial', { action: label, failed: failed.length, total })
      );
    }
    try {
      await onRefreshContacts();
    } catch {
      // The list catches up on the next reconnect or reload.
    }
  };

  const runChunked = async (
    label: string,
    keys: string[],
    chunk: number,
    fn: (chunk: string[]) => Promise<BulkFailure[]>
  ) => {
    setResult(null);
    setProgress({ label, done: 0, total: keys.length });
    const outcome = await runBulkInChunks(keys, chunk, fn, (p) => setProgress({ label, ...p }));
    await finishRun(label, outcome.total, outcome.failed);
  };

  const runSingle = async (label: string, keys: string[], fn: () => Promise<void>) => {
    setResult(null);
    setProgress({ label, done: 0, total: keys.length });
    let failed: BulkFailure[] = [];
    try {
      await fn();
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      failed = keys.map((key) => ({ key, error }));
    }
    await finishRun(label, keys.length, failed);
  };

  const bulkFavorite = async (favorite: boolean) => {
    const keys = selectedKeys;
    const label = favorite
      ? t('contacts_page_action_favorite')
      : t('contacts_page_action_unfavorite');
    if (favorite) {
      const ok = await confirm({
        title: t('contacts_page_confirm_favorite_title', { count: keys.length }),
        description: t('contacts_page_confirm_favorite_desc'),
        confirmLabel: label,
      });
      if (!ok) return;
    }
    await runChunked(label, keys, BULK_CHUNK, async (chunk) => {
      const r = await api.bulkSetFavorite(chunk, favorite);
      return r.failed.map((f) => ({ key: f.public_key, error: f.error }));
    });
  };

  const bulkPolicy = async (policy: RadioPolicy) => {
    const keys = selectedKeys;
    const label = t('contacts_page_action_policy', { policy: policyLabel(t, policy) });
    const ok = await confirm({
      title: t('contacts_page_confirm_policy_title', {
        count: keys.length,
        policy: policyLabel(t, policy),
      }),
      description: t(`contacts_page_confirm_policy_${policy}`),
      confirmLabel: t('contacts_page_apply'),
    });
    if (!ok) return;
    await runChunked(label, keys, BULK_CHUNK, async (chunk) => {
      const r = await api.bulkSetRadioPolicy(chunk, policy);
      return r.failed.map((f) => ({ key: f.public_key, error: f.error }));
    });
  };

  const bulkBlock = async (block: boolean) => {
    const keys = selectedKeys;
    const label = block ? t('contacts_page_action_block') : t('contacts_page_action_unblock');
    if (block) {
      const ok = await confirm({
        title: t('contacts_page_confirm_block_title', { count: keys.length }),
        description: t('contacts_page_confirm_block_desc'),
        confirmLabel: label,
        destructive: true,
      });
      if (!ok) return;
    }
    const keySet = new Set(keys);
    const update: AppSettingsUpdate = block
      ? { blocked_keys: [...new Set([...blockedKeys.map((k) => k.toLowerCase()), ...keys])] }
      : {
          blocked_keys: blockedKeys.filter((k) => !keySet.has(k.toLowerCase())),
          // A contact can also be blocked by its advertised name.
          // However the entry was saved: every entry that reads like the name.
          blocked_names: keys.reduce((names, k) => {
            const advertised = rowByKey.get(k)?.advertisedName;
            return advertised ? withoutName(names, advertised) : names;
          }, blockedNames),
        };
    await runSingle(label, keys, async () => {
      await onSaveAppSettings(update);
      onVisibilityPolicyChanged();
    });
  };

  /**
   * Lifts whatever blocks this one contact: its key, its name or both. Uses the
   * single-entry toggles: two quick unblocks as whole-list saves would undo
   * each other.
   */
  const unblockRow = async (row: ContactRow) => {
    // The row leaves the view with the block, and its button with it.
    blockedToggleRef.current?.focus();
    if (row.blockedBy === 'key' || row.blockedBy === 'both') await onToggleBlockedKey(row.key);
    if ((row.blockedBy === 'name' || row.blockedBy === 'both') && row.advertisedName) {
      await onToggleBlockedName(row.advertisedName);
    }
  };

  const bulkGroup = async (groupId: string, add: boolean) => {
    const group = groups.find((g) => g.id === groupId);
    if (!group) return;
    const keys = selectedKeys;
    const label = add
      ? t('contacts_page_action_group_add', { group: group.name })
      : t('contacts_page_action_group_remove', { group: group.name });
    const keySet = new Set(keys);
    const next = groups.map((g) => {
      if (g.id !== groupId) return g;
      const members = add
        ? [...new Set([...g.contact_keys, ...keys])]
        : g.contact_keys.filter((k) => !keySet.has(k.toLowerCase()));
      return { ...g, contact_keys: members };
    });
    await runSingle(label, keys, () => onSaveAppSettings({ contact_groups: next }));
  };

  const bulkDelete = async () => {
    const keys = selectedKeys;
    const optionsRef = { current: DEFAULT_DELETE_OPTIONS };
    const ok = await confirm({
      title: t('contacts_page_confirm_delete_title', { count: keys.length }),
      description: (
        <DeleteConfirmBody text={t('contacts_page_confirm_delete_desc')} optionsRef={optionsRef} />
      ),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (!ok) return;
    const options = optionsRef.current;
    await runChunked(t('contacts_page_action_delete'), keys, DELETE_CHUNK, async (chunk) => {
      const r = await api.bulkDeleteContacts(chunk, options);
      // The rows are gone from the app even when the radio kept its copy.
      onContactsDeleted(chunk);
      return r.radio_failures.map((f) => ({ key: f.public_key, error: f.error }));
    });
  };

  // --- Export ---

  const exportRows = (format: 'csv' | 'json') => {
    const source = selected.size > 0 ? rows.filter((r) => selected.has(r.key)) : rows;
    // Selected contacts hidden by the filter are exported too.
    const hidden =
      selected.size > 0 ? selectedKeys.filter((k) => !rows.some((r) => r.key === k)) : [];
    const exportList = [
      ...source,
      ...hidden.map((k) => rowByKey.get(k)).filter((r): r is ContactRow => !!r),
    ];
    const records = contactExportRecords(exportList, groupNames);
    const stamp = fileStamp(new Date());
    if (format === 'csv') {
      downloadBlob(
        new Blob([contactsToCsv(records)], { type: 'text/csv;charset=utf-8' }),
        `contacts_${stamp}.csv`
      );
    } else {
      downloadBlob(
        new Blob([contactsToJson(records, new Date())], { type: 'application/json' }),
        `contacts_${stamp}.json`
      );
    }
    toast.success(t('contacts_page_exported', { count: records.length }));
  };

  const copyKey = async (key: string) => {
    try {
      await copyText(key);
      toast.success(t('contacts_page_key_copied'));
    } catch {
      toast.error(t('contacts_page_key_copy_failed'));
    }
  };

  // --- List ---

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () =>
      isMobile ? (showingBlocked ? BLOCKED_CARD_HEIGHT : CARD_HEIGHT) : rowHeight,
    overscan: 12,
  });
  useEffect(() => {
    virtualizer.measure();
  }, [isMobile, showingBlocked, rowHeight, virtualizer]);

  // The jump rail: its marks come from the rows as shown, so they follow the
  // sort, every filter and the search.
  const buildRailMarks = useCallback(
    (max: number) =>
      contactMarks(rows, sortField, { max, now: new Date(), groupNames }).map((mark) => ({
        id: mark.id,
        start: mark.start,
        count: mark.count,
        label: contactMarkText(mark.label, t, locale),
        countLabel: t('contacts_rail_count', { count: mark.count }),
      })),
    [rows, sortField, groupNames, t, locale]
  );
  const jumpToRow = useCallback(
    (row: number) => {
      const list = scrollRef.current;
      const smooth = !prefersReducedMotion();
      if (list && smooth) {
        // The browser takes about as long for any distance. Over a thousand rows
        // that is faster than they can be drawn, so only the last two screens
        // of a long jump are scrolled.
        const near = 2 * list.clientHeight;
        const top = Math.min(row * rowHeight, list.scrollHeight - list.clientHeight);
        if (Math.abs(top - list.scrollTop) > near) {
          list.scrollTop = top > list.scrollTop ? top - near : top + near;
        }
      }
      virtualizer.scrollToIndex(row, { align: 'start', behavior: smooth ? 'smooth' : 'auto' });
    },
    [virtualizer, rowHeight]
  );

  const sortHeader = (field: ContactSortField, label: string, className?: string) => {
    const active = sortField === field;
    return (
      <div
        role="columnheader"
        aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
        className={cn('flex min-w-0 items-center', className)}
      >
        <button
          type="button"
          className="flex min-w-0 items-center gap-1 truncate text-left hover:text-foreground"
          onClick={() => handleSort(field)}
        >
          <span className="truncate">{label}</span>
          {active &&
            (sortDir === 'asc' ? (
              <ArrowUp className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : (
              <ArrowDown className="h-3 w-3 shrink-0" aria-hidden="true" />
            ))}
        </button>
      </div>
    );
  };

  const nameCell = (row: ContactRow) => {
    const nick = row.contact.nickname?.trim();
    return (
      <div className="min-w-0">
        <button
          type="button"
          data-slot="list-name"
          className="block max-w-full truncate text-left font-medium hover:underline"
          title={nick && row.advertisedName ? `${row.label} (${row.advertisedName})` : row.label}
          onClick={() => onOpenContact(row.contact.public_key)}
        >
          {row.label}
        </button>
        {nick && row.advertisedName && (
          <span data-slot="list-meta" className="block truncate text-xs text-muted-foreground">
            {t('contacts_page_advertised_as', { name: row.advertisedName })}
          </span>
        )}
      </div>
    );
  };

  const groupText = (row: ContactRow) =>
    row.groupIds
      .map((id) => groupNames.get(id))
      .filter(Boolean)
      .join(', ');

  const unblockButton = (row: ContactRow) => (
    <Button
      variant="outline"
      size="xs"
      type="button"
      className="shrink-0"
      disabled={busy}
      aria-label={t('contacts_page_unblock_row', { name: row.label })}
      title={
        row.blockedBy !== 'key' && row.advertisedName
          ? t('contacts_page_unblock_name_hint', { name: row.advertisedName })
          : undefined
      }
      onClick={() => void unblockRow(row)}
    >
      {t('settings_radioapp_unblock_button')}
    </Button>
  );

  const renderTableRow = (row: ContactRow) => {
    const c = row.contact;
    const lastHeard = row.lastHeard;
    return (
      <div
        role="row"
        data-slot="contact-row"
        aria-selected={selected.has(row.key)}
        className={cn(
          'grid h-full items-center gap-x-2 border-b border-border px-3 text-sm',
          selected.has(row.key) && 'bg-accent/60'
        )}
        style={{ gridTemplateColumns: gridColumns }}
      >
        <div role="cell">
          <Checkbox
            size="sm"
            className="touch-checkbox"
            checked={selected.has(row.key)}
            onChange={onRowCheckbox(row.key)}
            aria-label={t('contacts_page_select_row', { name: row.label })}
          />
        </div>
        <div role="cell" className="min-w-0">
          {nameCell(row)}
        </div>
        {showingBlocked && row.blockedBy && (
          <div role="cell" className="flex min-w-0 items-center justify-between gap-2">
            <span
              className="truncate text-xs"
              title={t(`contacts_page_blocked_by_${row.blockedBy}`)}
            >
              {t(`contacts_page_blocked_reason_${row.blockedBy}`)}
            </span>
            {unblockButton(row)}
          </div>
        )}
        <div role="cell" className="truncate text-muted-foreground">
          {typeLabel(t, c.type)}
        </div>
        <div role="cell" className="flex min-w-0 items-center gap-1">
          <span className="truncate font-mono text-xs" title={c.public_key}>
            {c.public_key.slice(0, 12)}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            className="shrink-0 text-muted-foreground hover:text-foreground"
            aria-label={t('contacts_page_copy_key', { name: row.label })}
            onClick={() => void copyKey(c.public_key)}
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
        <div role="cell" className="truncate text-xs text-muted-foreground">
          {lastHeard ? formatTime(lastHeard) : t('contacts_page_never')}
        </div>
        <div role="cell" className="truncate text-xs text-muted-foreground">
          {c.first_seen ? formatTime(c.first_seen) : '-'}
        </div>
        <div role="cell" className="text-xs tabular-nums">
          {row.hops ?? <span className="text-muted-foreground">{t('contacts_page_flood')}</span>}
        </div>
        <div role="cell" className="truncate text-xs">
          {c.on_radio ? t('contacts_page_on_radio_yes') : '-'}
          {c.radio_policy !== 'auto' && (
            <span className="ml-1 text-muted-foreground">({policyLabel(t, c.radio_policy)})</span>
          )}
        </div>
        <div role="cell">
          {c.favorite && (
            <Star
              className="h-4 w-4 fill-current text-primary"
              aria-label={t('contacts_page_col_favorite')}
            />
          )}
        </div>
        {!showingBlocked && (
          <div role="cell">
            {row.blockedBy && (
              <ShieldBan
                className="h-4 w-4 text-destructive"
                aria-label={t(`contacts_page_blocked_by_${row.blockedBy}`)}
              />
            )}
          </div>
        )}
        <div role="cell" className="truncate text-xs text-muted-foreground" title={groupText(row)}>
          {groupText(row)}
        </div>
        <div role="cell">
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            className="text-muted-foreground hover:text-foreground"
            aria-label={t('contacts_page_rename_row', { name: row.label })}
            onClick={() => setRenameRow(row)}
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </div>
    );
  };

  const renderCard = (row: ContactRow) => {
    const c = row.contact;
    const nick = c.nickname?.trim();
    return (
      <div
        role="row"
        data-slot="contact-row"
        aria-selected={selected.has(row.key)}
        className={cn(
          'flex h-full items-start gap-3 border-b border-border px-3 py-2',
          selected.has(row.key) && 'bg-accent/60'
        )}
      >
        <div role="cell" className="pt-1">
          <Checkbox
            className="touch-checkbox"
            checked={selected.has(row.key)}
            onChange={onRowCheckbox(row.key)}
            aria-label={t('contacts_page_select_row', { name: row.label })}
          />
        </div>
        <div role="cell" className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              data-slot="list-name"
              className="min-w-0 truncate text-left font-medium hover:underline"
              onClick={() => onOpenContact(c.public_key)}
            >
              {row.label}
            </button>
            {c.favorite && (
              <Star
                className="h-3.5 w-3.5 shrink-0 fill-current text-primary"
                aria-label={t('contacts_page_col_favorite')}
              />
            )}
            {row.blockedBy && !showingBlocked && (
              <ShieldBan
                className="h-3.5 w-3.5 shrink-0 text-destructive"
                aria-label={t(`contacts_page_blocked_by_${row.blockedBy}`)}
              />
            )}
          </div>
          <div data-slot="list-meta" className="truncate text-xs text-muted-foreground">
            {typeLabel(t, c.type)}
            {' · '}
            {nick && row.advertisedName
              ? t('contacts_page_advertised_as', { name: row.advertisedName })
              : c.public_key.slice(0, 12)}
          </div>
          <div data-slot="list-meta" className="truncate text-xs text-muted-foreground">
            {row.lastHeard ? formatTime(row.lastHeard) : t('contacts_page_never')}
            {' · '}
            {row.hops != null
              ? t('contacts_page_hops_count', { count: row.hops })
              : t('contacts_page_flood')}
            {c.on_radio && ` · ${t('contacts_page_on_radio_yes')}`}
            {groupText(row) && ` · ${groupText(row)}`}
          </div>
          {showingBlocked && row.blockedBy && (
            <div className="mt-1 flex min-w-0 items-center justify-between gap-2">
              <span className="truncate text-xs">
                {t(`contacts_page_blocked_by_${row.blockedBy}`)}
              </span>
              {unblockButton(row)}
            </div>
          )}
        </div>
        <div role="cell" className="flex shrink-0 flex-col">
          <button
            type="button"
            className="rounded p-2 text-muted-foreground hover:bg-accent pointer-coarse:flex pointer-coarse:h-11 pointer-coarse:w-11 pointer-coarse:items-center pointer-coarse:justify-center"
            aria-label={t('contacts_page_rename_row', { name: row.label })}
            onClick={() => setRenameRow(row)}
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  };

  const selectedCount = selected.size;
  const exportScope =
    selectedCount > 0
      ? t('contacts_page_export_selected', { count: selectedCount })
      : t('contacts_page_export_filtered', { count: rows.length });

  return (
    <PageShell data-testid="contacts-page">
      <PageHeader
        icon={BookUser}
        title={t('nav_contact_manager')}
        subtitle={t('contacts_page_subtitle')}
        subtitleHiddenOnMobile
        titleAddon={
          <span className="text-xs text-muted-foreground tabular-nums">
            {t('contacts_page_count', { shown: rows.length, total: allRows.length })}
          </span>
        }
        actions={
          <div className="touch-controls contents">
            <Button variant="outline" size="sm" onClick={onAddContact}>
              <UserPlus className="h-4 w-4 sm:mr-1.5" aria-hidden="true" />
              {/* Icon only on phones, so the actions fit on one row. */}
              <span className="sr-only sm:not-sr-only">{t('contacts_page_add')}</span>
            </Button>
            <Button variant="outline" size="sm" onClick={onImportLink}>
              <Link2 className="h-4 w-4 sm:mr-1.5" aria-hidden="true" />
              {/* Icon only on phones, so the actions fit on one row. */}
              <span className="sr-only sm:not-sr-only">{t('contacts_page_import_link')}</span>
            </Button>
            <Button variant="outline" size="sm" onClick={() => setMaintenanceOpen(true)}>
              <Wrench className="h-4 w-4 sm:mr-1.5" aria-hidden="true" />
              {/* Icon only on phones, so the actions fit on one row. */}
              <span className="sr-only sm:not-sr-only">
                {t('contacts_page_maintenance_button')}
              </span>
            </Button>
          </div>
        }
      >
        <div className="touch-controls flex flex-wrap items-center gap-2 pb-3">
          <Input
            type="search"
            className="h-9 w-full sm:w-64"
            value={filters.search}
            placeholder={t('contacts_page_search_placeholder')}
            aria-label={t('contacts_page_search_placeholder')}
            onChange={(e) => setFilter('search', e.target.value)}
          />
          {/* One row of filters on phones; the wrapper disappears from sm up. */}
          <div className="flex w-full gap-2 sm:contents">
            <Select
              fieldSize="sm"
              className="min-w-0 flex-1 sm:w-auto sm:flex-none"
              aria-label={t('contacts_page_filter_type')}
              value={String(filters.type)}
              onChange={(e) =>
                setFilter(
                  'type',
                  (e.target.value === 'all' ? 'all' : Number(e.target.value)) as ContactTypeFilter
                )
              }
            >
              <option value="all">{t('contacts_page_filter_type_all')}</option>
              {[1, 2, 3, 4, 0].map((type) => (
                <option key={type} value={type}>
                  {typeLabel(t, type)}
                </option>
              ))}
            </Select>
            <Select
              fieldSize="sm"
              className="min-w-0 flex-1 sm:w-auto sm:flex-none"
              aria-label={t('contacts_page_filter_state')}
              value={filters.state}
              onChange={(e) => setFilter('state', e.target.value as ContactStateFilter)}
            >
              {(
                [
                  'all',
                  'favorite',
                  'not-favorite',
                  'blocked',
                  'not-blocked',
                  'on-radio',
                  'not-on-radio',
                  'pinned',
                  'excluded',
                ] as const
              ).map((state) => (
                <option key={state} value={state}>
                  {t(`contacts_page_state_${state.replace(/-/g, '_')}`)}
                </option>
              ))}
            </Select>
            <Select
              fieldSize="sm"
              // A long group name must not stretch the toolbar.
              className="min-w-0 flex-1 sm:w-auto sm:max-w-[16rem] sm:flex-none"
              aria-label={t('contacts_page_filter_group')}
              value={filters.group}
              onChange={(e) => setFilter('group', e.target.value)}
            >
              <option value="all">{t('contacts_page_group_all')}</option>
              <option value="none">{t('contacts_page_group_none')}</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </div>
          <Button
            ref={blockedToggleRef}
            type="button"
            variant={showingBlocked ? 'default' : 'outline'}
            size="sm"
            aria-pressed={showingBlocked}
            onClick={() => setFilter('state', showingBlocked ? 'all' : 'blocked')}
          >
            <ShieldBan className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {t('contacts_page_blocked_toggle', { count: blockedCount })}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setGroupsOpen(true)}>
            <Tags className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {t('contacts_page_groups_button')}
          </Button>
          <div className="flex items-center gap-2 sm:ml-auto">
            <span className="text-xs text-muted-foreground">{exportScope}</span>
            <Button
              variant="outline"
              size="sm"
              disabled={rows.length === 0 && selectedCount === 0}
              onClick={() => exportRows('csv')}
            >
              <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
              CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={rows.length === 0 && selectedCount === 0}
              onClick={() => exportRows('json')}
            >
              <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
              JSON
            </Button>
          </div>
        </div>
      </PageHeader>

      {selectedCount > 0 && (
        <div
          className="touch-controls flex items-center gap-2 overflow-x-auto border-b border-border bg-muted/40 px-4 py-2 *:shrink-0 sm:flex-wrap"
          role="toolbar"
          aria-label={t('contacts_page_bulk_toolbar')}
        >
          <span className="text-sm font-medium">
            {t('contacts_page_selected', { count: selectedCount })}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void bulkFavorite(true)}
          >
            {t('contacts_page_action_favorite')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void bulkFavorite(false)}
          >
            {t('contacts_page_action_unfavorite')}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void bulkBlock(true)}>
            {t('contacts_page_action_block')}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void bulkBlock(false)}>
            {t('contacts_page_action_unblock')}
          </Button>
          {groups.length > 0 && (
            <>
              <Select
                fieldSize="sm"
                className="w-auto"
                disabled={busy}
                aria-label={t('contacts_page_group_add_label')}
                value=""
                onChange={(e) => e.target.value && void bulkGroup(e.target.value, true)}
              >
                <option value="">{t('contacts_page_group_add_label')}</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </Select>
              <Select
                fieldSize="sm"
                className="w-auto"
                disabled={busy}
                aria-label={t('contacts_page_group_remove_label')}
                value=""
                onChange={(e) => e.target.value && void bulkGroup(e.target.value, false)}
              >
                <option value="">{t('contacts_page_group_remove_label')}</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </Select>
            </>
          )}
          <Select
            fieldSize="sm"
            className="w-auto"
            disabled={busy}
            aria-label={t('contacts_page_policy_label')}
            value=""
            onChange={(e) => e.target.value && void bulkPolicy(e.target.value as RadioPolicy)}
          >
            <option value="">{t('contacts_page_policy_label')}</option>
            {(['auto', 'pinned', 'excluded'] as const).map((p) => (
              <option key={p} value={p}>
                {policyLabel(t, p)}
              </option>
            ))}
          </Select>
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => void bulkDelete()}>
            {t('common_delete')}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSelected(new Set())}>
            <X className="mr-1 h-4 w-4" aria-hidden="true" />
            {t('contacts_page_clear_selection')}
          </Button>
        </div>
      )}

      {showingBlocked && unmatchedCount > 0 && (
        <div className="touch-controls flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-muted/40 px-4 py-2 text-sm">
          <span>{t('contacts_page_blocked_unmatched', { count: unmatchedCount })}</span>
          <Button variant="outline" size="sm" onClick={() => setMaintenanceOpen(true)}>
            {t('contacts_page_blocked_unmatched_button')}
          </Button>
        </div>
      )}

      {progress && (
        <div className="border-b border-border px-4 py-2" role="status" aria-live="polite">
          <div className="mb-1 text-xs text-muted-foreground">
            {t('contacts_page_progress', {
              action: progress.label,
              done: progress.done,
              total: progress.total,
            })}
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded bg-muted">
            <div
              className="h-full bg-primary transition-[width]"
              style={{
                width: `${progress.total ? (progress.done / progress.total) * 100 : 100}%`,
              }}
            />
          </div>
        </div>
      )}

      {result && result.failed.length > 0 && (
        <div className="border-b border-border bg-destructive/10 px-4 py-2 text-sm" role="alert">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">
              {t('contacts_page_bulk_partial', {
                action: result.label,
                failed: result.failed.length,
                total: result.total,
              })}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label={t('common_close')}
              onClick={() => setResult(null)}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
          <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto text-xs">
            {result.failed.map((f) => (
              <li key={f.key}>
                <span className="font-medium">{result.names.get(f.key) ?? f.key.slice(0, 12)}</span>
                {': '}
                {f.error}
              </li>
            ))}
          </ul>
        </div>
      )}

      <PageBody padded={false} scroll={false} className="flex min-h-0">
        <div
          ref={scrollRef}
          data-slot="contact-list"
          className="min-h-0 min-w-0 flex-1 overflow-auto"
          role="table"
          aria-label={t('nav_contact_manager')}
          aria-rowcount={rows.length + 1}
        >
          <div className={cn(!isMobile && 'min-w-max')}>
            {isMobile ? (
              <div
                role="row"
                data-slot="contact-head"
                className="touch-controls sticky top-0 z-10 flex items-center gap-3 border-b border-border bg-background px-3 py-2 text-xs text-muted-foreground"
              >
                <div role="columnheader">
                  <Checkbox
                    className="touch-checkbox"
                    checked={
                      allVisibleSelected ? true : visibleSelected > 0 ? 'indeterminate' : false
                    }
                    onCheckedChange={toggleAllVisible}
                    aria-label={t('contacts_page_select_all', { count: rows.length })}
                  />
                </div>
                <div role="columnheader" className="flex-1">
                  {t('contacts_page_select_all', { count: rows.length })}
                </div>
                <Select
                  fieldSize="xs"
                  className="w-auto"
                  aria-label={t('contacts_page_sort_label')}
                  value={`${sortField}:${sortDir}`}
                  onChange={(e) => {
                    const [field, dir] = e.target.value.split(':');
                    setSortField(field as ContactSortField);
                    setSortDir(dir as SortDir);
                  }}
                >
                  {(
                    [
                      ['last_heard', 'desc'],
                      ['name', 'asc'],
                      ['first_heard', 'desc'],
                      ['hops', 'asc'],
                      ['type', 'asc'],
                    ] as const
                  ).map(([field, dir]) => (
                    <option key={field} value={`${field}:${dir}`}>
                      {t(`contacts_page_col_${field}`)}
                    </option>
                  ))}
                </Select>
              </div>
            ) : (
              <div
                role="row"
                data-slot="contact-head"
                className="sticky top-0 z-10 grid h-9 items-center gap-x-2 border-b border-border bg-background px-3 text-xs font-medium text-muted-foreground"
                style={{ gridTemplateColumns: gridColumns }}
              >
                <div role="columnheader">
                  <Checkbox
                    size="sm"
                    className="touch-checkbox"
                    checked={
                      allVisibleSelected ? true : visibleSelected > 0 ? 'indeterminate' : false
                    }
                    onCheckedChange={toggleAllVisible}
                    aria-label={t('contacts_page_select_all', { count: rows.length })}
                  />
                </div>
                {sortHeader('name', t('contacts_page_col_name'))}
                {showingBlocked && (
                  <div role="columnheader" className="truncate">
                    {t('contacts_page_col_blocked_by')}
                  </div>
                )}
                {sortHeader('type', t('contacts_page_col_type'))}
                {sortHeader('key', t('contacts_page_col_key'))}
                {sortHeader('last_heard', t('contacts_page_col_last_heard'))}
                {sortHeader('first_heard', t('contacts_page_col_first_heard'))}
                {sortHeader('hops', t('contacts_page_col_hops'))}
                {sortHeader('on_radio', t('contacts_page_col_on_radio'))}
                {sortHeader('favorite', t('contacts_page_col_favorite_short'))}
                {!showingBlocked && sortHeader('blocked', t('contacts_page_col_blocked'))}
                {sortHeader('groups', t('contacts_page_col_groups'))}
                <div role="columnheader" className="sr-only">
                  {t('contacts_page_col_actions')}
                </div>
              </div>
            )}

            {rows.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">
                {allRows.length === 0
                  ? t('contacts_page_empty')
                  : showingBlocked && blockedCount === 0
                    ? t('contacts_page_blocked_none')
                    : t('contacts_page_no_match')}
              </p>
            ) : (
              <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
                {virtualizer.getVirtualItems().map((item) => {
                  const row = rows[item.index];
                  if (!row) return null;
                  return (
                    <div
                      key={row.key}
                      className="absolute left-0 w-full"
                      style={{ top: item.start, height: item.size }}
                    >
                      {isMobile ? renderCard(row) : renderTableRow(row)}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        {railWanted && railFits && !isMobile && (
          <ListRail
            label={t('list_rail_nav')}
            scrollRef={scrollRef}
            totalRows={allRows.length}
            rowCount={rows.length}
            rowHeight={rowHeight}
            buildMarks={buildRailMarks}
            onJump={jumpToRow}
          />
        )}
      </PageBody>

      <ContactRenameDialog
        contact={renameRow?.contact ?? null}
        onClose={() => setRenameRow(null)}
        onSaved={onRefreshContacts}
      />
      <ContactGroupsDialog
        open={groupsOpen}
        onOpenChange={setGroupsOpen}
        groups={groups}
        onSave={(next) => onSaveAppSettings({ contact_groups: next })}
      />
      <ContactsMaintenanceDialog
        open={maintenanceOpen}
        onOpenChange={setMaintenanceOpen}
        contacts={contacts}
        blockedKeys={blockedKeys}
        blockedNames={blockedNames}
        onUnblockKey={(key) => void onToggleBlockedKey(key)}
        onUnblockName={(name) => void onToggleBlockedName(name)}
        onContactsDeleted={onContactsDeleted}
      />
    </PageShell>
  );
}

export default ContactsView;

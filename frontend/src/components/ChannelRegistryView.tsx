import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Globe,
  Hash,
  Library,
  ListPlus,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

import {
  addableRegistryChannelNames,
  addFromCatalog,
  addManualChannel,
  addMissingFromSync,
  applyChannelStats,
  loadRegistry,
  mergeImport,
  recordFinderDiscovery,
  registryNameForRadioChannel,
  registryNameKey,
  saveRegistry,
  seedFromRadioChannels,
  toProjectAFormat,
  updateChannel,
  type ChannelBulkStats,
  type RegistryChannel,
} from '../lib/channelManager';
import { api } from '../api';
import { useT } from '../i18n';
import { useConfirm } from './ui/confirm-dialog';
import type { CatalogChannel, Channel } from '../types';
import { CatalogChannelsDialog, countryDisplayName } from './CatalogChannelsDialog';
import { Button } from './ui/button';
import { PageHeader, PageShell } from './ui/page';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { cn } from '@/lib/utils';
import { Select } from './ui/select';
import { EmptyState } from './ui/empty-state';
import { Checkbox } from './ui/checkbox';
import {
  type AddFormState,
  COL_TEMPLATE,
  EMPTY_ADD_FORM,
  type SortDir,
  type SortField,
  TABLE_MIN_WIDTH_CLASS,
  parseCSV,
  sortRegistry,
  triggerDownload,
} from './channelRegistry/registryViewUtils';
import { ChannelRow, SortHeader } from './channelRegistry/RegistryRows';
import { AddChannelDialog } from './channelRegistry/AddChannelDialog';
import { EditChannelModal } from './channelRegistry/EditChannelModal';
import { findNameClashes } from '../utils/channelShare';

// ── Main component ────────────────────────────────────────────────────────────

export default function ChannelRegistryView({
  channels,
  channelStats,
  onAddToChannels,
  editChannelKey,
}: {
  channels?: Channel[];
  channelStats?: Record<string, ChannelBulkStats>;
  onAddToChannels?: (channelNames: string[]) => Promise<void>;
  /** Channel key whose entry opens in edit mode on arrival (added first if missing). */
  editChannelKey?: string;
}) {
  const t = useT();
  const confirm = useConfirm();
  const [registry, setRegistry] = useState<RegistryChannel[]>(() => {
    const stored = loadRegistry();
    if (!channels?.length) return stored;
    const { result, added } = seedFromRadioChannels(channels, stored);
    if (added > 0) saveRegistry(result);
    return added > 0 ? result : stored;
  });
  const [query, setQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<'' | RegistryChannel['status']>('');
  const [filterSource, setFilterSource] = useState<'' | RegistryChannel['source']>('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterSubcategory, setFilterSubcategory] = useState('');
  const [filterRegion, setFilterRegion] = useState('');
  const [filterScope, setFilterScope] = useState('');
  const [filterCountry, setFilterCountry] = useState('');
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [sortField, setSortField] = useState<SortField>('lastHeard');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [editingChannel, setEditingChannel] = useState<RegistryChannel | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [addForm, setAddForm] = useState<AddFormState>(EMPTY_ADD_FORM);
  const [addError, setAddError] = useState('');
  const [toast, setToast] = useState<{ msg: string; variant: 'ok' | 'err' | 'info' } | null>(null);
  const [addConfirmNames, setAddConfirmNames] = useState<string[] | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [syncLoading, setSyncLoading] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function showToast(msg: string, variant: 'ok' | 'err' | 'info' = 'info') {
    setToast({ msg, variant });
    setTimeout(() => setToast(null), 5000);
  }

  // Map: uppercase hex key → registry channel name (used to resolve DB stats).
  // Hashtag channels get a # prefix if missing; non-hashtag channels (e.g. "Public")
  // keep their original name so applyChannelStats can match the registry entry.
  const channelNameByKey = useMemo(() => {
    const m = new Map<string, string>();
    for (const ch of channels ?? []) {
      const name = ch.is_hashtag ? (ch.name.startsWith('#') ? ch.name : `#${ch.name}`) : ch.name;
      m.set(ch.key.toUpperCase(), name);
    }
    return m;
  }, [channels]);

  // ── Seed from radio channels ────────────────────────────────────────────────
  useEffect(() => {
    if (!channels?.length) return;
    setRegistry((current) => {
      const { result, added } = seedFromRadioChannels(channels, current);
      if (added > 0) saveRegistry(result);
      return added > 0 ? result : current;
    });
  }, [channels]);

  // ── Apply DB stats (count, first_at, last_at) to registry ───────────────────
  // Updates firstSeen, added (if unset), lastHeard, and packets from authoritative DB data.
  useEffect(() => {
    if (!channelStats || !Object.keys(channelStats).length) return;
    setRegistry((current) => {
      const { result, changed } = applyChannelStats(channelStats, channelNameByKey, current);
      if (changed > 0) saveRegistry(result);
      return changed > 0 ? result : current;
    });
  }, [channelStats, channelNameByKey]);

  // ── Derived ─────────────────────────────────────────────────────────────────
  const categoryOptions = useMemo(
    () => [...new Set(registry.map((e) => e.category).filter(Boolean))].sort(),
    [registry]
  );

  const regionOptions = useMemo(
    () => [...new Set(registry.map((e) => e.region).filter(Boolean))].sort(),
    [registry]
  );
  const countryOptions = useMemo(
    () => [...new Set(registry.map((e) => e.country).filter(Boolean))].sort(),
    [registry]
  );
  const scopeOptions = useMemo(
    () => [...new Set(registry.flatMap((e) => e.scopes))].sort(),
    [registry]
  );
  const subcategoryOptions = useMemo(() => {
    const base = filterCategory ? registry.filter((e) => e.category === filterCategory) : registry;
    return [...new Set(base.map((e) => e.subcategory).filter(Boolean))].sort();
  }, [registry, filterCategory]);

  // categoryMap: lowercase-category → Set<subcategory> - for datalist autocomplete
  const categoryMap = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const e of registry) {
      const key = e.category.toLowerCase();
      if (!key) continue;
      if (!m.has(key)) m.set(key, new Set());
      if (e.subcategory) m.get(key)!.add(e.subcategory);
    }
    return m;
  }, [registry]);

  // Live count: use packets field (kept in sync by applyChannelStats + handleChannelMessage)
  const getLiveCount = useCallback((entry: RegistryChannel): number => entry.packets, []);

  const sorted = useMemo(() => {
    let list = registry;
    if (query) {
      const q = query.toLowerCase();
      list = list.filter(
        (e) =>
          e.channel.toLowerCase().includes(q) ||
          e.category.toLowerCase().includes(q) ||
          e.subcategory.toLowerCase().includes(q) ||
          e.notes.toLowerCase().includes(q) ||
          e.country.toLowerCase().includes(q) ||
          e.region.toLowerCase().includes(q) ||
          e.tags.some((t) => t.toLowerCase().includes(q)) ||
          e.scopes.some((s) => s.toLowerCase().includes(q))
      );
    }
    if (filterStatus) list = list.filter((e) => e.status === filterStatus);
    if (filterSource) list = list.filter((e) => e.source === filterSource);
    if (filterCategory) list = list.filter((e) => e.category === filterCategory);
    if (filterSubcategory) list = list.filter((e) => e.subcategory === filterSubcategory);
    if (filterRegion) list = list.filter((e) => e.region === filterRegion);
    if (filterScope) list = list.filter((e) => e.scopes.includes(filterScope));
    if (filterCountry) list = list.filter((e) => e.country === filterCountry);
    return sortRegistry(list, sortField, sortDir);
  }, [
    registry,
    query,
    filterStatus,
    filterSource,
    filterCategory,
    filterSubcategory,
    filterRegion,
    filterScope,
    filterCountry,
    sortField,
    sortDir,
  ]);

  const activeFilters =
    [
      filterStatus,
      filterSource,
      filterCategory,
      filterSubcategory,
      filterRegion,
      filterScope,
      filterCountry,
    ].filter(Boolean).length + (query ? 1 : 0);

  // ── Sort handler ─────────────────────────────────────────────────────────────
  function handleSort(field: SortField) {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  }

  // ── Selection ────────────────────────────────────────────────────────────────
  function toggleSelect(name: string) {
    setSelection((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  const allSortedSelected = sorted.length > 0 && sorted.every((e) => selection.has(e.channel));
  const someSortedSelected = sorted.some((e) => selection.has(e.channel));

  function toggleSelectAll() {
    if (allSortedSelected) {
      setSelection((prev) => {
        const next = new Set(prev);
        sorted.forEach((e) => next.delete(e.channel));
        return next;
      });
    } else {
      setSelection((prev) => {
        const next = new Set(prev);
        sorted.forEach((e) => next.add(e.channel));
        return next;
      });
    }
  }

  function buildKeyByName() {
    const m = new Map<string, string>();
    for (const [hexKey, name] of channelNameByKey) {
      m.set(registryNameKey(name), hexKey);
    }
    return m;
  }

  // ── Mutations ───────────────────────────────────────────────────────────────
  const registryRef = useRef(registry);
  registryRef.current = registry;

  const persist = useCallback((next: RegistryChannel[]) => {
    setRegistry(next);
    saveRegistry(next);
  }, []);

  // ── Open a channel's entry in edit mode (channel header / info pane shortcut) ─
  // Handled once per key; waits until the channel list contains the key.
  const handledEditKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!editChannelKey || handledEditKeyRef.current === editChannelKey) return;
    const ch = channels?.find((c) => c.key.toUpperCase() === editChannelKey.toUpperCase());
    if (!ch) return;
    handledEditKeyRef.current = editChannelKey;
    const { result, added } = seedFromRadioChannels([ch], registry);
    if (added > 0) persist(result);
    const name = registryNameForRadioChannel(ch);
    const target = result.find((e) => registryNameKey(e.channel) === name);
    if (target) setEditingChannel(target);
  }, [editChannelKey, channels, registry, persist]);

  function handleEditSave(channelName: string, patch: Partial<RegistryChannel>) {
    persist(updateChannel(channelName, patch, registry));
  }

  async function handleDelete(channelName: string) {
    const ok = await confirm({
      description: t('channel_registry_confirm_delete', { name: channelName }),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (!ok) return;
    // The registry can change while the question is open (a sync, an import).
    persist(registryRef.current.filter((e) => e.channel !== channelName));
  }

  function handleAdd() {
    const name = addForm.channel.trim();
    if (!name) {
      setAddError(t('channel_registry_channel_name_required_error'));
      return;
    }
    const next = addManualChannel(
      name,
      {
        category: addForm.category,
        subcategory: addForm.subcategory,
        region: addForm.region,
        language: parseCSV(addForm.language.toUpperCase()),
        country: addForm.country,
        notes: addForm.notes,
        status: addForm.status,
      },
      registry
    );
    persist(next);
    setAddForm(EMPTY_ADD_FORM);
    setAddError('');
    setShowAddForm(false);
  }

  function handleExport() {
    const base = selection.size > 0 ? registry.filter((e) => selection.has(e.channel)) : sorted;
    // Never export private-flagged channels
    const rows = base.filter((e) => !e.private);
    const date = new Date().toISOString().slice(0, 10);
    triggerDownload(JSON.stringify(rows, null, 2), `meshcore_registry_${date}.json`);
  }

  function handleExportProjectA() {
    const base = selection.size > 0 ? registry.filter((e) => selection.has(e.channel)) : sorted;
    const rows = base.filter((e) => !e.private);
    const date = new Date().toISOString().slice(0, 10);
    triggerDownload(
      JSON.stringify(toProjectAFormat(rows, buildKeyByName()), null, 2),
      `channels_${date}.json`
    );
  }

  function handleAddToChannels() {
    if (!onAddToChannels || selection.size === 0) return;
    const base = registry.filter((e) => selection.has(e.channel));
    const names = addableRegistryChannelNames(base);
    if (names.length === 0) {
      showToast(t('channel_registry_add_to_channels_none'), 'info');
      return;
    }
    setAddConfirmNames(names);
  }

  async function confirmAddToChannels() {
    if (!onAddToChannels || !addConfirmNames) return;
    const names = addConfirmNames;
    setAddConfirmNames(null);
    try {
      await onAddToChannels(names);
    } catch {
      showToast(t('channel_registry_add_to_channels_error'), 'err');
    }
  }

  // Names of currently-selected channels that still exist in the registry. Uses the full
  // registry (not the filtered view) so the confirm list matches exactly what gets deleted.
  const selectedNames = useMemo(
    () => registry.filter((e) => selection.has(e.channel)).map((e) => e.channel),
    [registry, selection]
  );

  function confirmDeleteSelected() {
    const count = selection.size;
    if (count === 0) return;
    persist(registry.filter((e) => !selection.has(e.channel)));
    setSelection(new Set());
    setShowDeleteConfirm(false);
    showToast(t('channel_registry_delete_result', { count }), 'ok');
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target?.result as string);
        const incoming = Array.isArray(parsed) ? parsed : [parsed];
        const { result, added, updated } = mergeImport(incoming, registry);
        persist(result);
        showToast(t('channel_registry_import_result', { added, updated }), 'ok');
      } catch {
        showToast(t('channel_registry_import_invalid_json'), 'err');
      }
    };
    reader.readAsText(file);
  }

  async function handleSync() {
    setSyncLoading(true);
    try {
      const data = await api.syncRegistry();
      if (!Array.isArray(data?.channels))
        throw new Error(t('channel_registry_unexpected_response'));
      const { result, added } = addMissingFromSync(data.channels, registry);
      if (added > 0) {
        persist(result);
      }
      showToast(
        added > 0
          ? t('channel_registry_sync_result', { count: added })
          : t('channel_registry_already_up_to_date'),
        added > 0 ? 'ok' : 'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('channel_registry_sync_failed'), 'err');
    } finally {
      setSyncLoading(false);
    }
  }

  // ── Community catalog ──────────────────────────────────────────────────────
  const registryNameSet = useMemo(
    () => new Set(registry.map((e) => registryNameKey(e.channel))),
    [registry]
  );
  const channelKeySet = useMemo(
    () => new Set((channels ?? []).map((c) => c.key.toUpperCase())),
    [channels]
  );

  function handleCatalogAddToRegistry(picks: CatalogChannel[], countryCode: string) {
    // English country name, matching what the Dutch geo auto-fill writes.
    const { result, added } = addFromCatalog(
      picks,
      countryCode ? countryDisplayName(countryCode, 'en') : '',
      registry
    );
    if (added > 0) persist(result);
    showToast(
      added > 0
        ? t('catalog_added_result', { count: added })
        : t('channel_registry_already_up_to_date'),
      added > 0 ? 'ok' : 'info'
    );
  }

  // Existing paths only: bulk-hashtag for hashtag channels, POST /channels with
  // the catalog key for keyed ones. Both store the channel in the app; nothing
  // is sent to the radio here.
  async function handleCatalogAddToChannels(picks: CatalogChannel[]) {
    const missing = picks.filter((p) => !channelKeySet.has(p.key));
    // A catalog can name a channel the user already has, with another key:
    // adding it makes a second channel of that name. Ask first.
    const clashes = findNameClashes(missing, channels ?? []);
    if (clashes.length > 0) {
      const ok = await confirm({
        title: t('channel_link_confirm_title_clash'),
        description: t('channel_import_name_clash', { names: clashes.join(', ') }),
        confirmLabel: t('channel_import_add_anyway'),
        destructive: true,
      });
      if (!ok) {
        // The list entries are there; the channels themselves were not added.
        showToast(t('channel_import_not_added'), 'info');
        return;
      }
    }
    const hashtagNames = missing.filter((p) => p.hashtag).map((p) => p.name);
    const keyed = missing.filter((p) => !p.hashtag);
    for (const p of keyed) {
      await api.createChannel(p.name, p.key);
    }
    if (hashtagNames.length > 0 && onAddToChannels) await onAddToChannels(hashtagNames);
  }

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <PageShell className="channel-registry">
      <PageHeader
        icon={Library}
        title={t('channel_registry_title')}
        titleAddon={
          <span className="shrink-0 text-xs font-normal text-muted-foreground">
            {t('channel_registry_channel_count', { count: registry.length })}
          </span>
        }
        actions={
          <div className="touch-controls contents">
            <Button
              variant="outline"
              size="xs"
              onClick={() => fileInputRef.current?.click()}
              title={t('channel_registry_import_title')}
            >
              <Upload className="h-3.5 w-3.5 mr-1" />
              {t('channel_import')}
            </Button>
            <Button
              variant="outline"
              size="xs"
              onClick={() => void handleSync()}
              disabled={syncLoading}
              title={t('channel_registry_sync_title')}
            >
              {syncLoading ? (
                <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 mr-1" />
              )}
              {t('channel_registry_sync')}
            </Button>
            <Button
              variant="outline"
              size="xs"
              onClick={() => setShowCatalog(true)}
              title={t('catalog_open_title')}
            >
              <Globe className="h-3.5 w-3.5 mr-1" />
              {t('catalog_open_button')}
            </Button>
            <Button
              variant="outline"
              size="xs"
              onClick={handleExport}
              disabled={registry.length === 0}
              title={
                selection.size > 0
                  ? t('channel_registry_export_title_selected', { count: selection.size })
                  : sorted.length < registry.length
                    ? t('channel_registry_export_title_filtered', { count: sorted.length })
                    : t('channel_registry_export_title_all')
              }
            >
              <Download className="h-3.5 w-3.5 mr-1" />
              {selection.size > 0
                ? t('channel_registry_export_button_selected', { count: selection.size })
                : t('channel_export')}
            </Button>
            <Button
              variant="outline"
              size="xs"
              onClick={handleExportProjectA}
              disabled={registry.length === 0}
              title={
                selection.size > 0
                  ? t('channel_registry_export_a_title_selected', { count: selection.size })
                  : sorted.length < registry.length
                    ? t('channel_registry_export_a_title_filtered', { count: sorted.length })
                    : t('channel_registry_export_a_title_all')
              }
            >
              <Download className="h-3.5 w-3.5 mr-1" />
              {selection.size > 0
                ? t('channel_registry_export_a_button_selected', { count: selection.size })
                : t('channel_registry_export_a_button')}
            </Button>
            {onAddToChannels && (
              <Button
                variant="outline"
                size="xs"
                onClick={handleAddToChannels}
                disabled={registry.length === 0 || selection.size === 0}
                title={
                  selection.size > 0
                    ? t('channel_registry_add_to_channels_title_selected', {
                        count: selection.size,
                      })
                    : t('channel_registry_add_to_channels_button')
                }
              >
                <ListPlus className="h-3.5 w-3.5 mr-1" />
                {selection.size > 0
                  ? t('channel_registry_add_to_channels_button_selected', { count: selection.size })
                  : t('channel_registry_add_to_channels_button')}
              </Button>
            )}
            <Button
              variant="outline"
              size="xs"
              className="text-destructive hover:text-destructive hover:bg-destructive/10 disabled:text-muted-foreground"
              onClick={() => setShowDeleteConfirm(true)}
              disabled={selection.size === 0}
              title={t('channel_registry_delete_selected_title', { count: selection.size })}
            >
              <Trash2 className="h-3.5 w-3.5 mr-1" />
              {t('channel_registry_delete_selected_button', { count: selection.size })}
            </Button>
            <Button
              size="xs"
              onClick={() => {
                setShowAddForm(true);
                setAddError('');
              }}
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              {t('channel_registry_add_button')}
            </Button>
          </div>
        }
      />

      {/* ── Explainer ────────────────────────────────────────────────────────── */}
      <p className="px-4 pt-2.5 text-compact text-muted-foreground shrink-0">
        {t('channel_registry_explainer')}
      </p>

      {showCatalog && (
        <CatalogChannelsDialog
          onClose={() => setShowCatalog(false)}
          registryNames={registryNameSet}
          channelKeys={channelKeySet}
          onAddToRegistry={handleCatalogAddToRegistry}
          onAddToChannels={onAddToChannels ? handleCatalogAddToChannels : undefined}
        />
      )}

      {/* ── Hidden file input ─────────────────────────────────────────────────── */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleImportFile}
      />

      {/* ── Toast ────────────────────────────────────────────────────────────── */}
      {toast && (
        <div
          className={cn(
            'mx-4 mt-3 rounded-md border px-3 py-2 text-sm shrink-0 registry-toast',
            toast.variant === 'ok'
              ? 'border-success/30 bg-success/10 text-success-text registry-toast-ok'
              : toast.variant === 'err'
                ? 'border-destructive/30 bg-destructive/10 text-destructive'
                : 'border-border/70 bg-muted/30 text-muted-foreground'
          )}
        >
          {toast.msg}
        </div>
      )}

      {/* ── Filter bar ───────────────────────────────────────────────────────── */}
      <div className="touch-controls px-4 pt-3 pb-2 shrink-0 flex gap-2 flex-wrap items-center">
        <div className="relative flex-1 min-w-[140px]">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            aria-label={t('channel_registry_search_placeholder')}
            className="pl-8 h-8 text-sm"
            placeholder={t('channel_registry_search_placeholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              aria-label={t('a11y_clear_search')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              onClick={() => setQuery('')}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <Select
          fieldSize="xs"
          aria-label={t('channel_registry_status_label')}
          className="text-muted-foreground w-auto"
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value as '' | RegistryChannel['status'])}
        >
          <option value="">{t('channel_registry_filter_all_status')}</option>
          <option value="active">{t('channel_registry_status_active')}</option>
          <option value="inactive">{t('channel_registry_status_inactive')}</option>
          <option value="dormant">{t('channel_registry_status_dormant')}</option>
          <option value="experimental">{t('channel_registry_status_experimental')}</option>
        </Select>
        <Select
          fieldSize="xs"
          aria-label={t('channel_registry_source_label')}
          className="text-muted-foreground w-auto"
          value={filterSource}
          onChange={(e) => setFilterSource(e.target.value as '' | RegistryChannel['source'])}
        >
          <option value="">{t('channel_registry_filter_all_sources')}</option>
          <option value="finder">{t('channel_registry_source_finder')}</option>
          <option value="radio">{t('channel_registry_source_radio')}</option>
          <option value="manual">{t('channel_registry_source_manual')}</option>
          <option value="imported">{t('channel_registry_source_imported')}</option>
          <option value="mention">{t('channel_registry_source_mention')}</option>
        </Select>
        {categoryOptions.length > 0 && (
          <Select
            fieldSize="xs"
            aria-label={t('channel_registry_category')}
            className="text-muted-foreground w-auto"
            value={filterCategory}
            onChange={(e) => {
              setFilterCategory(e.target.value);
              setFilterSubcategory('');
            }}
          >
            <option value="">{t('channel_registry_filter_all_categories')}</option>
            {categoryOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        )}
        {subcategoryOptions.length > 0 && (
          <Select
            fieldSize="xs"
            aria-label={t('channel_registry_subcategory')}
            className="text-muted-foreground w-auto"
            value={filterSubcategory}
            onChange={(e) => setFilterSubcategory(e.target.value)}
          >
            <option value="">{t('channel_registry_filter_all_subcategories')}</option>
            {subcategoryOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        )}
        {regionOptions.length > 0 && (
          <Select
            fieldSize="xs"
            aria-label={t('channel_registry_region')}
            className="text-muted-foreground w-auto"
            value={filterRegion}
            onChange={(e) => setFilterRegion(e.target.value)}
          >
            <option value="">{t('channel_registry_filter_all_regions')}</option>
            {regionOptions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        )}
        {scopeOptions.length > 0 && (
          <Select
            fieldSize="xs"
            aria-label={t('channel_registry_scopes')}
            className="text-muted-foreground w-auto"
            value={filterScope}
            onChange={(e) => setFilterScope(e.target.value)}
          >
            <option value="">{t('channel_registry_filter_all_scopes')}</option>
            {scopeOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        )}
        {countryOptions.length > 0 && (
          <Select
            fieldSize="xs"
            aria-label={t('channel_registry_country')}
            className="text-muted-foreground w-auto"
            value={filterCountry}
            onChange={(e) => setFilterCountry(e.target.value)}
          >
            <option value="">{t('channel_registry_filter_all_countries')}</option>
            {countryOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        )}
        {activeFilters > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="h-8 text-xs px-2"
            onClick={() => {
              setQuery('');
              setFilterStatus('');
              setFilterSource('');
              setFilterCategory('');
              setFilterSubcategory('');
              setFilterRegion('');
              setFilterScope('');
              setFilterCountry('');
            }}
          >
            <X className="h-3.5 w-3.5 mr-1" />
            {t('channel_registry_clear_filters', { count: activeFilters })}
          </Button>
        )}
      </div>

      {/* ── Selection bar ────────────────────────────────────────────────────── */}
      {selection.size > 0 && (
        <div className="mx-4 mb-2 shrink-0 flex items-center gap-2 rounded-md border border-border/70 bg-muted/40 px-3 py-1.5 text-xs registry-sel-bar">
          <span className="text-muted-foreground flex-1 text-xs">
            {t('channel_registry_selection_bar', { count: selection.size })}
          </span>
          <button
            className="text-muted-foreground hover:text-foreground ml-1"
            onClick={() => setSelection(new Set())}
            title={t('channel_registry_clear_selection_title')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* ── Empty state ──────────────────────────────────────────────────────── */}
      {registry.length === 0 && (
        <EmptyState
          icon={Hash}
          title={t('channel_registry_empty_title')}
          description={t('channel_registry_empty_description')}
          className="flex-1 px-8 py-0"
        />
      )}

      {/* ── No results ───────────────────────────────────────────────────────── */}
      {registry.length > 0 && sorted.length === 0 && (
        <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">
          {t('channel_registry_no_results')}
        </div>
      )}

      {/* ── Table ────────────────────────────────────────────────────────────── */}
      {sorted.length > 0 && (
        <div className="flex-1 overflow-auto px-4 pb-4" data-testid="channel-registry-table">
          {/* Sticky column header */}
          <div
            className={`${TABLE_MIN_WIDTH_CLASS} sticky top-0 bg-background z-10 grid gap-x-2 items-center px-3 py-1.5 border-b border-border/50`}
            style={{ gridTemplateColumns: COL_TEMPLATE }}
          >
            <Checkbox
              size="sm"
              aria-label={
                allSortedSelected
                  ? t('channel_registry_deselect_all')
                  : t('channel_registry_select_all_visible')
              }
              checked={allSortedSelected}
              ref={(el) => {
                if (el) el.indeterminate = someSortedSelected && !allSortedSelected;
              }}
              onChange={toggleSelectAll}
              title={
                allSortedSelected
                  ? t('channel_registry_deselect_all')
                  : t('channel_registry_select_all_visible')
              }
            />
            <SortHeader
              label={t('channel_registry_col_channel')}
              field="channel"
              sortField={sortField}
              sortDir={sortDir}
              onSort={handleSort}
            />
            <SortHeader
              label={t('channel_registry_category')}
              field="category"
              sortField={sortField}
              sortDir={sortDir}
              onSort={handleSort}
            />
            <SortHeader
              label={t('channel_registry_country')}
              field="country"
              sortField={sortField}
              sortDir={sortDir}
              onSort={handleSort}
            />
            <SortHeader
              label={t('channel_registry_region')}
              field="region"
              sortField={sortField}
              sortDir={sortDir}
              onSort={handleSort}
            />
            <span className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
              {t('channel_registry_col_lang')}
            </span>
            <SortHeader
              label={t('channel_registry_status_label')}
              field="status"
              sortField={sortField}
              sortDir={sortDir}
              onSort={handleSort}
            />
            <SortHeader
              label={t('channel_registry_source_label')}
              field="source"
              sortField={sortField}
              sortDir={sortDir}
              onSort={handleSort}
            />
            <SortHeader
              label={t('channel_registry_col_last_heard')}
              field="lastHeard"
              sortField={sortField}
              sortDir={sortDir}
              onSort={handleSort}
            />
            <SortHeader
              label={t('channel_registry_col_packets')}
              field="packets"
              sortField={sortField}
              sortDir={sortDir}
              onSort={handleSort}
            />
            <span className="text-micro uppercase tracking-wider text-muted-foreground font-medium text-right">
              {t('channel_registry_col_actions')}
            </span>
          </div>

          {/* Rows */}
          <div className={`${TABLE_MIN_WIDTH_CLASS} divide-y divide-border/30`}>
            {sorted.map((entry) => (
              <ChannelRow
                key={entry.channel}
                entry={entry}
                liveCount={getLiveCount(entry)}
                selected={selection.has(entry.channel)}
                onToggleSelect={toggleSelect}
                onEdit={setEditingChannel}
                onDelete={handleDelete}
              />
            ))}
          </div>

          <div className="pt-3 text-xs text-center text-muted-foreground">
            {sorted.length === registry.length
              ? t('channel_registry_footer_count_all', { count: registry.length })
              : t('channel_registry_footer_count_filtered', {
                  shown: sorted.length,
                  count: registry.length,
                })}
          </div>
        </div>
      )}

      {/* ── Add channel dialog ────────────────────────────────────────────────── */}
      {showAddForm && (
        <AddChannelDialog
          form={addForm}
          setForm={setAddForm}
          error={addError}
          onAdd={handleAdd}
          onCancel={() => {
            setShowAddForm(false);
            setAddForm(EMPTY_ADD_FORM);
            setAddError('');
          }}
          onClose={() => setShowAddForm(false)}
        />
      )}

      {/* ── Add-to-Channels confirm dialog ─────────────────────────────────── */}
      {addConfirmNames && (
        <Dialog open onOpenChange={(open) => !open && setAddConfirmNames(null)}>
          <DialogContent size="sm">
            <DialogHeader>
              <DialogTitle>{t('channel_registry_add_to_channels_confirm_title')}</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              {t('channel_registry_add_to_channels_confirm_description', {
                count: addConfirmNames.length,
              })}
            </p>
            <div className="max-h-48 overflow-y-auto rounded-md border border-border/60 divide-y divide-border/30">
              {addConfirmNames.map((n) => (
                <div key={n} className="px-3 py-1.5 text-sm font-medium">
                  {n}
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => setAddConfirmNames(null)}>
                {t('common_cancel')}
              </Button>
              <Button size="sm" onClick={() => void confirmAddToChannels()}>
                {t('channel_registry_add_to_channels_confirm_button', {
                  count: addConfirmNames.length,
                })}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* ── Delete-selection confirm dialog ──────────────────────────────────── */}
      {showDeleteConfirm && (
        <Dialog open onOpenChange={(open) => !open && setShowDeleteConfirm(false)}>
          <DialogContent size="sm">
            <DialogHeader>
              <DialogTitle>{t('channel_registry_delete_confirm_title')}</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              {t('channel_registry_delete_confirm_description', { count: selection.size })}
            </p>
            <div className="max-h-48 overflow-y-auto rounded-md border border-border/60 divide-y divide-border/30">
              {selectedNames.map((n) => (
                <div key={n} className="px-3 py-1.5 text-sm font-medium">
                  {n}
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => setShowDeleteConfirm(false)}>
                {t('common_cancel')}
              </Button>
              <Button variant="destructive" size="sm" onClick={confirmDeleteSelected}>
                {t('channel_registry_delete_confirm_button', { count: selection.size })}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* ── Edit modal ───────────────────────────────────────────────────────── */}
      {editingChannel && (
        <EditChannelModal
          channel={editingChannel}
          categoryMap={categoryMap}
          onSave={(patch) => handleEditSave(editingChannel.channel, patch)}
          onClose={() => setEditingChannel(null)}
        />
      )}
    </PageShell>
  );
}

// ── Integration helper (exported for channel finder use) ──────────────────────

/**
 * Call this from the Channel Finder (CrackerPanel) when a channel is discovered.
 * Automatically updates the registry in localStorage.
 */
export function notifyChannelFound(channelName: string): RegistryChannel[] {
  const existing = loadRegistry();
  const updated = recordFinderDiscovery(channelName, existing);
  saveRegistry(updated);
  return updated;
}

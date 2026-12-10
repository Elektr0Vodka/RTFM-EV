import { useMemo, useRef, useState } from 'react';
import { BookMarked, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';

import type {
  AppSettings,
  AppSettingsUpdate,
  HandyApplyKind,
  HandyLinkCategory,
} from '../../types';
import { Button } from '../ui/button';
import { Separator } from '../ui/separator';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { cn } from '@/lib/utils';
import { toast } from '../ui/sonner';
import { useT } from '../../i18n';
import { useConfirm } from '../ui/confirm-dialog';
import {
  buildBuiltinOverride,
  EMPTY_HANDY_INFO,
  formToCustomEntry,
  HANDY_BUILTINS,
  HANDY_LINK_CATEGORIES,
  resolveHandyEntries,
  withCustomEntry,
  withHiddenBuiltin,
  handyEntryLabel as entryLabel,
  newHandyEntryId as genId,
  withKnowledgeBase,
  withOverride,
  withoutCustomEntry,
  type HandyEntry,
  type HandyEntryForm,
} from './handyInfo';
import { markSettingsSaveErrorHandled } from '../../utils/settingsSaveError';
import { copyText } from '../../utils/clipboard';

const SELECT_CLASS =
  'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ' +
  'ring-offset-background focus-visible:outline-hidden focus-visible:ring-2 ' +
  'focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

const EMPTY_FORM: HandyEntryForm = {
  label: '',
  url: '',
  group: 'links',
  category: 'community',
  applyKind: '',
  node_url_template: '',
  packet_url_template: '',
  channel_url_template: '',
  node_api_url_template: '',
};

export function SettingsHandyInfoSection({
  appSettings,
  onSaveAppSettings,
  className,
}: {
  appSettings: AppSettings | null;
  onSaveAppSettings: (update: AppSettingsUpdate) => Promise<void>;
  className?: string;
}) {
  const t = useT();
  const confirm = useConfirm();
  const overlay = appSettings?.handy_info ?? EMPTY_HANDY_INFO;
  const settingsRef = useRef(appSettings);
  settingsRef.current = appSettings;
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;
  const entries = useMemo(() => resolveHandyEntries(HANDY_BUILTINS, overlay), [overlay]);

  const analyzerEntries = entries.filter((e) => e.group === 'analyzers');
  const syncEntries = entries.filter((e) => e.group === 'sync');
  const linkEntries = entries.filter((e) => e.group === 'links');

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<HandyEntryForm>(EMPTY_FORM);

  const reportSaveFailure = (err: unknown) => {
    markSettingsSaveErrorHandled(err);
    toast.error(t('settings_handy_toast_apply_failed'));
  };

  const persist = (next: AppSettingsUpdate, successKey?: string) =>
    void onSaveAppSettings(next)
      .then(() => successKey && toast.success(t(successKey)))
      .catch(reportSaveFailure);

  const copy = (value: string) => {
    void copyText(value).then(
      () => toast.success(t('settings_handy_toast_copied')),
      () => {}
    );
  };

  const isAnalyzerConfigured = (template: string | undefined): boolean =>
    !!template && (appSettings?.analyzer_sites ?? []).some((s) => s.node_url_template === template);

  const applyAnalyzer = (entry: HandyEntry) => {
    const template = entry.apply?.node_url_template;
    const name = entryLabel(entry, t);
    if (!template) return;
    if (isAnalyzerConfigured(template)) {
      toast.info(t('settings_handy_toast_analyzer_exists', { name }));
      return;
    }
    const next = [
      ...(appSettings?.analyzer_sites ?? []),
      {
        name,
        node_url_template: template,
        packet_url_template: entry.apply?.packet_url_template ?? null,
        channel_url_template: entry.apply?.channel_url_template ?? null,
        node_api_url_template: entry.apply?.node_api_url_template ?? null,
        resolution_enabled: false,
      },
    ];
    void onSaveAppSettings({ analyzer_sites: next })
      .then(() => toast.success(t('settings_handy_toast_analyzer_added', { name })))
      .catch(reportSaveFailure);
  };

  // Name resolution opt-in (plan 16 case (a)) lives on the applied analyzer
  // site, matched by node template. Enabling asks for confirmation first and
  // says what leaves the host: the one public key per lookup.
  const configuredSite = (template: string | undefined) =>
    template
      ? (appSettings?.analyzer_sites ?? []).find((s) => s.node_url_template === template)
      : undefined;

  // A site applied before the entry had an API template (or before the entry
  // was edited to add one) lacks it; the entry's template fills the gap and is
  // copied onto the site when resolution is enabled.
  const resolutionApiTemplate = (entry: HandyEntry) =>
    configuredSite(entry.apply?.node_url_template)?.node_api_url_template ||
    entry.apply?.node_api_url_template ||
    null;

  const setResolution = async (entry: HandyEntry, enabled: boolean) => {
    const template = entry.apply?.node_url_template;
    const name = entryLabel(entry, t);
    const site = configuredSite(template);
    const apiTemplate = resolutionApiTemplate(entry);
    if (!site || !apiTemplate) return;
    if (
      enabled &&
      !(await confirm({ description: t('settings_handy_resolution_confirm', { name }) }))
    )
      return;
    // Read after the answer: settings can change while the question is open.
    const next = (settingsRef.current?.analyzer_sites ?? []).map((s) =>
      s.node_url_template === template
        ? { ...s, node_api_url_template: apiTemplate, resolution_enabled: enabled }
        : s
    );
    persist(
      { analyzer_sites: next },
      enabled ? 'settings_handy_toast_resolution_on' : 'settings_handy_toast_resolution_off'
    );
  };

  const applySync = async (entry: HandyEntry) => {
    const name = entryLabel(entry, t);
    const field = entry.apply?.kind === 'region_sync' ? 'region_sync_url' : 'registry_sync_url';
    const current = (appSettings?.[field] ?? '').trim();
    if (current && current !== entry.url) {
      const ok = await confirm({
        description: t('settings_handy_confirm_overwrite', { name }),
      });
      if (!ok) return;
    }
    const update: AppSettingsUpdate =
      entry.apply?.kind === 'region_sync'
        ? { region_sync_url: entry.url }
        : { registry_sync_url: entry.url };
    persist(update, 'settings_handy_toast_sync_applied');
  };

  const deleteEntry = async (entry: HandyEntry) => {
    const name = entryLabel(entry, t);
    if (entry.source === 'builtin') {
      const ok = await confirm({
        description: t('settings_handy_confirm_hide', { name }),
      });
      if (!ok) return;
      persist({ handy_info: withHiddenBuiltin(overlayRef.current, entry.id) });
    } else {
      const ok = await confirm({
        description: t('settings_handy_confirm_delete', { name }),
        confirmLabel: t('common_delete'),
        destructive: true,
      });
      if (!ok) return;
      persist({ handy_info: withoutCustomEntry(overlayRef.current, entry.id) });
    }
  };

  const toggleKnowledgeBase = (entry: HandyEntry) =>
    persist(
      { handy_info: withKnowledgeBase(overlay, entry, !entry.kb) },
      entry.kb ? 'settings_handy_toast_kb_removed' : 'settings_handy_toast_kb_added'
    );

  const resetDefaults = async () => {
    const ok = await confirm({
      description: t('settings_handy_confirm_reset'),
      destructive: true,
    });
    if (!ok) return;
    persist({ handy_info: EMPTY_HANDY_INFO }, 'settings_handy_toast_reset');
  };

  const openAdd = (mode: 'links' | 'configure') => {
    setEditingId(null);
    setForm(
      mode === 'links'
        ? { ...EMPTY_FORM, group: 'links', category: 'community' }
        : { ...EMPTY_FORM, group: 'analyzers', applyKind: 'analyzer', category: '' }
    );
    setDialogOpen(true);
  };

  const openEdit = (entry: HandyEntry) => {
    setEditingId(entry.id);
    setForm({
      label: entryLabel(entry, t),
      url: entry.url,
      group: entry.group,
      category: (entry.category as HandyLinkCategory) || '',
      applyKind: entry.apply?.kind ?? '',
      node_url_template: entry.apply?.node_url_template ?? '',
      packet_url_template: entry.apply?.packet_url_template ?? '',
      channel_url_template: entry.apply?.channel_url_template ?? '',
      node_api_url_template: entry.apply?.node_api_url_template ?? '',
    });
    setDialogOpen(true);
  };

  const setType = (kind: HandyApplyKind) =>
    setForm((f) => ({ ...f, applyKind: kind, group: kind === 'analyzer' ? 'analyzers' : 'sync' }));

  const validateForm = (): string | null => {
    if (!form.label.trim()) return t('settings_handy_err_label');
    if (!/^https?:\/\//.test(form.url.trim())) return t('settings_handy_err_url');
    if (form.group === 'links' && !form.category) return t('settings_handy_err_category');
    if (form.group === 'analyzers') {
      const node = form.node_url_template.trim();
      if (!/^https?:\/\//.test(node) || !node.includes('{pubkey}')) {
        return t('settings_handy_err_node_tpl');
      }
      const packet = form.packet_url_template.trim();
      if (packet && (!/^https?:\/\//.test(packet) || !packet.includes('{hash}'))) {
        return t('settings_handy_err_packet_tpl');
      }
      const channel = form.channel_url_template.trim();
      if (
        channel &&
        (!/^https?:\/\//.test(channel) ||
          (!channel.includes('{name}') && !channel.includes('{channel}')))
      ) {
        return t('settings_handy_err_channel_tpl');
      }
      const api = form.node_api_url_template.trim();
      if (api && (!/^https?:\/\//.test(api) || !api.includes('{pubkey}'))) {
        return t('settings_handy_err_api_tpl');
      }
    }
    return null;
  };

  const submitForm = () => {
    const error = validateForm();
    if (error) {
      toast.error(error);
      return;
    }
    const editingBuiltin = editingId ? HANDY_BUILTINS.find((b) => b.id === editingId) : undefined;
    let next;
    if (editingBuiltin) {
      const defaultLabel =
        editingBuiltin.label ?? (editingBuiltin.labelKey ? t(editingBuiltin.labelKey) : '');
      const override = buildBuiltinOverride(
        editingBuiltin,
        form,
        overlay.overrides[editingBuiltin.id],
        defaultLabel
      );
      next = withOverride(overlay, editingBuiltin.id, override);
    } else {
      const id = editingId ?? genId();
      const keepKb = overlay.custom.some((c) => c.id === id && c.kb === true);
      next = withCustomEntry(overlay, formToCustomEntry(id, form, keepKb));
    }
    setDialogOpen(false);
    persist({ handy_info: next }, 'settings_handy_toast_saved');
  };

  const rowClass = 'rounded-md border border-border p-2.5 flex items-start justify-between gap-3';
  const actionsClass = 'flex flex-wrap gap-1.5 justify-end';

  const editDeleteButtons = (entry: HandyEntry) => (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        onClick={() => openEdit(entry)}
        aria-label={t('settings_handy_edit_aria', { name: entryLabel(entry, t) })}
      >
        <Pencil className="h-3.5 w-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 text-muted-foreground hover:text-destructive"
        onClick={() => deleteEntry(entry)}
        aria-label={
          entry.source === 'builtin'
            ? t('settings_handy_hide_aria', { name: entryLabel(entry, t) })
            : t('settings_handy_delete_aria', { name: entryLabel(entry, t) })
        }
      >
        <Trash2 className="h-3.5 w-3.5" />
      </Button>
    </>
  );

  const analyzerRow = (entry: HandyEntry) => {
    const name = entryLabel(entry, t);
    const template = entry.apply?.node_url_template ?? '';
    const configured = isAnalyzerConfigured(template);
    const site = configuredSite(template);
    return (
      <li key={entry.id} className={rowClass}>
        <div className="min-w-0 flex-1 space-y-0.5">
          <a
            href={entry.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-medium text-primary hover:underline"
            aria-label={t('settings_handy_open_aria', { name })}
          >
            {name}
          </a>
          <div className="text-xs font-mono text-muted-foreground break-all">{template}</div>
          {configured &&
            (site && resolutionApiTemplate(entry) ? (
              <label className="flex items-center gap-2 text-xs cursor-pointer pt-1">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 rounded border-border"
                  checked={site.resolution_enabled === true}
                  onChange={(e) => setResolution(entry, e.target.checked)}
                  aria-label={t('settings_handy_resolution_aria', { name })}
                />
                <span>{t('settings_handy_resolution_label')}</span>
              </label>
            ) : (
              <div className="text-xs text-muted-foreground pt-1">
                {t('settings_handy_resolution_no_api')}
              </div>
            ))}
        </div>
        <div className={actionsClass}>
          <Button
            variant="outline"
            size="sm"
            onClick={() => copy(template)}
            aria-label={t('settings_handy_copy_aria', { name })}
          >
            {t('settings_handy_copy')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={configured}
            onClick={() => applyAnalyzer(entry)}
            aria-label={t('settings_handy_apply_aria', { name })}
          >
            {configured ? t('settings_handy_added') : t('settings_handy_apply')}
          </Button>
          {editDeleteButtons(entry)}
        </div>
      </li>
    );
  };

  const syncRow = (entry: HandyEntry) => {
    const name = entryLabel(entry, t);
    return (
      <li key={entry.id} className={rowClass}>
        <div className="min-w-0 flex-1 space-y-0.5">
          <a
            href={entry.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-medium text-primary hover:underline"
            aria-label={t('settings_handy_open_aria', { name })}
          >
            {name}
          </a>
          <div className="text-xs font-mono text-muted-foreground break-all">{entry.url}</div>
        </div>
        <div className={actionsClass}>
          <Button
            variant="outline"
            size="sm"
            onClick={() => copy(entry.url)}
            aria-label={t('settings_handy_copy_aria', { name })}
          >
            {t('settings_handy_copy')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => applySync(entry)}
            aria-label={t('settings_handy_apply_aria', { name })}
          >
            {t('settings_handy_apply')}
          </Button>
          {editDeleteButtons(entry)}
        </div>
      </li>
    );
  };

  const linkRow = (entry: HandyEntry) => {
    const name = entryLabel(entry, t);
    return (
      <li key={entry.id} className={rowClass}>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="text-sm font-medium">{name}</div>
          <div className="text-xs font-mono text-muted-foreground break-all">{entry.url}</div>
        </div>
        <div className={actionsClass}>
          <a href={entry.url} target="_blank" rel="noopener noreferrer">
            <Button
              variant="outline"
              size="sm"
              aria-label={t('settings_handy_open_aria', { name })}
            >
              {t('settings_handy_open')}
            </Button>
          </a>
          <Button
            variant="outline"
            size="sm"
            onClick={() => copy(entry.url)}
            aria-label={t('settings_handy_copy_aria', { name })}
          >
            {t('settings_handy_copy')}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={cn('h-8 w-8', entry.kb ? 'text-primary' : 'text-muted-foreground')}
            onClick={() => toggleKnowledgeBase(entry)}
            aria-pressed={entry.kb}
            aria-label={t(
              entry.kb ? 'settings_handy_kb_remove_aria' : 'settings_handy_kb_add_aria',
              {
                name,
              }
            )}
            title={t(entry.kb ? 'settings_handy_kb_remove_aria' : 'settings_handy_kb_add_aria', {
              name,
            })}
          >
            <BookMarked className="h-3.5 w-3.5" />
          </Button>
          {editDeleteButtons(entry)}
        </div>
      </li>
    );
  };

  const editingConfigure = form.group !== 'links';

  return (
    <div className={className}>
      <p className="text-[0.8125rem] text-muted-foreground mb-3">{t('settings_handy_intro')}</p>

      <Tabs defaultValue="configure">
        <TabsList className="w-full sm:w-auto">
          <TabsTrigger value="configure" className="flex-1 sm:flex-none">
            {t('settings_handy_tab_configure')}
          </TabsTrigger>
          <TabsTrigger value="links" className="flex-1 sm:flex-none">
            {t('settings_handy_tab_links')}
          </TabsTrigger>
        </TabsList>

        {/* Configure: apply-capable entries */}
        <TabsContent value="configure" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[0.8125rem] text-muted-foreground">
              {t('settings_handy_analyzers_desc')}
            </p>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => openAdd('configure')}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              {t('settings_handy_add')}
            </Button>
          </div>

          <div className="space-y-3">
            <h3 className="text-base font-semibold tracking-tight">
              {t('settings_handy_analyzers_heading')}
            </h3>
            {analyzerEntries.length ? (
              <ul className="space-y-2">{analyzerEntries.map(analyzerRow)}</ul>
            ) : (
              <p className="text-xs text-muted-foreground">{t('settings_handy_empty')}</p>
            )}
          </div>

          <Separator />

          <div className="space-y-3">
            <h3 className="text-base font-semibold tracking-tight">
              {t('settings_handy_sync_heading')}
            </h3>
            <p className="text-[0.8125rem] text-muted-foreground">
              {t('settings_handy_sync_desc')}
            </p>
            {syncEntries.length ? (
              <ul className="space-y-2">{syncEntries.map(syncRow)}</ul>
            ) : (
              <p className="text-xs text-muted-foreground">{t('settings_handy_empty')}</p>
            )}
          </div>
        </TabsContent>

        {/* Links: open-only, grouped by category */}
        <TabsContent value="links" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[0.8125rem] text-muted-foreground">
              {t('settings_handy_links_desc')}
            </p>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => openAdd('links')}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              {t('settings_handy_add')}
            </Button>
          </div>

          {HANDY_LINK_CATEGORIES.map((cat) => {
            const catEntries = linkEntries.filter((e) => e.category === cat);
            if (!catEntries.length) return null;
            return (
              <div key={cat} className="space-y-2">
                <h3 className="text-base font-semibold tracking-tight">
                  {t(`settings_handy_cat_${cat}`)}
                </h3>
                <ul className="space-y-2">{catEntries.map(linkRow)}</ul>
              </div>
            );
          })}

          <Separator />

          <Button variant="ghost" size="sm" onClick={resetDefaults}>
            <RotateCcw className="mr-1 h-3.5 w-3.5" />
            {t('settings_handy_reset')}
          </Button>
        </TabsContent>
      </Tabs>

      {/* Add / Edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editingId ? t('settings_handy_dialog_edit') : t('settings_handy_dialog_add')}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-3">
            {editingConfigure ? (
              <div className="space-y-1">
                <Label htmlFor="handy-type">{t('settings_handy_field_type')}</Label>
                <select
                  id="handy-type"
                  className={SELECT_CLASS}
                  value={form.applyKind || 'analyzer'}
                  disabled={!!editingId}
                  onChange={(e) => setType(e.target.value as HandyApplyKind)}
                >
                  <option value="analyzer">{t('settings_handy_type_analyzer')}</option>
                  <option value="region_sync">{t('settings_handy_type_region_sync')}</option>
                  <option value="registry_sync">{t('settings_handy_type_registry_sync')}</option>
                </select>
              </div>
            ) : null}

            <div className="space-y-1">
              <Label htmlFor="handy-label">{t('settings_handy_field_label')}</Label>
              <Input
                id="handy-label"
                value={form.label}
                onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="handy-url">{t('settings_handy_field_url')}</Label>
              <Input
                id="handy-url"
                value={form.url}
                placeholder="https://"
                onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))}
              />
            </div>

            {form.group === 'links' ? (
              <div className="space-y-1">
                <Label htmlFor="handy-category">{t('settings_handy_field_category')}</Label>
                <select
                  id="handy-category"
                  className={SELECT_CLASS}
                  value={form.category}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, category: e.target.value as HandyLinkCategory }))
                  }
                >
                  {HANDY_LINK_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {t(`settings_handy_cat_${cat}`)}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            {form.group === 'analyzers' ? (
              <>
                <div className="space-y-1">
                  <Label htmlFor="handy-node">{t('settings_handy_field_node_tpl')}</Label>
                  <Input
                    id="handy-node"
                    value={form.node_url_template}
                    placeholder="https://.../{pubkey}"
                    onChange={(e) => setForm((f) => ({ ...f, node_url_template: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="handy-packet">{t('settings_handy_field_packet_tpl')}</Label>
                  <Input
                    id="handy-packet"
                    value={form.packet_url_template}
                    placeholder="https://.../{hash}"
                    onChange={(e) =>
                      setForm((f) => ({ ...f, packet_url_template: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="handy-channel">{t('settings_handy_field_channel_tpl')}</Label>
                  <Input
                    id="handy-channel"
                    value={form.channel_url_template}
                    placeholder="https://.../{name}"
                    onChange={(e) =>
                      setForm((f) => ({ ...f, channel_url_template: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="handy-api">{t('settings_handy_field_api_tpl')}</Label>
                  <Input
                    id="handy-api"
                    value={form.node_api_url_template}
                    placeholder="https://.../api/nodes/{pubkey}/detail"
                    onChange={(e) =>
                      setForm((f) => ({ ...f, node_api_url_template: e.target.value }))
                    }
                  />
                </div>
              </>
            ) : null}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              {t('settings_handy_cancel')}
            </Button>
            <Button onClick={submitForm}>{t('settings_handy_save')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

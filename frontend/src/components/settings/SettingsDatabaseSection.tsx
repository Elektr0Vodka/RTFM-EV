import { useState, useEffect, useRef } from 'react';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Button } from '../ui/button';
import { SettingsBlock } from './SettingsBlock';
import { toast } from '../ui/sonner';
import { api } from '../../api';
import { formatTime } from '../../utils/messageParser';
import { loadSyncedWordlist, saveSyncedWordlist } from '../../lib/wordlistSync';
import { useT } from '../../i18n';
import { useConfirm } from '../ui/confirm-dialog';
import { SettingsBackupRestore } from './SettingsBackupRestore';
import { HaImportSection } from './HaImportSection';
import { SettingsRetentionSection } from './SettingsRetentionSection';
import type {
  AnalyzerSite,
  AppSettings,
  AppSettingsUpdate,
  HealthStatus,
  WordlistSyncSource,
} from '../../types';
import { markSettingsSaveErrorHandled } from '../../utils/settingsSaveError';
import { Checkbox } from '../ui/checkbox';
import { useSettingsUnsaved } from './settingsUnsavedGuard';

// Mirrors MAX_WORDLIST_SYNC_URLS in app/models.py (the backend rejects more).
const MAX_WORDLIST_SYNC_URLS = 10;

/** Saved wordlist sync URLs; falls back to the legacy single URL for an older backend. */
function savedWordlistUrls(settings: AppSettings): string[] {
  if (Array.isArray(settings.wordlist_sync_urls)) return settings.wordlist_sync_urls;
  return settings.wordlist_sync_url ? [settings.wordlist_sync_url] : [];
}

/** Trim, drop blanks and exact duplicates, keep order (same cleaning as the backend). */
function cleanWordlistUrls(urls: string[]): string[] {
  const out: string[] = [];
  for (const raw of urls) {
    const url = raw.trim();
    if (url && !out.includes(url)) out.push(url);
  }
  return out;
}

function isValidNodeTemplate(template: string): boolean {
  const t = template.trim();
  return /^https?:\/\//i.test(t) && t.includes('{pubkey}');
}

function isValidPacketTemplate(template: string): boolean {
  const t = template.trim();
  return /^https?:\/\//i.test(t) && t.includes('{hash}');
}

function isValidChannelTemplate(template: string): boolean {
  const t = template.trim();
  return /^https?:\/\//i.test(t) && (t.includes('{name}') || t.includes('{channel}'));
}

export function SettingsDatabaseSection({
  appSettings,
  health,
  onSaveAppSettings,
  onHealthRefresh,
  className,
}: {
  appSettings: AppSettings;
  health: HealthStatus | null;
  onSaveAppSettings: (update: AppSettingsUpdate) => Promise<void>;
  onHealthRefresh: () => Promise<void>;
  className?: string;
}) {
  const t = useT();
  const confirm = useConfirm();

  // A plain link cannot show why the server refuses, so ask first. The download
  // itself stays a link: the browser saves it without holding it in memory.
  const startDownload = async (event: React.MouseEvent, url: string, upstream: boolean) => {
    event.preventDefault();
    try {
      await api.checkBackupDownload(upstream);
    } catch (err) {
      toast.error(t('settings_db_backup_download_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
      return;
    }
    const link = document.createElement('a');
    link.href = url;
    link.download = '';
    link.click();
  };
  const [retentionDays, setRetentionDays] = useState('14');
  const [cleaning, setCleaning] = useState(false);
  const [purgingDecryptedRaw, setPurgingDecryptedRaw] = useState(false);
  const [autoDecryptOnAdvert, setAutoDecryptOnAdvert] = useState(false);
  const [newContactsPerHour, setNewContactsPerHour] = useState('500');
  const [contactCleanup, setContactCleanup] = useState(false);
  const [backupToPath, setBackupToPath] = useState(false);
  const [backupPath, setBackupPath] = useState('');
  const [savingBackup, setSavingBackup] = useState(false);
  const [backupListVersion, setBackupListVersion] = useState(0);
  // Remounts the restore panel after a Home Assistant import, so it shows the staged restore.
  const [haImportVersion, setHaImportVersion] = useState(0);
  const [syncUrl, setSyncUrl] = useState('');
  const [analyzerUrl, setAnalyzerUrl] = useState('');
  const [wordlistSyncUrls, setWordlistSyncUrls] = useState<string[]>([]);
  const [newWordlistUrl, setNewWordlistUrl] = useState('');
  // Per-URL outcome of the last sync in this session (keyed by URL when shown).
  const [wordlistSources, setWordlistSources] = useState<WordlistSyncSource[] | null>(null);
  const [wordlistSyncing, setWordlistSyncing] = useState(false);
  const [syncedWordCount, setSyncedWordCount] = useState(0);
  const [analyzerSites, setAnalyzerSites] = useState<AnalyzerSite[]>([]);
  const [draftName, setDraftName] = useState('');
  const [draftNodeUrl, setDraftNodeUrl] = useState('');
  const [draftPacketUrl, setDraftPacketUrl] = useState('');
  const [draftChannelUrl, setDraftChannelUrl] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editNodeUrl, setEditNodeUrl] = useState('');
  const [editPacketUrl, setEditPacketUrl] = useState('');
  const [editChannelUrl, setEditChannelUrl] = useState('');

  const saveChainRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    setAutoDecryptOnAdvert(appSettings.auto_decrypt_dm_on_advert);
    setNewContactsPerHour(String(appSettings.advert_new_contacts_per_hour ?? 500));
    setContactCleanup(appSettings.contact_cleanup_enabled ?? false);
    setBackupToPath(appSettings.backup_to_path_enabled ?? false);
    setBackupPath(appSettings.backup_destination_path ?? '');
    setSyncUrl(appSettings.registry_sync_url ?? '');
    setWordlistSyncUrls(savedWordlistUrls(appSettings));
    setSyncedWordCount(loadSyncedWordlist().length);
    setAnalyzerSites(appSettings.analyzer_sites ?? []);
    setAnalyzerUrl(appSettings.analyzer_url ?? '');
    setEditingIndex(null);
  }, [appSettings]);

  const handleCleanup = async () => {
    const days = parseInt(retentionDays, 10);
    if (isNaN(days) || days < 1) {
      toast.error(t('settings_db_toast_invalid_retention_title'), {
        description: t('settings_db_toast_invalid_retention_desc'),
      });
      return;
    }
    const ok = await confirm({
      description: t('settings_db_confirm_delete_undecrypted', { count: days }),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (!ok) return;

    setCleaning(true);

    try {
      const result = await api.runMaintenance({ pruneUndecryptedDays: days });
      toast.success(t('settings_db_toast_cleanup_complete_title'), {
        description: t('settings_db_toast_cleanup_complete_desc', {
          count: result.packets_deleted,
        }),
      });
      await onHealthRefresh();
    } catch (err) {
      console.error('Failed to run maintenance:', err);
      toast.error(t('settings_db_toast_cleanup_failed_title'), {
        description: err instanceof Error ? err.message : t('error_unknown'),
      });
    } finally {
      setCleaning(false);
    }
  };

  const handlePurgeDecryptedRawPackets = async () => {
    const ok = await confirm({
      description: t('settings_db_confirm_purge_archival'),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (!ok) return;
    setPurgingDecryptedRaw(true);

    try {
      const result = await api.runMaintenance({ purgeLinkedRawPackets: true });
      toast.success(t('settings_db_toast_purge_complete_title'), {
        description: t('settings_db_toast_purge_complete_desc', { count: result.packets_deleted }),
      });
      await onHealthRefresh();
    } catch (err) {
      console.error('Failed to purge decrypted raw packets:', err);
      toast.error(t('settings_db_toast_purge_failed_title'), {
        description: err instanceof Error ? err.message : t('error_unknown'),
      });
    } finally {
      setPurgingDecryptedRaw(false);
    }
  };

  const handleSaveBackupToServer = async () => {
    setSavingBackup(true);
    try {
      const result = await api.saveBackup();
      setBackupListVersion((v) => v + 1);
      toast.success(t('settings_db_backup_toast_saved_title'), {
        description: t('settings_db_backup_toast_saved_desc', {
          path: result.path,
          size: result.size_bytes,
        }),
      });
    } catch (err) {
      console.error('Failed to save backup to server:', err);
      toast.error(t('settings_db_backup_toast_failed_title'), {
        description: err instanceof Error ? err.message : t('error_unknown'),
      });
    } finally {
      setSavingBackup(false);
    }
  };

  const persistAppSettings = (update: AppSettingsUpdate, revert: () => void): Promise<void> => {
    const chained = saveChainRef.current.then(async () => {
      try {
        await onSaveAppSettings(update);
      } catch (err) {
        markSettingsSaveErrorHandled(err);
        console.error('Failed to save database settings:', err);
        revert();
        toast.error(t('settings_db_toast_save_failed_title'), {
          description: err instanceof Error ? err.message : t('error_unknown'),
        });
      }
    });
    saveChainRef.current = chained;
    return chained;
  };

  const handleSaveNewContactsPerHour = () => {
    const saved = appSettings.advert_new_contacts_per_hour ?? 500;
    const parsed = parseInt(newContactsPerHour, 10);
    if (isNaN(parsed) || parsed < 0 || parsed > 100000) {
      setNewContactsPerHour(String(saved));
      return;
    }
    setNewContactsPerHour(String(parsed));
    if (parsed === saved) return;
    void persistAppSettings({ advert_new_contacts_per_hour: parsed }, () =>
      setNewContactsPerHour(String(saved))
    );
  };

  const handleSaveAnalyzerUrl = () => {
    const trimmed = analyzerUrl.trim();
    setAnalyzerUrl(trimmed);
    if (trimmed === (appSettings.analyzer_url ?? '')) return;
    void persistAppSettings({ analyzer_url: trimmed }, () =>
      setAnalyzerUrl(appSettings.analyzer_url ?? '')
    );
  };

  const persistAnalyzerSites = (next: AnalyzerSite[]) => {
    const prev = analyzerSites;
    setAnalyzerSites(next);
    void persistAppSettings({ analyzer_sites: next }, () => setAnalyzerSites(prev));
  };

  const buildValidatedSite = (
    rawName: string,
    rawNodeUrl: string,
    rawPacketUrl: string,
    rawChannelUrl: string
  ): AnalyzerSite | null => {
    const name = rawName.trim();
    const nodeUrl = rawNodeUrl.trim();
    const packetUrl = rawPacketUrl.trim();
    const channelUrl = rawChannelUrl.trim();
    if (!name) {
      toast.error(t('settings_db_analyzer_toast_no_name'));
      return null;
    }
    if (!isValidNodeTemplate(nodeUrl)) {
      toast.error(t('settings_db_analyzer_toast_bad_node_url'));
      return null;
    }
    if (packetUrl && !isValidPacketTemplate(packetUrl)) {
      toast.error(t('settings_db_analyzer_toast_bad_packet_url'));
      return null;
    }
    if (channelUrl && !isValidChannelTemplate(channelUrl)) {
      toast.error(t('settings_db_analyzer_toast_bad_channel_url'));
      return null;
    }
    const site: AnalyzerSite = {
      name,
      node_url_template: nodeUrl,
      packet_url_template: packetUrl || null,
    };
    // Only carry the channel template when set, so sites without one keep a
    // minimal shape (and editing another field never invents an empty value).
    if (channelUrl) site.channel_url_template = channelUrl;
    return site;
  };

  const editedSite = editingIndex === null ? undefined : analyzerSites[editingIndex];
  useSettingsUnsaved(
    'analyzer-site',
    !!editedSite &&
      (editName !== editedSite.name ||
        editNodeUrl !== editedSite.node_url_template ||
        editPacketUrl !== (editedSite.packet_url_template ?? '') ||
        editChannelUrl !== (editedSite.channel_url_template ?? ''))
  );

  const handleAddAnalyzerSite = () => {
    const site = buildValidatedSite(draftName, draftNodeUrl, draftPacketUrl, draftChannelUrl);
    if (!site) return;
    persistAnalyzerSites([...analyzerSites, site]);
    setDraftName('');
    setDraftNodeUrl('');
    setDraftPacketUrl('');
    setDraftChannelUrl('');
  };

  const handleRemoveAnalyzerSite = (index: number) => {
    if (editingIndex === index) setEditingIndex(null);
    persistAnalyzerSites(analyzerSites.filter((_, i) => i !== index));
  };

  const handleStartEditAnalyzerSite = (index: number) => {
    const site = analyzerSites[index];
    if (!site) return;
    setEditingIndex(index);
    setEditName(site.name);
    setEditNodeUrl(site.node_url_template);
    setEditPacketUrl(site.packet_url_template ?? '');
    setEditChannelUrl(site.channel_url_template ?? '');
  };

  const handleSaveEditAnalyzerSite = (index: number) => {
    const site = buildValidatedSite(editName, editNodeUrl, editPacketUrl, editChannelUrl);
    if (!site) return;
    persistAnalyzerSites(analyzerSites.map((existing, i) => (i === index ? site : existing)));
    setEditingIndex(null);
  };

  const persistWordlistUrls = (next: string[]) => {
    const prev = savedWordlistUrls(appSettings);
    setWordlistSyncUrls(next);
    if (next.length === prev.length && next.every((url, i) => url === prev[i])) return;
    void persistAppSettings({ wordlist_sync_urls: next }, () => setWordlistSyncUrls(prev));
  };

  const handleWordlistUrlBlur = () => {
    // An emptied row is removed; duplicates collapse onto the first entry.
    persistWordlistUrls(cleanWordlistUrls(wordlistSyncUrls));
  };

  const handleAddWordlistUrl = () => {
    const url = newWordlistUrl.trim();
    if (!url) return;
    const next = cleanWordlistUrls([...wordlistSyncUrls, url]);
    if (next.length > MAX_WORDLIST_SYNC_URLS) return;
    persistWordlistUrls(next);
    setNewWordlistUrl('');
  };

  const handleRemoveWordlistUrl = (index: number) => {
    persistWordlistUrls(cleanWordlistUrls(wordlistSyncUrls.filter((_, i) => i !== index)));
  };

  const handleSyncWordlist = async () => {
    if (cleanWordlistUrls(wordlistSyncUrls).length === 0) {
      toast.error(t('settings_db_wordlist_toast_no_url'));
      return;
    }
    setWordlistSyncing(true);
    try {
      // Let a pending URL save (blur fires before this click) land first, so
      // the server syncs the list the user sees.
      await saveChainRef.current;
      // Replace-not-append: store the exact merged set so a shrunk/renamed
      // upstream list does not leave stale candidates behind. The server merges
      // the sources that answered; a failed one is reported per URL.
      const { words, sources = [] } = await api.syncWordlist();
      saveSyncedWordlist(words);
      setSyncedWordCount(words.length);
      setWordlistSources(sources);
      const failed = sources.filter((source) => !source.ok).length;
      if (failed > 0) {
        toast.warning(
          t('settings_db_wordlist_toast_partial', {
            count: words.length,
            failed,
            total: sources.length,
          })
        );
      } else {
        toast.success(t('settings_db_wordlist_toast_synced', { count: words.length }));
      }
    } catch (err) {
      // Every source failed (the message names each URL) or none is set; the
      // cached words stay as they were.
      setWordlistSources(null);
      toast.error(t('settings_db_wordlist_toast_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setWordlistSyncing(false);
    }
  };

  return (
    <div className={className}>
      <SettingsBlock id="db-overview">
        {/* ── Database Overview ── */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold tracking-tight">
            {t('settings_db_overview_heading')}
          </h3>
          <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-sm">{t('settings_db_size_label')}</span>
              <span className="text-sm font-semibold">{health?.database_size_mb ?? '?'} MB</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-sm">{t('settings_db_oldest_undecrypted_label')}</span>
              {health?.oldest_undecrypted_timestamp ? (
                <span className="text-sm font-semibold">
                  {formatTime(health.oldest_undecrypted_timestamp)}
                  <span className="font-normal text-muted-foreground ml-1">
                    {t('settings_db_days_ago', {
                      count: Math.floor(
                        (Date.now() / 1000 - health.oldest_undecrypted_timestamp) / 86400
                      ),
                    })}
                  </span>
                </span>
              ) : (
                <span className="text-sm text-muted-foreground">{t('settings_db_none')}</span>
              )}
            </div>
          </div>
        </div>
      </SettingsBlock>

      <SettingsBlock id="db-cleanup">
        {/* ── Storage Cleanup ── */}
        <div className="space-y-4">
          <h3 className="text-base font-semibold tracking-tight">
            {t('settings_db_cleanup_heading')}
          </h3>

          <div className="rounded-md border border-border p-3 space-y-2">
            <h3 className="text-sm font-semibold">{t('settings_db_delete_undecrypted_heading')}</h3>
            <p className="text-compact text-muted-foreground">
              {t('settings_db_delete_undecrypted_desc')}
            </p>
            <div className="flex gap-2 items-end">
              <div className="space-y-1">
                <Label htmlFor="retention-days" className="text-xs text-muted-foreground">
                  {t('settings_db_older_than_days_label')}
                </Label>
                <Input
                  id="retention-days"
                  type="number"
                  min="1"
                  max="365"
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(e.target.value)}
                  className="w-24"
                />
              </div>
              <Button
                variant="outline"
                onClick={handleCleanup}
                disabled={cleaning}
                className="border-destructive/50 text-destructive hover:bg-destructive/10"
              >
                {cleaning ? t('settings_db_deleting') : t('common_delete')}
              </Button>
            </div>
          </div>

          <div className="rounded-md border border-border p-3 space-y-2">
            <h3 className="text-sm font-semibold">{t('settings_db_purge_archival_heading')}</h3>
            <p className="text-compact text-muted-foreground">
              {t('settings_db_purge_archival_desc')}
            </p>
            <Button
              variant="outline"
              onClick={handlePurgeDecryptedRawPackets}
              disabled={purgingDecryptedRaw}
              className="w-full border-warning/50 text-warning hover:bg-warning/10"
            >
              {purgingDecryptedRaw
                ? t('settings_db_purging')
                : t('settings_db_purge_archival_button')}
            </Button>
          </div>
        </div>
      </SettingsBlock>

      <SettingsBlock id="db-retention">
        {/* ── Data Retention ── */}
        <SettingsRetentionSection
          appSettings={appSettings}
          persist={persistAppSettings}
          onAfterPrune={onHealthRefresh}
          wardriveEnabled={health?.wardrive_enabled === true}
        />
      </SettingsBlock>

      <SettingsBlock id="db-dm-decryption">
        {/* ── DM Decryption ── */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold tracking-tight">
            {t('settings_db_dm_decryption_heading')}
          </h3>
          <label className="flex items-center gap-3 cursor-pointer">
            <Checkbox
              checked={autoDecryptOnAdvert}
              onCheckedChange={(checked) => {
                const next = checked === true;
                const prev = autoDecryptOnAdvert;
                setAutoDecryptOnAdvert(next);
                void persistAppSettings({ auto_decrypt_dm_on_advert: next }, () =>
                  setAutoDecryptOnAdvert(prev)
                );
              }}
            />
            <span className="text-sm">{t('settings_db_auto_decrypt_label')}</span>
          </label>
          <p className="text-compact text-muted-foreground">{t('settings_db_auto_decrypt_desc')}</p>
        </div>
      </SettingsBlock>

      <SettingsBlock id="db-new-contacts">
        {/* ── New contacts ── */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold tracking-tight">
            {t('settings_db_new_contacts_heading')}
          </h3>
          <div className="space-y-1">
            <Label htmlFor="new-contacts-per-hour" className="text-sm">
              {t('settings_db_new_contacts_limit_label')}
            </Label>
            <Input
              id="new-contacts-per-hour"
              type="number"
              min="0"
              max="100000"
              value={newContactsPerHour}
              onChange={(e) => setNewContactsPerHour(e.target.value)}
              onBlur={handleSaveNewContactsPerHour}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSaveNewContactsPerHour();
              }}
              className="w-28"
            />
          </div>
          <p className="text-compact text-muted-foreground">
            {t('settings_db_new_contacts_limit_desc')}
          </p>
          <label className="flex items-center gap-3 cursor-pointer">
            <Checkbox
              checked={contactCleanup}
              onCheckedChange={(checked) => {
                const next = checked === true;
                const prev = contactCleanup;
                setContactCleanup(next);
                void persistAppSettings({ contact_cleanup_enabled: next }, () =>
                  setContactCleanup(prev)
                );
              }}
            />
            <span className="text-sm">{t('settings_db_contact_cleanup_label')}</span>
          </label>
          <p className="text-compact text-muted-foreground">
            {t('settings_db_contact_cleanup_desc')}
          </p>
        </div>
      </SettingsBlock>

      <SettingsBlock id="db-backup">
        {/* ── Backup ── */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold tracking-tight">
            {t('settings_db_backup_heading')}
          </h3>
          <p className="text-compact text-muted-foreground">{t('settings_db_backup_desc')}</p>

          <a
            href={api.downloadBackupUrl()}
            download
            className="inline-block"
            onClick={(e) => void startDownload(e, api.downloadBackupUrl(), false)}
          >
            <Button type="button" variant="secondary">
              {t('settings_db_backup_download')}
            </Button>
          </a>

          <div className="space-y-1.5">
            <a
              href={api.downloadUpstreamExportUrl()}
              download
              className="inline-block"
              onClick={(e) => void startDownload(e, api.downloadUpstreamExportUrl(), true)}
            >
              <Button type="button" variant="secondary">
                {t('settings_db_upstream_export_download')}
              </Button>
            </a>
            <p className="text-compact text-muted-foreground">
              {t('settings_db_upstream_export_desc')}
            </p>
          </div>

          <label className="flex items-center gap-3 cursor-pointer">
            <Checkbox
              checked={backupToPath}
              onCheckedChange={(checked) => {
                const next = checked === true;
                const prev = backupToPath;
                setBackupToPath(next);
                void persistAppSettings({ backup_to_path_enabled: next }, () =>
                  setBackupToPath(prev)
                );
              }}
            />
            <span className="text-sm">{t('settings_db_backup_server_toggle')}</span>
          </label>

          {backupToPath && (
            <div className="space-y-1.5">
              <Label htmlFor="backup-path" className="text-sm font-medium">
                {t('settings_db_backup_path_label')}
              </Label>
              <Input
                id="backup-path"
                value={backupPath}
                placeholder={t('settings_db_backup_path_placeholder')}
                onChange={(e) => setBackupPath(e.target.value)}
                onBlur={() => {
                  const trimmed = backupPath.trim();
                  setBackupPath(trimmed);
                  const prev = appSettings.backup_destination_path ?? '';
                  if (trimmed !== prev) {
                    void persistAppSettings({ backup_destination_path: trimmed }, () =>
                      setBackupPath(prev)
                    );
                  }
                }}
                className="font-mono text-xs"
              />
              <Button
                type="button"
                disabled={savingBackup || !backupPath.trim()}
                onClick={handleSaveBackupToServer}
              >
                {t('settings_db_backup_save_now')}
              </Button>
            </div>
          )}

          <SettingsBackupRestore
            key={haImportVersion}
            appSettings={appSettings}
            persist={persistAppSettings}
            refreshToken={backupListVersion}
          />

          {health?.ha_addon === true && (
            <HaImportSection onStaged={() => setHaImportVersion((v) => v + 1)} />
          )}
        </div>
      </SettingsBlock>

      <SettingsBlock id="db-registry">
        {/* Channel Registry */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold tracking-tight">
            {t('settings_db_registry_heading')}
          </h3>
          <div className="space-y-1.5">
            <Label htmlFor="registry-sync-url" className="text-sm font-medium">
              {t('settings_db_registry_url_label')}
            </Label>
            <Input
              id="registry-sync-url"
              type="url"
              value={syncUrl}
              placeholder="https://example.com/channels.json"
              onChange={(e) => setSyncUrl(e.target.value)}
              onBlur={() => {
                const trimmed = syncUrl.trim();
                setSyncUrl(trimmed);
                void persistAppSettings({ registry_sync_url: trimmed }, () =>
                  setSyncUrl(appSettings.registry_sync_url ?? '')
                );
              }}
              className="font-mono text-xs"
            />
            <p className="text-compact text-muted-foreground">
              {t('settings_db_registry_url_hint_prefix')}
              <code className="text-xs">{`{"#name": "key"}`}</code>{' '}
              {t('settings_db_registry_url_hint_suffix')}
            </p>
          </div>
        </div>
      </SettingsBlock>

      <SettingsBlock id="db-wordlist">
        {/* Channel Finder Wordlist */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold tracking-tight">
              {t('settings_db_wordlist_heading')}
            </h3>
            <Button
              variant="outline"
              size="sm"
              onClick={handleSyncWordlist}
              disabled={wordlistSyncing || cleanWordlistUrls(wordlistSyncUrls).length === 0}
            >
              {wordlistSyncing
                ? t('settings_db_wordlist_syncing')
                : t('settings_db_wordlist_sync_button')}
            </Button>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="wordlist-sync-url-new" className="text-sm font-medium">
              {t('settings_db_wordlist_url_label')}
            </Label>
            {wordlistSyncUrls.length > 0 && (
              <ul className="space-y-2">
                {wordlistSyncUrls.map((url, index) => {
                  const source = wordlistSources?.find((s) => s.url === url.trim());
                  return (
                    <li key={index} className="space-y-1">
                      <div className="flex gap-2">
                        <Input
                          type="url"
                          value={url}
                          aria-label={t('settings_db_wordlist_url_aria', { index: index + 1 })}
                          onChange={(e) =>
                            setWordlistSyncUrls((urls) =>
                              urls.map((existing, i) => (i === index ? e.target.value : existing))
                            )
                          }
                          onBlur={handleWordlistUrlBlur}
                          className="font-mono text-xs"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="shrink-0 border-destructive/50 text-destructive hover:bg-destructive/10"
                          onClick={() => handleRemoveWordlistUrl(index)}
                          aria-label={t('settings_db_wordlist_remove_aria', { url })}
                        >
                          {t('settings_db_wordlist_remove_button')}
                        </Button>
                      </div>
                      {source &&
                        (source.ok ? (
                          <p className="text-xs text-muted-foreground">
                            {t('settings_db_wordlist_source_ok', { count: source.count })}
                          </p>
                        ) : (
                          <p className="text-xs text-destructive break-all" role="alert">
                            {t('settings_db_wordlist_source_failed', {
                              error: source.error ?? t('error_unknown'),
                            })}
                          </p>
                        ))}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="flex gap-2">
              <Input
                id="wordlist-sync-url-new"
                type="url"
                value={newWordlistUrl}
                placeholder="https://example.com/wordlist.json"
                disabled={wordlistSyncUrls.length >= MAX_WORDLIST_SYNC_URLS}
                onChange={(e) => setNewWordlistUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddWordlistUrl();
                  }
                }}
                className="font-mono text-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                disabled={
                  !newWordlistUrl.trim() || wordlistSyncUrls.length >= MAX_WORDLIST_SYNC_URLS
                }
                onClick={handleAddWordlistUrl}
              >
                {t('settings_db_wordlist_add_button')}
              </Button>
            </div>
            <p className="text-compact text-muted-foreground">
              {t('settings_db_wordlist_url_hint', { max: MAX_WORDLIST_SYNC_URLS })}
            </p>
            <p className="text-compact text-muted-foreground">
              {t('settings_db_wordlist_cached_count', { count: syncedWordCount })}
            </p>
          </div>
        </div>
      </SettingsBlock>

      <SettingsBlock id="db-analyzers">
        {/* External Analyzers */}
        <div className="space-y-3">
          <h3 className="text-base font-semibold tracking-tight">
            {t('settings_db_analyzer_heading')}
          </h3>
          <p className="text-compact text-muted-foreground">
            {t('settings_db_analyzer_desc_prefix')} <code className="text-xs">{'{pubkey}'}</code>{' '}
            {t('settings_db_analyzer_desc_mid')} <code className="text-xs">{'{hash}'}</code>{' '}
            {t('settings_db_analyzer_desc_channel_mid')} <code className="text-xs">{'{name}'}</code>{' '}
            {t('settings_db_analyzer_desc_channel_or')}{' '}
            <code className="text-xs">{'{channel}'}</code> {t('settings_db_analyzer_desc_suffix')}
          </p>
          <p className="text-compact text-warning">{t('settings_db_analyzer_privacy')}</p>

          {analyzerSites.length > 0 ? (
            <ul className="space-y-2">
              {analyzerSites.map((site, index) =>
                editingIndex === index ? (
                  <li
                    key={`${site.name}-${index}`}
                    className="rounded-md border border-border p-2.5 space-y-2"
                  >
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">{t('common_name')}</Label>
                      <Input
                        aria-label={t('settings_db_analyzer_edit_name_aria', { name: site.name })}
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        {t('settings_db_analyzer_node_url_label')}
                      </Label>
                      <Input
                        aria-label={t('settings_db_analyzer_edit_node_url_aria', {
                          name: site.name,
                        })}
                        value={editNodeUrl}
                        onChange={(e) => setEditNodeUrl(e.target.value)}
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        {t('settings_db_analyzer_packet_url_label')}
                      </Label>
                      <Input
                        aria-label={t('settings_db_analyzer_edit_packet_url_aria', {
                          name: site.name,
                        })}
                        value={editPacketUrl}
                        onChange={(e) => setEditPacketUrl(e.target.value)}
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        {t('settings_db_analyzer_channel_url_label')}
                      </Label>
                      <Input
                        aria-label={t('settings_db_analyzer_edit_channel_url_aria', {
                          name: site.name,
                        })}
                        value={editChannelUrl}
                        onChange={(e) => setEditChannelUrl(e.target.value)}
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleSaveEditAnalyzerSite(index)}
                        aria-label={t('settings_db_analyzer_save_aria', { name: site.name })}
                      >
                        {t('common_save')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditingIndex(null)}
                        aria-label={t('settings_db_analyzer_cancel_aria', { name: site.name })}
                      >
                        {t('common_cancel')}
                      </Button>
                    </div>
                  </li>
                ) : (
                  <li
                    key={`${site.name}-${index}`}
                    className="rounded-md border border-border p-2.5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-sm font-medium">{site.name}</div>
                      <div className="text-xs font-mono text-muted-foreground break-all">
                        {site.node_url_template}
                      </div>
                      {site.packet_url_template && (
                        <div className="text-xs font-mono text-muted-foreground break-all">
                          {site.packet_url_template}
                        </div>
                      )}
                      {site.channel_url_template && (
                        <div className="text-xs font-mono text-muted-foreground break-all">
                          {site.channel_url_template}
                        </div>
                      )}
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleStartEditAnalyzerSite(index)}
                        aria-label={t('settings_db_analyzer_edit_aria', { name: site.name })}
                      >
                        {t('settings_db_analyzer_edit_button')}
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="border-destructive/50 text-destructive hover:bg-destructive/10"
                        onClick={() => handleRemoveAnalyzerSite(index)}
                        aria-label={t('settings_db_analyzer_remove_aria', { name: site.name })}
                      >
                        {t('settings_db_analyzer_remove_button')}
                      </Button>
                    </div>
                  </li>
                )
              )}
            </ul>
          ) : (
            <p className="text-compact text-muted-foreground italic">
              {t('settings_db_analyzer_empty')}
            </p>
          )}

          <div className="rounded-md border border-border p-3 space-y-2">
            <div className="space-y-1.5">
              <Label htmlFor="analyzer-name" className="text-xs text-muted-foreground">
                {t('common_name')}
              </Label>
              <Input
                id="analyzer-name"
                value={draftName}
                placeholder="mc-radar"
                onChange={(e) => setDraftName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="analyzer-node-url" className="text-xs text-muted-foreground">
                {t('settings_db_analyzer_node_url_label')}
              </Label>
              <Input
                id="analyzer-node-url"
                value={draftNodeUrl}
                placeholder="https://mc-radar.woodwar.com/node/{pubkey}"
                onChange={(e) => setDraftNodeUrl(e.target.value)}
                className="font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="analyzer-packet-url" className="text-xs text-muted-foreground">
                {t('settings_db_analyzer_packet_url_label')}
              </Label>
              <Input
                id="analyzer-packet-url"
                value={draftPacketUrl}
                placeholder="https://example.com/#packets?hash={hash}"
                onChange={(e) => setDraftPacketUrl(e.target.value)}
                className="font-mono text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="analyzer-channel-url" className="text-xs text-muted-foreground">
                {t('settings_db_analyzer_channel_url_label')}
              </Label>
              <Input
                id="analyzer-channel-url"
                value={draftChannelUrl}
                placeholder="https://example.com/#channels?channel={name}"
                onChange={(e) => setDraftChannelUrl(e.target.value)}
                className="font-mono text-xs"
              />
            </div>
            <Button variant="outline" onClick={handleAddAnalyzerSite} className="w-full">
              {t('settings_db_analyzer_add_button')}
            </Button>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="analyzer-lookup-url">{t('settings_db_analyzer_lookup_label')}</Label>
            <Input
              id="analyzer-lookup-url"
              type="url"
              value={analyzerUrl}
              placeholder="https://meshcore-analyzer.eu"
              onChange={(e) => setAnalyzerUrl(e.target.value)}
              onBlur={handleSaveAnalyzerUrl}
              className="font-mono text-xs"
            />
            <p className="text-compact text-muted-foreground">
              {t('settings_db_analyzer_lookup_desc')}
            </p>
          </div>
        </div>
      </SettingsBlock>
    </div>
  );
}

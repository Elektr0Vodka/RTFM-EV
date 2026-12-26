import { downloadBlob } from '../utils/download';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Upload,
  Download,
  FileText,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Users,
} from 'lucide-react';
import type { Channel, ChannelImportResult } from '../types';
import { api } from '../api';
import { useT } from '../i18n';
import { ChannelNameClashError, splitLinesLikeServer } from '../utils/channelNameClash';
import { findNameClashes } from '../utils/channelShare';
import { hiddenInName, shownName } from '../utils/meshNames';
import { isPublicChannelKey, PUBLIC_CHANNEL_NAME } from '../utils/publicChannel';
import { toast } from './ui/sonner';
import { CommunitiesPanel } from './CommunitiesPanel';
import { Button } from './ui/button';
import { Tabs, TabsList, TabsTrigger } from './ui/tabs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Checkbox } from './ui/checkbox';

// ── Types ────────────────────────────────────────────────────────────────────

export interface CrackerFoundChannel {
  name: string;
  key: string;
}

export interface ChannelImportExportModalProps {
  open: boolean;
  onClose: () => void;
  channels: Channel[];
  crackerFoundChannels: CrackerFoundChannel[];
  onChannelsImported: (channels: Channel[]) => void;
}

type ExportMode = 'all' | 'selected' | 'finder';
type TabId = 'export' | 'import' | 'communities';

// ── Helpers ──────────────────────────────────────────────────────────────────

// Both lines match app/routers/channels.py.
const EXPORT_FORMAT_LINE = '# Format: name - 32-char-hex-key (hashtag channel names start with #)';
// Header of earlier exports, which put '#' in front of every channel name.
const PREFIXED_EXPORT_FORMAT_LINE = '# Format: #channel-name - 32-char-hex-key';

function formatExportContent(channels: Channel[], _label: string): string {
  const date = new Date().toISOString().slice(0, 10);
  const lines = [
    `# MeshCore Channel Export - ${date}`,
    EXPORT_FORMAT_LINE,
    '# Import this file in Remote Terminal for MeshCore via Channels → Import',
    '',
  ];
  for (const c of channels) {
    lines.push(`${c.name} - ${c.key.toLowerCase()}`);
  }
  return lines.join('\n') + '\n';
}

function triggerDownload(content: string, filename: string): void {
  downloadBlob(new Blob([content], { type: 'text/plain; charset=utf-8' }), filename);
}

/** After the name warning comes up, a click sooner than this is not an answer. */
const CLASH_ANSWER_PAUSE_MS = 600;

interface ParsedImportLine {
  name: string;
  key: string;
  isNew: boolean;
}

/** The name the server will give an imported line; see app/routers/channels.py. */
function importedName(
  name: string,
  key: string,
  prefixed: boolean,
  deriveKey: (hashtag: string) => string
): string {
  if (isPublicChannelKey(key)) return PUBLIC_CHANNEL_NAME;
  const derivesKey = (hashtag: string) => deriveKey(hashtag).toLowerCase() === key;
  if (name.startsWith('#')) {
    return prefixed && name.length > 1 && !derivesKey(name) ? name.slice(1) : name;
  }
  return derivesKey(`#${name}`) ? `#${name}` : name;
}

function parseImportFile(
  text: string,
  existingKeys: Set<string>,
  deriveKey: (hashtag: string) => string
): {
  valid: ParsedImportLine[];
  invalid: string[];
} {
  // Split as the server does, so the preview shows the lines it will read.
  const lines = splitLinesLikeServer(text);
  const prefixed = lines.some((line) => line.trim() === PREFIXED_EXPORT_FORMAT_LINE);
  const valid: ParsedImportLine[] = [];
  const invalid: string[] = [];

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    // The last ' - ', because a channel name may contain one.
    const separator = line.lastIndexOf(' - ');
    const namePart = line.slice(0, separator);
    const key = line
      .slice(separator + 3)
      .trim()
      .toLowerCase();

    if (separator < 0 || !/^[0-9a-f]{32}$/.test(key)) {
      // A '#' line without a key is a comment, such as the export's header.
      if (!line.startsWith('#')) invalid.push(line);
      continue;
    }
    valid.push({
      name: importedName(namePart.trim(), key, prefixed, deriveKey),
      key,
      isNew: !existingKeys.has(key.toUpperCase()),
    });
  }
  return { valid, invalid };
}

// ── Component ─────────────────────────────────────────────────────────────────

export function ChannelImportExportModal({
  open,
  onClose,
  channels,
  crackerFoundChannels,
  onChannelsImported,
}: ChannelImportExportModalProps) {
  const t = useT();
  const [activeTab, setActiveTab] = useState<TabId>('export');

  // ── Export state ──────────────────────────────────────────────────────────
  const [exportMode, setExportMode] = useState<ExportMode>('all');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  const toggleSelected = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const toggleAll = () => {
    if (selectedKeys.size === channels.length) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(channels.map((c) => c.key)));
    }
  };

  const handleExport = () => {
    let toExport: Channel[];
    let suffix: string;

    if (exportMode === 'all') {
      toExport = channels;
      suffix = 'all';
    } else if (exportMode === 'selected') {
      toExport = channels.filter((c) => selectedKeys.has(c.key));
      if (toExport.length === 0) {
        toast.warning(t('channel_io_toast_no_channels_selected_title'), {
          description: t('channel_io_toast_no_channels_selected_desc'),
        });
        return;
      }
      suffix = 'selected';
    } else {
      // finder
      toExport = crackerFoundChannels.map((cf) => ({
        key: cf.key.toUpperCase(),
        name: cf.name.startsWith('#') ? cf.name : `#${cf.name}`,
        is_hashtag: true,
        on_radio: false,
        flood_scope_override: null,
        path_hash_mode_override: null,
        last_read_at: null,
        favorite: false,
        muted: false,
      }));
      if (toExport.length === 0) {
        toast.warning(t('channel_io_no_channels_found_yet'), {
          description: t('channel_io_toast_no_channels_found_desc'),
        });
        return;
      }
      suffix = 'finder';
    }

    const date = new Date().toISOString().slice(0, 10);
    const content = formatExportContent(toExport, suffix);
    triggerDownload(content, `meshcore_channels_${date}_${suffix}.txt`);
    toast.success(t('channel_io_toast_exported', { count: toExport.length }));
  };

  // ── Import state ──────────────────────────────────────────────────────────
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [parsedLines, setParsedLines] = useState<ParsedImportLine[] | null>(null);
  const [invalidLines, setInvalidLines] = useState<string[]>([]);
  const [tryHistorical, setTryHistorical] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ChannelImportResult | null>(null);

  const existingKeys = new Set(channels.map((c) => c.key.toUpperCase()));
  // Lines that would add a second channel under a name the user already has.
  const previewClashes = findNameClashes(
    (parsedLines ?? []).filter((line) => line.isNew),
    channels
  );
  // The names the server refused the file for. It reads the file itself, so
  // these are the names the user is asked about, and the only ones sent back
  // as agreed. Null until the server has answered.
  const [confirmNames, setConfirmNames] = useState<string[] | null>(null);
  // When the question came up: a click right after it is the same click (a
  // double click, a held Enter), not an answer.
  const warnedAtRef = useRef(0);

  // A closed dialog forgets the answer.
  useEffect(() => {
    if (!open) setConfirmNames(null);
  }, [open]);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      setImportFile(file);
      setImportResult(null);
      // The lines on screen are the old file's until the new one is read.
      setParsedLines(null);
      setInvalidLines([]);
      setConfirmNames(null);

      const reader = new FileReader();
      reader.onload = async (ev) => {
        const text = ev.target?.result as string;
        // Loaded on demand; SHA-256 in plain JS also works on http installs.
        const { deriveKeyFromRoomName } = await import('meshcore-hashtag-cracker');
        const { valid, invalid } = parseImportFile(text, existingKeys, deriveKeyFromRoomName);
        setParsedLines(valid);
        setInvalidLines(invalid);
      };
      reader.readAsText(file);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [channels]
  );

  const handleImport = async () => {
    if (!importFile || importing) return;
    if (confirmNames !== null && Date.now() - warnedAtRef.current < CLASH_ANSWER_PAUSE_MS) {
      // Too soon to be an answer; the pause starts again.
      warnedAtRef.current = Date.now();
      return;
    }
    setImporting(true);
    try {
      // The first request never agrees to anything: the server says which
      // names there are, and only those, once shown, are sent back.
      const result = await api.importChannels(importFile, tryHistorical, confirmNames ?? []);
      setImportResult(result);
      onChannelsImported(result.imported_channels);
      toast.success(t('channel_io_toast_import_complete_title'), { description: result.message });
    } catch (err) {
      if (err instanceof ChannelNameClashError) {
        // Nothing was added. Ask about the names the server found.
        setConfirmNames(err.names);
        warnedAtRef.current = Date.now();
        return;
      }
      toast.error(t('channel_io_toast_import_failed_title'), {
        description: err instanceof Error ? err.message : t('channel_io_unknown_error'),
      });
    } finally {
      setImporting(false);
    }
  };

  /** A name from a file for the warning: as it is shown, with what is not. */
  const describeName = (name: string) => {
    const hidden = hiddenInName(name);
    const shown = shownName(name) || t('channel_import_name_blank');
    return hidden.length > 0
      ? t('channel_import_name_hidden', { name: shown, chars: hidden.slice(0, 8).join(' ') })
      : shown;
  };
  const warnedNames = confirmNames ?? previewClashes;

  const resetImport = () => {
    setImportFile(null);
    setParsedLines(null);
    setInvalidLines([]);
    setImportResult(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const newCount = parsedLines?.filter((l) => l.isNew).length ?? 0;
  const dupCount = parsedLines?.filter((l) => !l.isNew).length ?? 0;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="lg" className="max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{t('channel_io_title')}</DialogTitle>
          <DialogDescription>{t('channel_io_description')}</DialogDescription>
        </DialogHeader>

        {/* Tab bar */}
        <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as TabId)}>
          <TabsList className="w-fit">
            <TabsTrigger value="export" className="gap-1.5">
              <Download className="h-3.5 w-3.5" />
              {t('channel_export')}
            </TabsTrigger>
            <TabsTrigger value="import" className="gap-1.5">
              <Upload className="h-3.5 w-3.5" />
              {t('channel_import')}
            </TabsTrigger>
            <TabsTrigger value="communities" className="gap-1.5">
              <Users className="h-3.5 w-3.5" />
              {t('community_tab')}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex-1 overflow-y-auto space-y-4 py-2">
          {/* ── Export tab ──────────────────────────────────────────────── */}
          {activeTab === 'export' && (
            <>
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">{t('channel_io_choose_channels')}</p>
                <div className="space-y-1.5">
                  {[
                    {
                      id: 'all' as ExportMode,
                      label: t('channel_io_option_all_label'),
                      sub: t('channel_io_option_all_sub', { count: channels.length }),
                    },
                    {
                      id: 'selected' as ExportMode,
                      label: t('channel_io_option_selected_label'),
                      sub: t('channel_io_option_selected_sub', { count: selectedKeys.size }),
                    },
                    {
                      id: 'finder' as ExportMode,
                      label: t('channel_io_option_finder_label'),
                      sub:
                        crackerFoundChannels.length === 0
                          ? t('channel_io_no_channels_found_yet')
                          : t('channel_io_discovered_count', {
                              count: crackerFoundChannels.length,
                            }),
                    },
                  ].map(({ id, label, sub }) => (
                    <label key={id} className="flex items-start gap-2.5 cursor-pointer group">
                      <input
                        type="radio"
                        name="exportMode"
                        value={id}
                        checked={exportMode === id}
                        onChange={() => setExportMode(id)}
                        className="mt-0.5"
                      />
                      <div>
                        <span className="text-sm font-medium">{label}</span>
                        <span className="text-xs text-muted-foreground ml-2">{sub}</span>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* Channel selection list (only when 'selected') */}
              {exportMode === 'selected' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground uppercase tracking-wide">
                      {t('channel_io_channels_label')}
                    </span>
                    <Button variant="link" size="inline" onClick={toggleAll} className="text-xs">
                      {selectedKeys.size === channels.length
                        ? t('channel_io_deselect_all')
                        : t('channel_io_select_all')}
                    </Button>
                  </div>
                  <div className="max-h-48 overflow-y-auto rounded-md border border-border/70 divide-y divide-border/40">
                    {channels.map((c) => (
                      <label
                        key={c.key}
                        className="flex items-center gap-2.5 px-3 py-1.5 hover:bg-accent/50 cursor-pointer"
                      >
                        <Checkbox
                          size="sm"
                          checked={selectedKeys.has(c.key)}
                          onChange={() => toggleSelected(c.key)}
                        />
                        <span className="text-sm flex-1 truncate">{c.name}</span>
                        <span className="text-micro text-muted-foreground font-mono">
                          {c.key.slice(0, 8)}…
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Finder list preview */}
              {exportMode === 'finder' && crackerFoundChannels.length > 0 && (
                <div className="max-h-40 overflow-y-auto rounded-md border border-border/70 divide-y divide-border/40">
                  {crackerFoundChannels.map((c) => (
                    <div key={c.key} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                      <span className="text-success font-medium">
                        {c.name.startsWith('#') ? c.name : `#${c.name}`}
                      </span>
                      <span className="text-micro text-muted-foreground font-mono ml-auto">
                        {c.key.slice(0, 8)}…
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <p className="text-xs text-muted-foreground">
                {t('channel_io_format_prefix')}{' '}
                {/* eslint-disable-next-line i18next/no-literal-string */}
                <code className="font-mono bg-muted px-1 rounded">name - hex-key</code>{' '}
                {t('channel_io_format_suffix')}
              </p>
            </>
          )}

          {/* ── Communities tab ─────────────────────────────────────────── */}
          {activeTab === 'communities' && (
            <CommunitiesPanel onChannelsChanged={() => onChannelsImported([])} />
          )}

          {/* ── Import tab ──────────────────────────────────────────────── */}
          {activeTab === 'import' && (
            <>
              {importResult ? (
                /* Result view */
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-sm">
                    <div className="rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-center">
                      <CheckCircle2 className="h-4 w-4 text-success mx-auto mb-1" />
                      <div className="font-medium">{importResult.imported_channels.length}</div>
                      <div className="text-micro text-muted-foreground uppercase tracking-wide">
                        {t('channel_io_result_imported')}
                      </div>
                    </div>
                    <div className="rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-center">
                      <AlertCircle className="h-4 w-4 text-muted-foreground mx-auto mb-1" />
                      <div className="font-medium">{importResult.duplicate_count}</div>
                      <div className="text-micro text-muted-foreground uppercase tracking-wide">
                        {t('channel_io_result_already_present')}
                      </div>
                    </div>
                    <div className="rounded-md border border-border/70 bg-muted/30 px-3 py-2 text-center">
                      <XCircle className="h-4 w-4 text-destructive mx-auto mb-1" />
                      <div className="font-medium">{importResult.invalid_lines.length}</div>
                      <div className="text-micro text-muted-foreground uppercase tracking-wide">
                        {t('channel_io_result_invalid')}
                      </div>
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground">{importResult.message}</p>
                  {importResult.decrypt_started && (
                    <p className="text-xs text-success">{t('channel_io_decrypt_started')}</p>
                  )}
                  {importResult.invalid_lines.length > 0 && (
                    <div className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
                      {t('channel_io_skipped_invalid_lines', {
                        lines: importResult.invalid_lines.join(', '),
                      })}
                    </div>
                  )}
                  <Button variant="outline" size="sm" onClick={resetImport}>
                    {t('channel_io_import_another_file')}
                  </Button>
                </div>
              ) : (
                /* File picker + preview */
                <div className="space-y-3">
                  <div
                    className="flex flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed border-border/60 px-4 py-6 cursor-pointer hover:border-border hover:bg-accent/20 transition-colors"
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(e) => e.key === 'Enter' && fileInputRef.current?.click()}
                    role="button"
                    tabIndex={0}
                    aria-label={t('channel_io_select_file_aria')}
                  >
                    <FileText className="h-6 w-6 text-muted-foreground" />
                    <p className="text-sm text-muted-foreground text-center">
                      {importFile ? importFile.name : t('channel_io_click_to_select')}
                    </p>
                    {!importFile && (
                      <p className="text-xs text-muted-foreground/70 text-center">
                        {t('channel_io_format_prefix')}{' '}
                        <code className="font-mono">{'name - hex-key'}</code>{' '}
                        {t('channel_io_format_per_line')}
                      </p>
                    )}
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".txt,text/plain"
                    className="hidden"
                    onChange={handleFileChange}
                  />

                  {warnedNames.length > 0 && !importResult && (
                    <p
                      className="rounded-md border border-destructive/60 px-2 py-1.5 text-xs text-destructive"
                      role="alert"
                      data-testid="channel-import-clash"
                    >
                      {t('channel_import_name_clash', {
                        names: warnedNames.map(describeName).join(', '),
                      })}
                      {confirmNames !== null && ` ${t('channel_import_name_clash_again')}`}
                    </p>
                  )}
                  {parsedLines !== null && (
                    <>
                      {/* Summary counts */}
                      <div className="grid grid-cols-3 gap-2 text-sm">
                        <div className="rounded-md border border-border/70 bg-muted/30 px-2 py-1.5 text-center">
                          <div className="font-medium text-success">{newCount}</div>
                          <div className="text-micro text-muted-foreground uppercase tracking-wide">
                            {t('channel_io_new_label')}
                          </div>
                        </div>
                        <div className="rounded-md border border-border/70 bg-muted/30 px-2 py-1.5 text-center">
                          <div className="font-medium text-muted-foreground">{dupCount}</div>
                          <div className="text-micro text-muted-foreground uppercase tracking-wide">
                            {t('channel_io_result_already_present')}
                          </div>
                        </div>
                        <div className="rounded-md border border-border/70 bg-muted/30 px-2 py-1.5 text-center">
                          <div className="font-medium text-destructive">{invalidLines.length}</div>
                          <div className="text-micro text-muted-foreground uppercase tracking-wide">
                            {t('channel_io_result_invalid')}
                          </div>
                        </div>
                      </div>

                      {/* Preview list (new only) */}
                      {newCount > 0 && (
                        <div className="space-y-1">
                          <p className="text-xs text-muted-foreground uppercase tracking-wide">
                            {t('channel_io_channels_to_add', { count: newCount })}
                          </p>
                          <div className="max-h-36 overflow-y-auto rounded-md border border-border/70 divide-y divide-border/40">
                            {parsedLines
                              .filter((l) => l.isNew)
                              .map((l) => (
                                <div
                                  key={l.key}
                                  className="flex items-center gap-2 px-3 py-1.5 text-sm"
                                >
                                  <span className="font-medium flex-1 truncate">{l.name}</span>
                                  <span className="text-micro text-muted-foreground font-mono">
                                    {l.key.slice(0, 8)}…
                                  </span>
                                </div>
                              ))}
                          </div>
                        </div>
                      )}

                      <label className="flex items-start gap-2 cursor-pointer text-sm">
                        <Checkbox
                          size="sm"
                          checked={tryHistorical}
                          onChange={(e) => setTryHistorical(e.target.checked)}
                          className="mt-0.5"
                        />
                        <div>
                          <span>{t('channel_io_decrypt_checkbox_label')}</span>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {t('channel_io_decrypt_checkbox_helper')}
                          </p>
                        </div>
                      </label>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <DialogFooter>
          {activeTab === 'communities' ? (
            <Button onClick={onClose}>{t('common_close')}</Button>
          ) : activeTab === 'export' ? (
            <>
              <Button variant="outline" onClick={onClose}>
                {t('common_cancel')}
              </Button>
              <Button onClick={handleExport}>
                <Download className="h-4 w-4 mr-1.5" />
                {t('channel_export')}
              </Button>
            </>
          ) : importResult ? (
            <Button onClick={onClose}>{t('common_close')}</Button>
          ) : (
            <>
              <Button variant="outline" onClick={onClose}>
                {t('common_cancel')}
              </Button>
              <Button
                onClick={handleImport}
                // A held key is one press.
                onKeyDown={(e) => {
                  if (e.repeat) e.preventDefault();
                }}
                disabled={!importFile || newCount === 0 || importing}
              >
                {importing
                  ? t('channel_io_importing')
                  : confirmNames !== null
                    ? t('channel_import_add_anyway')
                    : t('channel_io_import_count', { count: newCount })}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

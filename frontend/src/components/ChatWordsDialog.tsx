import { useCallback, useEffect, useMemo, useState } from 'react';

import { api } from '../api';
import { useT } from '../i18n';
import type {
  ChannelMentionsResult,
  ChatWordCandidate,
  ChatWordsConfig,
  WordlistMeta,
} from '../types';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { toast } from './ui/sonner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { Select } from './ui/select';
import { formatTime } from '../utils/messageParser';
import { Table, TableBody, TableCell, TableHeader, TableRow } from './ui/table';

const NEW_LIST = 'new';

const SCAN_RANGES: { value: string; hours: number | null; key: string }[] = [
  { value: '24', hours: 24, key: 'chat_words_range_24h' },
  { value: '168', hours: 168, key: 'chat_words_range_7d' },
  { value: '720', hours: 720, key: 'chat_words_range_30d' },
  { value: 'all', hours: null, key: 'chat_words_range_all' },
];

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Pick a stored wordlist, or name a new one. */
function TargetPicker({
  id,
  wordlists,
  target,
  onTarget,
  newName,
  onNewName,
}: {
  id: string;
  wordlists: WordlistMeta[];
  target: string;
  onTarget: (value: string) => void;
  newName: string;
  onNewName: (value: string) => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Label htmlFor={id}>{t('chat_words_target_label')}</Label>
      <Select
        fieldSize="sm"
        id={id}
        className="w-auto"
        value={target}
        onChange={(event) => onTarget(event.target.value)}
      >
        {wordlists.map((list) => (
          <option key={list.id} value={String(list.id)}>
            {list.name}
          </option>
        ))}
        <option value={NEW_LIST}>{t('chat_words_target_new')}</option>
      </Select>
      {target === NEW_LIST && (
        <Input
          aria-label={t('chat_words_new_list_name')}
          className="h-8 w-40"
          value={newName}
          maxLength={128}
          placeholder={t('chat_words_default_list_name')}
          onChange={(event) => onNewName(event.target.value)}
        />
      )}
    </div>
  );
}

/** A table of candidate words with checkboxes and a "hide known" switch. */
function WordPicker({
  words,
  loadedWords,
  selected,
  onSelected,
}: {
  words: ChatWordCandidate[];
  loadedWords: Set<string>;
  selected: Set<string>;
  onSelected: (next: Set<string>) => void;
}) {
  const t = useT();
  const [hideKnown, setHideKnown] = useState(true);
  const shown = useMemo(
    () => (hideKnown ? words.filter((w) => !loadedWords.has(w.word)) : words),
    [hideKnown, words, loadedWords]
  );
  const selectedShown = shown.filter((w) => selected.has(w.word)).length;

  const toggle = (word: string) => {
    const next = new Set(selected);
    if (next.has(word)) next.delete(word);
    else next.add(word);
    onSelected(next);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2 cursor-pointer text-muted-foreground">
          <input
            type="checkbox"
            checked={hideKnown}
            onChange={(event) => setHideKnown(event.target.checked)}
            className="rounded"
          />
          {t('chat_words_hide_known')}
        </label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onSelected(new Set(shown.map((w) => w.word)))}
        >
          {t('chat_words_select_all')}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => onSelected(new Set())}>
          {t('chat_words_select_none')}
        </Button>
        <span className="text-xs text-muted-foreground">
          {t('chat_words_shown_count', { shown: shown.length, selected: selectedShown })}
        </span>
      </div>
      <div className="max-h-72 overflow-auto rounded border border-border">
        {shown.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">{t('chat_words_no_words')}</p>
        ) : (
          <Table className="w-full text-sm">
            <TableHeader className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
              <TableRow>
                <th className="w-8 px-2 py-1" />
                <th className="px-2 py-1">{t('chat_words_col_word')}</th>
                <th className="px-2 py-1 text-right">{t('chat_words_col_mentions')}</th>
                <th className="px-2 py-1">{t('chat_words_col_channel')}</th>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((w) => (
                <TableRow key={w.word} className="border-t border-border">
                  <TableCell className="px-2 py-0.5">
                    <input
                      type="checkbox"
                      aria-label={w.word}
                      checked={selected.has(w.word)}
                      onChange={() => toggle(w.word)}
                      className="rounded"
                    />
                  </TableCell>
                  <TableCell className="px-2 py-0.5 font-mono">{w.word}</TableCell>
                  <TableCell className="px-2 py-0.5 text-right tabular-nums">
                    {w.mentions}
                  </TableCell>
                  <TableCell className="px-2 py-0.5 text-muted-foreground">
                    {w.channel ?? ''}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  );
}

/**
 * Learn from chat: build channel finder wordlists from words used in channel
 * chat, and see which #channel names people mention. Reads stored messages
 * only; nothing is sent on the radio.
 */
export function ChatWordsDialog({
  open,
  onClose,
  wordlists,
  loadedWords,
  onWordsAdded,
}: {
  open: boolean;
  onClose: () => void;
  wordlists: WordlistMeta[];
  /** Every word the finder holds now (lowercase). */
  loadedWords: Set<string>;
  /** Words went into this stored list. */
  onWordsAdded: (wordlistId: number) => void | Promise<void>;
}) {
  const t = useT();
  const [config, setConfig] = useState<ChatWordsConfig | null>(null);
  const [excludeText, setExcludeText] = useState('');
  const [liveTarget, setLiveTarget] = useState<string>(NEW_LIST);
  const [saving, setSaving] = useState(false);

  const [pending, setPending] = useState<ChatWordCandidate[]>([]);
  const [pendingSelected, setPendingSelected] = useState<Set<string>>(() => new Set());

  const [scanRange, setScanRange] = useState('720');
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<{
    words: ChatWordCandidate[];
    total: number;
    messages: number;
  } | null>(null);
  const [scanSelected, setScanSelected] = useState<Set<string>>(() => new Set());

  const [addTarget, setAddTarget] = useState<string>(NEW_LIST);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);

  const [mentions, setMentions] = useState<ChannelMentionsResult | null>(null);

  const applyConfig = useCallback((next: ChatWordsConfig) => {
    setConfig(next);
    setExcludeText(next.exclude_channels.join(', '));
    const target = next.wordlist_id === null ? NEW_LIST : String(next.wordlist_id);
    setLiveTarget(target);
    setAddTarget(target);
  }, []);

  const loadPending = useCallback(async () => {
    const result = await api.getChatWordsPending();
    setPending(result.words);
    setPendingSelected(new Set());
  }, []);

  const loadMentions = useCallback(async () => {
    setMentions(await api.getChannelMentions());
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    Promise.all([api.getChatWordsConfig(), api.getChatWordsPending(), api.getChannelMentions()])
      .then(([cfg, pend, ment]) => {
        if (cancelled) return;
        applyConfig(cfg);
        setPending(pend.words);
        setPendingSelected(new Set());
        setMentions(ment);
      })
      .catch((err) => {
        if (!cancelled) toast.error(t('chat_words_load_failed'), { description: errorText(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [open, applyConfig, t]);

  const saveLive = async () => {
    if (!config) return;
    setSaving(true);
    try {
      const next = await api.updateChatWordsConfig({
        enabled: config.enabled,
        mode: config.mode,
        mentions_enabled: config.mentions_enabled,
        exclude_channels: excludeText
          .split(',')
          .map((name) => name.trim())
          .filter(Boolean),
        ...(liveTarget === NEW_LIST
          ? { clear_wordlist: true }
          : { wordlist_id: Number(liveTarget) }),
      });
      applyConfig(next);
      toast.success(t('chat_words_saved'));
    } catch (err) {
      toast.error(t('chat_words_save_failed'), { description: errorText(err) });
    } finally {
      setSaving(false);
    }
  };

  const addWords = async (words: string[], after: (added: Set<string>) => void) => {
    if (words.length === 0) return;
    setBusy(true);
    try {
      const result = await api.addChatWords({
        words,
        wordlist_id: addTarget === NEW_LIST ? null : Number(addTarget),
        new_list_name: addTarget === NEW_LIST ? newName.trim() || undefined : undefined,
      });
      toast.success(t('chat_words_added_toast', { count: result.added }));
      after(new Set(words));
      setAddTarget(String(result.wordlist_id));
      setNewName('');
      await onWordsAdded(result.wordlist_id);
    } catch (err) {
      toast.error(t('chat_words_add_failed'), { description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const rejectPending = async () => {
    const words = [...pendingSelected];
    if (words.length === 0) return;
    setBusy(true);
    try {
      await api.rejectChatWords(words);
      toast.success(t('chat_words_rejected_toast', { count: words.length }));
      await loadPending();
    } catch (err) {
      toast.error(t('chat_words_reject_failed'), { description: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const clearRejected = async () => {
    try {
      const { cleared } = await api.clearRejectedChatWords();
      toast.success(t('chat_words_rejected_cleared', { count: cleared }));
    } catch (err) {
      toast.error(t('chat_words_reject_failed'), { description: errorText(err) });
    }
  };

  const runScan = async () => {
    const range = SCAN_RANGES.find((r) => r.value === scanRange) ?? SCAN_RANGES[2];
    setScanning(true);
    try {
      const result = await api.scanChatWords(range.hours);
      setScanResult({
        words: result.words,
        total: result.total,
        messages: result.messages_scanned,
      });
      setScanSelected(new Set());
    } catch (err) {
      toast.error(t('chat_words_scan_failed'), { description: errorText(err) });
    } finally {
      setScanning(false);
    }
  };

  const pendingCount = config?.pending_count ?? pending.length;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent size="xl" className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('chat_words_title')}</DialogTitle>
          <DialogDescription>{t('chat_words_desc')}</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="live" className="space-y-3">
          <TabsList>
            <TabsTrigger value="live">{t('chat_words_tab_live')}</TabsTrigger>
            <TabsTrigger value="review">
              {t('chat_words_tab_review', { count: pendingCount })}
            </TabsTrigger>
            <TabsTrigger value="scan">{t('chat_words_tab_scan')}</TabsTrigger>
            <TabsTrigger value="mentions">{t('chat_words_tab_mentions')}</TabsTrigger>
          </TabsList>

          <TabsContent value="live" className="space-y-3">
            {config === null ? (
              <p className="text-sm text-muted-foreground">{t('chat_words_loading')}</p>
            ) : (
              <>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.enabled}
                    onChange={(event) => setConfig({ ...config, enabled: event.target.checked })}
                    className="rounded"
                  />
                  {t('chat_words_live_enabled')}
                </label>
                <fieldset className="space-y-1 pl-6 text-sm">
                  <legend className="sr-only">{t('chat_words_mode_legend')}</legend>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="chat-words-mode"
                      checked={config.mode === 'review'}
                      onChange={() => setConfig({ ...config, mode: 'review' })}
                    />
                    {t('chat_words_mode_review')}
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="chat-words-mode"
                      checked={config.mode === 'auto'}
                      onChange={() => setConfig({ ...config, mode: 'auto' })}
                    />
                    {t('chat_words_mode_auto')}
                  </label>
                </fieldset>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Label htmlFor="chat-words-live-target">{t('chat_words_live_target')}</Label>
                  <Select
                    fieldSize="sm"
                    id="chat-words-live-target"
                    className="w-auto"
                    value={liveTarget}
                    onChange={(event) => setLiveTarget(event.target.value)}
                  >
                    {wordlists.map((list) => (
                      <option key={list.id} value={String(list.id)}>
                        {list.name}
                      </option>
                    ))}
                    <option value={NEW_LIST}>{t('chat_words_live_target_new')}</option>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="chat-words-exclude">{t('chat_words_exclude_label')}</Label>
                  <Input
                    id="chat-words-exclude"
                    value={excludeText}
                    onChange={(event) => setExcludeText(event.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">{t('chat_words_exclude_help')}</p>
                </div>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.mentions_enabled}
                    onChange={(event) =>
                      setConfig({ ...config, mentions_enabled: event.target.checked })
                    }
                    className="rounded"
                  />
                  {t('chat_words_mentions_enabled')}
                </label>
                <p className="text-xs text-muted-foreground">
                  {t('chat_words_live_status', {
                    pending: config.pending_count,
                    added: config.words_added,
                  })}
                  {config.last_run_at !== null &&
                    ` ${t('chat_words_last_run', {
                      time: formatTime(config.last_run_at),
                    })}`}
                </p>
                <p className="text-xs text-muted-foreground">{t('chat_words_live_help')}</p>
                <Button type="button" disabled={saving} onClick={() => void saveLive()}>
                  {t('chat_words_save')}
                </Button>
              </>
            )}
          </TabsContent>

          <TabsContent value="review" className="space-y-3">
            <WordPicker
              words={pending}
              loadedWords={loadedWords}
              selected={pendingSelected}
              onSelected={setPendingSelected}
            />
            <TargetPicker
              id="chat-words-review-target"
              wordlists={wordlists}
              target={addTarget}
              onTarget={setAddTarget}
              newName={newName}
              onNewName={setNewName}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={busy || pendingSelected.size === 0}
                onClick={() =>
                  void addWords([...pendingSelected], () => {
                    void loadPending();
                  })
                }
              >
                {t('chat_words_add_selected', { count: pendingSelected.size })}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy || pendingSelected.size === 0}
                onClick={() => void rejectPending()}
              >
                {t('chat_words_reject_selected', { count: pendingSelected.size })}
              </Button>
              <Button type="button" variant="ghost" onClick={() => void clearRejected()}>
                {t('chat_words_clear_rejected')}
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="scan" className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Label htmlFor="chat-words-scan-range">{t('chat_words_scan_range')}</Label>
              <Select
                fieldSize="sm"
                id="chat-words-scan-range"
                className="w-auto"
                value={scanRange}
                onChange={(event) => setScanRange(event.target.value)}
              >
                {SCAN_RANGES.map((range) => (
                  <option key={range.value} value={range.value}>
                    {t(range.key)}
                  </option>
                ))}
              </Select>
              <Button type="button" disabled={scanning} onClick={() => void runScan()}>
                {scanning ? t('chat_words_scanning') : t('chat_words_scan')}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{t('chat_words_scan_help')}</p>
            {scanResult && (
              <>
                <p className="text-xs text-muted-foreground">
                  {t('chat_words_scan_summary', {
                    words: scanResult.total,
                    messages: scanResult.messages,
                  })}
                </p>
                <WordPicker
                  words={scanResult.words}
                  loadedWords={loadedWords}
                  selected={scanSelected}
                  onSelected={setScanSelected}
                />
                <TargetPicker
                  id="chat-words-scan-target"
                  wordlists={wordlists}
                  target={addTarget}
                  onTarget={setAddTarget}
                  newName={newName}
                  onNewName={setNewName}
                />
                <Button
                  type="button"
                  disabled={busy || scanSelected.size === 0}
                  onClick={() =>
                    void addWords([...scanSelected], (added) => {
                      setScanResult((prev) =>
                        prev
                          ? { ...prev, words: prev.words.filter((w) => !added.has(w.word)) }
                          : prev
                      );
                      setScanSelected(new Set());
                      void loadPending();
                    })
                  }
                >
                  {t('chat_words_add_selected', { count: scanSelected.size })}
                </Button>
              </>
            )}
          </TabsContent>

          <TabsContent value="mentions" className="space-y-3">
            {mentions === null ? (
              <p className="text-sm text-muted-foreground">{t('chat_words_loading')}</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <span>{t('chat_words_mentions_names', { count: mentions.total_names })}</span>
                  <span>{t('chat_words_mentions_total', { count: mentions.total_mentions })}</span>
                  <span>{t('chat_words_mentions_known', { count: mentions.known })}</span>
                  <span>{t('chat_words_mentions_not_found', { count: mentions.not_found })}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void loadMentions()}
                  >
                    {t('chat_words_refresh')}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">{t('chat_words_mentions_help')}</p>
                <div className="max-h-80 overflow-auto rounded border border-border">
                  {mentions.mentions.length === 0 ? (
                    <p className="p-3 text-sm text-muted-foreground">
                      {t('chat_words_mentions_empty')}
                    </p>
                  ) : (
                    <Table className="w-full text-sm">
                      <TableHeader className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                        <TableRow>
                          <th className="px-2 py-1">{t('chat_words_col_channel_name')}</th>
                          <th className="px-2 py-1 text-right">{t('chat_words_col_mentions')}</th>
                          <th className="px-2 py-1">{t('chat_words_col_status')}</th>
                          <th className="px-2 py-1">{t('chat_words_col_heard_on')}</th>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {mentions.mentions.map((m) => (
                          <TableRow
                            key={m.name}
                            className="border-t border-border"
                            title={m.last_message ?? undefined}
                          >
                            <TableCell className="px-2 py-0.5 font-mono">#{m.name}</TableCell>
                            <TableCell className="px-2 py-0.5 text-right tabular-nums">
                              {m.mentions}
                            </TableCell>
                            <td
                              className={
                                m.known
                                  ? 'px-2 py-0.5 text-success'
                                  : 'px-2 py-0.5 text-muted-foreground'
                              }
                            >
                              {m.known
                                ? t('chat_words_status_known')
                                : t('chat_words_status_not_found')}
                            </td>
                            <TableCell className="px-2 py-0.5 text-muted-foreground">
                              {m.source_channel ?? ''}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </div>
              </>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

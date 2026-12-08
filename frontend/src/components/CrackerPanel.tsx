import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { GroupTextCracker, type ProgressReport } from 'meshcore-hashtag-cracker';
import NoSleep from 'nosleep.js';
import type { RawPacket, Channel, WordlistMeta } from '../types';
import { api } from '../api';
import { toast } from './ui/sonner';
import { cn } from '@/lib/utils';
import { extractPacketPayloadHex } from '../utils/pathUtils';
import { useRawPackets } from '../stores/rawPacketStore';
import { notifyChannelFound } from './ChannelRegistryView';
import {
  loadSyncedWordlist,
  loadRegistryWordlist,
  saveRegistryWordlist,
  registryWordlistCandidates,
  mergeWordlists,
} from '../lib/wordlistSync';
import { loadRegistry, addableRegistryChannelNames } from '../lib/channelManager';
import { loadSelection, saveSelection, type WordlistSelection } from '../lib/wordlistSelection';
import { useT } from '../i18n';
import { ChatWordsDialog } from './ChatWordsDialog';

interface CrackedChannel {
  channelName: string;
  key: string;
  packetId: number;
  message: string;
  crackedAt: number;
}

interface QueueItem {
  packet: RawPacket;
  attempts: number;
  lastAttemptLength: number;
  status: 'pending' | 'cracking' | 'cracked' | 'failed';
}

export interface CrackerPanelProps {
  channels: Channel[];
  onChannelCreate: (name: string, key: string) => Promise<void>;
  onRunningChange?: (running: boolean) => void;
  visible?: boolean;
}

async function loadEnglishWordlist(): Promise<string[]> {
  const mod = await import('meshcore-hashtag-cracker/wordlist');
  return mod.ENGLISH_WORDLIST;
}

async function loadDutchWordlist(): Promise<string[]> {
  // Bundled static asset (frontend/public/wordlists/nl.txt), fetched on demand.
  const res = await fetch('wordlists/nl.txt');
  if (!res.ok) throw new Error(`nl.txt HTTP ${res.status}`);
  const text = await res.text();
  return text.split(/\r?\n/).filter((line) => line.length > 0);
}

async function loadKnownChannelsWordlist(): Promise<string[]> {
  // Bundled static asset (frontend/public/wordlists/known-channels.txt), built
  // from the MCCL channel list by scripts/build_mccl_wordlist.py.
  const res = await fetch('wordlists/known-channels.txt');
  if (!res.ok) throw new Error(`known-channels.txt HTTP ${res.status}`);
  const text = await res.text();
  return text.split(/\r?\n/).filter((line) => line.length > 0);
}

export function CrackerPanel({
  channels,
  onChannelCreate,
  onRunningChange,
  visible = false,
}: CrackerPanelProps) {
  const t = useT();
  const packets = useRawPackets();
  const [isRunning, setIsRunning] = useState(false);
  const [maxLength, setMaxLength] = useState(6);
  const [maxLengthInput, setMaxLengthInput] = useState('6');
  const [retryFailedAtNextLength, setRetryFailedAtNextLength] = useState(false);
  const [decryptHistorical, setDecryptHistorical] = useState(true);
  const [turboMode, setTurboMode] = useState(false);
  const [twoWordMode, setTwoWordMode] = useState(false);
  const [progress, setProgress] = useState<ProgressReport | null>(null);
  const [queue, setQueue] = useState<Map<number, QueueItem>>(new Map());
  const [crackedChannels, setCrackedChannels] = useState<CrackedChannel[]>([]);
  const [wordlistLoaded, setWordlistLoaded] = useState(false);
  const [gpuAvailable, setGpuAvailable] = useState<boolean | null>(null);
  const [undecryptedPacketCount, setUndecryptedPacketCount] = useState<number | null>(null);
  const [skippedDuplicates, setSkippedDuplicates] = useState(0);
  const [registryWordCount, setRegistryWordCount] = useState(() => loadRegistryWordlist().length);
  const [selection, setSelection] = useState<WordlistSelection>(() => loadSelection());
  const [customLists, setCustomLists] = useState<WordlistMeta[]>([]);
  const [showWordlists, setShowWordlists] = useState(false);
  const [showChatWords, setShowChatWords] = useState(false);
  // Bumped when words were added to a stored list, so the finder reloads it.
  const [wordlistVersion, setWordlistVersion] = useState(0);
  // Every word the finder holds now (lowercase), for Learn from chat's "hide known" filter.
  const [loadedWords, setLoadedWords] = useState<Set<string>>(() => new Set());
  const selectionRef = useRef<WordlistSelection>(selection);

  const crackerRef = useRef<GroupTextCracker | null>(null);
  const noSleepRef = useRef<NoSleep | null>(null);
  const isRunningRef = useRef(false);
  const abortedRef = useRef(false);
  const isProcessingRef = useRef(false);
  const queueRef = useRef<Map<number, QueueItem>>(new Map());
  const retryFailedRef = useRef(false);
  const maxLengthRef = useRef(6);
  const decryptHistoricalRef = useRef(true);
  const turboModeRef = useRef(false);
  const twoWordModeRef = useRef(false);
  const undecryptedIdsRef = useRef<Set<number>>(new Set());
  const seenPayloadsRef = useRef<Set<string>>(new Set());
  const existingChannelKeysRef = useRef<Set<string>>(new Set());

  // Initialize cracker and NoSleep
  useEffect(() => {
    const cracker = new GroupTextCracker();
    crackerRef.current = cracker;
    setGpuAvailable(cracker.isGpuAvailable());

    const noSleep = new NoSleep();
    noSleepRef.current = noSleep;

    return () => {
      cracker.destroy();
      crackerRef.current = null;
      noSleep.disable();
      noSleepRef.current = null;
    };
  }, []);

  // Keep the selection ref current so rebuildWordlist reads the latest value.
  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);

  // Build the merged wordlist from the current selection and push it into the
  // cracker. setWordlist() replaces, so all enabled bases plus the synced and
  // registry candidates go into a single merged call.
  const rebuildWordlist = useCallback(async () => {
    if (!crackerRef.current) return;
    const sel = selectionRef.current;
    const bases: string[][] = [];
    try {
      if (sel.english) bases.push(await loadEnglishWordlist());
      if (sel.dutch) bases.push(await loadDutchWordlist());
      if (sel.knownChannels) bases.push(await loadKnownChannelsWordlist());
      for (const id of sel.customIds) {
        try {
          const { words } = await api.getWordlistWords(id);
          bases.push(words);
        } catch (err) {
          console.error('Failed to load custom wordlist', id, err);
          toast.error(t('cracker_wordlist_custom_load_failed'));
        }
      }
      if (sel.mentionedChannels) {
        try {
          const { words } = await api.getChannelMentionWords();
          bases.push(words);
        } catch (err) {
          console.error('Failed to load mentioned channels', err);
        }
      }
      const merged = mergeWordlists(...bases, loadSyncedWordlist(), loadRegistryWordlist());
      crackerRef.current.setWordlist(merged);
      setLoadedWords(new Set(merged.map((word) => word.toLowerCase())));
      setWordlistLoaded(true);
    } catch (err) {
      console.error('Failed to build wordlist:', err);
      toast.error(t('toast_failed_load_wordlist'), {
        description: t('cracker_channel_finder_unavailable_desc'),
      });
    }
  }, [t]);

  // Rebuild when the panel is visible or the selection changes, but never
  // mid-crack (the running cracker must not have its wordlist swapped).
  useEffect(() => {
    if (!visible || isRunning) return;
    void rebuildWordlist();
  }, [visible, isRunning, selection, wordlistVersion, rebuildWordlist]);

  // Load custom-list metadata when visible; prune selected ids that no longer exist.
  useEffect(() => {
    if (!visible) return;
    api
      .listWordlists()
      .then(({ wordlists }) => {
        setCustomLists(wordlists);
        const ids = new Set(wordlists.map((w) => w.id));
        setSelection((prev) => {
          const kept = prev.customIds.filter((id) => ids.has(id));
          if (kept.length === prev.customIds.length) return prev;
          const next = { ...prev, customIds: kept };
          saveSelection(next);
          return next;
        });
      })
      .catch((err) => console.error('Failed to list wordlists:', err));
  }, [visible]);

  // Persist the selection whenever it changes.
  useEffect(() => {
    saveSelection(selection);
  }, [selection]);

  // Fetch undecrypted packet count
  useEffect(() => {
    const fetchCount = () => {
      api
        .getUndecryptedPacketCount()
        .then(({ count }) => setUndecryptedPacketCount(count))
        .catch(() => setUndecryptedPacketCount(null));
    };
    fetchCount();
    // Refresh hourly (this is just for display; not critical to be up-to-date)
    const interval = setInterval(fetchCount, 3600000);
    return () => clearInterval(interval);
  }, []);

  // Get existing channel keys for filtering (memoized to avoid recreating on every render)
  const existingChannelKeys = useMemo(
    () => new Set(channels.map((c) => c.key.toUpperCase())),
    [channels]
  );

  useEffect(() => {
    existingChannelKeysRef.current = existingChannelKeys;
  }, [existingChannelKeys]);

  // Filter packets to only undecrypted GROUP_TEXT
  const undecryptedGroupText = useMemo(
    () => packets.filter((p) => p.payload_type === 'GROUP_TEXT' && !p.decrypted),
    [packets]
  );

  // Update queue when packets change (deduplicated by payload)
  // Note: We intentionally depend on .length only to avoid re-running on every array identity change
  useEffect(() => {
    let newSkipped = 0;

    setQueue((prev) => {
      const newQueue = new Map(prev);
      let changed = false;

      for (const packet of undecryptedGroupText) {
        if (!newQueue.has(packet.id)) {
          // Extract payload and check for duplicates
          const payload = extractPacketPayloadHex(packet.data);
          if (payload && seenPayloadsRef.current.has(payload)) {
            // Skip - we already have a packet with this payload queued
            newSkipped++;
            continue;
          }

          // Track this payload as seen
          if (payload) {
            seenPayloadsRef.current.add(payload);
          }

          newQueue.set(packet.id, {
            packet,
            attempts: 0,
            lastAttemptLength: 0,
            status: 'pending',
          });
          changed = true;
        }
      }

      if (changed) {
        queueRef.current = newQueue;
        return newQueue;
      }
      return prev;
    });

    if (newSkipped > 0) {
      setSkippedDuplicates((prev) => prev + newSkipped);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [undecryptedGroupText.length]);

  // Keep refs in sync with state
  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(() => {
    retryFailedRef.current = retryFailedAtNextLength;
  }, [retryFailedAtNextLength]);

  useEffect(() => {
    maxLengthRef.current = maxLength;
  }, [maxLength]);

  useEffect(() => {
    setMaxLengthInput(String(maxLength));
  }, [maxLength]);

  useEffect(() => {
    decryptHistoricalRef.current = decryptHistorical;
  }, [decryptHistorical]);

  useEffect(() => {
    turboModeRef.current = turboMode;
  }, [turboMode]);

  useEffect(() => {
    twoWordModeRef.current = twoWordMode;
  }, [twoWordMode]);

  // Keep undecrypted IDs ref in sync - used to skip packets already decrypted by other means
  useEffect(() => {
    undecryptedIdsRef.current = new Set(undecryptedGroupText.map((p) => p.id));
  }, [undecryptedGroupText]);

  // Notify parent of running state changes
  useEffect(() => {
    onRunningChange?.(isRunning);
  }, [isRunning, onRunningChange]);

  // Stats (cracking count is implicit - if progress is shown, we're cracking one)
  const pendingCount = Array.from(queue.values()).filter((q) => q.status === 'pending').length;
  const crackedCount = Array.from(queue.values()).filter((q) => q.status === 'cracked').length;
  const failedCount = Array.from(queue.values()).filter((q) => q.status === 'failed').length;

  // Process next packet in queue
  const processNext = useCallback(async () => {
    // Prevent concurrent processing
    if (isProcessingRef.current) return;
    if (!crackerRef.current || !isRunningRef.current) return;

    const currentQueue = queueRef.current;

    // Find next pending packet
    let nextItem: QueueItem | null = null;
    let nextId: number | null = null;

    for (const [id, item] of currentQueue.entries()) {
      if (item.status === 'pending') {
        nextItem = item;
        nextId = id;
        break;
      }
    }

    // If no pending and retry option is enabled, pick the failed one with lowest lastAttemptLength
    if (!nextItem && retryFailedRef.current) {
      const failedItems = Array.from(currentQueue.entries()).filter(
        ([, item]) => item.status === 'failed' && item.lastAttemptLength < 10 // Hard cap at length 10
      );
      if (failedItems.length > 0) {
        // Sort by lastAttemptLength ascending and pick the first (lowest)
        failedItems.sort((a, b) => a[1].lastAttemptLength - b[1].lastAttemptLength);
        [nextId, nextItem] = failedItems[0];
      }
    }

    if (!nextItem || nextId === null) {
      // Nothing to process right now, but keep running and check again later
      if (isRunningRef.current) {
        setTimeout(() => processNext(), 1000);
      }
      return;
    }

    // Check if this packet is still undecrypted - it may have been decrypted
    // by historical decrypt when we cracked another packet from the same channel
    if (!undecryptedIdsRef.current.has(nextId)) {
      // Already decrypted by other means, remove from queue and continue
      setQueue((prev) => {
        const updated = new Map(prev);
        updated.delete(nextId);
        return updated;
      });
      if (isRunningRef.current) {
        setTimeout(() => processNext(), 10);
      }
      return;
    }

    // Lock processing
    isProcessingRef.current = true;

    const currentMaxLength = maxLengthRef.current;
    const isRetry = nextItem.lastAttemptLength > 0;
    const targetLength = isRetry ? nextItem.lastAttemptLength + 1 : currentMaxLength;

    try {
      const result = await crackerRef.current.crack(
        nextItem.packet.data,
        {
          maxLength: targetLength,
          useSenderFilter: true,
          useTimestampFilter: true,
          useUtf8Filter: true,
          useTwoWordCombinations: twoWordModeRef.current,
          ...(turboModeRef.current && { gpuDispatchMs: 10000 }),
          // For retries, skip dictionary and shorter lengths - we already checked those
          ...(isRetry && {
            useDictionary: false,
            useTwoWordCombinations: false,
            startingLength: targetLength,
          }),
        },
        (prog) => {
          setProgress(prog);
        }
      );

      if (abortedRef.current) {
        abortedRef.current = false;
        isProcessingRef.current = false;
        setProgress(null);
        return;
      }

      if (result.found && result.roomName && result.key) {
        // Success!
        setQueue((prev) => {
          const updated = new Map(prev);
          const item = updated.get(nextId!);
          if (item) {
            updated.set(nextId!, {
              ...item,
              status: 'cracked',
              attempts: item.attempts + 1,
              lastAttemptLength: targetLength,
            });
          }
          return updated;
        });

        const newCracked: CrackedChannel = {
          channelName: result.roomName,
          key: result.key,
          packetId: nextId!,
          message: result.decryptedMessage || '',
          crackedAt: Date.now(),
        };
        setCrackedChannels((prev) => [...prev, newCracked]);

        // Record discovery in the Channel Registry (updates localStorage metadata)
        notifyChannelFound('#' + result.roomName);

        // Auto-add channel if not already exists
        const keyUpper = result.key.toUpperCase();
        if (!existingChannelKeysRef.current.has(keyUpper)) {
          try {
            const channelName = '#' + result.roomName;
            await onChannelCreate(channelName, result.key);
            // Optionally decrypt any other historical packets with this newly discovered key
            // This prevents wasting cracking cycles on packets from the same channel
            if (decryptHistoricalRef.current) {
              await api.decryptHistoricalPackets({
                key_type: 'channel',
                channel_name: channelName,
              });
            }
          } catch (err) {
            console.error('Failed to create channel or decrypt historical:', err);
            toast.error(t('toast_failed_save_found_channel'), {
              description:
                err instanceof Error ? err.message : t('cracker_channel_saved_fail_desc'),
            });
          }
        }
      } else {
        // Failed
        setQueue((prev) => {
          const updated = new Map(prev);
          const item = updated.get(nextId!);
          if (item) {
            updated.set(nextId!, {
              ...item,
              status: 'failed',
              attempts: item.attempts + 1,
              lastAttemptLength: targetLength,
            });
          }
          return updated;
        });
      }
    } catch (err) {
      console.error('Cracking error:', err);
      setQueue((prev) => {
        const updated = new Map(prev);
        const item = updated.get(nextId!);
        if (item) {
          updated.set(nextId!, {
            ...item,
            status: 'failed',
            attempts: item.attempts + 1,
            lastAttemptLength: targetLength,
          });
        }
        return updated;
      });
    }

    // Unlock processing
    isProcessingRef.current = false;
    setProgress(null);

    // Continue processing if still running
    if (isRunningRef.current) {
      setTimeout(() => processNext(), 100);
    }
  }, [onChannelCreate, t]);

  const handleSyncFromChannels = useCallback(() => {
    const names = addableRegistryChannelNames(loadRegistry());
    const candidates = registryWordlistCandidates(names);
    saveRegistryWordlist(candidates);
    setRegistryWordCount(candidates.length);
    toast.success(t('cracker_wordlist_synced_from_channels', { count: candidates.length }));
  }, [t]);

  const refreshCustomLists = useCallback(async () => {
    const { wordlists } = await api.listWordlists();
    setCustomLists(wordlists);
    return wordlists;
  }, []);

  const handleUploadWordlist = useCallback(
    async (name: string, file: File) => {
      try {
        const meta = await api.uploadWordlist(name, file);
        await refreshCustomLists();
        setSelection((prev) => ({ ...prev, customIds: [...prev.customIds, meta.id] }));
        toast.success(t('toast_wordlist_uploaded', { name: meta.name }));
      } catch (err) {
        toast.error(t('toast_wordlist_upload_failed'), {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [refreshCustomLists, t]
  );

  const handleDeleteWordlist = useCallback(
    async (id: number) => {
      try {
        await api.deleteWordlist(id);
        await refreshCustomLists();
        setSelection((prev) => ({
          ...prev,
          customIds: prev.customIds.filter((x) => x !== id),
        }));
        toast.success(t('toast_wordlist_deleted'));
      } catch (err) {
        toast.error(t('toast_wordlist_upload_failed'), {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [refreshCustomLists, t]
  );

  // Learn from chat put words in a stored list: switch it on and reload.
  const handleChatWordsAdded = useCallback(
    async (listId: number) => {
      try {
        await refreshCustomLists();
      } catch (err) {
        console.error('Failed to list wordlists:', err);
      }
      setSelection((prev) =>
        prev.customIds.includes(listId) ? prev : { ...prev, customIds: [...prev.customIds, listId] }
      );
      setWordlistVersion((v) => v + 1);
    },
    [refreshCustomLists]
  );

  // Start/stop handlers
  const handleStart = () => {
    if (!gpuAvailable) {
      toast.error(t('toast_webgpu_unavailable_title'), {
        description:
          typeof window !== 'undefined' && !window.isSecureContext
            ? t('toast_webgpu_https_required')
            : t('cracker_chrome_edge_required'),
      });
      return;
    }
    setIsRunning(true);
    isRunningRef.current = true;
    abortedRef.current = false;
    noSleepRef.current?.enable();
    processNext();
  };

  const handleStop = () => {
    setIsRunning(false);
    isRunningRef.current = false;
    abortedRef.current = true;
    crackerRef.current?.abort();
    noSleepRef.current?.disable();
  };

  return (
    <div className="flex flex-col h-full p-3 gap-3 bg-background border-t border-border overflow-auto">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <label htmlFor="cracker-max-length" className="text-sm text-muted-foreground">
            {t('cracker_max_length_label')}
          </label>
          <input
            id="cracker-max-length"
            type="number"
            min={1}
            max={10}
            value={maxLengthInput}
            onChange={(e) => {
              const nextValue = e.target.value;
              setMaxLengthInput(nextValue);
              if (nextValue === '') return;
              const parsed = Number.parseInt(nextValue, 10);
              if (Number.isNaN(parsed)) return;
              setMaxLength(Math.min(10, Math.max(1, parsed)));
            }}
            onBlur={() => {
              const parsed = Number.parseInt(maxLengthInput, 10);
              const nextValue = Number.isNaN(parsed)
                ? maxLength
                : Math.min(10, Math.max(1, parsed));
              setMaxLengthInput(String(nextValue));
              if (nextValue !== maxLength) {
                setMaxLength(nextValue);
              }
            }}
            className="w-14 px-2 py-1 text-sm bg-muted border border-border rounded"
          />
        </div>

        <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={retryFailedAtNextLength}
            onChange={(e) => setRetryFailedAtNextLength(e.target.checked)}
            className="rounded"
          />
          {t('cracker_retry_failed_label')}
        </label>

        <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={decryptHistorical}
            onChange={(e) => setDecryptHistorical(e.target.checked)}
            className="rounded"
          />
          {t('cracker_decrypt_historical_label')}
        </label>
        {decryptHistorical && (
          <span className="text-xs text-muted-foreground">
            {undecryptedPacketCount !== null && undecryptedPacketCount > 0
              ? t('cracker_decrypt_historical_note_with_count', {
                  count: undecryptedPacketCount,
                  n: undecryptedPacketCount.toLocaleString(),
                })
              : t('cracker_decrypt_historical_note_no_count')}
          </span>
        )}

        <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={twoWordMode}
            onChange={(e) => setTwoWordMode(e.target.checked)}
            className="rounded"
          />
          {t('cracker_try_word_pairs_label')}
        </label>

        <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={turboMode}
            onChange={(e) => setTurboMode(e.target.checked)}
            className="rounded"
          />
          {t('cracker_turbo_mode_label')}
        </label>

        <button
          type="button"
          onClick={handleSyncFromChannels}
          className="px-3 py-1 text-sm rounded border border-border bg-muted hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t('cracker_sync_from_channels_label')}
          {registryWordCount > 0 && (
            <span className="ml-2 text-xs text-muted-foreground">
              {t('cracker_wordlist_registry_count', { count: registryWordCount })}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setShowWordlists((v) => !v)}
          disabled={isRunning}
          className="px-3 py-1 text-sm rounded border border-border bg-muted hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {t('cracker_wordlists_button')}
        </button>

        <button
          type="button"
          onClick={() => setShowChatWords(true)}
          className="px-3 py-1 text-sm rounded border border-border bg-muted hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t('chat_words_button')}
        </button>
      </div>

      <ChatWordsDialog
        open={showChatWords}
        onClose={() => setShowChatWords(false)}
        wordlists={customLists}
        loadedWords={loadedWords}
        onWordsAdded={handleChatWordsAdded}
      />

      {showWordlists && (
        <div className="rounded border border-border bg-muted/40 p-3 space-y-2">
          <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={selection.english}
              onChange={(e) => setSelection((prev) => ({ ...prev, english: e.target.checked }))}
              className="rounded"
            />
            {t('cracker_wordlist_english')}
          </label>

          <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={selection.dutch}
              onChange={(e) => setSelection((prev) => ({ ...prev, dutch: e.target.checked }))}
              className="rounded"
            />
            {t('cracker_wordlist_dutch')}
            {selection.dutch && (
              <span className="text-xs text-muted-foreground">
                ({t('cracker_wordlist_dutch_note')})
              </span>
            )}
          </label>

          <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={selection.knownChannels}
              onChange={(e) =>
                setSelection((prev) => ({ ...prev, knownChannels: e.target.checked }))
              }
              className="rounded"
            />
            {t('cracker_wordlist_known_channels')}
            <span className="text-xs text-muted-foreground">
              ({t('cracker_wordlist_known_channels_note')})
            </span>
          </label>

          <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={selection.mentionedChannels}
              onChange={(e) =>
                setSelection((prev) => ({ ...prev, mentionedChannels: e.target.checked }))
              }
              className="rounded"
            />
            {t('cracker_wordlist_mentioned_channels')}
            <span className="text-xs text-muted-foreground">
              ({t('cracker_wordlist_mentioned_channels_note')})
            </span>
          </label>

          {customLists.map((wl) => (
            <div key={wl.id} className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={selection.customIds.includes(wl.id)}
                  onChange={(e) =>
                    setSelection((prev) => ({
                      ...prev,
                      customIds: e.target.checked
                        ? [...prev.customIds, wl.id]
                        : prev.customIds.filter((x) => x !== wl.id),
                    }))
                  }
                  className="rounded"
                />
                {wl.name}
                <span className="text-xs text-muted-foreground">
                  {t('cracker_wordlist_entries', { count: wl.entry_count })}
                </span>
              </label>
              <button
                type="button"
                onClick={() => handleDeleteWordlist(wl.id)}
                className="text-xs text-destructive hover:underline"
              >
                {t('cracker_wordlist_delete')}
              </button>
            </div>
          ))}

          <form
            className="flex items-center gap-2 pt-1"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const nameInput = form.elements.namedItem('wl-name') as HTMLInputElement;
              const fileInput = form.elements.namedItem('wl-file') as HTMLInputElement;
              const file = fileInput.files?.[0];
              if (!nameInput.value.trim() || !file) return;
              void handleUploadWordlist(nameInput.value.trim(), file);
              form.reset();
            }}
          >
            <input
              name="wl-name"
              type="text"
              placeholder={t('cracker_wordlist_upload_name_placeholder')}
              className="w-32 px-2 py-1 text-sm bg-muted border border-border rounded"
            />
            <input
              name="wl-file"
              type="file"
              accept=".txt,text/plain"
              className="text-xs text-muted-foreground"
            />
            <button
              type="submit"
              className="px-2 py-1 text-sm rounded border border-border bg-muted hover:bg-accent"
            >
              {t('cracker_wordlist_upload_label')}
            </button>
          </form>
        </div>
      )}

      <button
        onClick={isRunning ? handleStop : handleStart}
        disabled={!wordlistLoaded || gpuAvailable === false}
        className={cn(
          'w-48 px-4 py-1.5 rounded text-sm font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          isRunning
            ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90'
            : 'bg-primary text-primary-foreground hover:bg-primary/90',
          'disabled:opacity-50 disabled:cursor-not-allowed'
        )}
      >
        {isRunning
          ? t('cracker_button_stop')
          : gpuAvailable === false
            ? t('cracker_button_gpu_unavailable')
            : !wordlistLoaded
              ? t('cracker_button_loading_dictionary')
              : t('cracker_button_find_channels')}
      </button>

      {/* Status */}
      <div className="flex gap-4 text-sm">
        <span className="text-muted-foreground">
          {t('cracker_status_pending')}{' '}
          <span className="text-foreground font-medium">{pendingCount}</span>
        </span>
        <span className="text-muted-foreground">
          {t('cracker_status_found')}{' '}
          <span className="text-success font-medium">{crackedCount}</span>
        </span>
        <span className="text-muted-foreground">
          {t('cracker_status_failed')}{' '}
          <span className="text-destructive font-medium">{failedCount}</span>
        </span>
        {skippedDuplicates > 0 && (
          <span className="text-muted-foreground">
            {t('cracker_status_skipped_dup')}{' '}
            <span className="text-muted-foreground font-medium">{skippedDuplicates}</span>
          </span>
        )}
      </div>

      {/* Progress */}
      {progress && (
        <div className="space-y-1">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>
              {progress.phase === 'wordlist'
                ? t('cracker_phase_dictionary')
                : progress.phase === 'wordlist-pairs'
                  ? t('cracker_phase_word_pairs')
                  : progress.phase === 'bruteforce'
                    ? t('cracker_phase_bruteforce')
                    : t('cracker_phase_public_key')}
              {progress.phase === 'bruteforce' &&
                t('cracker_phase_length_suffix', { length: progress.currentLength })}
              : {progress.currentPosition}
            </span>
            <span>
              {progress.rateKeysPerSec >= 1e9
                ? `${(progress.rateKeysPerSec / 1e9).toFixed(2)} Gkeys/s`
                : `${(progress.rateKeysPerSec / 1e6).toFixed(1)} Mkeys/s`}{' '}
              • {t('cracker_eta_label')}{' '}
              {progress.etaSeconds < 60
                ? `${Math.round(progress.etaSeconds)}s`
                : `${Math.round(progress.etaSeconds / 60)}m`}
            </span>
          </div>
          <div
            className="h-2 bg-muted rounded overflow-hidden"
            role="progressbar"
            aria-valuenow={Math.round(progress.percent)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={t('cracker_progress_aria')}
          >
            <div
              className="h-full bg-primary transition-all duration-200"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
        </div>
      )}

      {/* GPU status */}
      {gpuAvailable === false && (
        <div className="text-sm text-destructive space-y-1.5" role="alert">
          <p>{t('cracker_webgpu_unavailable')}</p>
          {typeof window !== 'undefined' && !window.isSecureContext ? (
            <div className="rounded-md border border-destructive/30 bg-destructive/5 p-2.5 text-xs text-destructive/90">
              <p className="font-medium mb-1">{t('cracker_webgpu_https_heading')}</p>
              <p>{t('cracker_to_enable_it')}</p>
              <ul className="list-disc ml-4 mt-1 space-y-0.5">
                <li>{t('cracker_https_setup_tip')}</li>
                <li>{t('cracker_https_browser_flag_tip')}</li>
              </ul>
            </div>
          ) : (
            <p>{t('cracker_chrome_edge_required')}</p>
          )}
        </div>
      )}
      {!wordlistLoaded && gpuAvailable !== false && (
        <div className="text-sm text-muted-foreground" role="status">
          {t('cracker_loading_wordlist')}
        </div>
      )}

      {/* Found channels list */}
      {crackedChannels.length > 0 && (
        <div>
          <div className="text-xs text-muted-foreground mb-1">
            {t('cracker_found_channels_heading')}
          </div>
          <div className="space-y-1">
            {crackedChannels.map((channel, i) => (
              <div
                key={i}
                className="text-sm bg-success/10 border border-success/20 rounded px-2 py-1"
              >
                <span className="text-success font-medium">#{channel.channelName}</span>
                <span className="text-muted-foreground ml-2 text-xs">
                  "{channel.message.slice(0, 50)}
                  {channel.message.length > 50 ? '...' : ''}"
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <hr className="border-border" />
      <p className="text-sm text-muted-foreground leading-relaxed">
        {t('cracker_explanation_intro')}
        <strong> {t('cracker_retry_failed_label')}</strong>{' '}
        {t('cracker_explanation_retry_failed_suffix')}
        <strong> {t('cracker_try_word_pairs_label')}</strong>{' '}
        {t('cracker_explanation_word_pairs_suffix')}
        <strong> {t('cracker_bold_decrypt_historical')}</strong>{' '}
        {t('cracker_explanation_decrypt_historical_suffix')}
        <strong> {t('cracker_bold_turbo_mode')}</strong>{' '}
        {t('cracker_explanation_turbo_mode_suffix')}
      </p>
    </div>
  );
}

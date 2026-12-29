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
  searchedWordlist,
} from '../lib/wordlistSync';
import { loadRegistry, addableRegistryChannelNames } from '../lib/channelManager';
import { loadSelection, saveSelection, type WordlistSelection } from '../lib/wordlistSelection';
import { useT } from '../i18n';
import {
  announceFinderWindow,
  watchFinderWindow,
  type FinderWindowAnnouncer,
  type FinderWindowState,
  type FinderWindowWatcher,
} from '../popout/finderPresence';
import { openFinderPopout } from '../popout/popoutMode';
import { ChatWordsDialog } from './ChatWordsDialog';
import { FinderMethodsPanel } from './finder/FinderMethodsPanel';
import { FinderListsPanel, type ListRow } from './finder/FinderListsPanel';
import { WordlistWordsDialog, type WordlistView } from './finder/WordlistWordsDialog';
import {
  customIdOf,
  downloadWordlist,
  isSourceOn,
  loadLayout,
  moveSource,
  orderSources,
  saveLayout,
  type SourceKey,
  type WordlistLayout,
} from '../lib/wordlistLayout';
import {
  crackOptionsFor,
  loadMethods,
  saveMethods,
  searchesNothing,
  type FinderMethods,
} from '../lib/finderMethods';
import {
  finderEngine,
  gpuDispatchMsFor,
  loadPerformance,
  logicalCores,
  resolveWorkers,
  savePerformance,
  type FinderEngineKind,
  type FinderPerformance,
} from '../lib/finderPerformance';
import { FinderCpuEngine } from '../lib/finderCpuEngine';
import { ExactNames, crackWithNames, type NameSource } from '../lib/finderNames';
import { findNameClash } from '../utils/channelShare';
import { isPublicChannelKey, PUBLIC_CHANNEL_NAME } from '../utils/publicChannel';
import { FinderPerformancePanel } from './finder/FinderPerformancePanel';
import { Select } from './ui/select';
import { Checkbox } from './ui/checkbox';
import { Button } from './ui/button';

/** How often the main tab re-checks an open finder window. */
const FINDER_RECHECK_MS = 10_000;

const HISTORICAL_RANGES: { value: string; hours: number | null; key: string }[] = [
  { value: '24', hours: 24, key: 'cracker_historical_range_24h' },
  { value: '168', hours: 168, key: 'cracker_historical_range_7d' },
  { value: '720', hours: 720, key: 'cracker_historical_range_30d' },
  { value: 'all', hours: null, key: 'cracker_historical_range_all' },
];

/** Short lists of channel names: their likely spellings are tried too. */
const SPELLED_SOURCES: readonly SourceKey[] = ['known', 'mentioned', 'registry'];
/** Large word lists in lowercase: no names to try as written. */
const PLAIN_SOURCES: readonly SourceKey[] = ['english', 'dutch'];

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
  /** Rendered in the Channel Finder window (`?popout=finder`). */
  inPopout?: boolean;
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
  inPopout = false,
}: CrackerPanelProps) {
  const t = useT();
  const packets = useRawPackets();
  const [isRunning, setIsRunning] = useState(false);
  const [methods, setMethods] = useState<FinderMethods>(() => loadMethods());
  const [showMethods, setShowMethods] = useState(false);
  const [retryFailedAtNextLength, setRetryFailedAtNextLength] = useState(false);
  const [decryptHistorical, setDecryptHistorical] = useState(true);
  const [performanceSettings, setPerformanceSettings] = useState<FinderPerformance>(() =>
    loadPerformance()
  );
  const [showPerformance, setShowPerformance] = useState(false);
  // The engine of the current (or last) search, for the readout.
  const [runEngine, setRunEngine] = useState<{ kind: FinderEngineKind; workers: number } | null>(
    null
  );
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
  const [showHistorical, setShowHistorical] = useState(false);
  const [historicalRange, setHistoricalRange] = useState('all');
  const [historicalLimit, setHistoricalLimit] = useState(2048);
  const [historicalPerHash, setHistoricalPerHash] = useState(8);
  const [historicalLoading, setHistoricalLoading] = useState(false);
  // A scan runs in rounds: each asks for the next newest untried packets per
  // channel hash, until every stored one in the range was tried or it is stopped.
  const [historicalActive, setHistoricalActive] = useState(false);
  const [historicalSummary, setHistoricalSummary] = useState<{
    round: number;
    total: number;
    tried: number;
    hashes: number;
    added: number;
  } | null>(null);
  // Every stored packet this scan handed out, also ones skipped as duplicates.
  const historicalTriedRef = useRef<Set<number>>(new Set());
  const historicalRoundRef = useRef(0);
  // Ids of stored packets the historical scan put in the queue.
  const [historicalIds, setHistoricalIds] = useState<Set<number>>(() => new Set());
  const historicalIdsRef = useRef<Set<number>>(new Set());
  // Bumped when words were added to a stored list, so the finder reloads it.
  const [wordlistVersion, setWordlistVersion] = useState(0);
  // Every word the finder holds now (lowercase), for Learn from chat's "hide known" filter.
  const [loadedWords, setLoadedWords] = useState<Set<string>>(() => new Set());
  const selectionRef = useRef<WordlistSelection>(selection);
  const [layout, setLayout] = useState<WordlistLayout>(() => loadLayout());
  const layoutRef = useRef<WordlistLayout>(layout);
  const customListsRef = useRef<WordlistMeta[]>([]);
  // Word counts per list, filled in as lists are loaded.
  const [listCounts, setListCounts] = useState<Partial<Record<SourceKey, number>>>({});
  const [mergedCount, setMergedCount] = useState<number | null>(null);
  const mergedWordsRef = useRef<string[]>([]);
  // Names with capitals, spaces and symbols, which the engines do not try.
  const exactNamesRef = useRef<ExactNames>(new ExactNames());
  const rebuildGenerationRef = useRef(0);
  // Main tab: whether a finder window is open (and searching). Finder window: its announcer.
  const [finderWindow, setFinderWindow] = useState<FinderWindowState>({
    open: false,
    running: false,
  });
  const finderWatcherRef = useRef<FinderWindowWatcher | null>(null);
  const finderAnnouncerRef = useRef<FinderWindowAnnouncer | null>(null);
  const [wordsView, setWordsView] = useState<WordlistView | null>(null);

  const crackerRef = useRef<GroupTextCracker | null>(null);
  const noSleepRef = useRef<NoSleep | null>(null);
  const isRunningRef = useRef(false);
  const abortedRef = useRef(false);
  const isProcessingRef = useRef(false);
  const queueRef = useRef<Map<number, QueueItem>>(new Map());
  const retryFailedRef = useRef(false);
  const methodsRef = useRef<FinderMethods>(methods);
  const decryptHistoricalRef = useRef(true);
  const performanceRef = useRef<FinderPerformance>(performanceSettings);
  // CPU worker pool, made when a search starts on workers; the GPU path never creates it.
  const cpuEngineRef = useRef<FinderCpuEngine | null>(null);
  const runEngineRef = useRef<FinderEngineKind>('gpu');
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
      cpuEngineRef.current?.destroy();
      cpuEngineRef.current = null;
      noSleep.disable();
      noSleepRef.current = null;
    };
  }, []);

  // Keep the selection ref current so rebuildWordlist reads the latest value.
  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);

  useEffect(() => {
    layoutRef.current = layout;
    saveLayout(layout);
  }, [layout]);

  useEffect(() => {
    customListsRef.current = customLists;
  }, [customLists]);

  /** Every custom list id the order should hold: the stored lists and the selected ones. */
  const allCustomIds = useCallback((sel: WordlistSelection): number[] => {
    const ids = customListsRef.current.map((w) => w.id);
    for (const id of sel.customIds) if (!ids.includes(id)) ids.push(id);
    return ids;
  }, []);

  const loadSource = useCallback(async (key: SourceKey): Promise<string[]> => {
    switch (key) {
      case 'english':
        return loadEnglishWordlist();
      case 'dutch':
        return loadDutchWordlist();
      case 'known':
        return loadKnownChannelsWordlist();
      case 'mentioned':
        return (await api.getChannelMentionWords()).words;
      case 'synced':
        return loadSyncedWordlist();
      case 'registry':
        return loadRegistryWordlist();
      default: {
        const id = customIdOf(key);
        if (id === null) return [];
        return (await api.getWordlistWords(id)).words;
      }
    }
  }, []);

  // Build the merged wordlist from the lists that are on, in the chosen order,
  // and push it into the cracker. setWordlist() replaces, so everything goes
  // into a single merged call. The dictionary pass tries words in this order,
  // in lowercase; the other names go into the ExactNames, tried before it.
  const rebuildWordlist = useCallback(async () => {
    if (!crackerRef.current) return;
    // A newer rebuild may start while this one loads; only the newest may set the list.
    const generation = ++rebuildGenerationRef.current;
    const sel = selectionRef.current;
    const lay = layoutRef.current;
    const keys = orderSources(lay.order, allCustomIds(sel)).filter((key) =>
      isSourceOn(key, sel, lay)
    );
    const lists: string[][] = [];
    const nameSources: NameSource[] = [];
    const counts: Partial<Record<SourceKey, number>> = {};
    try {
      for (const key of keys) {
        try {
          const words = await loadSource(key);
          lists.push(words);
          if (!PLAIN_SOURCES.includes(key)) {
            nameSources.push({ names: words, spell: SPELLED_SOURCES.includes(key) });
          }
          counts[key] = words.length;
        } catch (err) {
          if (customIdOf(key) !== null) {
            console.error('Failed to load custom wordlist', key, err);
            toast.error(t('cracker_wordlist_custom_load_failed'));
          } else if (key === 'mentioned') {
            console.error('Failed to load mentioned channels', err);
          } else {
            throw err;
          }
        }
      }
      if (generation !== rebuildGenerationRef.current || !crackerRef.current) return;
      const merged = mergeWordlists(...lists);
      const searched = searchedWordlist(merged);
      const searchedSet = new Set(searched);
      const superseded = () => generation !== rebuildGenerationRef.current || !crackerRef.current;
      const exactNames = await ExactNames.build(nameSources, searchedSet, superseded);
      if (superseded()) return;
      crackerRef.current.setWordlist(searched);
      cpuEngineRef.current?.setWordlist(searched);
      exactNamesRef.current = exactNames;
      mergedWordsRef.current = merged;
      setMergedCount(merged.length);
      setListCounts((prev) => ({ ...prev, ...counts }));
      setLoadedWords(searchedSet);
      setWordlistLoaded(true);
    } catch (err) {
      console.error('Failed to build wordlist:', err);
      toast.error(t('toast_failed_load_wordlist'), {
        description: t('cracker_channel_finder_unavailable_desc'),
      });
    }
  }, [t, allCustomIds, loadSource]);

  // Rebuild when the panel is visible or the selection changes, but never
  // mid-crack (the running cracker must not have its wordlist swapped).
  useEffect(() => {
    if (!visible || isRunning) return;
    void rebuildWordlist();
  }, [visible, isRunning, selection, layout, wordlistVersion, rebuildWordlist]);

  // With the lists panel open, count the small lists that are off too (Dutch only once loaded).
  useEffect(() => {
    if (!showWordlists) return;
    let cancelled = false;
    const cheap: SourceKey[] = ['english', 'known', 'mentioned', 'synced', 'registry'];
    void (async () => {
      const counts: Partial<Record<SourceKey, number>> = {};
      for (const key of cheap) {
        try {
          counts[key] = (await loadSource(key)).length;
        } catch {
          // Count stays unknown.
        }
      }
      if (!cancelled) setListCounts((prev) => ({ ...prev, ...counts }));
    })();
    return () => {
      cancelled = true;
    };
  }, [showWordlists, loadSource, wordlistVersion]);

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
    methodsRef.current = methods;
    saveMethods(methods);
  }, [methods]);

  useEffect(() => {
    decryptHistoricalRef.current = decryptHistorical;
  }, [decryptHistorical]);

  useEffect(() => {
    performanceRef.current = performanceSettings;
    savePerformance(performanceSettings);
  }, [performanceSettings]);

  // Keep undecrypted IDs ref in sync - used to skip packets already decrypted by other means
  useEffect(() => {
    undecryptedIdsRef.current = new Set(undecryptedGroupText.map((p) => p.id));
  }, [undecryptedGroupText]);

  // Notify parent of running state changes
  useEffect(() => {
    onRunningChange?.(isRunning);
  }, [isRunning, onRunningChange]);

  // Hand-over between the main tab and the finder window: the window says it is
  // there (and searching); the main tab's finder then does not search itself.
  useEffect(() => {
    if (inPopout) {
      const announcer = announceFinderWindow();
      finderAnnouncerRef.current = announcer;
      return () => {
        finderAnnouncerRef.current = null;
        announcer.close();
      };
    }
    const watcher = watchFinderWindow(setFinderWindow);
    finderWatcherRef.current = watcher;
    return () => {
      finderWatcherRef.current = null;
      watcher.close();
    };
  }, [inPopout]);

  useEffect(() => {
    finderAnnouncerRef.current?.setRunning(isRunning);
  }, [isRunning]);

  // Ask again when the panel is shown: a window that crashed never said goodbye.
  useEffect(() => {
    if (visible) finderWatcherRef.current?.probe();
  }, [visible]);

  // While a finder window is believed open, check now and then that it still is:
  // a tab closed by the browser does not always get to say goodbye.
  useEffect(() => {
    if (inPopout || !finderWindow.open) return;
    const timer = setInterval(() => finderWatcherRef.current?.probe(), FINDER_RECHECK_MS);
    return () => clearInterval(timer);
  }, [inPopout, finderWindow.open]);

  // Stats (cracking count is implicit - if progress is shown, we're cracking one)
  const pendingCount = Array.from(queue.values()).filter((q) => q.status === 'pending').length;
  const crackedCount = Array.from(queue.values()).filter((q) => q.status === 'cracked').length;
  const failedCount = Array.from(queue.values()).filter((q) => q.status === 'failed').length;
  let historicalPending = 0;
  let historicalFound = 0;
  let historicalFailed = 0;
  for (const id of historicalIds) {
    const item = queue.get(id);
    if (!item) continue;
    if (item.status === 'pending' || item.status === 'cracking') historicalPending++;
    else if (item.status === 'cracked') historicalFound++;
    else if (item.status === 'failed') historicalFailed++;
  }

  // Process next packet in queue
  const processNext = useCallback(async () => {
    // Prevent concurrent processing
    if (isProcessingRef.current) return;
    if (!crackerRef.current || !isRunningRef.current) return;

    const currentQueue = queueRef.current;

    // Find next pending packet: live packets first, then stored ones from a historical scan.
    let nextItem: QueueItem | null = null;
    let nextId: number | null = null;

    for (const [id, item] of currentQueue.entries()) {
      if (item.status === 'pending' && !historicalIdsRef.current.has(id)) {
        nextItem = item;
        nextId = id;
        break;
      }
    }
    if (!nextItem) {
      for (const [id, item] of currentQueue.entries()) {
        if (item.status === 'pending') {
          nextItem = item;
          nextId = id;
          break;
        }
      }
    }

    // If no pending and retry option is enabled, pick the failed one with lowest lastAttemptLength.
    // Only packets whose methods include the name guess get a retry at the next length.
    let pickedForRetry = false;
    if (!nextItem && retryFailedRef.current) {
      const failedItems = Array.from(currentQueue.entries()).filter(
        ([id, item]) =>
          item.status === 'failed' &&
          item.lastAttemptLength > 0 &&
          item.lastAttemptLength < 10 && // Hard cap at length 10
          methodsRef.current[historicalIdsRef.current.has(id) ? 'stored' : 'live'].nameGuess
      );
      if (failedItems.length > 0) {
        // Sort by lastAttemptLength ascending and pick the first (lowest)
        failedItems.sort((a, b) => a[1].lastAttemptLength - b[1].lastAttemptLength);
        [nextId, nextItem] = failedItems[0];
        pickedForRetry = true;
      }
    }

    if (!nextItem || nextId === null) {
      // Nothing to process right now, but keep running and check again later
      if (isRunningRef.current) {
        setTimeout(() => processNext(), 1000);
      }
      return;
    }

    // Lock processing
    isProcessingRef.current = true;

    // Check if this packet is still undecrypted - it may have been decrypted
    // by historical decrypt when we cracked another packet from the same channel.
    // A stored packet from a historical scan is not in the live list: ask the server.
    let stillUndecrypted = undecryptedIdsRef.current.has(nextId);
    if (!stillUndecrypted && historicalIdsRef.current.has(nextId)) {
      try {
        const { undecrypted } = await api.checkStillUndecrypted([nextId]);
        stillUndecrypted = undecrypted.includes(nextId);
      } catch (err) {
        console.error('Failed to check a stored packet, trying it anyway:', err);
        stillUndecrypted = true;
      }
    }
    if (!stillUndecrypted) {
      // Already decrypted by other means, remove from queue and continue
      const doneId = nextId;
      setQueue((prev) => {
        const updated = new Map(prev);
        updated.delete(doneId);
        queueRef.current = updated;
        return updated;
      });
      isProcessingRef.current = false;
      if (isRunningRef.current) {
        setTimeout(() => processNext(), 10);
      }
      return;
    }

    const scope = historicalIdsRef.current.has(nextId) ? 'stored' : 'live';
    const scopeMethods = methodsRef.current[scope];
    const isRetry = pickedForRetry;
    const targetLength = isRetry ? nextItem.lastAttemptLength + 1 : scopeMethods.maxLength;

    if (!isRetry && searchesNothing(scopeMethods)) {
      // Wordlist and name guess both off for this kind of packet: nothing to try.
      const skippedId = nextId;
      setQueue((prev) => {
        const updated = new Map(prev);
        const item = updated.get(skippedId);
        if (item) updated.set(skippedId, { ...item, status: 'failed', lastAttemptLength: 0 });
        queueRef.current = updated;
        return updated;
      });
      isProcessingRef.current = false;
      if (isRunningRef.current) {
        setTimeout(() => processNext(), 10);
      }
      return;
    }

    // Name guess off: a later "retry at n+1" has no length to continue from.
    const attemptLength = isRetry || scopeMethods.nameGuess ? targetLength : 0;

    // The engine picked at Start: the library (GPU, as before) or the CPU worker pool.
    const onWorkers = runEngineRef.current === 'workers' && cpuEngineRef.current !== null;
    const engine = onWorkers ? cpuEngineRef.current! : crackerRef.current;

    try {
      const result = await crackWithNames(
        engine,
        exactNamesRef.current,
        crackerRef.current,
        nextItem.packet.data,
        crackOptionsFor(scopeMethods, nextItem.packet.timestamp, methodsRef.current.ageWindowDays, {
          retryLength: isRetry ? targetLength : undefined,
          // Read per packet: an intensity change applies from the next packet.
          gpuDispatchMs: onWorkers ? undefined : gpuDispatchMsFor(performanceRef.current.intensity),
        }),
        scopeMethods.spellings,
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
              lastAttemptLength: attemptLength,
            });
          }
          return updated;
        });

        // The library names the built-in channel after itself; the rest are hashtag channels.
        const channelName = isPublicChannelKey(result.key)
          ? PUBLIC_CHANNEL_NAME
          : '#' + result.roomName;
        const newCracked: CrackedChannel = {
          channelName,
          key: result.key,
          packetId: nextId!,
          message: result.decryptedMessage || '',
          crackedAt: Date.now(),
        };
        setCrackedChannels((prev) => [...prev, newCracked]);

        // Record discovery in the Channel Registry (updates localStorage metadata)
        notifyChannelFound(channelName);

        // Auto-add channel if not already exists
        const keyUpper = result.key.toUpperCase();
        if (!existingChannelKeysRef.current.has(keyUpper)) {
          try {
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
              lastAttemptLength: attemptLength,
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
            lastAttemptLength: attemptLength,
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

  const listLabel = useCallback(
    (key: SourceKey): { label: string; note?: string } => {
      switch (key) {
        case 'english':
          return { label: t('cracker_wordlist_english') };
        case 'dutch':
          return { label: t('cracker_wordlist_dutch'), note: t('cracker_wordlist_dutch_note') };
        case 'known':
          return {
            label: t('cracker_wordlist_known_channels'),
            note: t('cracker_wordlist_known_channels_note'),
          };
        case 'mentioned':
          return {
            label: t('cracker_wordlist_mentioned_channels'),
            note: t('cracker_wordlist_mentioned_channels_note'),
          };
        case 'synced':
          return { label: t('cracker_lists_synced'), note: t('cracker_lists_synced_note') };
        case 'registry':
          return { label: t('cracker_lists_registry'), note: t('cracker_lists_registry_note') };
        default: {
          const id = customIdOf(key);
          const meta = customLists.find((w) => w.id === id);
          return { label: meta?.name ?? key };
        }
      }
    },
    [customLists, t]
  );

  const listRows: ListRow[] = orderSources(layout.order, allCustomIds(selection))
    .filter((key) => {
      const id = customIdOf(key);
      return id === null || customLists.some((w) => w.id === id);
    })
    .map((key) => {
      const id = customIdOf(key);
      const meta = id === null ? undefined : customLists.find((w) => w.id === id);
      return {
        key,
        ...listLabel(key),
        count: meta ? meta.entry_count : listCounts[key],
        on: isSourceOn(key, selection, layout),
        customId: id ?? undefined,
      };
    });

  const setSourceOn = useCallback((key: SourceKey, on: boolean) => {
    if (key === 'synced' || key === 'registry') {
      setLayout((prev) => ({ ...prev, [key]: on }));
      return;
    }
    setSelection((prev) => {
      switch (key) {
        case 'english':
          return { ...prev, english: on };
        case 'dutch':
          return { ...prev, dutch: on };
        case 'known':
          return { ...prev, knownChannels: on };
        case 'mentioned':
          return { ...prev, mentionedChannels: on };
        default: {
          const id = customIdOf(key);
          if (id === null) return prev;
          const rest = prev.customIds.filter((x) => x !== id);
          return { ...prev, customIds: on ? [...rest, id] : rest };
        }
      }
    });
  }, []);

  const setAllSources = useCallback((on: boolean) => {
    setSelection((prev) => ({
      ...prev,
      english: on,
      dutch: on,
      knownChannels: on,
      mentionedChannels: on,
      customIds: on ? customListsRef.current.map((w) => w.id) : [],
    }));
    setLayout((prev) => ({ ...prev, synced: on, registry: on }));
  }, []);

  const fileNameFor = (label: string) =>
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'wordlist';

  const handleViewList = useCallback(
    (row: ListRow) => {
      setWordsView({
        title: row.label,
        fileName: fileNameFor(row.label),
        loadWords: () => loadSource(row.key),
        editableId: row.customId,
      });
    },
    [loadSource]
  );

  const handleDownloadList = useCallback(
    async (row: ListRow) => {
      try {
        downloadWordlist(`${fileNameFor(row.label)}.txt`, await loadSource(row.key));
      } catch (err) {
        toast.error(t('cracker_list_load_failed'), {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [loadSource, t]
  );

  // Historical scan: one round puts the next newest untried stored group messages
  // (per channel hash) in the queue. Read only. Returns false when nothing is left.
  const fetchHistoricalRound = useCallback(async (): Promise<boolean> => {
    const range =
      HISTORICAL_RANGES.find((r) => r.value === historicalRange) ?? HISTORICAL_RANGES[3];
    setHistoricalLoading(true);
    try {
      // A round whose packets were all already queued (by payload) adds nothing:
      // ask again straight away rather than waiting for a queue that will not move.
      for (;;) {
        const result = await api.getUndecryptedGroupSamples({
          hours: range.hours,
          perHash: historicalPerHash,
          limit: historicalLimit,
          excludeIds: [...historicalTriedRef.current],
        });
        if (result.samples.length === 0) {
          setHistoricalActive(false);
          setHistoricalSummary((prev) =>
            prev
              ? { ...prev, total: result.total_packets, tried: historicalTriedRef.current.size }
              : prev
          );
          toast.success(t('cracker_historical_done'));
          return false;
        }
        const addedIds: number[] = [];
        const updated = new Map(queueRef.current);
        for (const sample of result.samples) {
          historicalTriedRef.current.add(sample.id);
          if (updated.has(sample.id)) continue;
          const payload = extractPacketPayloadHex(sample.data);
          if (payload && seenPayloadsRef.current.has(payload)) continue;
          if (payload) seenPayloadsRef.current.add(payload);
          const packet: RawPacket = {
            id: sample.id,
            timestamp: sample.timestamp,
            data: sample.data,
            payload_type: 'GROUP_TEXT',
            snr: null,
            rssi: null,
            decrypted: false,
            decrypted_info: null,
          };
          updated.set(sample.id, { packet, attempts: 0, lastAttemptLength: 0, status: 'pending' });
          addedIds.push(sample.id);
        }
        historicalRoundRef.current += 1;
        setHistoricalSummary({
          round: historicalRoundRef.current,
          total: result.total_packets,
          tried: historicalTriedRef.current.size,
          hashes: result.groups.length,
          added: addedIds.length,
        });
        if (addedIds.length === 0) continue;
        queueRef.current = updated;
        setQueue(updated);
        const nextIds = new Set(historicalIdsRef.current);
        for (const id of addedIds) nextIds.add(id);
        historicalIdsRef.current = nextIds;
        setHistoricalIds(nextIds);
        return true;
      }
    } catch (err) {
      setHistoricalActive(false);
      toast.error(t('cracker_historical_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
      return false;
    } finally {
      setHistoricalLoading(false);
    }
  }, [historicalRange, historicalPerHash, historicalLimit, t]);

  // Take the stored packets that are still waiting out of the queue (live ones stay).
  const removeWaitingStored = useCallback(() => {
    setQueue((prev) => {
      const updated = new Map(prev);
      for (const id of historicalIdsRef.current) {
        const item = updated.get(id);
        if (item && item.status !== 'cracked') updated.delete(id);
      }
      queueRef.current = updated;
      return updated;
    });
    historicalIdsRef.current = new Set();
    setHistoricalIds(new Set());
  }, []);

  const handleHistoricalStart = useCallback(() => {
    removeWaitingStored();
    historicalTriedRef.current = new Set();
    historicalRoundRef.current = 0;
    setHistoricalSummary(null);
    setHistoricalActive(true);
    void fetchHistoricalRound();
  }, [fetchHistoricalRound, removeWaitingStored]);

  const handleHistoricalStop = useCallback(() => {
    setHistoricalActive(false);
    removeWaitingStored();
  }, [removeWaitingStored]);

  // Next round once the finder has worked through this one.
  useEffect(() => {
    if (!historicalActive || historicalLoading || !isRunning) return;
    if (historicalIds.size === 0 || historicalPending > 0) return;
    void fetchHistoricalRound();
  }, [
    historicalActive,
    historicalLoading,
    isRunning,
    historicalIds.size,
    historicalPending,
    fetchHistoricalRound,
  ]);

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
  const handlePopOut = () => {
    // Hand over: stop here first, so the two never search at once.
    if (isRunningRef.current) handleStop();
    if (!openFinderPopout()) {
      toast.error(t('cracker_popout_blocked'));
    }
  };

  const handleStart = () => {
    if (finderWindow.open) {
      toast.error(t('cracker_popout_running_elsewhere'));
      return;
    }
    const engine = finderEngine(performanceRef.current, gpuAvailable === true);
    if (engine === null) {
      toast.error(t('toast_webgpu_unavailable_title'), {
        description:
          typeof window !== 'undefined' && !window.isSecureContext
            ? t('toast_webgpu_https_required')
            : t('cracker_chrome_edge_required'),
      });
      return;
    }
    if (engine === 'workers') {
      const count = resolveWorkers(performanceRef.current.workers);
      if (cpuEngineRef.current?.workerCount !== count) {
        cpuEngineRef.current?.destroy();
        cpuEngineRef.current = new FinderCpuEngine(count);
        cpuEngineRef.current.setWordlist(searchedWordlist(mergedWordsRef.current));
      }
      setRunEngine({ kind: 'workers', workers: count });
    } else {
      setRunEngine({ kind: 'gpu', workers: 0 });
    }
    runEngineRef.current = engine;
    setIsRunning(true);
    isRunningRef.current = true;
    abortedRef.current = false;
    noSleepRef.current?.enable();
    processNext();
  };

  /** The channel the user has under a lookalike name (`findNameClash`), if any. */
  const twinOf = (found: CrackedChannel): string =>
    findNameClash(
      { name: found.channelName, key: found.key.toUpperCase(), regionScope: null },
      channels
    )?.name ?? '';

  const cores = logicalCores();
  const nextEngine = finderEngine(performanceSettings, gpuAvailable === true);

  const handleStop = () => {
    setIsRunning(false);
    isRunningRef.current = false;
    abortedRef.current = true;
    crackerRef.current?.abort();
    cpuEngineRef.current?.abort();
    noSleepRef.current?.disable();
  };

  return (
    <div className="flex flex-col h-full p-3 gap-3 bg-background border-t border-border overflow-auto">
      {!inPopout && finderWindow.open && (
        <div className="flex flex-wrap items-center gap-3 rounded border border-border bg-muted/40 px-3 py-2 text-sm">
          <span>
            {finderWindow.running
              ? t('cracker_popout_open_running')
              : t('cracker_popout_open_idle')}
          </span>
          <button
            type="button"
            onClick={() => openFinderPopout()}
            className="px-3 py-1 rounded border border-border bg-muted hover:bg-accent"
          >
            {t('cracker_popout_show')}
          </button>
        </div>
      )}
      <div className="flex items-center gap-3 flex-wrap">
        {!inPopout && (
          <Button
            variant="outline"
            size="xs"
            type="button"
            onClick={handlePopOut}
            className="px-3 text-sm rounded border-border bg-muted font-normal"
          >
            {t('cracker_popout_button')}
          </Button>
        )}
        <Button
          variant="outline"
          size="xs"
          type="button"
          onClick={() => setShowMethods((v) => !v)}
          className="px-3 text-sm rounded border-border bg-muted font-normal"
        >
          {t('cracker_methods_button')}
        </Button>
        <Button
          variant="outline"
          size="xs"
          type="button"
          aria-expanded={showPerformance}
          onClick={() => setShowPerformance((v) => !v)}
          className="px-3 text-sm rounded border-border bg-muted font-normal"
        >
          {t('cracker_perf_button')}
        </Button>

        <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
          <Checkbox
            size="sm"
            checked={retryFailedAtNextLength}
            onChange={(e) => setRetryFailedAtNextLength(e.target.checked)}
          />
          {t('cracker_retry_failed_label')}
        </label>

        <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
          <Checkbox
            size="sm"
            checked={decryptHistorical}
            onChange={(e) => setDecryptHistorical(e.target.checked)}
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

        <Button
          variant="outline"
          size="xs"
          type="button"
          onClick={handleSyncFromChannels}
          className="px-3 text-sm rounded border-border bg-muted font-normal"
        >
          {t('cracker_sync_from_channels_label')}
          {registryWordCount > 0 && (
            <span className="ml-2 text-xs text-muted-foreground">
              {t('cracker_wordlist_registry_count', { count: registryWordCount })}
            </span>
          )}
        </Button>

        <Button
          variant="outline"
          size="xs"
          type="button"
          onClick={() => setShowWordlists((v) => !v)}
          disabled={isRunning}
          className="px-3 text-sm rounded border-border bg-muted disabled:cursor-not-allowed font-normal"
        >
          {t('cracker_wordlists_button')}
        </Button>

        <Button
          variant="outline"
          size="xs"
          type="button"
          onClick={() => setShowHistorical((v) => !v)}
          className="px-3 text-sm rounded border-border bg-muted font-normal"
        >
          {t('cracker_historical_button')}
        </Button>

        <Button
          variant="outline"
          size="xs"
          type="button"
          onClick={() => setShowChatWords(true)}
          className="px-3 text-sm rounded border-border bg-muted font-normal"
        >
          {t('chat_words_button')}
        </Button>
      </div>

      {showMethods && <FinderMethodsPanel methods={methods} onChange={setMethods} />}

      {showPerformance && (
        <FinderPerformancePanel
          settings={performanceSettings}
          onChange={setPerformanceSettings}
          running={isRunning}
          gpuAvailable={gpuAvailable}
          engine={nextEngine}
          cores={cores}
        />
      )}

      {showHistorical && (
        <div className="rounded border border-border bg-muted/40 p-3 space-y-2 text-sm">
          <p className="text-xs text-muted-foreground">{t('cracker_historical_help')}</p>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-muted-foreground">
              {t('cracker_historical_range')}
              <Select
                fieldSize="xs"
                value={historicalRange}
                onChange={(e) => setHistoricalRange(e.target.value)}
                className="bg-muted h-7 text-[length:inherit] w-auto"
              >
                {HISTORICAL_RANGES.map((range) => (
                  <option key={range.value} value={range.value}>
                    {t(range.key)}
                  </option>
                ))}
              </Select>
            </label>
            <label className="flex items-center gap-2 text-muted-foreground">
              {t('cracker_historical_per_hash')}
              <input
                type="number"
                min={1}
                max={50}
                value={historicalPerHash}
                onChange={(e) =>
                  setHistoricalPerHash(Math.min(50, Math.max(1, Number(e.target.value) || 1)))
                }
                className="w-16 px-2 py-1 bg-muted border border-border rounded"
              />
            </label>
            <label className="flex items-center gap-2 text-muted-foreground">
              {t('cracker_historical_round_limit')}
              <input
                type="number"
                min={1}
                max={5000}
                value={historicalLimit}
                onChange={(e) =>
                  setHistoricalLimit(Math.min(5000, Math.max(1, Number(e.target.value) || 1)))
                }
                className="w-20 px-2 py-1 bg-muted border border-border rounded"
              />
            </label>
            {historicalActive ? (
              <button
                type="button"
                onClick={handleHistoricalStop}
                className="px-3 py-1 rounded border border-border bg-muted hover:bg-accent"
              >
                {t('cracker_historical_stop')}
              </button>
            ) : (
              <button
                type="button"
                disabled={historicalLoading}
                onClick={handleHistoricalStart}
                className="px-3 py-1 rounded border border-border bg-muted hover:bg-accent disabled:opacity-50"
              >
                {t('cracker_historical_start')}
              </button>
            )}
            {historicalLoading && (
              <span className="text-xs text-muted-foreground">
                {t('cracker_historical_loading')}
              </span>
            )}
          </div>
          {historicalSummary && (
            <p className="text-xs text-muted-foreground">
              {t('cracker_historical_round_summary', {
                round: historicalSummary.round,
                added: historicalSummary.added,
                tried: historicalSummary.tried,
                total: historicalSummary.total,
                hashes: historicalSummary.hashes,
              })}
            </p>
          )}
          {historicalIds.size > 0 && (
            <p className="text-xs text-muted-foreground">
              {t('cracker_historical_progress', {
                pending: historicalPending,
                found: historicalFound,
                failed: historicalFailed,
              })}
            </p>
          )}
          {!decryptHistorical && (
            <p className="text-xs text-warning-text">{t('cracker_historical_backfill_off')}</p>
          )}
        </div>
      )}

      <ChatWordsDialog
        open={showChatWords}
        onClose={() => setShowChatWords(false)}
        wordlists={customLists}
        loadedWords={loadedWords}
        onWordsAdded={handleChatWordsAdded}
      />

      {showWordlists && (
        <FinderListsPanel
          rows={listRows}
          onToggle={setSourceOn}
          onAll={setAllSources}
          onMove={(key, direction) =>
            setLayout((prev) => ({
              ...prev,
              order: moveSource(prev.order, allCustomIds(selectionRef.current), key, direction),
            }))
          }
          onView={handleViewList}
          onDownload={(row) => void handleDownloadList(row)}
          onDownloadMerged={() =>
            downloadWordlist('channel-finder-wordlist.txt', mergedWordsRef.current)
          }
          mergedCount={mergedCount}
          onDelete={(id) => void handleDeleteWordlist(id)}
          onUpload={(name, file) => void handleUploadWordlist(name, file)}
        />
      )}

      <WordlistWordsDialog
        view={wordsView}
        onClose={() => setWordsView(null)}
        onChanged={() => {
          void refreshCustomLists();
          setWordlistVersion((v) => v + 1);
        }}
      />

      <button
        onClick={isRunning ? handleStop : handleStart}
        disabled={!wordlistLoaded || nextEngine === null || (!isRunning && finderWindow.open)}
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
          : nextEngine === null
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
            <span data-testid="finder-readout">
              {runEngine &&
                `${
                  runEngine.kind === 'gpu'
                    ? t('cracker_perf_readout_gpu')
                    : t('cracker_perf_readout_workers', { count: runEngine.workers })
                } • `}
              {progress.rateKeysPerSec >= 1e9
                ? `${(progress.rateKeysPerSec / 1e9).toFixed(2)} Gkeys/s`
                : progress.rateKeysPerSec >= 1e6
                  ? `${(progress.rateKeysPerSec / 1e6).toFixed(1)} Mkeys/s`
                  : `${(progress.rateKeysPerSec / 1e3).toFixed(1)} kkeys/s`}{' '}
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
        <div
          className={cn(
            'text-sm space-y-1.5',
            nextEngine === null ? 'text-destructive' : 'text-warning-text'
          )}
          role={nextEngine === null ? 'alert' : 'status'}
        >
          <p>
            {nextEngine === null
              ? t('cracker_webgpu_unavailable')
              : t('cracker_webgpu_unavailable_workers')}
          </p>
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
            nextEngine === null && <p>{t('cracker_chrome_edge_required')}</p>
          )}
        </div>
      )}
      {!wordlistLoaded && nextEngine !== null && (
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
                <span className="text-success font-medium">{channel.channelName}</span>
                <span className="text-muted-foreground ml-2 text-xs">
                  "{channel.message.slice(0, 50)}
                  {channel.message.length > 50 ? '...' : ''}"
                </span>
                {twinOf(channel) && (
                  <span className="block text-xs text-muted-foreground">
                    {t('cracker_found_twin', { name: twinOf(channel) })}
                  </span>
                )}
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

import { useCallback, useEffect, useMemo, useRef } from 'react';

import type { AppSettings, RadioConfig } from '../types';
import { loadBotLists } from '../utils/botLists';
import { messageContainsMention } from '../utils/messageParser';
import { loadTempRadio, setCurrentRadioStamp, setTempRadioSupported } from '../utils/tempRadio';

interface UseLiveMessageFiltersArgs {
  appSettings: AppSettings | null;
  config: RadioConfig | null;
  /** The radio is an OpenHop node. */
  radioIsOpenHop: boolean;
}

/**
 * The chat filters and block lists of the settings, as values for the message
 * list and as refs for the WebSocket handler, plus the shared stores that mark
 * messages (bot lists, radio settings).
 *
 * The refs are filled in effects: App calls this before useWebSocket, so they
 * are set before the socket is opened.
 */
export function useLiveMessageFilters({
  appSettings,
  config,
  radioIsOpenHop,
}: UseLiveMessageFiltersArgs) {
  // Keep user's name in ref for mention detection in WebSocket callback
  const myNameRef = useRef<string | null>(null);
  useEffect(() => {
    myNameRef.current = config?.name ?? null;
  }, [config?.name]);

  // Bot lists: the chat marks and filters from this copy; later changes
  // arrive as `bot_lists` WebSocket events.
  useEffect(() => {
    void loadBotLists().catch((err) => console.error('Failed to load bot lists:', err));
  }, []);

  // Temporary radio settings, scan state and contact sightings; later changes
  // arrive as WebSocket events.
  useEffect(() => {
    void loadTempRadio().catch((err) => console.error('Failed to load radio settings state:', err));
  }, []);

  // Keep block lists in refs for WS callback filtering
  const blockedKeysRef = useRef<string[]>([]);
  const blockedNamesRef = useRef<string[]>([]);
  useEffect(() => {
    blockedKeysRef.current = appSettings?.blocked_keys ?? [];
    blockedNamesRef.current = appSettings?.blocked_names ?? [];
  }, [appSettings?.blocked_keys, appSettings?.blocked_names]);

  // Chat "Hide by hop size" filter (server setting), for the WS callback and
  // the message list. Stable array identity per selection via the joined key.
  const hiddenHopWidthsKey = (appSettings?.hidden_hop_widths ?? []).join(',');
  const hiddenHopWidths = useMemo(
    () => (hiddenHopWidthsKey ? hiddenHopWidthsKey.split(',').map(Number) : []),
    [hiddenHopWidthsKey]
  );
  const hiddenHopWidthsRef = useRef<ReadonlySet<number>>(new Set());
  useEffect(() => {
    hiddenHopWidthsRef.current = new Set(hiddenHopWidths);
  }, [hiddenHopWidths]);

  // Chat SF filter (server setting; 0 = no stored radio settings), same consumers.
  const hiddenRadioSfsKey = (appSettings?.hidden_radio_sfs ?? []).join(',');
  const hiddenRadioSfs = useMemo(
    () => (hiddenRadioSfsKey ? hiddenRadioSfsKey.split(',').map(Number) : []),
    [hiddenRadioSfsKey]
  );
  const hiddenRadioSfsRef = useRef<ReadonlySet<number>>(new Set());
  useEffect(() => {
    hiddenRadioSfsRef.current = new Set(hiddenRadioSfs);
  }, [hiddenRadioSfs]);

  // The radio's current settings count as normal for SF pills outside a session.
  useEffect(() => {
    setCurrentRadioStamp(config?.radio ?? null);
  }, [config?.radio]);

  // OpenHop keeps its own radio settings: temporary settings are off there.
  useEffect(() => {
    setTempRadioSupported(!radioIsOpenHop);
  }, [radioIsOpenHop]);

  // Chat "Hide malformed" filter (server setting), same consumers.
  const hideMalformed = appSettings?.hide_malformed ?? false;
  const hideMalformedRef = useRef(false);
  useEffect(() => {
    hideMalformedRef.current = hideMalformed;
  }, [hideMalformed]);

  // Chat "Hide by name pattern" filter (server setting), same consumers.
  const hideNameFiltered = appSettings?.hide_name_filtered ?? false;
  const hideNameFilteredRef = useRef(false);
  useEffect(() => {
    hideNameFilteredRef.current = hideNameFiltered;
  }, [hideNameFiltered]);

  // Spam Guard: the master switch decides whether the page and the chat
  // actions exist at all; "Hide spam" works like "Hide malformed".
  const spamGuardEnabled = appSettings?.spam_guard_enabled ?? false;
  const hideSpam = appSettings?.hide_spam ?? false;
  const hideDuplicates = appSettings?.hide_duplicates ?? false;
  const hideSpamRef = useRef(false);
  useEffect(() => {
    hideSpamRef.current = hideSpam;
  }, [hideSpam]);
  // Chat "Hide bots" filter (server setting): listed senders raise no unread
  // count, sound or mention while it is on.
  const hideBots = appSettings?.hide_bots ?? false;
  const hideBotsRef = useRef(false);
  useEffect(() => {
    hideBotsRef.current = hideBots;
  }, [hideBots]);

  // Check if a message mentions the user
  const checkMention = useCallback(
    (text: string): boolean => messageContainsMention(text, myNameRef.current),
    []
  );

  return {
    blockedKeysRef,
    blockedNamesRef,
    hiddenHopWidths,
    hiddenHopWidthsRef,
    hiddenRadioSfs,
    hiddenRadioSfsRef,
    hideMalformed,
    hideMalformedRef,
    hideNameFiltered,
    hideNameFilteredRef,
    spamGuardEnabled,
    hideSpam,
    hideSpamRef,
    hideDuplicates,
    hideBots,
    hideBotsRef,
    checkMention,
  };
}

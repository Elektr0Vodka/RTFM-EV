import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { api, isAbortError } from '../../api';
import { useViewpoint } from '../../stores/viewpointStore';
import type { LanMessage, Message } from '../../types';
import { subscribeLanPacketsEvents } from '../../utils/lanObserverEvents';
import {
  mergeMessages,
  oldest,
  withNewest,
  withOlder,
  type Loaded,
  type ViewpointMessage,
} from '../../utils/viewpointChat';
import { setVisibleInterval } from '../../utils/visibleInterval';
import { LAN_REFRESH_MS } from '../lanObservers/useRefreshed';

const PAGE = 100;
const NOTHING: Loaded<never> = { rows: [], more: false };
/** The payload type of a channel message, in the first byte of a frame. */
const GROUP_TEXT = 5;
/** A search goes through every message, so new packets make it look again this often. */
const SEARCH_AGAIN_MS = 10_000;

const lanId = (message: LanMessage) => message.hash;
const ownId = (message: Message) => String(message.id);

interface Both {
  lan: Loaded<LanMessage>;
  own: Loaded<Message>;
  filling: boolean;
}

export interface MessageQuestion {
  /** One channel, or all of the user's channels. */
  channel?: string;
  /** Only messages with these words. */
  query?: string;
}

/**
 * The channel messages of the chosen viewpoint, newest first. `refreshKey`: ask for the
 * newest again, for a message of our own that came in. What observers hear comes by itself.
 */
export function useViewpointMessages(
  { channel, query }: MessageQuestion,
  refreshKey: unknown = null
): {
  messages: ViewpointMessage[];
  loaded: boolean;
  more: boolean;
  /** Packets stored earlier are still being read for messages. */
  filling: boolean;
  error: unknown;
  loadingOlder: boolean;
  loadOlder: () => void;
} {
  const { shown, ownRadio } = useViewpoint();
  const observers = shown.map(({ public_key }) => public_key).join(' ');
  const [both, setBoth] = useState<Both | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // Belongs to one question; an answer to an earlier one is dropped.
  const asking = useRef(new AbortController());

  const ask = useCallback(
    async (older: Both | null, signal: AbortSignal): Promise<Both> => {
      const lastLan = older ? oldest(older.lan) : undefined;
      const lastOwn = older ? oldest(older.own) : undefined;
      // Ours first: a message that comes in between is not shown twice then.
      const own =
        ownRadio && (!older || older.own.more)
          ? await api.getMessages(
              {
                type: 'CHAN',
                conversation_key: channel,
                q: query,
                limit: PAGE,
                before: lastOwn?.received_at,
                before_id: lastOwn?.id,
              },
              signal
            )
          : null;
      const lan =
        observers && (!older || older.lan.more)
          ? await api.lanMessages(
              {
                observers: observers.split(' '),
                extra: ownRadio,
                channel,
                query,
                limit: PAGE,
                before: lastLan && { at: lastLan.received_at, hash: lastLan.hash },
              },
              signal
            )
          : null;
      return {
        own: own ? { rows: own, more: own.length === PAGE } : NOTHING,
        lan: lan ? { rows: lan.messages, more: lan.more } : NOTHING,
        filling: lan?.filling ?? false,
      };
    },
    [observers, ownRadio, channel, query]
  );

  const refresh = useCallback(async () => {
    const { signal } = asking.current;
    try {
      const page = await ask(null, signal);
      if (signal.aborted) return;
      setError(null);
      setBoth((current) => ({
        lan: withNewest(current?.lan ?? null, page.lan, lanId),
        own: withNewest(current?.own ?? null, page.own, ownId),
        filling: page.filling,
      }));
    } catch (reason) {
      if (!signal.aborted && !isAbortError(reason)) setError(reason);
    }
  }, [ask]);

  useEffect(() => {
    const controller = new AbortController();
    asking.current = controller;
    setBoth(null);
    setError(null);
    setLoadingOlder(false);
    void refresh();
    const stop = setVisibleInterval(() => void refresh(), LAN_REFRESH_MS);
    let again: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribeLanPacketsEvents(({ receptions, more }) => {
      const isNew = receptions.some(
        ({ public_key, data }) =>
          observers.includes(public_key) &&
          ((parseInt(data.slice(0, 2), 16) >> 2) & 0x0f) === GROUP_TEXT
      );
      if (!(more > 0 || isNew)) return;
      if (!query) void refresh();
      else
        again ??= setTimeout(() => {
          again = undefined;
          void refresh();
        }, SEARCH_AGAIN_MS);
    });
    return () => {
      controller.abort();
      clearTimeout(again);
      stop();
      unsubscribe();
    };
  }, [refresh, observers, query]);

  const askedFor = useRef(refreshKey);
  useEffect(() => {
    if (askedFor.current === refreshKey) return;
    askedFor.current = refreshKey;
    void refresh();
  }, [refresh, refreshKey]);

  const loadOlder = useCallback(async () => {
    if (!both || loadingOlder) return;
    const { signal } = asking.current;
    setLoadingOlder(true);
    try {
      const page = await ask(both, signal);
      if (signal.aborted) return;
      setBoth(
        (current) =>
          current && {
            ...current,
            lan: withOlder(current.lan, page.lan, lanId),
            own: withOlder(current.own, page.own, ownId),
          }
      );
    } catch (reason) {
      if (!signal.aborted && !isAbortError(reason)) setError(reason);
    } finally {
      if (!signal.aborted) setLoadingOlder(false);
    }
  }, [both, loadingOlder, ask]);

  const merged = useMemo(
    () => (both ? mergeMessages(both.lan, both.own) : { messages: [], more: false }),
    [both]
  );
  return {
    ...merged,
    loaded: both !== null,
    filling: both?.filling ?? false,
    error,
    loadingOlder,
    loadOlder: () => void loadOlder(),
  };
}

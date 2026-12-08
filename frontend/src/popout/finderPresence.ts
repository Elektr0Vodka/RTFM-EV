/**
 * Channel Finder window presence: lets the finder in the main tab know that a
 * finder window (`?popout=finder`) is open and whether it is searching, so the
 * two never run on the same packets at once (the main finder hands over).
 *
 * BroadcastChannel and message events, like the chat popup's presence
 * (mainPresence.ts): it works over plain HTTP, and hidden tabs get messages
 * promptly while their timers are throttled.
 */

import { radioTag } from '../gateway/context';

const CHANNEL_NAME = 'rtfm-ev-finder-window';

/** A finder window that has not answered a probe for this long is considered gone. */
export const FINDER_PROBE_TIMEOUT_MS = 1500;

type FinderMessage = { t: 'who' } | { t: 'here'; running: boolean } | { t: 'bye' };

interface FinderChannel {
  postMessage: (message: FinderMessage) => void;
  onmessage: ((event: { data: unknown }) => void) | null;
  close: () => void;
}

export interface FinderWindowState {
  open: boolean;
  running: boolean;
}

function openChannel(): FinderChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  return new BroadcastChannel(radioTag(CHANNEL_NAME)) as unknown as FinderChannel;
}

function parse(data: unknown): FinderMessage | null {
  const msg = data as { t?: unknown; running?: unknown } | null;
  if (msg?.t === 'who' || msg?.t === 'bye') return { t: msg.t };
  if (msg?.t === 'here') return { t: 'here', running: msg.running === true };
  return null;
}

export interface FinderWindowAnnouncer {
  setRunning: (running: boolean) => void;
  close: () => void;
}

/** Finder window side: say it is here (and searching or not), answer probes, say goodbye. */
export function announceFinderWindow(
  channel: FinderChannel | null = openChannel()
): FinderWindowAnnouncer {
  if (!channel) return { setRunning: () => {}, close: () => {} };
  let running = false;
  const here = () => channel.postMessage({ t: 'here', running });
  channel.onmessage = (event) => {
    if (parse(event.data)?.t === 'who') here();
  };
  here();
  const bye = () => channel.postMessage({ t: 'bye' });
  window.addEventListener('pagehide', bye);
  window.addEventListener('pageshow', here);
  return {
    setRunning: (next) => {
      running = next;
      here();
    },
    close: () => {
      bye();
      window.removeEventListener('pagehide', bye);
      window.removeEventListener('pageshow', here);
      channel.close();
    },
  };
}

export interface FinderWindowWatcher {
  /** Ask again; a window that does not answer in time counts as closed. */
  probe: () => void;
  close: () => void;
}

/** Main tab side: follow whether a finder window is open and searching. */
export function watchFinderWindow(
  onChange: (state: FinderWindowState) => void,
  channel: FinderChannel | null = openChannel()
): FinderWindowWatcher {
  if (!channel) return { probe: () => {}, close: () => {} };
  let state: FinderWindowState = { open: false, running: false };
  let waiting: ReturnType<typeof setTimeout> | null = null;
  const set = (next: FinderWindowState) => {
    if (next.open !== state.open || next.running !== state.running) {
      state = next;
      onChange(state);
    }
  };
  channel.onmessage = (event) => {
    const msg = parse(event.data);
    if (msg?.t === 'here') {
      if (waiting) clearTimeout(waiting);
      waiting = null;
      set({ open: true, running: msg.running });
    } else if (msg?.t === 'bye') {
      set({ open: false, running: false });
    }
  };
  const probe = () => {
    channel.postMessage({ t: 'who' });
    if (waiting) clearTimeout(waiting);
    waiting = setTimeout(() => {
      waiting = null;
      set({ open: false, running: false });
    }, FINDER_PROBE_TIMEOUT_MS);
  };
  probe();
  return {
    probe,
    close: () => {
      if (waiting) clearTimeout(waiting);
      channel.close();
    },
  };
}

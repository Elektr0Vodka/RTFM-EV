import type { Contact, Conversation } from '../types';
import { CONTACT_TYPE_REPEATER } from '../types';
import { getConversationHash } from '../utils/urlHash';
import { radioTag } from '../gateway/context';

/**
 * The chat popup is the same SPA opened with `?popout=`:
 * - `chat`: the multi-chat window (conversation list, chat, recent senders)
 * - `single`: one detached conversation
 * The conversation itself stays in the hash, so the normal router resolves it.
 */
export type PopoutMode = 'chat' | 'single';

/** Name the opening tab gives itself, so a popup's "Main app" button can target it. */
export const MAIN_WINDOW_NAME = 'rtfm-ev-main';
const MULTI_WINDOW_NAME = 'rtfm-ev-chat';

const WINDOW_FEATURES: Record<PopoutMode, string> = {
  chat: 'popup=yes,width=980,height=640',
  single: 'popup=yes,width=520,height=640',
};

export function parsePopoutMode(search: string): PopoutMode | null {
  const value = new URLSearchParams(search).get('popout');
  return value === 'chat' || value === 'single' ? value : null;
}

export function getPopoutMode(): PopoutMode | null {
  if (typeof window === 'undefined') return null;
  return parsePopoutMode(window.location.search);
}

type ChatConversation = Conversation & { type: 'channel' | 'contact' };

/** A conversation that is an actual chat: a channel or a non-repeater contact. */
export function isChatConversation(
  conv: Conversation | null | undefined,
  contacts: Contact[]
): conv is ChatConversation {
  if (!conv) return false;
  if (conv.type === 'channel') return true;
  if (conv.type !== 'contact') return false;
  // Repeaters open a dashboard, not a chat.
  const contact = contacts.find((c) => c.public_key === conv.id);
  return contact?.type !== CONTACT_TYPE_REPEATER;
}

/** What the popup renders itself; everything else is handed to the main app. */
export function isPopoutView(conv: Conversation, contacts: Contact[]): boolean {
  return conv.type === 'search' || isChatConversation(conv, contacts);
}

function appBaseUrl(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

export function buildPopoutUrl(mode: PopoutMode, conv: Conversation | null): string {
  return `${appBaseUrl()}?popout=${mode}${getConversationHash(conv)}`;
}

export function buildMainUrl(hash: string): string {
  return `${appBaseUrl()}${hash}`;
}

export function popoutWindowName(mode: PopoutMode, conv: Conversation | null): string {
  // Window names are shared by one origin: without the radio, the popup of one
  // radio would reuse the window of another in multi-radio mode.
  const base = radioTag(MULTI_WINDOW_NAME);
  if (mode === 'chat' || !conv) return base;
  return `${base}-${conv.type}-${conv.id}`;
}

/**
 * Open (or re-use) a chat popup. Returns false when the browser blocked it.
 * The opener is kept on purpose: it puts both windows in one browsing context
 * group, which is what lets the popup find the main tab again by name.
 */
export function openChatPopout(mode: PopoutMode, conv: Conversation | null): boolean {
  if (getPopoutMode() === null && !window.name) {
    window.name = radioTag(MAIN_WINDOW_NAME);
  }
  const opened = window.open(
    buildPopoutUrl(mode, conv),
    popoutWindowName(mode, conv),
    WINDOW_FEATURES[mode]
  );
  if (!opened) return false;
  opened.focus();
  return true;
}

/** Show a main-app view (`#map`, `#settings/local`, a conversation hash, ...). */
export function openMainAppAt(hash: string): void {
  // Same document, different hash: an already open main tab navigates in place
  // (no reload); otherwise this opens a new one under that name.
  window.open(buildMainUrl(hash), radioTag(MAIN_WINDOW_NAME))?.focus();
}

export function openInMainApp(conv: Conversation | null): void {
  openMainAppAt(getConversationHash(conv));
}

/** The Channel Finder in its own window: `?popout=finder` (not a chat popup). */
export function isFinderPopout(search: string = window.location.search): boolean {
  return new URLSearchParams(search).get('popout') === 'finder';
}

const FINDER_WINDOW_NAME = 'rtfm-ev-finder';

export function buildFinderPopoutUrl(): string {
  return `${appBaseUrl()}?popout=finder`;
}

/**
 * Bring the finder window to the front, opening it when there is none. An open
 * one is not reloaded (that would stop its search): `window.open` with an empty
 * URL only finds it by name. Returns false when the browser blocked the window.
 */
export function openFinderPopout(): boolean {
  if (getPopoutMode() === null && !isFinderPopout() && !window.name) {
    window.name = radioTag(MAIN_WINDOW_NAME);
  }
  const name = radioTag(FINDER_WINDOW_NAME);
  const opened = window.open('', name, 'popup=yes,width=1000,height=680');
  if (!opened) return false;
  let blank: boolean;
  try {
    blank = opened.location.href === 'about:blank';
  } catch {
    blank = false;
  }
  if (blank) opened.location.href = buildFinderPopoutUrl();
  opened.focus();
  return true;
}

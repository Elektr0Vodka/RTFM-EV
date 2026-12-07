/**
 * The Spam Guard page's tabs, in order. Each protection function has a tab of
 * its own, right after Overview, so it can be checked and switched off on its
 * own; the other pages of the tool follow.
 */
export const SPAM_TABS = [
  'overview',
  'blocks',
  'channels',
  'exceptions',
  'repeater',
  'text',
  'duplicates',
  'names',
  'messages',
  'sources',
  'bot-lists',
  'settings',
  'policy',
] as const;

export type SpamTab = (typeof SPAM_TABS)[number];

export const SPAM_TAB_KEYS: Record<SpamTab, string> = {
  overview: 'spam_tab_overview',
  blocks: 'spam_tab_blocks',
  channels: 'spam_tab_channels',
  exceptions: 'spam_tab_exceptions',
  repeater: 'spam_tab_repeater',
  text: 'spam_tab_text',
  duplicates: 'spam_tab_duplicates',
  names: 'spam_tab_names',
  messages: 'spam_tab_messages',
  sources: 'spam_tab_sources',
  'bot-lists': 'spam_tab_bot_lists',
  settings: 'spam_tab_settings',
  policy: 'spam_tab_policy',
};

/** Tabs that are mostly a settings form: they always show the Save bar. */
export const FORM_TABS: ReadonlySet<SpamTab> = new Set<SpamTab>([
  'channels',
  'repeater',
  'text',
  'duplicates',
  'names',
  'settings',
]);

import { useId } from 'react';

import { useT } from '../../i18n';
import {
  setSavedChatListMode,
  useChatListMode,
  type ChatListMode,
} from '../../utils/chatListPreference';

const MODES: { value: ChatListMode; labelKey: string; hintKey: string }[] = [
  {
    value: 'column',
    labelKey: 'settings_chat_list_column',
    hintKey: 'settings_chat_list_column_hint',
  },
  {
    value: 'column-chats',
    labelKey: 'settings_chat_list_column_chats',
    hintKey: 'settings_chat_list_column_chats_hint',
  },
  {
    value: 'sidebar',
    labelKey: 'settings_chat_list_sidebar',
    hintKey: 'settings_chat_list_sidebar_hint',
  },
];

/**
 * Setting "Chat list": a separate column with previews, that column only while a
 * chat is open (what a new browser starts with), or the chats in the sidebar. Per browser;
 * applies on screens of 1100 px and wider.
 */
export function ChatListSettings() {
  const t = useT();
  const id = useId();
  const mode = useChatListMode();
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm font-medium">{t('settings_chat_list_label')}</legend>
      {MODES.map(({ value, labelKey, hintKey }) => (
        <label key={value} className="flex cursor-pointer items-start gap-2">
          <input
            type="radio"
            name={`${id}-mode`}
            value={value}
            checked={mode === value}
            onChange={() => setSavedChatListMode(value)}
            aria-labelledby={`${id}-${value}-name`}
            aria-describedby={`${id}-${value}-hint`}
            className="mt-1 accent-primary"
          />
          <span className="min-w-0">
            <span id={`${id}-${value}-name`} className="block text-sm">
              {t(labelKey)}
            </span>
            <span id={`${id}-${value}-hint`} className="block text-compact text-muted-foreground">
              {t(hintKey)}
            </span>
          </span>
        </label>
      ))}
      <p className="text-compact text-muted-foreground">{t('settings_chat_list_description')}</p>
    </fieldset>
  );
}

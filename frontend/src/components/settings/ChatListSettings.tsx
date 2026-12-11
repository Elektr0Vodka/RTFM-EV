import { useId } from 'react';

import { useT } from '../../i18n';
import {
  setSavedChatListMode,
  useChatListMode,
  type ChatListMode,
} from '../../utils/chatListPreference';
import { Label } from '../ui/label';
import { Select } from '../ui/select';

const MODES: ChatListMode[] = ['column', 'sidebar'];

/**
 * Setting "Chat list": in the sidebar, or as a separate column with previews
 * (the default). Per browser; applies on screens of 1100 px and wider.
 */
export function ChatListSettings() {
  const t = useT();
  const id = useId();
  const mode = useChatListMode();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{t('settings_chat_list_label')}</Label>
      <Select
        id={id}
        value={mode}
        onChange={(event) => setSavedChatListMode(event.target.value as ChatListMode)}
      >
        {MODES.map((value) => (
          <option key={value} value={value}>
            {t(`settings_chat_list_${value}`)}
          </option>
        ))}
      </Select>
      <p className="text-compact text-muted-foreground">{t('settings_chat_list_description')}</p>
    </div>
  );
}

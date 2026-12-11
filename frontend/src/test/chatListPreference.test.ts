import { beforeEach, describe, expect, it } from 'vitest';

import {
  CHAT_LIST_LAST_CHAT_KEY,
  CHAT_LIST_MODE_KEY,
  getSavedChatListMode,
  getSavedLastChat,
  setSavedChatListMode,
  setSavedLastChat,
} from '../utils/chatListPreference';

describe('chat list mode', () => {
  beforeEach(() => localStorage.clear());

  it('is the separate column when nothing is stored (a browser from before the new default)', () => {
    expect(getSavedChatListMode()).toBe('column');
  });

  it.each(['column', 'column-chats', 'sidebar'] as const)('keeps %s', (mode) => {
    setSavedChatListMode(mode);
    expect(localStorage.getItem(CHAT_LIST_MODE_KEY)).toBe(mode);
    expect(getSavedChatListMode()).toBe(mode);
  });

  it.each(['', 'chats', 'COLUMN', 'true'])('falls back to the column for "%s"', (value) => {
    localStorage.setItem(CHAT_LIST_MODE_KEY, value);
    expect(getSavedChatListMode()).toBe('column');
  });
});

describe('last open chat', () => {
  beforeEach(() => localStorage.clear());

  it('is null until a chat was opened', () => {
    expect(getSavedLastChat()).toBeNull();
  });

  it('keeps the type and id', () => {
    setSavedLastChat({ type: 'contact', id: 'ab' });
    expect(getSavedLastChat()).toEqual({ type: 'contact', id: 'ab' });
  });

  it.each(['not json', 'null', '{"type":"map","id":"map"}', '{"type":"channel"}'])(
    'ignores a stored value that is not a chat: %s',
    (value) => {
      localStorage.setItem(CHAT_LIST_LAST_CHAT_KEY, value);
      expect(getSavedLastChat()).toBeNull();
    }
  );
});

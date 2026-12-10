import { isPlainShortcutKey } from './sidebarShortcut';

export const SHORTCUT_HELP_KEY = '?';

/** Dispatch on `window` to open the keyboard shortcut list from a button. */
export const OPEN_SHORTCUT_HELP_EVENT = 'rtfm:open-shortcut-help';

export function openShortcutHelp(): void {
  window.dispatchEvent(new Event(OPEN_SHORTCUT_HELP_EVENT));
}

export function isShortcutHelpKey(event: KeyboardEvent): boolean {
  return isPlainShortcutKey(event, SHORTCUT_HELP_KEY);
}

// Keyboard shortcut that collapses the sidebar to the icon rail and back.
//
// `[` has no browser default and no other global shortcut in the app uses it
// (Ctrl/Cmd+K is the command palette). It only counts as the shortcut when the
// user is not typing: in a text field, a select or an editable element it stays
// an ordinary character. Ctrl, Alt and Cmd combinations are left alone, except
// AltGr, which is how `[` is typed on German and several other layouts.

export const SIDEBAR_TOGGLE_KEY = '[';

function isTextEntry(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== 'function') return false;
  const el = target as HTMLElement;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    // Buttons, checkboxes and the like take no text.
    return !['button', 'checkbox', 'radio', 'range', 'color', 'submit', 'reset', 'file'].includes(
      type
    );
  }
  return el.closest('[contenteditable=""], [contenteditable="true"]') !== null;
}

export function isSidebarToggleShortcut(event: KeyboardEvent): boolean {
  return isPlainShortcutKey(event, SIDEBAR_TOGGLE_KEY);
}

/** A single-key shortcut: `key` pressed on its own, not while typing or in a dialog. */
export function isPlainShortcutKey(event: KeyboardEvent, key: string): boolean {
  if (event.key !== key) return false;
  if (event.defaultPrevented || event.isComposing || event.repeat) return false;
  const altGraph =
    typeof event.getModifierState === 'function' && event.getModifierState('AltGraph');
  if (event.metaKey) return false;
  if ((event.ctrlKey || event.altKey) && !altGraph) return false;
  if (isTextEntry(event.target)) return false;
  // A dialog (command palette, settings dialogs) has the user's attention;
  // nothing behind it should react.
  const target = event.target as Element | null;
  const inDialog = '[role="dialog"], [role="alertdialog"]';
  if (target && typeof target.closest === 'function' && target.closest(inDialog)) {
    return false;
  }
  return true;
}

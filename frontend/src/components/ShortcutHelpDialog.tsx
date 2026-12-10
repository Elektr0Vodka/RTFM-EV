import { Fragment, useEffect, useState } from 'react';

import { useT } from '../i18n';
import {
  isShortcutHelpKey,
  OPEN_SHORTCUT_HELP_EVENT,
  SHORTCUT_HELP_KEY,
} from '../utils/shortcutHelp';
import { SIDEBAR_TOGGLE_KEY } from '../utils/sidebarShortcut';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';

/** One row: the keys (all pressed together) and what they do. */
interface Shortcut {
  keys: string[];
  labelKey: string;
}

/** A key that is a word is translated; the rest is printed as on the keyboard. */
const TRANSLATED_KEYS: Record<string, string> = {
  click: 'shortcuts_key_click',
  Space: 'shortcuts_key_space',
};

// Every keyboard shortcut the app has. Add a row here when you add one.
const GROUPS: { titleKey: string; shortcuts: Shortcut[] }[] = [
  {
    titleKey: 'shortcuts_group_general',
    shortcuts: [
      { keys: [SHORTCUT_HELP_KEY], labelKey: 'shortcuts_help' },
      { keys: ['Ctrl / ⌘', 'K'], labelKey: 'shortcuts_palette' },
      { keys: [SIDEBAR_TOGGLE_KEY], labelKey: 'shortcuts_sidebar' },
      { keys: ['Esc'], labelKey: 'shortcuts_escape' },
    ],
  },
  {
    titleKey: 'shortcuts_group_chat',
    shortcuts: [
      { keys: ['Enter'], labelKey: 'shortcuts_send' },
      { keys: ['Shift', 'Enter'], labelKey: 'shortcuts_newline' },
      { keys: ['Alt', 'click'], labelKey: 'shortcuts_bulk_channel' },
    ],
  },
  {
    titleKey: 'shortcuts_group_map',
    shortcuts: [
      { keys: ['Space'], labelKey: 'shortcuts_play_pause' },
      { keys: ['← / →'], labelKey: 'shortcuts_seek' },
      { keys: ['L'], labelKey: 'shortcuts_live' },
    ],
  },
  {
    titleKey: 'shortcuts_group_console',
    shortcuts: [{ keys: ['↑ / ↓'], labelKey: 'shortcuts_history' }],
  },
];

/** The list of keyboard shortcuts. Opens with `?`, or from the User Guide. */
export function ShortcutHelpDialog() {
  const t = useT();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isShortcutHelpKey(event)) return;
      event.preventDefault();
      setOpen(true);
    };
    const onOpen = () => setOpen(true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener(OPEN_SHORTCUT_HELP_EVENT, onOpen);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener(OPEN_SHORTCUT_HELP_EVENT, onOpen);
    };
  }, []);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t('shortcuts_title')}</DialogTitle>
          <DialogDescription>{t('shortcuts_description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {GROUPS.map((group) => (
            <section key={group.titleKey} className="space-y-1">
              <h3 className="text-sm font-semibold text-foreground">{t(group.titleKey)}</h3>
              <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1.5 text-sm">
                {group.shortcuts.map((shortcut) => (
                  <Fragment key={shortcut.labelKey}>
                    <dt className="flex items-center gap-1 whitespace-nowrap">
                      {shortcut.keys.map((key) => (
                        <kbd
                          key={key}
                          className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs"
                        >
                          {TRANSLATED_KEYS[key] ? t(TRANSLATED_KEYS[key]) : key}
                        </kbd>
                      ))}
                    </dt>
                    <dd className="text-muted-foreground">{t(shortcut.labelKey)}</dd>
                  </Fragment>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

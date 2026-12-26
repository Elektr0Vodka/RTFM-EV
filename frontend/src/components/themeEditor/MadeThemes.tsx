import { useEffect, useRef, useState } from 'react';
import { Copy, FolderOpen, Pencil, Plus, Trash2 } from 'lucide-react';

import { useT } from '../../i18n';
import type { ListedTheme, MadeThemeEntry } from '../../lib/themes/madeThemes';
import { deleteMadeTheme, useMadeThemes } from '../../lib/themes/madeThemeSync';
import {
  THEME_SCHEMA,
  type MadeTheme,
  type ThemeErrorCode,
  type ThemeTone,
} from '../../lib/themes/parseTheme';
import {
  copyName,
  dropThemeDraft,
  firstTone,
  isChanged,
  openThemeEditor,
  useThemeDraft,
  type ThemeDraft,
} from '../../lib/themes/themeDraft';
import { openThemeFile } from '../../lib/themes/themeFile';
import {
  applyTheme,
  DEFAULT_THEME_ID,
  FOLLOW_OS_THEME_ID,
  getEffectiveTheme,
  getSavedTheme,
  isDarkTheme,
  MCEU_FOLLOW_OS_THEME_ID,
  resolveTheme,
  THEME_CHANGE_EVENT,
  THEMES,
} from '../../utils/theme';
import { cn } from '../../lib/utils';
import { ThemeSwatch } from '../settings/ThemeSelector';
import { Button } from '../ui/button';
import { useConfirm } from '../ui/confirm-dialog';
import { toast } from '../ui/sonner';

/** The six dots of the picker: the theme's own colours, else those it builds on. */
function swatches(theme: MadeTheme): string[] {
  const version = theme.variants[firstTone(theme)];
  const builtIn = THEMES.find((t) => t.id === version?.base)?.swatches ?? [];
  const tokens = ['background', 'card', 'primary', 'accent', 'warning', 'info'];
  return tokens.map((token, i) => version?.colors[token] ?? builtIn[i]);
}

const FILE_ERRORS: Record<ThemeErrorCode, string> = {
  'too-large': 'theme_file_too_large',
  'not-json': 'theme_file_not_a_theme',
  'too-deep': 'theme_file_not_a_theme',
  'not-a-theme': 'theme_file_not_a_theme',
  'no-version': 'theme_file_not_a_theme',
  'newer-version': 'theme_file_newer',
  'reserved-name': 'theme_file_reserved_name',
  'bad-value': 'theme_file_bad_value',
};

/** The version of `theme` that is on the page when it is chosen. */
function toneShown(id: string, theme: MadeTheme): ThemeTone {
  const shown = resolveTheme(id).made?.version;
  return shown && shown === theme.variants.light ? 'light' : firstTone(theme);
}

/** What this browser gets when its theme is deleted: as the server does for the shared one. */
function themeAfter({ variants }: MadeTheme): string {
  const bases = [...new Set(Object.values(variants).map((version) => version.base))];
  if (bases.length === 1) return bases[0];
  return bases.every((base) => base.startsWith('mceu-'))
    ? MCEU_FOLLOW_OS_THEME_ID
    : FOLLOW_OS_THEME_ID;
}

/** The themes made here, below the built-in ones: pick, make, change, delete. */
export function MadeThemes({ onEdit }: { onEdit?: () => void }) {
  const t = useT();
  const confirm = useConfirm();
  const { themes, unreadable } = useMadeThemes();
  const { open, draft } = useThemeDraft();
  const [current, setCurrent] = useState(getSavedTheme);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const sync = () => setCurrent(getSavedTheme());
    window.addEventListener(THEME_CHANGE_EVENT, sync);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, sync);
  }, []);

  // While it is being changed a theme may have no name.
  const draftName = draft?.theme.name.trim() || t('theme_editor_new_name');

  /** Open the editor; ask first when that throws away unsaved work. */
  const edit = async (next: ThemeDraft) => {
    if (draft && isChanged(draft) && !(next.id && next.id === draft.id)) {
      const sure = await confirm({
        description: t('theme_editor_replace_draft', { name: draftName }),
        confirmLabel: t('theme_editor_discard'),
        destructive: true,
      });
      if (!sure) return;
    }
    // Going on with the same theme keeps what was changed before.
    openThemeEditor(next.id && next.id === draft?.id ? undefined : next);
    onEdit?.();
  };

  const make = () => {
    const tone: ThemeTone = isDarkTheme() ? 'dark' : 'light';
    const theme: MadeTheme = {
      format: THEME_SCHEMA.format,
      version: THEME_SCHEMA.version,
      name: t('theme_editor_new_name'),
      variants: { [tone]: { base: builtInBase(), colors: {} } },
    };
    void edit({ theme, start: theme, tone });
  };

  const openFile = async (file: File | undefined) => {
    if (!file) return;
    const opened = await openThemeFile(file).catch(() => null);
    if (opened?.ok) {
      await edit(opened.draft);
      return;
    }
    const kb = Math.floor(THEME_SCHEMA.limits.bytes / 1024);
    toast.error(t('theme_file_failed'), {
      description: opened
        ? t(FILE_ERRORS[opened.code], { path: opened.path, kb })
        : t('error_unknown'),
    });
  };

  const copy = ({ id, theme }: MadeThemeEntry) => {
    const name = copyName(theme.name, (name) => t('theme_editor_copy_name', { name }));
    const made = { ...theme, name };
    void edit({ theme: made, start: made, tone: toneShown(id, theme) });
  };

  const discard = async () => {
    const sure = await confirm({
      description: t('theme_editor_discard_confirm', { name: draftName }),
      confirmLabel: t('theme_editor_discard'),
      destructive: true,
    });
    if (sure) dropThemeDraft();
  };

  /** Delete a theme; one that this version cannot read has none. */
  const remove = async (id: string, theme?: MadeTheme) => {
    const sure = await confirm({
      description: theme
        ? t('theme_editor_delete_confirm', { name: theme.name })
        : t('theme_editor_delete_unreadable_confirm'),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (!sure) return;
    try {
      await deleteMadeTheme(id);
      // The shared choice is put right by the server; a choice of this browser here.
      if (getSavedTheme() === id) {
        applyTheme(theme ? themeAfter(theme) : DEFAULT_THEME_ID);
      }
      if (draft?.id === id) dropThemeDraft();
    } catch (error) {
      toast.error(t('theme_editor_delete_failed'), {
        description: error instanceof Error ? error.message : t('error_unknown'),
      });
    }
  };

  const actions = [
    { key: 'theme_editor_edit', Icon: Pencil, run: (e: ListedTheme) => void editEntry(e) },
    { key: 'theme_editor_duplicate', Icon: Copy, run: copy },
    {
      key: 'theme_editor_delete',
      Icon: Trash2,
      run: (e: ListedTheme) => void remove(e.id, e.theme),
    },
  ];
  const editEntry = ({ id, revision, theme }: ListedTheme) =>
    edit({ id, revision, theme, saved: theme, tone: toneShown(id, theme) });

  return (
    // The focus comes back here when the editor closes and its button is gone.
    <section
      className="space-y-2 pt-3 pb-4 outline-hidden"
      aria-label={t('theme_editor_yours')}
      tabIndex={-1}
      data-made-themes
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-medium">{t('theme_editor_yours')}</h4>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="xs"
            className="pointer-coarse:h-9"
            onClick={() => fileInput.current?.click()}
          >
            <FolderOpen size={14} aria-hidden className="mr-1" />
            {t('theme_file_open')}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            aria-label={t('theme_file_open')}
            tabIndex={-1}
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              // The same file again is a change too.
              e.target.value = '';
              void openFile(file);
            }}
          />
          <Button variant="outline" size="xs" className="pointer-coarse:h-9" onClick={make}>
            <Plus size={14} aria-hidden className="mr-1" />
            {t('theme_editor_new')}
          </Button>
        </div>
      </div>
      {draft && !open && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-muted/50 px-2 py-1.5 text-xs">
          <span className="min-w-0 flex-1 break-words">
            {t('theme_editor_draft', { name: draftName })}
          </span>
          <Button
            variant="link"
            size="2xs"
            className="px-0"
            onClick={() => {
              openThemeEditor();
              onEdit?.();
            }}
          >
            {t('theme_editor_continue')}
          </Button>
          <Button variant="link" size="2xs" className="px-0" onClick={() => void discard()}>
            {t('theme_editor_discard')}
          </Button>
        </div>
      )}
      {themes.length + unreadable.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t('theme_editor_none')}</p>
      ) : (
        <ul className="space-y-1">
          {themes.map((entry) => (
            <li key={entry.id} className="flex items-center gap-1">
              <label
                className={cn(
                  'flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 transition-colors focus-within:ring-2 focus-within:ring-ring',
                  current === entry.id
                    ? 'border-primary bg-primary/5'
                    : 'border-transparent hover:bg-accent/50'
                )}
              >
                <input
                  type="radio"
                  name="theme"
                  value={entry.id}
                  checked={current === entry.id}
                  onChange={() => applyTheme(entry.id)}
                  className="sr-only"
                />
                <ThemeSwatch colors={swatches(entry.theme)} />
                <span className="min-w-0 text-xs break-words">{entry.theme.name}</span>
              </label>
              {actions.map(({ key, Icon, run }) => (
                <Button
                  key={key}
                  variant="ghost"
                  size="icon-sm"
                  className="shrink-0 text-muted-foreground pointer-coarse:h-9 pointer-coarse:w-9"
                  aria-label={t(key, { name: entry.theme.name })}
                  title={t(key, { name: entry.theme.name })}
                  onClick={() => run(entry)}
                >
                  <Icon size={14} aria-hidden />
                </Button>
              ))}
            </li>
          ))}
          {unreadable.map((id) => (
            <li key={id} className="flex items-center gap-1 pl-2">
              <span className="min-w-0 flex-1 text-xs break-words text-muted-foreground">
                {t('theme_editor_unreadable')}
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                className="shrink-0 text-muted-foreground pointer-coarse:h-9 pointer-coarse:w-9"
                aria-label={t('theme_editor_delete_unreadable')}
                title={t('theme_editor_delete_unreadable')}
                onClick={() => void remove(id)}
              >
                <Trash2 size={14} aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {themes.length + unreadable.length > 0 && (
        <p className="text-xs text-muted-foreground">{t('theme_editor_way_back')}</p>
      )}
    </section>
  );
}

/** What a new theme starts from: the built-in theme on the screen, if it can. */
function builtInBase(): string {
  const base = getEffectiveTheme();
  return THEME_SCHEMA.bases.includes(base) ? base : 'original';
}

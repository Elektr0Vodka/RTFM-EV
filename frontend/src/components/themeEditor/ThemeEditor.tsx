import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Redo2, Undo2 } from 'lucide-react';

import { ApiError } from '../../api';
import { useT } from '../../i18n';
import { saveMadeTheme } from '../../lib/themes/madeThemeSync';
import { alikePairs } from '../../lib/themes/alikeColors';
import {
  contrastPairs,
  readBuiltInTheme,
  replacedText,
  shownColors,
  type BuiltInLook,
} from '../../lib/themes/pageColors';
import {
  checkTheme,
  nameProblem,
  THEME_SCHEMA,
  THEME_TONES,
  type MadeTheme,
  type ThemeTone,
  type ThemeVersion,
} from '../../lib/themes/parseTheme';
import { unreadableText } from '../../lib/themes/safeColors';
import {
  changeTheme,
  closeThemeEditor,
  copyName,
  dropThemeDraft,
  isChanged,
  paintThemeDraft,
  redoTheme,
  setDraftTone,
  themeDraftStored,
  undoTheme,
  useThemeDraft,
  type ThemeDraft,
} from '../../lib/themes/themeDraft';
import { cn } from '../../lib/utils';
import { useIsOwnSetting } from '../../hooks/useSharedSettings';
import { useIsThemeEditorDocked } from '../../map/controls/breakpoints';
import { getSavedCvdMode } from '../../utils/accessibility';
import { applyTheme, THEMES } from '../../utils/theme';
import { BottomSheet } from '../ui/bottom-sheet';
import { Button } from '../ui/button';
import { useConfirm } from '../ui/confirm-dialog';
import { FloatingPanel } from '../ui/floating-panel';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select } from '../ui/select';
import { toast } from '../ui/sonner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Textarea } from '../ui/textarea';
import { ColorsTab } from './ColorsTab';
import { ContrastTab } from './ContrastTab';
import { LeftOutNote } from './LeftOutNote';
import { ShapeTab } from './ShapeTab';
import { useTokenName } from './tokenNames';

const BASES = THEMES.filter((theme) => THEME_SCHEMA.bases.includes(theme.id));
/** What a second version starts from. */
const OTHER_BASE: Record<ThemeTone, (base: string) => string> = {
  light: (base) => (base === 'mceu-dark' ? 'mceu-light' : 'light'),
  dark: (base) => (base === 'mceu-light' ? 'mceu-dark' : 'original'),
};
const TAB_CLASS = 'flex-1 px-2 text-xs';

/** The built-in theme under a version, read from the page (and not before). */
function useBuiltIn({ base, colors }: ThemeVersion): BuiltInLook | null {
  const [look, setLook] = useState<BuiltInLook | null>(null);
  const card = colors.card;
  useLayoutEffect(() => {
    setLook(readBuiltInTheme(base, card, paintThemeDraft));
  }, [base, card]);
  return look;
}

/** Undo with the keyboard, but not in a text field, which has its own. */
function onUndoKey(event: React.KeyboardEvent): void {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  const target = event.target as HTMLInputElement;
  if (target.tagName === 'INPUT' && target.type === 'text') return;
  const key = event.key.toLowerCase();
  if (key !== 'z' && key !== 'y') return;
  event.preventDefault();
  if (key === 'y' || event.shiftKey) redoTheme();
  else undoTheme();
}

/**
 * The theme editor: a panel at the right of the app, or a sheet from the bottom
 * where there is no room for that. Every change is on the page at once, on this
 * page only, until it is saved.
 */
export function ThemeEditor({ draft }: { draft: ThemeDraft }) {
  const t = useT();
  const docked = useIsThemeEditorDocked();
  const panel = useRef<HTMLElement>(null);
  const [opener] = useState(() => document.activeElement);

  // The page makes room for the panel (themes-made.css).
  useEffect(() => {
    if (!docked) return;
    document.documentElement.setAttribute('data-made-editor', '');
    panel.current?.focus();
    return () => {
      document.documentElement.removeAttribute('data-made-editor');
      // Back to the button that opened it, unless the user went on elsewhere.
      if (document.activeElement && document.activeElement !== document.body) return;
      const usable = opener?.isConnected && opener !== document.body;
      const back = usable ? opener : document.querySelector('[data-made-themes]');
      if (back instanceof HTMLElement) back.focus();
    };
  }, [docked, opener]);

  const close = () => {
    if (isChanged(draft)) toast.info(t('theme_editor_kept'));
    closeThemeEditor();
  };

  if (!docked) {
    return (
      <BottomSheet
        open
        onOpenChange={(open) => !open && close()}
        title={t('theme_editor_title')}
        description={t('theme_editor_description')}
        className="made-editor-panel"
      >
        <EditorBody draft={draft} compact />
      </BottomSheet>
    );
  }
  return (
    <FloatingPanel
      ref={panel}
      title={t('theme_editor_title')}
      onClose={close}
      className="made-editor-panel fixed inset-y-0 right-0 z-50 w-[22rem] rounded-none border-y-0 border-r-0"
    >
      <EditorBody draft={draft} />
    </FloatingPanel>
  );
}

/** Who made it and what it is, as plain text. Open when a file or a copy brought some. */
function AboutFields({ theme }: { theme: MadeTheme }) {
  const t = useT();
  const id = useId();
  const { author = '', description = '' } = theme;
  const [open] = useState(!!(author || description));
  const { limits } = THEME_SCHEMA;
  return (
    <details open={open}>
      <summary className="cursor-pointer text-xs text-muted-foreground pointer-coarse:py-3">
        {t('theme_editor_about')}
      </summary>
      <Label htmlFor={`${id}-author`} className="text-xs font-normal text-muted-foreground">
        {t('theme_editor_author')}
      </Label>
      <Input
        id={`${id}-author`}
        type="text"
        value={author}
        maxLength={limits.author}
        className="mt-1 mb-2 h-8 text-sm"
        onChange={(e) => changeTheme((now) => ({ ...now, author: e.target.value }), 'author')}
      />
      <Label htmlFor={`${id}-text`} className="text-xs font-normal text-muted-foreground">
        {t('theme_editor_about_text')}
      </Label>
      <Textarea
        id={`${id}-text`}
        fieldSize="xs"
        rows={3}
        value={description}
        maxLength={limits.description}
        className="mt-1"
        onChange={(e) =>
          changeTheme((now) => ({ ...now, description: e.target.value }), 'description')
        }
      />
    </details>
  );
}

/** `compact`: in the sheet, where the colours need the little height there is. */
function EditorBody({ draft, compact }: { draft: ThemeDraft; compact?: boolean }) {
  const t = useT();
  const confirm = useConfirm();
  const id = useId();
  const own = useIsOwnSetting('theme');
  const nameOf = useTokenName();
  const { past, future, session } = useThemeDraft();
  const [busy, setBusy] = useState(false);
  const { theme, tone } = draft;
  const version = theme.variants[tone]!;
  const look = useBuiltIn(version);
  const shown = useMemo(() => shownColors(version, look?.colors ?? {}), [version, look]);
  const before = useMemo(
    () => shownColors({ base: version.base, colors: {} }, look?.colors ?? {}),
    [version.base, look]
  );
  const pairs = useMemo(
    () => contrastPairs(shown, before, version.colors),
    [shown, before, version.colors]
  );
  const alike = useMemo(
    () => alikePairs(shown, before, version.colors),
    [shown, before, version.colors]
  );
  const worse = pairs.filter((pair) => pair.worse).length;
  const replaced = useMemo(() => replacedText(version, look?.colors ?? {}), [version, look]);
  const changed = isChanged(draft);
  const badName = nameProblem(theme.name);
  const draftName = theme.name.trim() || t('theme_editor_new_name');

  const setVersion = (change: (version: ThemeVersion) => ThemeVersion, key: string) =>
    changeTheme(
      (now) => ({ ...now, variants: { ...now.variants, [tone]: change(now.variants[tone]!) } }),
      `${tone} ${key}`
    );
  const setColor = (token: string, hex: string | null) =>
    setVersion(
      ({ base, colors }) => {
        const { [token]: _old, ...others } = colors;
        return { base, colors: hex ? { ...others, [token]: hex } : others };
      },
      hex ? token : `${token} reset`
    );

  const showTone = (next: ThemeTone) => {
    if (!theme.variants[next]) {
      const added = { base: OTHER_BASE[next](version.base), colors: {} };
      changeTheme((now) => ({ ...now, variants: { ...now.variants, [next]: added } }), 'add');
    }
    setDraftTone(next);
  };
  const removeTone = () =>
    changeTheme((now) => ({ ...now, variants: { ...now.variants, [tone]: undefined } }), 'remove');

  // A stored theme may be in use in other browsers, also when this one keeps its own.
  const forOthers = !own ? t('theme_editor_save_shared') : draft.id && t('theme_editor_save_used');
  const asking = useRef(false);

  /** Other browsers get it: ask once when text in it cannot be read as written. */
  const sureToShare = async (): Promise<boolean> => {
    if (!forOthers) return true;
    const names = Object.values(theme.variants).flatMap(({ base, colors }) =>
      unreadableText(colors, readBuiltInTheme(base, colors.card, paintThemeDraft).colors)
    );
    if (names.length === 0) return true;
    const weak = t('theme_editor_save_weak_confirm', {
      names: [...new Set(names)].map(nameOf).join(', '),
    });
    const sure = await confirm({
      title: t('theme_editor_save_weak_title'),
      description: [weak, forOthers, t('theme_editor_way_back')].join('\n\n'),
      confirmLabel: t('theme_editor_save'),
      careful: true,
    });
    // A click beside the question is a no as well.
    if (!sure) toast.info(t('theme_editor_not_saved'));
    return sure;
  };

  const save = async () => {
    const checked = checkTheme(theme);
    if (!checked.ok || asking.current) return;
    asking.current = true;
    const sure = await sureToShare().finally(() => (asking.current = false));
    if (!sure) return;
    setBusy(true);
    try {
      const { id, revision = 0 } = draft;
      let changedElsewhere = false;
      const saved = await saveMadeTheme(checked.theme, id ? { id, revision } : undefined).catch(
        (error) => {
          // Another browser deleted or saved it meanwhile: this work becomes a new
          // theme, so that neither is lost.
          const status = id && error instanceof ApiError ? error.status : 0;
          if (status !== 404 && status !== 409) throw error;
          changedElsewhere = status === 409;
          const name = copyName(checked.theme.name, (name) =>
            t('theme_editor_copy_name', { name })
          );
          return saveMadeTheme(changedElsewhere ? { ...checked.theme, name } : checked.theme);
        }
      );
      applyTheme(saved.id);
      themeDraftStored(draft, session, saved);
      toast.success(
        t('theme_editor_saved', { name: saved.theme.name }),
        changedElsewhere
          ? {
              description: t('theme_editor_changed_elsewhere', { name: checked.theme.name }),
              duration: 15_000,
            }
          : undefined
      );
    } catch (error) {
      toast.error(t('theme_editor_save_failed'), {
        description: error instanceof Error ? error.message : t('error_unknown'),
      });
    } finally {
      setBusy(false);
    }
  };

  const discard = async () => {
    const sure =
      !changed ||
      (await confirm({
        description: t('theme_editor_discard_confirm', { name: draftName }),
        confirmLabel: t('theme_editor_discard'),
        destructive: true,
      }));
    if (sure) dropThemeDraft();
  };

  const undoButtons = (
    <>
      <Button
        variant="outline"
        size="icon"
        className="h-8 w-8"
        disabled={past.length === 0}
        aria-label={t('theme_editor_undo')}
        title={t('theme_editor_undo')}
        onClick={undoTheme}
      >
        <Undo2 size={16} aria-hidden />
      </Button>
      <Button
        variant="outline"
        size="icon"
        className="h-8 w-8"
        disabled={future.length === 0}
        aria-label={t('theme_editor_redo')}
        title={t('theme_editor_redo')}
        onClick={redoTheme}
      >
        <Redo2 size={16} aria-hidden />
      </Button>
    </>
  );
  const general = (
    <>
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <Label htmlFor={`${id}-name`} className="text-xs font-normal text-muted-foreground">
            {t('common_name')}
          </Label>
          <Input
            id={`${id}-name`}
            type="text"
            value={theme.name}
            maxLength={THEME_SCHEMA.limits.name}
            aria-invalid={!!badName}
            className="mt-1 h-8 text-sm"
            onChange={(e) => changeTheme((now) => ({ ...now, name: e.target.value }), 'name')}
          />
        </div>
        {!compact && undoButtons}
      </div>
      {badName && (
        <p className="text-xs text-warning">
          {t(badName === 'reserved-name' ? 'theme_editor_name_taken' : 'theme_editor_name_empty')}
        </p>
      )}

      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label={t('theme_editor_versions')}
      >
        {THEME_TONES.map((option) => (
          <Button
            key={option}
            variant={option === tone ? 'secondary' : 'outline'}
            size="xs"
            className="pointer-coarse:h-9"
            aria-pressed={option === tone}
            onClick={() => showTone(option)}
          >
            {t(theme.variants[option] ? `theme_editor_${option}` : `theme_editor_add_${option}`)}
          </Button>
        ))}
        {theme.variants.light && theme.variants.dark && (
          <Button variant="link" size="2xs" className="px-0" onClick={removeTone}>
            {t(`theme_editor_remove_${tone}`)}
          </Button>
        )}
      </div>
      {theme.variants.light && theme.variants.dark && (
        <p className="text-xs text-muted-foreground">{t('theme_editor_versions_hint')}</p>
      )}

      <div>
        <Label htmlFor={`${id}-base`} className="text-xs font-normal text-muted-foreground">
          {t('theme_editor_base')}
        </Label>
        <Select
          id={`${id}-base`}
          fieldSize="xs"
          className="mt-1 pointer-coarse:h-10"
          value={version.base}
          onChange={(e) => {
            const base = e.target.value;
            setVersion(({ colors }) => ({ base, colors }), 'base');
          }}
        >
          {BASES.map((base) => (
            <option key={base.id} value={base.id}>
              {base.name}
            </option>
          ))}
        </Select>
        <p className="pt-1 text-xs text-muted-foreground">{t('theme_editor_base_hint')}</p>
      </div>
      <AboutFields key={session} theme={theme} />
    </>
  );

  return (
    // The keys work anywhere in the panel.
    <div className="flex min-h-full flex-col gap-3" onKeyDown={onUndoKey}>
      {draft.leftOut && draft.leftOut.length > 0 && (
        <LeftOutNote theme={theme} leftOut={draft.leftOut} />
      )}
      {!compact && general}
      <Tabs defaultValue="colors" className="flex-1">
        <TabsList className="w-full">
          <TabsTrigger value="colors" className={TAB_CLASS}>
            {t('theme_editor_tab_colors')}
          </TabsTrigger>
          <TabsTrigger value="shape" className={TAB_CLASS}>
            {t('theme_editor_tab_shape')}
          </TabsTrigger>
          <TabsTrigger value="contrast" className={TAB_CLASS}>
            {t('theme_editor_tab_contrast')}
            {worse + alike.length > 0 && (
              <span className="ml-1 text-warning">({worse + alike.length})</span>
            )}
          </TabsTrigger>
          {compact && (
            <TabsTrigger value="general" className={TAB_CLASS}>
              {t('theme_editor_tab_general')}
            </TabsTrigger>
          )}
        </TabsList>
        {compact && (
          <TabsContent value="general" className="space-y-3">
            {general}
          </TabsContent>
        )}
        <TabsContent value="colors">
          {getSavedCvdMode() !== 'off' && (
            <p className="pb-2 text-xs text-muted-foreground">{t('theme_editor_cvd')}</p>
          )}
          {look && (
            <ColorsTab
              version={version}
              shown={shown}
              pairs={pairs}
              alike={alike}
              onColor={setColor}
            />
          )}
        </TabsContent>
        <TabsContent value="shape">
          <ShapeTab
            theme={theme}
            base={version.base}
            builtInRadius={look?.radius ?? 0}
            onChange={changeTheme}
          />
        </TabsContent>
        <TabsContent value="contrast">
          <ContrastTab pairs={pairs} alike={alike} shown={shown} replaced={replaced} />
        </TabsContent>
      </Tabs>

      <div
        className={cn(
          'sticky space-y-2 border-t border-border bg-popover',
          compact ? '-bottom-4 -mx-4 -mb-4 px-4 py-2' : '-bottom-3 -mx-3 -mb-3 p-3'
        )}
      >
        {compact && badName && (
          <p className="text-xs text-warning">
            {t(badName === 'reserved-name' ? 'theme_editor_name_taken' : 'theme_editor_name_empty')}
          </p>
        )}
        {worse > 0 && (
          <p className="text-xs text-warning">{t('theme_editor_weak_count', { count: worse })}</p>
        )}
        {alike.length > 0 && (
          <p className="text-xs text-warning">
            {t('theme_editor_alike_count', { count: alike.length })}
          </p>
        )}
        <div className="flex items-center gap-2">
          {compact && undoButtons}
          <Button
            size="sm"
            className="flex-1"
            disabled={busy || !!badName || (!changed && !!draft.id)}
            onClick={() => void save()}
          >
            {t('theme_editor_save')}
          </Button>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void discard()}>
            {t('theme_editor_discard')}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{forOthers || t('theme_editor_save_own')}</p>
      </div>
    </div>
  );
}

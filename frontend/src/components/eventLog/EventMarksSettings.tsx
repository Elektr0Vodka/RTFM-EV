import { useId, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';

import { cn } from '@/lib/utils';
import { api } from '../../api';
import {
  clearGraphChoices,
  setMarksEnabled,
  setMarksOnAllGraphs,
  useMarksSettings,
} from '../../eventMarks/choices';
import { categoryName } from '../../eventMarks/labels';
import { colourCss, MarkShape, markStyle, useMarkColour } from '../../eventMarks/MarkShape';
import { useT } from '../../i18n';
import type { EventCategory, EventShape } from '../../types';
import { eventMarksChanged } from '../../utils/eventMarkEvents';
import { useEventCategories } from '../charts/useEventMarks';
import { ThisDeviceOnly } from '../settings/ThisDeviceOnly';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { useConfirm } from '../ui/confirm-dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Loading } from '../ui/loading';
import { SettingRow } from '../ui/setting-row';
import { toast } from '../ui/sonner';
import { AttachmentSettings } from './AttachmentSettings';

/** The server's limit (app/models.py). */
const NAME_MAX_LENGTH = 40;

/** Names of the `--cat-*` colour tokens, as the server accepts them. */
const COLOURS = [
  'red',
  'orange',
  'amber',
  'yellow',
  'lime',
  'green',
  'emerald',
  'teal',
  'cyan',
  'sky',
  'blue',
  'indigo',
  'violet',
  'purple',
  'fuchsia',
  'pink',
  'rose',
  'slate',
] as const;

const SHAPES: readonly EventShape[] = [
  'flag',
  'circle',
  'square',
  'diamond',
  'triangle',
  'arrow',
  'star',
  'cross',
  'hexagon',
];

const optionClass =
  'relative inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded border border-transparent hover:bg-accent has-[:checked]:border-primary has-[:checked]:bg-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring pointer-coarse:h-10 pointer-coarse:w-10';

/** Name, colour, shape and visibility of one category; a new one without `category`. */
function CategoryForm({
  category,
  onClose,
}: {
  category: EventCategory | null;
  onClose: () => void;
}) {
  const t = useT();
  const id = useId();
  const [name, setName] = useState(category?.name ?? '');
  const [colour, setColour] = useState(category?.colour ?? 'sky');
  const [shape, setShape] = useState<EventShape>(category?.shape ?? 'circle');
  const [shown, setShown] = useState(category?.shown_by_default ?? true);
  const [hidden, setHidden] = useState(category?.hidden ?? false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const builtin = category?.builtin != null;
  const custom = colour.startsWith('#');

  const save = async () => {
    if (!builtin && !name.trim()) return setProblem(t('event_category_error_name'));
    setBusy(true);
    const look = { colour, shape, shown_by_default: shown, hidden };
    try {
      if (!category) await api.createEventCategory({ ...look, name });
      else await api.updateEventCategory(category.id, builtin ? look : { ...look, name });
      eventMarksChanged();
      onClose();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-3 rounded-md border border-border bg-muted/20 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      {builtin ? (
        <p className="text-xs text-muted-foreground">{t('event_category_builtin_hint')}</p>
      ) : (
        <div className="space-y-1">
          <Label htmlFor={`${id}-name`}>{t('common_name')}</Label>
          <Input
            id={`${id}-name`}
            value={name}
            maxLength={NAME_MAX_LENGTH}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
      )}
      <fieldset>
        <legend className="mb-1 text-sm font-medium">{t('event_category_shape')}</legend>
        <div className="flex flex-wrap gap-1">
          {SHAPES.map((s) => (
            <label key={s} className={optionClass} title={t(`event_shape_${s}`)}>
              <input
                type="radio"
                name={`${id}-shape`}
                className="sr-only"
                checked={shape === s}
                aria-label={t(`event_shape_${s}`)}
                onChange={() => setShape(s)}
              />
              <MarkShape shape={s} colour={colourCss(colour)} className="h-4 w-4" />
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">{t('event_category_colour')}</legend>
        <div className="flex flex-wrap items-center gap-1">
          {COLOURS.map((c) => (
            <label key={c} className={optionClass} title={t(`event_colour_${c}`)}>
              <input
                type="radio"
                name={`${id}-colour`}
                className="sr-only"
                checked={colour === c}
                aria-label={t(`event_colour_${c}`)}
                onChange={() => setColour(c)}
              />
              <span
                className="event-mark-shape h-4 w-4 rounded-full"
                style={markStyle(colourCss(c))}
                aria-hidden
              />
            </label>
          ))}
          <label
            className={cn(
              'inline-flex items-center gap-1.5 rounded border border-transparent px-1.5 py-1 text-xs',
              custom && 'border-primary bg-accent'
            )}
          >
            <input
              type="color"
              className="h-5 w-7 cursor-pointer"
              value={custom ? colour : '#808080'}
              onChange={(e) => setColour(e.target.value)}
            />
            {t('event_colour_custom')}
          </label>
        </div>
      </fieldset>
      <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
        <Checkbox checked={shown} onCheckedChange={setShown} />
        {t('event_category_shown')}
      </label>
      <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
        <Checkbox checked={hidden} onCheckedChange={setHidden} />
        {t('event_category_hidden')}
      </label>
      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {t('common_save')}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onClose}>
          {t('common_cancel')}
        </Button>
      </div>
    </form>
  );
}

function CategoryRow({ category }: { category: EventCategory }) {
  const t = useT();
  const confirm = useConfirm();
  const markColour = useMarkColour();
  const [editing, setEditing] = useState(false);
  const name = categoryName(category, t);

  const remove = async () => {
    const ok = await confirm({
      title: t('event_category_delete_title'),
      description: t('event_category_delete_confirm', { name, count: category.event_count }),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.deleteEventCategory(category.id);
      eventMarksChanged();
    } catch (err) {
      toast.error(t('event_change_failed'), {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  return (
    <li className="space-y-2 py-1.5" data-testid="event-category">
      <div className="flex min-h-8 items-center gap-2">
        <MarkShape shape={category.shape} colour={markColour(category)} className="h-4 w-4" />
        <span className="min-w-0 flex-1 truncate text-sm">
          {name}
          <span className="ml-2 text-xs text-muted-foreground">
            {[
              t('event_count', { count: category.event_count }),
              category.hidden
                ? t('event_category_is_hidden')
                : !category.shown_by_default && t('event_category_not_shown'),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-expanded={editing}
          aria-label={t('event_category_edit', { name })}
          title={t('event_category_edit', { name })}
          onClick={() => setEditing(!editing)}
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden />
        </Button>
        {!category.builtin && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('event_category_delete', { name })}
            title={t('event_category_delete', { name })}
            onClick={() => void remove()}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
          </Button>
        )}
      </div>
      {editing && <CategoryForm category={category} onClose={() => setEditing(false)} />}
    </li>
  );
}

/** Marks on graphs (which, and where) and the categories. On the Event log page and in Settings. */
export function EventMarksSettings() {
  const t = useT();
  const settings = useMarksSettings();
  const categories = useEventCategories();
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-4" data-testid="event-marks-settings">
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{t('event_marks_heading')}</h3>
          <ThisDeviceOnly setting="event_marks" />
        </div>
        <p className="text-xs text-muted-foreground">{t('event_marks_intro')}</p>
        <SettingRow
          label={t('event_marks_enabled')}
          hint={t('event_marks_enabled_hint')}
          checked={settings.enabled}
          onCheckedChange={setMarksEnabled}
        />
        <SettingRow
          label={t('event_marks_all_graphs')}
          hint={t('event_marks_all_graphs_hint')}
          checked={settings.allGraphs}
          onCheckedChange={setMarksOnAllGraphs}
          disabled={!settings.enabled}
        />
        {Object.keys(settings.graphs).length > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={clearGraphChoices}>
            {t('event_marks_clear_choices')}
          </Button>
        )}
      </section>
      <section>
        <h3 className="text-sm font-semibold">{t('event_categories')}</h3>
        <p className="text-xs text-muted-foreground">{t('event_categories_intro')}</p>
        {categories === null ? (
          <Loading />
        ) : (
          <ul className="divide-y divide-border">
            {categories.map((c) => (
              <CategoryRow key={c.id} category={c} />
            ))}
          </ul>
        )}
        <div className="mt-2">
          {adding ? (
            <CategoryForm category={null} onClose={() => setAdding(false)} />
          ) : (
            <Button type="button" variant="outline" size="sm" onClick={() => setAdding(true)}>
              <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              {t('event_category_add')}
            </Button>
          )}
        </div>
      </section>
      <AttachmentSettings />
    </div>
  );
}

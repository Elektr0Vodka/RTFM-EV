import { useId, useState } from 'react';

import { api } from '../../api';
import { useT } from '../../i18n';
import { categoryName } from '../../eventMarks/labels';
import type { EventSource } from '../../types';
import { eventMarksChanged } from '../../utils/eventMarkEvents';
import { useEventCategories } from '../charts/useEventMarks';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select } from '../ui/select';
import { toast } from '../ui/sonner';

/** The server's limit (app/models.py EVENT_CATEGORY_NAME_MAX_LENGTH). */
const NAME_MAX_LENGTH = 40;

/** A choice not saved yet: a category, the standard one, or a new one by name. */
type Draft = { choice: number | null } | { choice: 'new'; name: string };

/** Where one automatic source writes its events. Usable while it is on or off. */
export function SourceCategory({
  source,
  reload,
}: {
  source: EventSource;
  reload: () => Promise<void>;
}) {
  const t = useT();
  const id = useId();
  const categories = useEventCategories();
  const [pending, setDraft] = useState<Draft | null>(null);
  const [move, setMove] = useState(true);
  const [busy, setBusy] = useState(false);
  if (!categories) return null;

  const own = categories.filter(
    (c) => c.builtin === null && (!c.hidden || c.id === source.category_id)
  );
  const standard = t(`event_category_${source.standard_category}`);
  const inLog = source.events_in_category;
  // Nothing is left to save once the source has that category, or it was deleted.
  const draft =
    pending &&
    pending.choice !== source.category_id &&
    (typeof pending.choice !== 'number' || own.some((c) => c.id === pending.choice))
      ? pending
      : null;

  const apply = async (chosen: Draft, moveThem: boolean) => {
    setBusy(true);
    try {
      let categoryId: number | null;
      if (chosen.choice === 'new') {
        const name = chosen.name.trim();
        // A second source given the same name shares the category.
        const same = categories.find(
          (c) => c.builtin === null && c.name.toLowerCase() === name.toLowerCase()
        );
        categoryId =
          same?.id ??
          (
            await api.createEventCategory({
              name,
              colour: 'sky',
              shape: 'circle',
              shown_by_default: true,
              hidden: false,
            })
          ).id;
      } else {
        categoryId = chosen.choice;
      }
      await api.setEventSourceCategory(source.id, { category_id: categoryId, move: moveThem });
      setDraft(null);
    } catch (err) {
      toast.error(t('event_change_failed'), {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      // Also after a failure: the category may have been made all the same.
      eventMarksChanged();
      await reload();
      setBusy(false);
    }
  };

  const pick = (value: string) => {
    setMove(true);
    if (value === 'new') {
      const name = t(
        source.id === 'spam_site'
          ? 'event_source_spam_site_category_name'
          : `event_source_${source.id}`
      );
      setDraft({ choice: 'new', name: name.slice(0, NAME_MAX_LENGTH) });
      return;
    }
    const choice = value === '' ? null : Number(value);
    if (choice === source.category_id) setDraft(null);
    // With nothing to move there is nothing to ask.
    else if (inLog === 0) void apply({ choice }, true);
    else setDraft({ choice });
  };

  return (
    <div className="space-y-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor={id} className="text-xs">
          {t('event_category')}
        </Label>
        <Select
          id={id}
          fieldSize="xs"
          className="w-auto max-w-full"
          disabled={busy}
          value={draft ? (draft.choice ?? '') : (source.category_id ?? '')}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">{t('event_source_category_standard', { name: standard })}</option>
          {own.map((c) => (
            <option key={c.id} value={c.id}>
              {categoryName(c, t)}
            </option>
          ))}
          <option value="new">{t('event_source_category_new')}</option>
        </Select>
      </div>
      {draft && (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void apply(draft, move);
          }}
        >
          {draft.choice === 'new' && (
            <div className="space-y-1">
              <Label htmlFor={`${id}-name`} className="text-xs">
                {t('event_source_category_name')}
              </Label>
              <Input
                id={`${id}-name`}
                className="h-8 max-w-xs text-xs"
                value={draft.name}
                maxLength={NAME_MAX_LENGTH}
                onChange={(e) => setDraft({ choice: 'new', name: e.target.value })}
              />
            </div>
          )}
          {inLog > 0 && (
            <label className="flex cursor-pointer items-center gap-2">
              <Checkbox checked={move} onCheckedChange={(on) => setMove(on === true)} />
              {t('event_source_category_move', { count: inLog })}
            </label>
          )}
          <div className="flex gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={busy || (draft.choice === 'new' && !draft.name.trim())}
            >
              {t('common_save')}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>
              {t('common_cancel')}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

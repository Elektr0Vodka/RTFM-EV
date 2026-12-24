// One group in a list, with rename (in place) and delete. Used by the Contact
// Manager's group dialog and the group lists on contact and channel info.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Check, Pencil, Trash2, X } from 'lucide-react';

import { useT } from '../../i18n';
import { GROUP_NAME_MAX_LENGTH, normalizeGroupName } from '../../utils/sidebarLayout';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

export function GroupEditRow({
  name,
  onRename,
  onDelete,
  children,
}: {
  name: string;
  onRename: (name: string) => void;
  onDelete: () => void;
  /** What the row shows while not being renamed. */
  children: ReactNode;
}) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const editing = draft !== null;
  const empty = editing && !normalizeGroupName(draft);
  const rowRef = useRef<HTMLDivElement>(null);
  const pencilRef = useRef<HTMLButtonElement>(null);
  const hintId = useId();

  /** Ends the edit and puts focus back on the button that started it. */
  const close = () => {
    flushSync(() => setDraft(null));
    pencilRef.current?.focus();
  };

  const submit = () => {
    if (draft === null || empty) return;
    const next = draft;
    close();
    onRename(next);
  };

  // Capture on window: a dialog or sheet around the row listens for Escape on
  // the document, and would close together with the edit.
  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !rowRef.current?.contains(event.target as Node)) return;
      event.stopPropagation();
      event.preventDefault();
      close();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [editing]);

  const label = t('nav_group_rename_label', { name });

  return (
    <div ref={rowRef} className="touch-controls">
      <div className="flex items-center gap-1">
        {editing ? (
          <>
            <Input
              autoFocus
              value={draft}
              maxLength={GROUP_NAME_MAX_LENGTH}
              className="h-8 min-w-0 flex-1 text-sm"
              aria-label={label}
              aria-invalid={empty}
              aria-describedby={empty ? hintId : undefined}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                // Renaming can open a question with a focused button: this
                // Enter must not press it.
                e.preventDefault();
                submit();
              }}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              disabled={empty}
              aria-label={t('common_save')}
              title={t('common_save')}
              onClick={submit}
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label={t('common_cancel')}
              title={t('common_cancel')}
              onClick={close}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </>
        ) : (
          <>
            <div className="min-w-0 flex-1">{children}</div>
            <Button
              ref={pencilRef}
              variant="ghost"
              size="icon-sm"
              type="button"
              className="shrink-0 text-muted-foreground hover:text-foreground"
              aria-label={label}
              title={label}
              onClick={() => setDraft(name)}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              className="shrink-0 text-muted-foreground hover:text-destructive"
              aria-label={t('nav_group_delete_label', { name })}
              title={t('nav_group_delete_label', { name })}
              onClick={onDelete}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </>
        )}
      </div>
      {empty && (
        <p id={hintId} className="mt-1 text-xs text-destructive">
          {t('contact_group_name_required')}
        </p>
      )}
    </div>
  );
}

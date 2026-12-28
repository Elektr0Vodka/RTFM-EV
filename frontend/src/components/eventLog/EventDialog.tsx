import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';

import { ArrowLeftRight } from 'lucide-react';

import { api } from '../../api';
import { categoryName, eventSubject } from '../../eventMarks/labels';
import { MarkShape, useMarkColour } from '../../eventMarks/MarkShape';
import { useT } from '../../i18n';
import { fromLocalInput, toLocalInput } from '../../lib/dashboards/timeRange';
import type {
  Channel,
  Contact,
  EventMark,
  EventMarkInput,
  EventSubjectType,
  RadioIdentity,
} from '../../types';
import { eventMarksChanged } from '../../utils/eventMarkEvents';
import { useEventCategories } from '../charts/useEventMarks';
import { fetchAllContacts } from '../dashboards/cards/app/appData';
import { NodePicker } from '../dashboards/NodePicker';
import { DateTimeField } from '../DateTimeField';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { ConfirmDialog } from '../ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Select } from '../ui/select';
import { toast } from '../ui/sonner';
import { Textarea } from '../ui/textarea';
import { filesNoteText, uploadedFiles, useAttachmentEdits } from './attachments';
import { AttachmentFields } from './EventAttachments';
import { EventMarksSettings } from './EventMarksSettings';

// With the charts it draws, so only fetched when asked for.
const ImpactDialog = lazy(() =>
  import('./ImpactDialog').then((m) => ({ default: m.ImpactDialog }))
);

export type EventDraft = Pick<
  EventMarkInput,
  'starts_at' | 'ends_at' | 'subject_type' | 'subject_key'
>;

/** The server's limits (app/models.py). */
export const EVENT_TITLE_MAX_LENGTH = 120;
export const EVENT_NOTE_MAX_LENGTH = 10_000;

/** What an event can be about today; the server also knows `region`. */
export const EVENT_SUBJECT_TYPES = ['install', 'contact', 'channel', 'radio'] as const;

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Blank lines around the note go; the indentation of a table stays. */
const noteOf = (value: string): string | null =>
  value.trim() ? value.trimEnd().replace(/^[\r\n]+/, '') : null;

/** A list the subject is picked from, read when that kind of subject is chosen. */
function useList<T>(wanted: boolean, read: (signal: AbortSignal) => Promise<T[]>) {
  const [list, setList] = useState<T[] | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!wanted) return;
    const controller = new AbortController();
    read(controller.signal).then(
      (rows) => !controller.signal.aborted && setList(rows),
      () => !controller.signal.aborted && setFailed(true)
    );
    return () => controller.abort();
    // `read` is one of the constants below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);
  return { list, failed };
}

const readChannels = (): Promise<Channel[]> => api.getChannels();
const readRadios = (): Promise<RadioIdentity[]> => api.getRadioIdentities().then((r) => r.radios);

/**
 * Add an event (`event` null) or look at one and change it. Opens over a page,
 * a sheet or a map popup, so it needs nothing from around it.
 */
export function EventDialog({
  event,
  initial,
  onClose,
}: {
  event: EventMark | null;
  /** What a new event starts with ("Mark this moment" on a graph). */
  initial?: EventDraft;
  onClose: () => void;
}) {
  const t = useT();
  const id = useId();
  // Opened without a trigger of its own, so it gives the focus back itself.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  const categories = useEventCategories();
  const markColour = useMarkColour();
  const [title, setTitle] = useState(event?.title ?? '');
  // A graph hands over a short note; the whole one is read before it can change.
  const cut = event?.note_truncated === true;
  const [note, setNote] = useState(cut ? '' : (event?.note ?? ''));
  const [noteMissing, setNoteMissing] = useState(cut);
  // The event as the form opened it: saving sends only what differs from it, so
  // what changed meanwhile (an end the app filled in) is left alone. A new event
  // is here once it is stored and one of its attachments failed.
  const [opened, setOpened] = useState(event);
  const openedNote = useRef(event?.note ?? '');
  const attachments = useAttachmentEdits(event?.attachments ?? []);
  const [managing, setManaging] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [categoryId, setCategoryId] = useState<number | null>(event?.category_id ?? null);
  const [now] = useState(() => Math.floor(Date.now() / 1000));
  const given = event ?? initial;
  const [start, setStart] = useState(toLocalInput(given?.starts_at ?? now));
  const [end, setEnd] = useState(toLocalInput(given?.ends_at ?? null));
  const [isPeriod, setIsPeriod] = useState(given?.ends_at != null);
  const [subjectType, setSubjectType] = useState<EventSubjectType>(
    given?.subject_type ?? 'install'
  );
  const [subjectKey, setSubjectKey] = useState<string | null>(given?.subject_key ?? null);
  const [hidden, setHidden] = useState(event?.hidden ?? false);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const cutId = cut ? event.id : null;
  useEffect(() => {
    if (cutId === null) return;
    let gone = false;
    api.getEventMark(cutId).then(
      (whole) => {
        if (gone) return;
        openedNote.current = whole.note ?? '';
        setNote(openedNote.current);
        setNoteMissing(false);
      },
      (err) => !gone && setProblem(messageOf(err))
    );
    return () => {
      gone = true;
    };
  }, [cutId]);

  const contacts = useList<Contact>(subjectType === 'contact', fetchAllContacts);
  const channels = useList<Channel>(subjectType === 'channel', readChannels);
  const radios = useList<RadioIdentity>(subjectType === 'radio', readRadios);

  const chosen = categories?.find((c) => c.id === categoryId);
  // A hidden category is only offered to an event that already has it.
  const offered = useMemo(
    () => (categories ?? []).filter((c) => !c.hidden || c.id === categoryId),
    [categories, categoryId]
  );
  // A category deleted from "Manage categories" leaves the form without one.
  const listed = useRef(new Set<number>());
  useEffect(() => {
    if (!categories || categoryId === null) return;
    if (categories.some((c) => c.id === categoryId)) listed.current.add(categoryId);
    else if (listed.current.has(categoryId)) setCategoryId(null);
  }, [categoryId, categories]);
  useEffect(() => {
    if (categoryId !== null || !categories) return;
    const note = categories.find((c) => c.builtin === 'note' && !c.hidden) ?? offered[0];
    if (note) setCategoryId(note.id);
  }, [categoryId, categories, offered]);

  /** Unix seconds of a field; an untouched one keeps the seconds it had. */
  const seconds = (value: string, before: number | null | undefined): number | null =>
    before != null && value === toLocalInput(before) ? before : fromLocalInput(value);

  const save = async () => {
    const startsAt = seconds(start, given?.starts_at ?? now);
    const endsAt = isPeriod ? seconds(end, given?.ends_at) : null;
    if (!title.trim()) return setProblem(t('event_error_title'));
    if (startsAt === null) return setProblem(t('event_error_start'));
    if (isPeriod && (endsAt === null || endsAt <= startsAt)) {
      return setProblem(t('event_error_end'));
    }
    if (subjectType !== 'install' && !subjectKey) return setProblem(t('event_error_subject'));
    if (categoryId === null || noteMissing) return;
    const fields: EventMarkInput = {
      category_id: categoryId,
      title,
      note: noteOf(note),
      starts_at: startsAt,
      ends_at: endsAt,
      subject_type: subjectType,
      subject_key: subjectType === 'install' ? null : subjectKey,
      hidden,
    };
    setProblem(null);
    setBusy(true);
    try {
      let stored = opened;
      if (opened) {
        const changes = changedFields(opened, fields);
        if (Object.keys(changes).length > 0) {
          stored = await api.updateEventMark(opened.id, changes);
        }
      } else stored = await api.createEventMark(fields);
      if (stored && attachments.dirty && !(await attachments.save(stored.id))) {
        openedNote.current = stored.note ?? '';
        setOpened(stored);
        eventMarksChanged();
        setProblem(t('event_attachments_failed'));
        setBusy(false);
        return;
      }
      eventMarksChanged();
      onClose();
    } catch (err) {
      setProblem(messageOf(err));
      setBusy(false);
    }
  };

  /** The fields that differ from the event as it was opened. */
  const changedFields = (was: EventMark, fields: EventMarkInput): Partial<EventMarkInput> => {
    const before: EventMarkInput = {
      category_id: was.category_id,
      title: was.title,
      note: noteOf(openedNote.current),
      starts_at: was.starts_at,
      ends_at: was.ends_at,
      subject_type: was.subject_type,
      subject_key: was.subject_key,
      hidden: was.hidden,
    };
    const changes = Object.fromEntries(
      Object.entries(fields).filter(
        ([name, value]) => value !== before[name as keyof typeof before]
      )
    ) as Partial<EventMarkInput>;
    // The server reads the subject from its two fields together.
    if ('subject_type' in changes || 'subject_key' in changes) {
      changes.subject_type = fields.subject_type;
      changes.subject_key = fields.subject_key;
    }
    return changes;
  };

  const remove = async () => {
    setAsking(false);
    if (!event) return;
    setBusy(true);
    try {
      await api.deleteEventMark(event.id);
      eventMarksChanged();
      toast.success(t('event_deleted'));
      onClose();
    } catch (err) {
      setProblem(messageOf(err));
      setBusy(false);
    }
  };

  const heading = t(event ? 'event_edit' : 'event_add');
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        size="lg"
        data-testid="event-dialog"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (opener?.isConnected) opener.focus({ preventScroll: true });
        }}
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <DialogHeader>
            <DialogTitle>{heading}</DialogTitle>
            <DialogDescription className="text-xs">{t('event_dialog_hint')}</DialogDescription>
          </DialogHeader>
          {event && (
            <Button type="button" variant="outline" size="sm" onClick={() => setComparing(true)}>
              <ArrowLeftRight className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              {t('event_impact_open')}
            </Button>
          )}
          <div className="space-y-1">
            <Label htmlFor={`${id}-title`}>{t('event_title')}</Label>
            <Input
              id={`${id}-title`}
              value={title}
              maxLength={EVENT_TITLE_MAX_LENGTH}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${id}-category`}>{t('event_category')}</Label>
            <div className="flex items-center gap-2">
              {chosen && (
                <MarkShape shape={chosen.shape} colour={markColour(chosen)} className="h-4 w-4" />
              )}
              <Select
                id={`${id}-category`}
                fieldSize="sm"
                value={categoryId ?? ''}
                onChange={(e) => setCategoryId(Number(e.target.value))}
              >
                {offered.map((c) => (
                  <option key={c.id} value={c.id}>
                    {categoryName(c, t)}
                  </option>
                ))}
              </Select>
            </div>
            <Button
              type="button"
              variant="link"
              size="inline"
              className="text-xs"
              onClick={() => setManaging(true)}
            >
              {t('event_categories_manage')}
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor={`${id}-start`}>{t(isPeriod ? 'event_start' : 'event_time')}</Label>
              <DateTimeField
                id={`${id}-start`}
                mode="datetime"
                fullWidth
                value={start}
                onChange={setStart}
                className="h-9 px-2 text-sm"
              />
            </div>
            {isPeriod && (
              <div className="space-y-1">
                <Label htmlFor={`${id}-end`}>{t('event_end')}</Label>
                <DateTimeField
                  id={`${id}-end`}
                  mode="datetime"
                  fullWidth
                  value={end}
                  onChange={setEnd}
                  className="h-9 px-2 text-sm"
                />
              </div>
            )}
          </div>
          <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
            <Checkbox checked={isPeriod} onCheckedChange={setIsPeriod} />
            {t('event_is_period')}
          </label>
          <div className="space-y-1">
            <Label htmlFor={`${id}-subject`}>{t('event_subject')}</Label>
            <Select
              id={`${id}-subject`}
              fieldSize="sm"
              value={subjectType}
              onChange={(e) => {
                const next = e.target.value as EventSubjectType;
                setSubjectType(next);
                setSubjectKey(next === event?.subject_type ? event.subject_key : null);
              }}
            >
              {EVENT_SUBJECT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(`event_subject_${type}`)}
                </option>
              ))}
              {subjectType === 'region' && (
                <option value="region">{event ? eventSubject(event, t) : ''}</option>
              )}
            </Select>
            <p className="text-xs text-muted-foreground">{t('event_subject_hint')}</p>
          </div>
          {subjectType === 'contact' && (
            <NodePicker
              nodes={contacts.list}
              error={contacts.failed}
              value={subjectKey}
              onChange={(node) => setSubjectKey(node.public_key)}
              nameHint={
                subjectKey === event?.subject_key ? (event?.subject_name ?? undefined) : undefined
              }
            />
          )}
          {(subjectType === 'channel' || subjectType === 'radio') && (
            <Select
              fieldSize="sm"
              aria-label={t(`event_subject_${subjectType}`)}
              value={subjectKey ?? ''}
              onChange={(e) => setSubjectKey(e.target.value || null)}
            >
              <option value="">{t('event_subject_pick')}</option>
              {(subjectType === 'channel'
                ? (channels.list ?? []).map((c) => ({ key: c.key, name: c.name }))
                : (radios.list ?? []).map((r) => ({
                    key: r.public_key,
                    name: r.name || r.public_key.slice(0, 12),
                  }))
              ).map((row) => (
                <option key={row.key} value={row.key}>
                  {row.name}
                </option>
              ))}
              {/* One that is gone from the app stays chosen. */}
              {subjectKey &&
                subjectKey === event?.subject_key &&
                !(channels.list ?? []).some((c) => c.key === subjectKey) &&
                !(radios.list ?? []).some((r) => r.public_key === subjectKey) && (
                  <option value={subjectKey}>
                    {event.subject_name || subjectKey.slice(0, 12)}
                  </option>
                )}
            </Select>
          )}
          <div className="space-y-1">
            <Label htmlFor={`${id}-note`}>{t('event_note')}</Label>
            <Textarea
              id={`${id}-note`}
              rows={8}
              // Monospace, so columns lined up with spaces stay lined up.
              className="resize-y font-mono text-xs"
              value={note}
              disabled={noteMissing}
              maxLength={EVENT_NOTE_MAX_LENGTH}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <AttachmentFields eventId={opened?.id ?? null} edits={attachments} disabled={busy} />
          <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
            <Checkbox checked={hidden} onCheckedChange={setHidden} />
            {t('event_hide')}
          </label>
          {problem && (
            <p role="alert" className="text-sm text-destructive">
              {problem}
            </p>
          )}
          <DialogFooter className="gap-2">
            {event && (
              <Button
                type="button"
                variant="outline"
                className="sm:mr-auto"
                disabled={busy}
                onClick={() => setAsking(true)}
              >
                {t('common_delete')}
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common_cancel')}
            </Button>
            <Button type="submit" disabled={busy || noteMissing || categoryId === null}>
              {t('common_save')}
            </Button>
          </DialogFooter>
        </form>
        {/* Outside the form: a submit in here must not save the event. */}
        <Dialog open={managing} onOpenChange={setManaging}>
          <DialogContent size="lg">
            <DialogHeader>
              <DialogTitle>{t('event_log_tab_categories')}</DialogTitle>
              <DialogDescription className="text-xs">{t('event_dialog_hint')}</DialogDescription>
            </DialogHeader>
            <EventMarksSettings />
          </DialogContent>
        </Dialog>
        {event && comparing && (
          <Suspense fallback={null}>
            <ImpactDialog event={event} onClose={() => setComparing(false)} />
          </Suspense>
        )}
        <ConfirmDialog
          open={asking}
          destructive
          title={t('event_delete_title')}
          description={
            t('event_delete_confirm', { title: event?.title ?? '' }) +
            (attachments.status && uploadedFiles(event?.attachments) > 0
              ? ` ${filesNoteText(t, attachments.status)}`
              : '')
          }
          confirmLabel={t('common_delete')}
          onConfirm={() => void remove()}
          onCancel={() => setAsking(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

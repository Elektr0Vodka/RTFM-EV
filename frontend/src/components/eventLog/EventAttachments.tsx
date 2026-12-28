import { useId, useRef, useState } from 'react';
import { Copy, Link2, Paperclip, X } from 'lucide-react';

import { api } from '../../api';
import { useT } from '../../i18n';
import type { EventAttachment } from '../../types';
import { copyText } from '../../utils/clipboard';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { toast } from '../ui/sonner';
import { type AttachmentEdits, fileSize, isWebAddress, LOCATION_MAX_LENGTH } from './attachments';

const linkClass = 'break-all text-primary underline-offset-2 hover:underline';

/** One stored attachment: a link when it opens, else its text with a copy button. */
function Attachment({ eventId, attachment }: { eventId: number; attachment: EventAttachment }) {
  const t = useT();
  const { kind, name, size, missing } = attachment;
  if (kind === 'file') {
    return (
      <span className="min-w-0">
        {missing ? (
          <span className="break-all">{name}</span>
        ) : (
          <a
            className={linkClass}
            href={api.eventFileUrl(eventId, attachment.id)}
            target="_blank"
            rel="noopener noreferrer"
          >
            {name}
          </a>
        )}{' '}
        <span className="whitespace-nowrap text-muted-foreground">
          {missing ? t('event_attachment_missing') : size != null && `(${fileSize(size)})`}
        </span>
      </span>
    );
  }
  if (isWebAddress(name)) {
    return (
      <a className={linkClass} href={name} target="_blank" rel="noopener noreferrer">
        {name}
      </a>
    );
  }
  const label = t('event_attachment_copy', { name });
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className="min-w-0 whitespace-pre-wrap break-all">{name}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="shrink-0"
        aria-label={label}
        title={label}
        onClick={() =>
          void copyText(name).then(
            () => toast.success(t('event_attachment_copied')),
            () => toast.error(t('event_attachment_copy_failed'))
          )
        }
      >
        <Copy className="h-3.5 w-3.5" aria-hidden />
      </Button>
    </span>
  );
}

function KindIcon({ file }: { file: boolean }) {
  const Icon = file ? Paperclip : Link2;
  return <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />;
}

/** Under the note of an event in the list; nothing without attachments. */
export function AttachmentList({
  eventId,
  attachments,
}: {
  eventId: number;
  attachments: readonly EventAttachment[] | undefined;
}) {
  const t = useT();
  if (!attachments?.length) return null;
  return (
    <div className="col-span-2 mt-1 min-w-0 text-xs" data-testid="event-attachments">
      <span className="text-muted-foreground">{t('event_attachments')}</span>
      <ul>
        {attachments.map((a) => (
          <li key={a.id} className="flex min-h-6 min-w-0 items-center gap-1.5">
            <KindIcon file={a.kind === 'file'} />
            <Attachment eventId={eventId} attachment={a} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Under the note in the event form. What it changes waits for Save. */
export function AttachmentFields({
  eventId,
  edits,
  disabled,
}: {
  /** Null while the event does not exist yet. */
  eventId: number | null;
  edits: AttachmentEdits;
  disabled: boolean;
}) {
  const t = useT();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [typing, setTyping] = useState(false);
  const { shown, pending, refused, status, uploading } = edits;

  const removeButton = (name: string, onClick: () => void) => {
    const label = t('event_attachment_remove', { name });
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="ml-auto shrink-0"
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={onClick}
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </Button>
    );
  };

  return (
    <fieldset className="space-y-1" data-testid="event-attachment-fields">
      <legend className="text-sm font-medium">{t('event_attachments')}</legend>
      {shown.length + pending.length > 0 && (
        <ul className="divide-y divide-border text-xs">
          {eventId !== null &&
            shown.map((a) => (
              <li key={a.id} className="flex min-h-8 min-w-0 items-center gap-1.5">
                <KindIcon file={a.kind === 'file'} />
                <Attachment eventId={eventId} attachment={a} />
                {removeButton(a.name, () => edits.removeStored(a.id))}
              </li>
            ))}
          {pending.map((p) => (
            <li key={p.key} className="flex min-h-8 min-w-0 items-center gap-1.5">
              <KindIcon file={p.file !== undefined} />
              <span className="min-w-0">
                <span className="whitespace-pre-wrap break-all">{p.name}</span>{' '}
                <span className="text-muted-foreground">
                  {p.file && `(${fileSize(p.file.size)}) `}
                  {!p.problem && t('event_attachment_pending')}
                </span>
                {p.problem && <span className="block text-destructive">{p.problem}</span>}
              </span>
              {removeButton(p.name, () => edits.removePending(p.key))}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => input.current?.click()}
        >
          <Paperclip className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          {t('event_attachment_add_file')}
        </Button>
        {!typing && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => setTyping(true)}
          >
            <Link2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {t('event_attachment_add_location')}
          </Button>
        )}
        <input
          ref={input}
          type="file"
          multiple
          className="hidden"
          data-testid="event-attachment-file"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            if (files.length > 0) edits.addFiles(files);
          }}
        />
      </div>
      {typing && (
        <div className="space-y-1">
          <Label htmlFor={`${id}-location`} className="text-xs font-normal">
            {t('event_attachment_location')}
          </Label>
          <div className="flex gap-2">
            <Input
              id={`${id}-location`}
              autoFocus
              className="min-w-0 flex-1"
              value={edits.draft}
              maxLength={LOCATION_MAX_LENGTH}
              disabled={disabled}
              onChange={(e) => edits.setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                // Not the form: Enter here adds the location.
                e.preventDefault();
                if (edits.addLocation()) setTyping(false);
              }}
            />
            <Button
              type="button"
              variant="outline"
              disabled={disabled || !edits.draft.trim()}
              onClick={() => edits.addLocation() && setTyping(false)}
            >
              {t('event_attachment_add')}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">{t('event_attachment_location_hint')}</p>
        </div>
      )}
      {refused.length > 0 && (
        <ul role="alert" className="text-xs text-destructive">
          {refused.map((text, i) => (
            <li key={i} className="break-words">
              {text}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {uploading !== null
          ? t('event_attachment_uploading', { name: uploading })
          : status &&
            t('event_attachment_hint', { mb: status.max_file_mb, count: status.max_per_event })}
      </p>
    </fieldset>
  );
}

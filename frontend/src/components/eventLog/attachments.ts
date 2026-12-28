import { useEffect, useState } from 'react';

import { api } from '../../api';
import { useT, type TFn } from '../../i18n';
import type { EventAttachment, EventAttachmentStatus } from '../../types';
import { codedErrorText } from '../../utils/localizedError';

/** The server's limit (app/models.py). */
export const LOCATION_MAX_LENGTH = 2000;

const ERROR_KEYS = {
  too_large: 'event_attachment_error_too_large',
  too_many: 'event_attachment_error_too_many',
  empty: 'event_attachment_error_empty',
  disk_full: 'event_attachment_error_disk_full',
};

/** Counted like the limit: 1 MB is 1024 KB. */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Only a web address becomes a link; a browser refuses a path, and must not run a script. */
export function isWebAddress(location: string): boolean {
  if (!/^https?:\/\//i.test(location)) return false;
  try {
    return Boolean(new URL(location).hostname);
  } catch {
    return false;
  }
}

/**
 * What a delete does with uploaded files, to put behind the question; empty
 * when there are none. `files`: how many it is about, when that is known.
 */
export async function filesNote(t: TFn, files?: number): Promise<string> {
  if (files === 0) return '';
  try {
    const status = await api.getEventAttachmentSettings();
    return status.files === 0 ? '' : ` ${filesNoteText(t, status)}`;
  } catch {
    return '';
  }
}

export const filesNoteText = (t: TFn, status: EventAttachmentStatus) =>
  t(status.delete_files ? 'event_files_go' : 'event_files_stay', { folder: status.folder });

export const uploadedFiles = (attachments: readonly EventAttachment[] | undefined) =>
  (attachments ?? []).filter((a) => a.kind === 'file').length;

/** Something the user added that is not on the server yet. */
export interface PendingAttachment {
  key: number;
  name: string;
  /** Without one it is a location. */
  file?: File;
  /** Why the last try failed. */
  problem?: string;
}

let lastKey = 0;

/** The attachments of the event form. Nothing changes on the server before `save`. */
export function useAttachmentEdits(initial: readonly EventAttachment[]) {
  const t = useT();
  const [stored, setStored] = useState(initial);
  const [removed, setRemoved] = useState<readonly number[]>([]);
  const [pending, setPending] = useState<readonly PendingAttachment[]>([]);
  /** A location that is typed but not added yet; `save` takes it along. */
  const [draft, setDraft] = useState('');
  const [refused, setRefused] = useState<readonly string[]>([]);
  const [uploading, setUploading] = useState<string | null>(null);
  const [status, setStatus] = useState<EventAttachmentStatus | null>(null);
  useEffect(() => {
    let gone = false;
    api.getEventAttachmentSettings().then(
      (s) => !gone && setStatus(s),
      // The server checks the limits as well.
      () => undefined
    );
    return () => {
      gone = true;
    };
  }, []);

  const shown = stored.filter((a) => !removed.includes(a.id));
  const room = status ? status.max_per_event - shown.length - pending.length : Infinity;
  const tooMany = () => t('event_attachment_error_too_many', { value: status?.max_per_event ?? 0 });

  const addFiles = (files: readonly File[]) => {
    const taken: PendingAttachment[] = [];
    const problems: string[] = [];
    for (const file of files) {
      if (taken.length >= room) {
        problems.push(tooMany());
        break;
      }
      if (file.size === 0) {
        problems.push(`${file.name}: ${t('event_attachment_error_empty')}`);
      } else if (status && file.size > status.max_file_mb * 1024 * 1024) {
        const value = status.max_file_mb;
        problems.push(`${file.name}: ${t('event_attachment_error_too_large', { value })}`);
      } else taken.push({ key: ++lastKey, name: file.name, file });
    }
    setPending((p) => [...p, ...taken]);
    setRefused(problems);
  };

  /** True when it was added. */
  const addLocation = (): boolean => {
    const name = draft.trim();
    if (!name) return false;
    if (room < 1) {
      setRefused([tooMany()]);
      return false;
    }
    setPending((p) => [...p, { key: ++lastKey, name }]);
    setDraft('');
    setRefused([]);
    return true;
  };

  /**
   * Bring the event `eventId` up to date. False when something failed: that
   * stays listed with its reason, and the next call tries only what is left.
   */
  const save = async (eventId: number): Promise<boolean> => {
    const problems: string[] = [];
    for (const id of removed) {
      try {
        await api.removeEventAttachment(eventId, id);
        setStored((s) => s.filter((a) => a.id !== id));
        setRemoved((r) => r.filter((other) => other !== id));
      } catch (err) {
        const name = stored.find((a) => a.id === id)?.name ?? '';
        problems.push(`${name}: ${codedErrorText(err, t, ERROR_KEYS)}`);
      }
    }
    const typed = draft.trim();
    const items = typed ? [...pending, { key: ++lastKey, name: typed }] : pending;
    setPending(items);
    setDraft('');
    let failed = problems.length > 0;
    for (const { key, name, file } of items) {
      if (file) setUploading(name);
      try {
        const added = file
          ? await api.uploadEventFile(eventId, file)
          : await api.addEventLocation(eventId, name);
        setStored((s) => [...s, added]);
        setPending((p) => p.filter((other) => other.key !== key));
      } catch (err) {
        failed = true;
        const problem = codedErrorText(err, t, ERROR_KEYS);
        setPending((p) => p.map((other) => (other.key === key ? { ...other, problem } : other)));
      }
    }
    setUploading(null);
    setRefused(problems);
    return !failed;
  };

  return {
    shown,
    pending,
    draft,
    setDraft,
    refused,
    uploading,
    status,
    dirty: removed.length > 0 || pending.length > 0 || draft.trim() !== '',
    addFiles,
    addLocation,
    removeStored: (id: number) => setRemoved((r) => [...r, id]),
    removePending: (key: number) => setPending((p) => p.filter((other) => other.key !== key)),
    save,
  };
}

export type AttachmentEdits = ReturnType<typeof useAttachmentEdits>;

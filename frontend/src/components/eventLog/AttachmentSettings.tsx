import { useEffect, useId, useState } from 'react';

import { api } from '../../api';
import { useT } from '../../i18n';
import type { EventAttachmentSettings, EventAttachmentStatus } from '../../types';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { SettingRow } from '../ui/setting-row';
import { toast } from '../ui/sonner';
import { fileSize } from './attachments';

/** A whole number, saved when the field is left or on Enter; brought within its range. */
function Limit({
  label,
  value,
  max,
  onSave,
}: {
  label: string;
  value: number;
  max: number;
  /** False when it was not saved. */
  onSave: (value: number) => Promise<boolean>;
}) {
  const id = useId();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = async () => {
    const wanted = Math.round(Number(text));
    const next =
      text.trim() && Number.isFinite(wanted) ? Math.min(max, Math.max(1, wanted)) : value;
    setText(String(next));
    if (next !== value && !(await onSave(next))) setText(String(value));
  };
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-2 pointer-coarse:min-h-11">
      <Input
        id={id}
        type="number"
        min={1}
        max={max}
        className="h-8 w-20 text-xs"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          void commit();
        }}
      />
      <Label htmlFor={id} className="min-w-0 flex-1 font-normal">
        {label}
      </Label>
    </div>
  );
}

/** The limits of attachments and what happens to their files; for the whole install. */
export function AttachmentSettings() {
  const t = useT();
  const [status, setStatus] = useState<EventAttachmentStatus | null>(null);
  useEffect(() => {
    let gone = false;
    api.getEventAttachmentSettings().then(
      (s) => !gone && setStatus(s),
      () => undefined
    );
    return () => {
      gone = true;
    };
  }, []);
  if (!status) return null;

  const save = async (patch: Partial<EventAttachmentSettings>): Promise<boolean> => {
    const { max_file_mb, max_per_event, delete_files } = { ...status, ...patch };
    try {
      setStatus(
        await api.updateEventAttachmentSettings({ max_file_mb, max_per_event, delete_files })
      );
      return true;
    } catch (err) {
      toast.error(t('event_change_failed'), {
        description: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
  };
  return (
    <section data-testid="event-attachment-settings">
      <h3 className="text-sm font-semibold">{t('event_attachments')}</h3>
      <p className="text-xs text-muted-foreground">{t('event_attachment_settings_intro')}</p>
      <Limit
        label={t('event_attachment_max_mb')}
        value={status.max_file_mb}
        max={1000}
        onSave={(max_file_mb) => save({ max_file_mb })}
      />
      <Limit
        label={t('event_attachment_max_count')}
        value={status.max_per_event}
        max={100}
        onSave={(max_per_event) => save({ max_per_event })}
      />
      <SettingRow
        label={t('event_attachment_delete_files')}
        hint={t('event_attachment_delete_files_hint')}
        checked={status.delete_files}
        onCheckedChange={(delete_files) => void save({ delete_files })}
      />
      <p className="break-words text-xs text-muted-foreground">
        {t('event_attachment_usage', { count: status.files, size: fileSize(status.bytes) })}{' '}
        {t('event_attachment_folder')} <span className="break-all font-mono">{status.folder}</span>
      </p>
    </section>
  );
}

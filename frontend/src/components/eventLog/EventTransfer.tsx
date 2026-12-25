import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';

import { api, type EventQuery } from '../../api';
import { useT } from '../../i18n';
import { eventMarksChanged } from '../../utils/eventMarkEvents';
import { Button } from '../ui/button';
import { Select } from '../ui/select';
import { toast } from '../ui/sonner';

/** The server's limit (app/event_transfer.py). */
const MAX_BYTES = 64_000_000;

/** Take the events to a file, or add the events of one. */
export function EventTransfer({
  order,
  filtered,
}: {
  order: 'asc' | 'desc';
  /** What the list is filtered on; null while it shows everything. */
  filtered: EventQuery | null;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [scope, setScope] = useState<'all' | 'filtered'>('all');
  const query: EventQuery = { order, ...(scope === 'filtered' ? filtered : null) };

  const send = async (file: File) => {
    setBusy(true);
    setErrors([]);
    try {
      if (file.size > MAX_BYTES) throw new Error(`> ${MAX_BYTES / 1e6} MB`);
      const format = file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'json';
      const result = await api.importEvents(format, await file.text());
      setErrors(result.errors);
      toast.success(t('event_import_done', { added: result.added, skipped: result.skipped }));
      eventMarksChanged();
    } catch (err) {
      toast.error(t('event_import_failed'), {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 max-w-3xl space-y-2 border-t border-border pt-3">
      <div className="flex flex-wrap items-center gap-2">
        {filtered && (
          <Select
            fieldSize="xs"
            className="w-48"
            aria-label={t('event_export_scope')}
            value={scope}
            onChange={(e) => setScope(e.target.value as 'all' | 'filtered')}
          >
            <option value="all">{t('event_export_all')}</option>
            <option value="filtered">{t('event_export_filtered')}</option>
          </Select>
        )}
        {(['csv', 'json', 'md'] as const).map((format) => (
          <Button key={format} asChild variant="outline" size="sm">
            <a href={api.eventExportUrl(format, query)} download>
              <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              {t(`event_export_${format}`)}
            </a>
          </Button>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          <Upload className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          {t('event_import')}
        </Button>
        <input
          ref={input}
          type="file"
          accept=".json,.csv,application/json,text/csv"
          className="hidden"
          data-testid="event-import-file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void send(file);
          }}
        />
      </div>
      {errors.length > 0 && (
        <div role="alert" data-testid="event-import-errors" className="text-sm">
          <p className="font-medium">{t('event_import_errors')}</p>
          <ul className="list-disc pl-5 text-muted-foreground">
            {errors.map((line) => (
              <li key={line} className="break-words">
                {line}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

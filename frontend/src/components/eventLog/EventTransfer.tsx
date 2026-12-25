import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';

import { api, type EventQuery } from '../../api';
import { useLocale, useT } from '../../i18n';
import type { EventImportResult } from '../../types';
import { eventMarksChanged } from '../../utils/eventMarkEvents';
import { Button } from '../ui/button';
import { Select } from '../ui/select';
import { toast } from '../ui/sonner';

/** The server's limit, MAX_CHARS in app/event_transfer.py. */
const MAX_CHARS = 64_000_000;
type Separator = 'comma' | 'semicolon';
/** Where a spreadsheet splits a CSV on semicolons. */
const SEMICOLON_LOCALES = ['nl', 'de'];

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
  const [result, setResult] = useState<EventImportResult | null>(null);
  const { locale } = useLocale();
  const [chosen, setChosen] = useState<Separator | null>(null);
  const separator = chosen ?? (SEMICOLON_LOCALES.includes(locale) ? 'semicolon' : 'comma');
  const [scope, setScope] = useState<'all' | 'filtered'>('all');
  const query: EventQuery = { order, ...(scope === 'filtered' ? filtered : null) };

  const send = async (file: File) => {
    setBusy(true);
    setResult(null);
    try {
      // A character takes at most four bytes, so a larger file is not read.
      const content = file.size > MAX_CHARS * 4 ? null : await file.text();
      if (content === null || content.length > MAX_CHARS) {
        throw new Error(t('event_import_too_large', { max: MAX_CHARS / 1_000_000 }));
      }
      const format = file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'json';
      const answer = await api.importEvents(format, content);
      setResult(answer);
      toast.success(t('event_import_done', { added: answer.added, skipped: answer.skipped }));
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
        <Select
          fieldSize="xs"
          className="w-40"
          aria-label={t('event_csv_separator')}
          value={separator}
          onChange={(e) => setChosen(e.target.value as Separator)}
        >
          <option value="comma">{t('event_csv_comma')}</option>
          <option value="semicolon">{t('event_csv_semicolon')}</option>
        </Select>
        {(['csv', 'json', 'md'] as const).map((format) => (
          <Button key={format} asChild variant="outline" size="sm">
            <a href={api.eventExportUrl(format, query, separator)} download>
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
      <p className="text-xs text-muted-foreground">{t('event_import_utc')}</p>
      {result && <ImportReport result={result} />}
    </div>
  );
}

/** What an import did beyond adding events. */
function ImportReport({ result }: { result: EventImportResult }) {
  const t = useT();
  const { categories_added, moved_to_note, moved_categories, errors, errors_total } = result;
  if (!categories_added && !moved_to_note && errors.length === 0) return null;
  const more = errors_total - errors.length;
  return (
    <div role="alert" data-testid="event-import-report" className="space-y-1 text-sm">
      {categories_added > 0 && <p>{t('event_import_categories', { count: categories_added })}</p>}
      {moved_to_note > 0 && (
        <p className="break-words">
          {t('event_import_moved', { count: moved_to_note, names: moved_categories.join(', ') })}
        </p>
      )}
      {errors.length > 0 && (
        <div data-testid="event-import-errors">
          <p className="font-medium">{t('event_import_errors')}</p>
          <ul className="list-disc pl-5 text-muted-foreground">
            {errors.map((line) => (
              <li key={line} className="break-words">
                {line}
              </li>
            ))}
          </ul>
          {more > 0 && (
            <p className="text-muted-foreground">{t('event_import_more', { count: more })}</p>
          )}
        </div>
      )}
    </div>
  );
}

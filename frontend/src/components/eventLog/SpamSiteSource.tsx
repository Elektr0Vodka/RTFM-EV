import { useId, useRef, useState } from 'react';

import { api } from '../../api';
import { useLocale, useT, type TFn } from '../../i18n';
import type { EventSource, SpamSiteKind } from '../../types';
import { eventMarksChanged } from '../../utils/eventMarkEvents';
import { DateTimeField } from '../DateTimeField';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { toast } from '../ui/sonner';
import { codedErrorText } from '../../utils/localizedError';
import { RemoveSourceEvents } from './RemoveSourceEvents';
import { SourceCategory } from './SourceCategory';

/** The server's order (app/event_sources/spam_site.py). */
const KINDS: SpamSiteKind[] = ['packet_flood', 'direct_flood', 'copies', 'chatter', 'new_nodes'];
/** The server's limits (app/event_sources/spam_site.py MAX_BYTES, MAX_EVENTS). */
const MAX_BYTES = 1024 * 1024;
const MAX_EVENTS = 500;

/** The server's reasons (app/event_sources/spam_site.py), each with a text. */
const ERROR_KEYS = Object.fromEntries(
  [
    'address_long',
    'bad_address',
    'certificate',
    'compressed',
    'count',
    'day',
    'day_range',
    'duplicate_day',
    'event_log_file',
    'host_not_found',
    'no_address',
    'not_allowed',
    'not_data',
    'redirect_elsewhere',
    'redirects',
    'status',
    'timeout',
    'too_large',
    'too_many_days',
    'too_many_events',
    'too_soon',
    'unreachable',
  ].map((code) => [code, `event_spam_site_error_${code}`])
);

/** The reason kept on the source (``spam_site:<code>[:<number>]``) as a text. */
function failureText(stored: string, t: TFn): string {
  const [, code, value] = /^spam_site:([a-z_]+)(?::(\d+))?$/.exec(stored) ?? [];
  return code in ERROR_KEYS ? t(ERROR_KEYS[code], { value: value ?? '' }) : stored;
}

/**
 * The optional importer of a spam site's wave history: fetched once a day from
 * an address the user types, or read from a file they choose. Off by default.
 */
export function SpamSiteSource({
  source,
  reload,
}: {
  source: EventSource;
  reload: () => Promise<void>;
}) {
  const t = useT();
  const { locale } = useLocale();
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  const saved = source.site ?? { url: '', kinds: KINDS, from_day: null };
  const [url, setUrl] = useState(saved.url);
  const [kinds, setKinds] = useState<SpamSiteKind[]>(saved.kinds);
  const [fromDay, setFromDay] = useState(saved.from_day ?? '');
  const [busy, setBusy] = useState(false);
  const choice = { url: url.trim(), kinds, from_day: fromDay };
  const changed =
    choice.url !== saved.url ||
    choice.from_day !== (saved.from_day ?? '') ||
    kinds.join() !== saved.kinds.join();

  const run = async (action: () => Promise<unknown>, failed = t('event_change_failed')) => {
    setBusy(true);
    try {
      await action();
      await reload();
      eventMarksChanged();
    } catch (err) {
      toast.error(failed, {
        description: codedErrorText(err, t, ERROR_KEYS),
      });
    } finally {
      setBusy(false);
    }
  };
  const save = (patch: { enabled?: boolean; lang?: string }) =>
    run(() => api.updateEventSource(source.id, { ...patch, ...choice }));
  const importFile = (chosen: File) =>
    run(async () => {
      if (chosen.size > MAX_BYTES) throw new Error(t('event_spam_site_too_large'));
      const found = await api.importSpamSiteData(chosen, {
        kinds,
        from_day: fromDay,
        lang: locale,
      });
      toast.success(t('event_spam_site_imported', { ...found }));
    });

  return (
    <li className="space-y-2 py-3" data-testid={`event-source-${source.id}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm">{t('event_source_spam_site')}</p>
          <p className="text-xs text-muted-foreground">{t('event_source_spam_site_hint')}</p>
        </div>
        {source.events > 0 && (
          <span className="shrink-0 text-xs text-muted-foreground">
            {t('event_count', { count: source.events })}
          </span>
        )}
      </div>
      {source.last_error && (
        <p role="alert" className="break-words text-xs text-destructive">
          {t('event_source_failed', { error: failureText(source.last_error, t) })}
        </p>
      )}
      {source.capped && (
        <p role="status" className="text-xs text-warning">
          {t('event_source_capped')}
        </p>
      )}
      {source.full && (
        <p role="status" className="text-xs text-warning">
          {t('event_spam_site_full', { count: MAX_EVENTS })}
        </p>
      )}
      {source.enabled && source.last_run_at === null && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('event_spam_site_waiting')}
        </p>
      )}
      <SourceCategory source={source} reload={reload} />
      <div className="space-y-1">
        <Label htmlFor={`${id}-url`} className="text-xs">
          {t('event_spam_site_address')}
        </Label>
        <Input
          id={`${id}-url`}
          type="url"
          className="h-8 text-xs"
          maxLength={2048}
          placeholder="https://.../data/data.json"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">{t('event_spam_site_address_hint')}</p>
      </div>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
        <legend className="mb-1 text-xs">{t('event_spam_site_kinds')}</legend>
        {KINDS.map((kind) => (
          <label key={kind} className="flex items-center gap-2 text-xs">
            <Checkbox
              checked={kinds.includes(kind)}
              onCheckedChange={(on) =>
                setKinds(KINDS.filter((k) => (k === kind ? on === true : kinds.includes(k))))
              }
            />
            {t(`event_spam_site_kind_${kind}`)}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col items-start gap-1">
        <Label htmlFor={`${id}-from`} className="text-xs">
          {t('event_spam_site_from')}
        </Label>
        <DateTimeField id={`${id}-from`} value={fromDay} onChange={setFromDay} />
      </div>
      <label className="flex items-center gap-2 text-xs">
        <Checkbox
          checked={source.enabled}
          disabled={busy || (!source.enabled && !choice.url)}
          onCheckedChange={(on) =>
            void (on === true
              ? save({ enabled: true, lang: locale })
              : run(() => api.updateEventSource(source.id, { enabled: false })))
          }
        />
        {t('event_spam_site_daily')}
      </label>
      <div className="flex flex-wrap gap-2">
        {changed && (
          <Button type="button" size="sm" disabled={busy} onClick={() => void save({})}>
            {t('common_save')}
          </Button>
        )}
        {source.enabled && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || changed}
            onClick={() =>
              void run(() => api.fetchSpamSiteNow(), t('event_spam_site_fetch_failed'))
            }
          >
            {t('event_spam_site_fetch_now')}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => file.current?.click()}
        >
          {t('event_spam_site_import')}
        </Button>
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          className="hidden"
          data-testid="spam-site-file"
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            e.target.value = '';
            if (chosen) void importFile(chosen);
          }}
        />
        <RemoveSourceEvents source={source} busy={busy} run={run} />
      </div>
    </li>
  );
}

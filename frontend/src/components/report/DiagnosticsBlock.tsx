// The diagnostics block, shared by the Settings > About card and the report
// dialog: one endpoint, one layout, one Anonymize switch.
import { useEffect, useState, type ReactNode } from 'react';

import { api } from '../../api';
import { useLocale, useT } from '../../i18n';
import type { DiagnosticsLine } from '../../types';
import { getSavedTheme } from '../../utils/theme';
import { Checkbox } from '../ui/checkbox';

const LABEL_WIDTH = 11;

/** Browser name and major version, for a report. Never the whole user agent. */
export function browserName(userAgent: string = navigator.userAgent): string {
  const match =
    /(Edg|OPR|Firefox|Chrome)\/(\d+)/.exec(userAgent) ?? /Version\/(\d+).*(Safari)/.exec(userAgent);
  if (!match) return 'unknown';
  const [name, version] = match[2] === 'Safari' ? [match[2], match[1]] : [match[1], match[2]];
  return `${name === 'Edg' ? 'Edge' : name === 'OPR' ? 'Opera' : name} ${version}`;
}

function toBlock(lines: DiagnosticsLine[], locale: string): string {
  const browser = {
    label: 'browser',
    value: `${browserName()}, ${window.innerWidth}x${window.innerHeight}, ${getSavedTheme()}, ${locale.toUpperCase()}`,
  };
  // The server cannot know the browser; it goes right under the app line.
  return [...lines.slice(0, 1), browser, ...lines.slice(1)]
    .map((line) => `${line.label.padEnd(LABEL_WIDTH)}${line.value}`)
    .join('\n');
}

export function useDiagnostics(anonymize: boolean): { block: string | null; failed: boolean } {
  const { locale } = useLocale();
  // Tagged with the switch state it was built for, so a block loaded before the
  // switch changed is never shown or copied.
  const [loaded, setLoaded] = useState<{ anonymize: boolean; block: string | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getDiagnosticsSummary(anonymize)
      .then((summary) => {
        if (!cancelled) setLoaded({ anonymize, block: toBlock(summary.lines, locale) });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ anonymize, block: null });
      });
    return () => {
      cancelled = true;
    };
  }, [anonymize, locale]);

  const current = loaded?.anonymize === anonymize ? loaded : null;
  return { block: current?.block ?? null, failed: current !== null && current.block === null };
}

export function DiagnosticsBlock({
  anonymize,
  onAnonymizeChange,
  text,
  failed,
  label,
  actions,
}: {
  anonymize: boolean;
  onAnonymizeChange: (value: boolean) => void;
  /** What the box shows; null while loading or after a failure. */
  text: string | null;
  failed: boolean;
  label: string;
  actions?: ReactNode;
}) {
  const t = useT();
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <Checkbox checked={anonymize} onCheckedChange={onAnonymizeChange} />
          <span className="font-medium">{t('settings_diag_anonymize')}</span>
          <span className="text-xs text-muted-foreground">{t('settings_diag_anonymize_hint')}</span>
        </label>
        {actions ? <div className="ml-auto flex gap-2">{actions}</div> : null}
      </div>
      <pre
        className="max-h-80 min-w-0 overflow-auto rounded-md border border-border bg-muted/30 p-3 font-mono text-xs leading-5"
        tabIndex={0}
        aria-label={label}
      >
        {text ?? (failed ? t('settings_diag_error') : t('settings_diag_loading'))}
      </pre>
    </>
  );
}

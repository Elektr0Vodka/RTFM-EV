import { useEffect, useState } from 'react';

import { useT } from '../../i18n';
import {
  MAX_AGE_WINDOW_DAYS,
  MAX_NAME_LENGTH,
  MIN_NAME_LENGTH,
  normalizeMethods,
  searchesNothing,
  type FinderMethods,
  type FinderScope,
  type ScanMethods,
} from '../../lib/finderMethods';
import { Table, TableBody, TableHeader, TableRow } from '../ui/table';
import { Checkbox } from '../ui/checkbox';

const SCOPES: FinderScope[] = ['live', 'stored'];

/** A number input that may be empty while typing and is clamped when it loses focus. */
function NumberField({
  id,
  label,
  value,
  min,
  max,
  disabled,
  onChange,
  className = 'w-14',
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  className?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <input
      id={id}
      aria-label={label}
      type="number"
      min={min}
      max={max}
      value={text}
      disabled={disabled}
      onChange={(e) => {
        setText(e.target.value);
        const parsed = Number.parseInt(e.target.value, 10);
        if (!Number.isNaN(parsed)) onChange(Math.min(max, Math.max(min, parsed)));
      }}
      onBlur={() => setText(String(value))}
      className={`${className} px-2 py-1 text-sm bg-muted border border-border rounded disabled:opacity-50`}
    />
  );
}

/**
 * How the Channel Finder searches each packet: wordlist, other spellings, word pairs and name
 * guess (brute force with a length range), set apart for live packets and for
 * stored packets from a historical scan, plus how old a found message may be.
 */
export function FinderMethodsPanel({
  methods,
  onChange,
  disabled,
}: {
  methods: FinderMethods;
  onChange: (next: FinderMethods) => void;
  disabled?: boolean;
}) {
  const t = useT();

  const setScope = (scope: FinderScope, patch: Partial<ScanMethods>) => {
    onChange(normalizeMethods({ ...methods, [scope]: { ...methods[scope], ...patch } }));
  };

  const scopeLabel = (scope: FinderScope) =>
    scope === 'live' ? t('cracker_methods_live') : t('cracker_methods_stored');

  return (
    <div className="rounded border border-border bg-muted/40 p-3 space-y-2 text-sm">
      <Table className="w-auto text-sm">
        <TableHeader>
          <TableRow className="text-left text-xs text-muted-foreground">
            <th className="pr-4 font-normal" />
            {SCOPES.map((scope) => (
              <th key={scope} className="pr-6 font-medium">
                {scopeLabel(scope)}
              </th>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <td className="pr-4 py-1 text-muted-foreground">{t('cracker_methods_wordlist')}</td>
            {SCOPES.map((scope) => (
              <td key={scope} className="pr-6 py-1">
                <Checkbox
                  size="sm"
                  aria-label={`${t('cracker_methods_wordlist')} (${scopeLabel(scope)})`}
                  checked={methods[scope].wordlist}
                  disabled={disabled}
                  onChange={(e) => setScope(scope, { wordlist: e.target.checked })}
                />
              </td>
            ))}
          </TableRow>
          <TableRow>
            <td className="pr-4 py-1 text-muted-foreground">{t('cracker_methods_spellings')}</td>
            {SCOPES.map((scope) => (
              <td key={scope} className="pr-6 py-1">
                <Checkbox
                  size="sm"
                  aria-label={`${t('cracker_methods_spellings')} (${scopeLabel(scope)})`}
                  checked={methods[scope].spellings}
                  disabled={disabled || !methods[scope].wordlist}
                  onChange={(e) => setScope(scope, { spellings: e.target.checked })}
                />
              </td>
            ))}
          </TableRow>
          <TableRow>
            <td className="pr-4 py-1 text-muted-foreground">{t('cracker_try_word_pairs_label')}</td>
            {SCOPES.map((scope) => (
              <td key={scope} className="pr-6 py-1">
                <Checkbox
                  size="sm"
                  aria-label={`${t('cracker_try_word_pairs_label')} (${scopeLabel(scope)})`}
                  checked={methods[scope].wordPairs}
                  disabled={disabled || !methods[scope].wordlist}
                  onChange={(e) => setScope(scope, { wordPairs: e.target.checked })}
                />
              </td>
            ))}
          </TableRow>
          <TableRow>
            <td className="pr-4 py-1 text-muted-foreground">{t('cracker_methods_name_guess')}</td>
            {SCOPES.map((scope) => (
              <td key={scope} className="pr-6 py-1">
                <Checkbox
                  size="sm"
                  aria-label={`${t('cracker_methods_name_guess')} (${scopeLabel(scope)})`}
                  checked={methods[scope].nameGuess}
                  disabled={disabled}
                  onChange={(e) => setScope(scope, { nameGuess: e.target.checked })}
                />
              </td>
            ))}
          </TableRow>
          <TableRow>
            <td className="pr-4 py-1 text-muted-foreground">{t('cracker_methods_length')}</td>
            {SCOPES.map((scope) => (
              <td key={scope} className="pr-6 py-1">
                <div className="flex items-center gap-1">
                  <NumberField
                    id={`cracker-min-length-${scope}`}
                    label={`${t('cracker_methods_min_length')} (${scopeLabel(scope)})`}
                    value={methods[scope].minLength}
                    min={MIN_NAME_LENGTH}
                    max={MAX_NAME_LENGTH}
                    disabled={disabled || !methods[scope].nameGuess}
                    onChange={(value) =>
                      setScope(scope, {
                        minLength: value,
                        maxLength: Math.max(value, methods[scope].maxLength),
                      })
                    }
                  />
                  <span className="text-muted-foreground">-</span>
                  <NumberField
                    id={`cracker-max-length-${scope}`}
                    label={`${t('cracker_methods_max_length')} (${scopeLabel(scope)})`}
                    value={methods[scope].maxLength}
                    min={MIN_NAME_LENGTH}
                    max={MAX_NAME_LENGTH}
                    disabled={disabled || !methods[scope].nameGuess}
                    onChange={(value) =>
                      setScope(scope, {
                        maxLength: value,
                        minLength: Math.min(value, methods[scope].minLength),
                      })
                    }
                  />
                </div>
              </td>
            ))}
          </TableRow>
        </TableBody>
      </Table>
      {SCOPES.filter((scope) => searchesNothing(methods[scope])).map((scope) => (
        <p key={scope} className="text-xs text-warning-text">
          {t('cracker_methods_nothing', { scope: scopeLabel(scope) })}
        </p>
      ))}
      <div className="flex items-center gap-2">
        <label htmlFor="cracker-age-window" className="text-muted-foreground">
          {t('cracker_methods_age_window')}
        </label>
        <NumberField
          id="cracker-age-window"
          label={t('cracker_methods_age_window')}
          value={methods.ageWindowDays}
          min={1}
          max={MAX_AGE_WINDOW_DAYS}
          disabled={disabled}
          className="w-20"
          onChange={(value) => onChange(normalizeMethods({ ...methods, ageWindowDays: value }))}
        />
      </div>
      <p className="text-xs text-muted-foreground">{t('cracker_methods_help')}</p>
    </div>
  );
}

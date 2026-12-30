import { useState } from 'react';

import { api } from '../../api';
import type { SpamGuardController } from '../../hooks/useSpamGuard';
import { useT } from '../../i18n';
import type { SpamGuardState, SpamPatternResult } from '../../types';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Select } from '../ui/select';

const WEEK_SECONDS = 7 * 86400;
/** Longest pattern the server takes (`app/spam/patterns.py`). */
const MAX_PATTERN = 120;

type Lasts = 'default' | 'week' | 'keep';

function TryResult({
  result,
  everyone,
  disabled,
  onBlockAnyway,
}: {
  result: SpamPatternResult;
  /** The answer is for a block that stops known people too. */
  everyone: boolean;
  disabled: boolean;
  onBlockAnyway: () => void;
}) {
  const t = useT();
  return (
    <div className="space-y-2 text-compact" role="status">
      <p className="text-foreground">
        {t(everyone ? 'spam_pattern_result_everyone' : 'spam_pattern_result', {
          matched: result.matched,
          checked: result.checked,
          days: result.days,
          known: result.known,
        })}
      </p>
      {result.limited && <p className="text-muted-foreground">{t('spam_pattern_limited')}</p>}
      {result.refusal && (
        <div className="space-y-2">
          <p className="text-warning">
            {t(everyone ? 'spam_pattern_too_broad_everyone' : 'spam_pattern_too_broad', {
              people: result.known_people,
              days: result.days,
            })}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={onBlockAnyway}
          >
            {t('spam_pattern_block_anyway')}
          </Button>
        </div>
      )}
      {result.samples.length > 0 && (
        <ul className="max-h-60 space-y-1 overflow-y-auto rounded-md border border-border/60 p-2">
          {result.samples.map((sample, index) => (
            <li key={index} className="wrap-break-word">
              <span className="font-medium text-foreground">{sample.sender || '?'}</span>{' '}
              {sample.known && (
                <span className="text-xs text-muted-foreground">
                  ({t(everyone ? 'spam_pattern_known_stopped' : 'spam_pattern_known_passes')}){' '}
                </span>
              )}
              <span className="text-muted-foreground">{sample.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Block a regular expression on the message text. On the Blocking by message text tab. */
export function SpamPatternBlock({
  state,
  guard,
}: {
  state: SpamGuardState;
  guard: SpamGuardController;
}) {
  const t = useT();
  const channels = state.settings.channels.filter((c) => c.detect !== false);
  const [pattern, setPattern] = useState('');
  // The first channel, unless the user picks another one or all of them ('').
  const [picked, setPicked] = useState<string | null>(null);
  const [picks, setLasts] = useState<Lasts>('default');
  // Who it lets through: known people and trusted names, or nobody.
  const [everyone, setEveryone] = useState(false);
  const [trying, setTrying] = useState(false);
  const [result, setResult] = useState<{ asked: string; found: SpamPatternResult } | null>(null);
  const [error, setError] = useState<{ asked: string; message: string } | null>(null);

  const channel =
    picked === '' || channels.some((c) => c.key === picked) ? picked! : (channels[0]?.key ?? '');
  // A block for everyone ends within a week, unless the server says otherwise.
  const mayKeep = !everyone || state.everyone_may_be_kept === true;
  const lasts: Lasts = picks === 'keep' && !mayKeep ? 'week' : picks;
  // An answer belongs to the pattern, channel and choice it was asked for.
  const asked = JSON.stringify([pattern, channel, everyone]);
  const found = result?.asked === asked ? result.found : null;
  const problem = error?.asked === asked ? error.message : null;
  const empty = !pattern.trim() || channels.length === 0;
  const cannotBlock = guard.busy || trying || !state.enabled || empty;

  const tryIt = async (): Promise<SpamPatternResult | null> => {
    setTrying(true);
    setError(null);
    try {
      const answer = await api.trySpamGuardPattern(
        pattern,
        channel || undefined,
        ...(everyone ? [true] : [])
      );
      setResult({ asked, found: answer });
      return answer;
    } catch (err) {
      setError({ asked, message: err instanceof Error ? err.message : t('error_unknown') });
      return null;
    } finally {
      setTrying(false);
    }
  };

  const block = async (anyway = false) => {
    if (!anyway) {
      // Not tried yet: do it now, so a pattern that is too broad asks first.
      const answer = found ?? (await tryIt());
      if (!answer || answer.refusal) return;
    }
    const ok = await guard.action('block_pattern', {
      pattern,
      ...(channel ? { channel } : {}),
      ...(lasts === 'week' ? { ttl_seconds: WEEK_SECONDS } : {}),
      ...(lasts === 'keep' ? { keep: true } : {}),
      ...(everyone ? { everyone: true } : {}),
      ...(anyway ? { anyway: true } : {}),
    });
    if (ok) {
      // Keep what was typed in the meantime.
      setPattern((now) => (now === pattern ? '' : now));
      setLasts('default');
      setEveryone(false);
    }
  };

  return (
    <section className="space-y-3 rounded-md border border-border/60 p-3">
      <h3 className="text-sm font-semibold text-foreground">{t('spam_pattern_title')}</h3>
      <p className="text-compact text-muted-foreground">{t('spam_pattern_desc')}</p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void block();
        }}
      >
        <div className="space-y-1">
          <label htmlFor="spam-block-pattern" className="text-compact text-foreground">
            {t('spam_pattern_label')}
          </label>
          <Input
            id="spam-block-pattern"
            className="h-9 font-mono"
            value={pattern}
            maxLength={MAX_PATTERN}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-describedby="spam-block-pattern-hint"
            aria-invalid={problem !== null}
            onChange={(e) => setPattern(e.target.value)}
          />
          <p id="spam-block-pattern-hint" className="text-xs text-muted-foreground">
            {t('spam_pattern_hint')}
          </p>
          {!empty && pattern !== pattern.trim() && (
            <p className="text-xs text-warning">{t('spam_pattern_spaces_note')}</p>
          )}
        </div>
        <div className="space-y-1">
          <label htmlFor="spam-block-pattern-spares" className="block text-compact text-foreground">
            {t('spam_pattern_spares_label')}
          </label>
          <Select
            id="spam-block-pattern-spares"
            fieldSize="sm"
            className="w-auto max-w-full"
            value={everyone ? 'nobody' : 'known'}
            onChange={(e) => setEveryone(e.target.value === 'nobody')}
          >
            <option value="known">{t('spam_pattern_spares_known')}</option>
            <option value="nobody">{t('spam_pattern_spares_nobody')}</option>
          </Select>
          {everyone && (
            <div className="space-y-1 text-compact text-warning">
              <p>{t('spam_pattern_everyone_note')}</p>
              {!mayKeep && <p>{t('spam_pattern_everyone_week')}</p>}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Select
            fieldSize="sm"
            aria-label={t('spam_pattern_channel_label')}
            className="w-auto max-w-full"
            value={channel}
            onChange={(e) => setPicked(e.target.value)}
          >
            {channels.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name || c.key.slice(0, 8)}
              </option>
            ))}
            <option value="">{t('spam_manual_all_channels')}</option>
          </Select>
          <Select
            fieldSize="sm"
            aria-label={t('spam_pattern_lasts_label')}
            className="w-auto max-w-full"
            value={lasts}
            onChange={(e) => setLasts(e.target.value as Lasts)}
          >
            <option value="default">{t('spam_pattern_lasts_default')}</option>
            <option value="week">{t('spam_pattern_lasts_week')}</option>
            <option value="keep" disabled={!mayKeep}>
              {t('spam_pattern_lasts_keep')}
            </option>
          </Select>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={trying || empty}
            onClick={() => void tryIt()}
          >
            {t(trying ? 'spam_pattern_trying' : 'spam_pattern_try')}
          </Button>
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={cannotBlock || found?.refusal != null}
          >
            {t('spam_pattern_block')}
          </Button>
        </div>
        {lasts === 'keep' && !everyone && (
          <p className="text-compact text-warning">{t('spam_pattern_keep_note')}</p>
        )}
      </form>
      {problem !== null && (
        <p role="alert" className="wrap-break-word text-compact text-destructive">
          {problem}
        </p>
      )}
      {found && (
        <TryResult
          result={found}
          everyone={everyone}
          disabled={cannotBlock}
          onBlockAnyway={() => void block(true)}
        />
      )}
    </section>
  );
}

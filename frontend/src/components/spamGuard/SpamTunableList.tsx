import { useT } from '../../i18n';
import type { SpamGuardState } from '../../types';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { SPAM_TAB_KEYS } from './spamGuardTabs';
import {
  SHARED_TUNABLES,
  type SettingsTabName,
  type TunableSpec,
  UNIT_KEYS,
} from './spamGuardTunables';
import type { SpamSettingsForm, TunableValue } from './useSpamSettingsForm';
import { Select } from '../ui/select';
import { Textarea } from '../ui/textarea';
import { Checkbox } from '../ui/checkbox';

function TunableControl({
  spec,
  form,
  backend,
}: {
  spec: TunableSpec;
  form: SpamSettingsForm;
  backend: SpamGuardState['backend'];
}) {
  const t = useT();
  const id = `spam-set-${spec.key}`;
  const value = form.valueOf(spec.key);
  const { disabled } = form;
  if (spec.type === 'bool') {
    return (
      <Checkbox
        id={id}
        checked={value === true}
        disabled={disabled}
        onChange={(e) => form.setTunable(spec.key, e.target.checked)}
      />
    );
  }
  if (spec.type === 'choice') {
    const choices = spec.choices.filter((choice) => choice !== 'starts_at' || backend === 'host');
    return (
      <Select
        fieldSize="sm"
        id={id}
        className="w-auto max-w-full"
        value={String(value)}
        disabled={disabled}
        onChange={(e) => form.setTunable(spec.key, e.target.value as TunableValue)}
      >
        {choices.map((choice) => (
          <option key={choice} value={choice}>
            {t(`spam_choice_${spec.key}_${choice}`)}
          </option>
        ))}
      </Select>
    );
  }
  if (spec.type === 'patterns') {
    return (
      <Textarea
        id={id}
        className="min-h-16 font-mono px-2 text-compact"
        value={(value as string[]).join('\n')}
        disabled={disabled}
        spellCheck={false}
        onChange={(e) =>
          form.setTunable(
            spec.key,
            e.target.value
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean)
          )
        }
      />
    );
  }
  return (
    <span className="flex items-center gap-1.5">
      <Input
        id={id}
        type="number"
        className="h-9 w-28"
        min={spec.min}
        max={spec.max}
        value={Number(value)}
        disabled={disabled}
        onChange={(e) => {
          const next = Number(e.target.value);
          if (Number.isFinite(next)) form.setTunable(spec.key, Math.round(next));
        }}
      />
      {spec.unit && (
        <span className="text-compact text-muted-foreground">{t(UNIT_KEYS[spec.unit])}</span>
      )}
    </span>
  );
}

/**
 * The settings of one tab, each with its help text and "watch out" note. A
 * setting that other tabs show too says so: it is one value for all of them.
 */
export function SpamTunableList({
  specs,
  tab,
  form,
  backend,
}: {
  specs: TunableSpec[];
  tab: SettingsTabName;
  form: SpamSettingsForm;
  backend: SpamGuardState['backend'];
}) {
  const t = useT();
  return (
    <div className="space-y-3">
      {specs.map((spec) => {
        const overridden = spec.key in form.draft.overrides;
        const sharedWith = (SHARED_TUNABLES[spec.key] ?? []).filter((other) => other !== tab);
        return (
          <div
            key={spec.key}
            className="space-y-1 rounded-md border border-border/60 p-3"
            data-testid={`spam-setting-${spec.key}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={`spam-set-${spec.key}`} className="text-sm font-medium">
                {t(`spam_set_${spec.key}_label`)}
              </label>
              <span className="flex min-w-0 max-w-full items-center gap-2">
                <TunableControl spec={spec} form={form} backend={backend} />
                {overridden && (
                  <Button
                    variant="link"
                    size="inline"
                    type="button"
                    className="text-xs text-muted-foreground underline hover:text-foreground"
                    disabled={form.disabled}
                    onClick={() => form.setTunable(spec.key, form.baseline(spec.key))}
                  >
                    {t('spam_setting_reset')}
                  </Button>
                )}
              </span>
            </div>
            <p className="text-compact text-muted-foreground">{t(`spam_set_${spec.key}_help`)}</p>
            <p className="text-compact text-warning">
              {t('spam_setting_watch_out', { text: t(`spam_set_${spec.key}_risk`) })}
            </p>
            {sharedWith.length > 0 && (
              <p
                className="text-compact text-muted-foreground"
                data-testid={`spam-setting-shared-${spec.key}`}
              >
                {t('spam_setting_shared', {
                  tabs: sharedWith.map((other) => t(SPAM_TAB_KEYS[other])).join(', '),
                })}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Save or drop the form's edits. The edits of every tab are saved together. */
export function SpamSaveBar({ form }: { form: SpamSettingsForm }) {
  const t = useT();
  return (
    <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t border-border bg-background py-2">
      <Button size="sm" disabled={form.disabled || !form.dirty} onClick={() => void form.save()}>
        {t('spam_settings_save')}
      </Button>
      <Button size="sm" variant="outline" disabled={!form.dirty} onClick={form.discard}>
        {t('spam_settings_discard')}
      </Button>
      {form.dirty && (
        <span className="text-compact text-warning">{t('spam_settings_unsaved')}</span>
      )}
    </div>
  );
}

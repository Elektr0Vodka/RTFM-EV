import { type ReactNode, useState } from 'react';

import type { SpamGuardController } from '../../hooks/useSpamGuard';
import { useT } from '../../i18n';
import type { Contact, SpamGuardState } from '../../types';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { TAB_TUNABLES } from './spamGuardTunables';
import { SpamKnownPeopleCard } from './SpamKnownPeopleCard';
import { SpamTrustedContactsCard } from './SpamTrustedContactsCard';
import { SpamListGroup, SpamShowMore } from './SpamListGroup';
import { SpamTunableList } from './SpamTunableList';
import { useShowMore } from './useShowMore';
import type { SpamSettingsForm } from './useSpamSettingsForm';
import { Checkbox } from '../ui/checkbox';

/** Entries of one exception list shown before Show more. */
const PAGE = 50;

/** One exception list (trusted or never-trusted names, never-block repeaters, allowed texts). */
function ExceptionList({
  id,
  title,
  help,
  items,
  placeholder,
  addLabel,
  removeLabel,
  disabled,
  onAdd,
  onRemove,
  children,
}: {
  /** Names the list's group in the browser's storage. */
  id: string;
  title: string;
  help: string;
  items: string[];
  placeholder?: string;
  addLabel: string;
  removeLabel: (item: string) => string;
  disabled: boolean;
  onAdd: (value: string) => Promise<boolean>;
  onRemove: (value: string) => void;
  /** Shown under the help text, above the list: a switch for the whole list. */
  children?: ReactNode;
}) {
  const t = useT();
  const [value, setValue] = useState('');
  const { shown, remaining, showMore } = useShowMore(items, PAGE);
  return (
    <SpamListGroup id={id} title={title} count={items.length} level="h4">
      <p className="text-compact text-muted-foreground">{help}</p>
      {children}
      {items.length === 0 ? (
        <p className="text-compact text-muted-foreground">{t('spam_exceptions_none')}</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {shown.map((item) => (
            <li
              key={item}
              className="flex min-w-0 max-w-full items-center gap-1 rounded bg-muted px-2 py-0.5 text-compact text-foreground"
            >
              <span className="min-w-0 wrap-anywhere">{item}</span>
              <button
                type="button"
                className="text-muted-foreground hover:text-destructive"
                aria-label={removeLabel(item)}
                title={removeLabel(item)}
                disabled={disabled}
                onClick={() => onRemove(item)}
              >
                {'×'}
              </button>
            </li>
          ))}
        </ul>
      )}
      <SpamShowMore remaining={remaining} onClick={showMore} />
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void onAdd(value.trim()).then((ok) => ok && setValue(''));
        }}
      >
        <Input
          className="h-9 w-56"
          aria-label={title}
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button type="submit" size="sm" variant="outline" disabled={disabled || !value.trim()}>
          {addLabel}
        </Button>
      </form>
    </SpamListGroup>
  );
}

/**
 * Who and what Spam Guard leaves alone: known people first, then the
 * exception lists, then the settings for who counts as known.
 */
export function SpamExceptionsTab({
  state,
  guard,
  form,
  contacts,
  onToggleFavorite,
}: {
  state: SpamGuardState;
  guard: SpamGuardController;
  form: SpamSettingsForm;
  contacts: Contact[];
  onToggleFavorite?: (type: 'contact', id: string) => Promise<void>;
}) {
  const t = useT();
  const disabled = guard.busy || !state.enabled;

  return (
    <div className="space-y-5">
      <SpamKnownPeopleCard state={state} guard={guard} />
      <section className="space-y-4 rounded-md border border-border/60 p-3">
        <h3 className="text-sm font-semibold text-foreground">{t('spam_exceptions_title')}</h3>
        <ExceptionList
          id="allow-senders"
          title={t('spam_exceptions_senders')}
          help={t('spam_exceptions_senders_help')}
          items={state.settings.allow_senders}
          addLabel={t('spam_exceptions_add')}
          removeLabel={(item) => t('spam_exceptions_remove', { item })}
          disabled={disabled}
          onAdd={(sender) => guard.action('allow_sender', { sender })}
          onRemove={(sender) => void guard.action('unallow_sender', { sender })}
        >
          <label className="flex items-center gap-2 text-compact text-foreground">
            <Checkbox
              size="sm"
              checked={state.settings.trust_allow_senders}
              disabled={disabled}
              onChange={(e) =>
                void guard.save({ ...state.settings, trust_allow_senders: e.target.checked })
              }
            />
            {t('spam_senders_switch')}
          </label>
          {!state.settings.trust_allow_senders && (
            <p className="text-compact text-warning" data-testid="spam-senders-off">
              {t('spam_senders_off')}
            </p>
          )}
        </ExceptionList>
        <SpamTrustedContactsCard
          state={state}
          guard={guard}
          contacts={contacts}
          onToggleFavorite={onToggleFavorite}
        />
        <ExceptionList
          id="deny-senders"
          title={t('spam_exceptions_denied')}
          help={t('spam_exceptions_denied_help')}
          items={state.settings.deny_senders}
          addLabel={t('spam_exceptions_add')}
          removeLabel={(item) => t('spam_exceptions_remove', { item })}
          disabled={disabled}
          onAdd={(sender) => guard.action('deny_sender', { sender })}
          onRemove={(sender) => void guard.action('undeny_sender', { sender })}
        />
        <ExceptionList
          id="allow-hops"
          title={t('spam_exceptions_hops')}
          help={t('spam_exceptions_hops_help')}
          items={state.settings.allow_hops}
          placeholder="27"
          addLabel={t('spam_exceptions_add')}
          removeLabel={(item) => t('spam_exceptions_remove', { item })}
          disabled={disabled}
          onAdd={(hop) => guard.action('allow_hop', { hop })}
          onRemove={(hop) => void guard.action('unallow_hop', { hop })}
        />
        <ExceptionList
          id="allow-texts"
          title={t('spam_exceptions_texts')}
          help={t('spam_exceptions_texts_help')}
          items={state.settings.allow_texts}
          addLabel={t('spam_exceptions_add')}
          removeLabel={(item) => t('spam_exceptions_remove', { item })}
          disabled={disabled}
          onAdd={(text) => guard.action('allow_text', { text })}
          onRemove={(text) => void guard.action('unallow_text', { text })}
        />
        {Object.keys(state.suppressed).length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-compact text-muted-foreground">
            {t('spam_suppressed_count', { count: Object.keys(state.suppressed).length })}
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => void guard.action('clear_suppressed')}
            >
              {t('spam_suppressed_clear')}
            </Button>
          </div>
        )}
      </section>
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-foreground">{t('spam_known_settings_title')}</h3>
        <SpamTunableList
          specs={TAB_TUNABLES.exceptions}
          tab="exceptions"
          form={form}
          backend={state.backend}
        />
      </section>
    </div>
  );
}

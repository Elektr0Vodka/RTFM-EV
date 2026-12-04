import { useT } from '../i18n';
import type { ContactDeleteOptions } from '../types';

interface DeleteScopeOptionsProps {
  value: ContactDeleteOptions;
  onChange: (value: ContactDeleteOptions) => void;
  disabled?: boolean;
}

/** "Remove contact only" vs "Remove everything about this node" (+ its messages). */
export function DeleteScopeOptions({ value, onChange, disabled }: DeleteScopeOptionsProps) {
  const t = useT();
  const everything = value.scope === 'all';
  return (
    <fieldset className="space-y-2 text-sm" disabled={disabled}>
      <legend className="sr-only">{t('delete_contact_scope_legend')}</legend>
      <label className="flex items-start gap-2 cursor-pointer">
        <input
          type="radio"
          name="delete-contact-scope"
          className="mt-0.5"
          checked={!everything}
          onChange={() => onChange({ scope: 'contact', messages: false })}
        />
        <span>
          {t('delete_contact_scope_contact')}
          <span className="block text-xs text-muted-foreground">
            {t('delete_contact_scope_contact_desc')}
          </span>
        </span>
      </label>
      <label className="flex items-start gap-2 cursor-pointer">
        <input
          type="radio"
          name="delete-contact-scope"
          className="mt-0.5"
          checked={everything}
          onChange={() => onChange({ scope: 'all', messages: value.messages })}
        />
        <span>
          {t('delete_contact_scope_all')}
          <span className="block text-xs text-muted-foreground">
            {t('delete_contact_scope_all_desc')}
          </span>
        </span>
      </label>
      <label
        className={`ml-6 flex items-center gap-2 ${everything ? 'cursor-pointer' : 'opacity-50'}`}
      >
        <input
          type="checkbox"
          className="rounded border-input"
          disabled={!everything}
          checked={everything && value.messages}
          onChange={(e) => onChange({ scope: 'all', messages: e.target.checked })}
        />
        {t('delete_contact_also_messages')}
      </label>
    </fieldset>
  );
}

export const DEFAULT_DELETE_OPTIONS: ContactDeleteOptions = { scope: 'contact', messages: false };

import { useId, useState } from 'react';
import { cn } from '@/lib/utils';
import { useT } from '../../../../i18n';
import type { Contact } from '../../../../types';
import type { EntityNodeRef } from './entityConfig';
import { useEntityContacts } from './useEntityData';

export const PICKER_MAX_ROWS = 50;

const TYPE_KEYS: Record<number, string> = {
  1: 'dashboards_entity_type_client',
  2: 'dashboards_entity_type_repeater',
  3: 'dashboards_entity_type_room',
  4: 'dashboards_entity_type_sensor',
};

function matches(contact: Contact, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (contact.name ?? '').toLowerCase().includes(q) || contact.public_key.startsWith(q);
}

const rowClass =
  'flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring';

/**
 * Pick the own radio or a node of this install, by name or key prefix. Reads
 * the stored contact list only.
 */
export function NodePicker({
  value,
  onChange,
}: {
  value: EntityNodeRef | null | 'own';
  onChange: (next: Contact | 'own') => void;
}) {
  const t = useT();
  const searchId = useId();
  const { data: contacts, error } = useEntityContacts();
  const node = value !== null && value !== 'own' ? value : null;
  const [query, setQuery] = useState(() => node?.name_hint ?? '');
  const unknown =
    node !== null &&
    contacts !== undefined &&
    !contacts.some((c) => c.public_key === node.public_key);

  const found = (contacts ?? [])
    .filter((c) => matches(c, query))
    .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
  const shown = found.slice(0, PICKER_MAX_ROWS);

  return (
    <div className="space-y-2">
      <button
        type="button"
        aria-pressed={value === 'own'}
        onClick={() => onChange('own')}
        className={cn(rowClass, 'border border-border', value === 'own' && 'bg-accent')}
      >
        {t('dashboards_entity_own_radio')}
      </button>
      {unknown && (
        <p className="text-sm text-warning">
          {t('dashboards_entity_unknown_node', { name: node.name_hint || '?' })}
        </p>
      )}
      <label htmlFor={searchId} className="text-sm font-medium">
        {t('dashboards_entity_search_nodes')}
      </label>
      <input
        id={searchId}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm"
      />
      {contacts === undefined ? (
        <p className="text-sm text-muted-foreground">
          {error ? t('dashboards_card_error') : t('common_loading')}
        </p>
      ) : (
        <ul className="max-h-48 space-y-0.5 overflow-y-auto rounded-md border border-border p-1">
          {shown.map((contact) => {
            const selected = node?.public_key === contact.public_key;
            return (
              <li key={contact.public_key} data-testid="entity-node-option">
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onChange(contact)}
                  className={cn(rowClass, selected && 'bg-accent')}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {contact.name || contact.public_key.slice(0, 12)}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {TYPE_KEYS[contact.type] ? t(TYPE_KEYS[contact.type]) : ''}
                  </span>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">
                    {contact.public_key.slice(0, 8)}
                  </span>
                </button>
              </li>
            );
          })}
          {shown.length === 0 && (
            <li className="px-2 py-1 text-sm text-muted-foreground">
              {t('dashboards_entity_picker_none')}
            </li>
          )}
        </ul>
      )}
      {found.length > shown.length && (
        <p className="text-xs text-muted-foreground">
          {t('dashboards_entity_picker_more', { shown: shown.length, total: found.length })}
        </p>
      )}
    </div>
  );
}

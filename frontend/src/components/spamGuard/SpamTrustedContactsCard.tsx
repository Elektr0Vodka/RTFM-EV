import { useEffect, useState } from 'react';

import { api } from '../../api';
import type { SpamGuardController } from '../../hooks/useSpamGuard';
import { useT } from '../../i18n';
import type { SpamContactList, SpamGuardState } from '../../types';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { readPaged } from './spamGuardPaging';
import { SpamListGroup } from './SpamListGroup';
import { ROW_ACTIONS, ROW_GRID, ROW_LIST } from './spamRowLayout';
import { Checkbox } from '../ui/checkbox';

const PAGE = 50;

/**
 * The automatic trusted list: names of favorites, pinned contacts and people the
 * user exchanged direct messages with.
 * It follows the contacts by itself and cannot be edited; the switch turns it
 * off, and Never trust moves one name to the never-trusted list.
 *
 * Read from the backend in pages and again whenever the Spam Guard state changes.
 */
export function SpamTrustedContactsCard({
  state,
  guard,
}: {
  state: SpamGuardState;
  guard: SpamGuardController;
}) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  // ``query`` is the search this answer is for.
  const [list, setList] = useState<(SpamContactList & { query: string }) | null>(null);
  const [failed, setFailed] = useState(false);
  const on = state.settings.trust_contacts;

  useEffect(() => {
    if (!on) {
      setList(null);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      let leftOut = { on_trusted: 0, on_never: 0 };
      readPaged(
        shown,
        (limit, offset) =>
          api.getSpamGuardContacts(query, limit, offset).then((page) => {
            leftOut = { on_trusted: page.on_trusted, on_never: page.on_never };
            return { total: page.total, items: page.names };
          }),
        (name) => name
      )
        .then(({ total, items }) => {
          if (current) {
            setList({ total, names: items, ...leftOut, query: query.trim() });
            setFailed(false);
          }
        })
        .catch(() => {
          if (current) setFailed(true);
        });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, shown, state, on]);

  const disabled = guard.busy || !state.enabled;

  return (
    <div className="space-y-1.5" data-testid="spam-trusted-contacts">
      <div className="text-sm font-medium text-foreground">{t('spam_contacts_title')}</div>
      <label className="flex items-center gap-2 text-compact text-foreground">
        <Checkbox
          size="sm"
          checked={on}
          disabled={disabled}
          onChange={(e) => void guard.save({ ...state.settings, trust_contacts: e.target.checked })}
        />
        {t('spam_contacts_switch')}
      </label>
      <p className="text-compact text-muted-foreground">
        {t('spam_contacts_help', { count: state.contact_names })}
      </p>
      <p className="text-compact text-warning">{t('spam_contacts_risk')}</p>
      {on && (
        <SpamListGroup
          id="contacts"
          title={t('spam_contacts_show', { count: state.contact_names })}
          level="h4"
          defaultCollapsed
          remaining={list ? list.total - list.names.length : 0}
          onShowMore={() => setShown((count) => count + PAGE)}
        >
          <label className="block max-w-xs space-y-1 text-compact text-muted-foreground">
            <span>{t('spam_contacts_search')}</span>
            <Input
              value={query}
              maxLength={64}
              onChange={(e) => {
                setQuery(e.target.value);
                setShown(PAGE);
              }}
            />
          </label>
          {failed && <p className="text-compact text-destructive">{t('spam_known_failed')}</p>}
          {list && list.names.length === 0 && (
            <p className="wrap-break-word text-compact text-muted-foreground">
              {list.query
                ? t('spam_contacts_no_match', { query: list.query })
                : t('spam_contacts_empty')}
            </p>
          )}
          {list && list.on_trusted > 0 && (
            <p className="text-compact text-muted-foreground">
              {t('spam_contacts_left_trusted', { count: list.on_trusted })}
            </p>
          )}
          {list && list.on_never > 0 && (
            <p className="text-compact text-muted-foreground">
              {t('spam_contacts_left_never', { count: list.on_never })}
            </p>
          )}
          {list && list.names.length > 0 && (
            <ul className={`divide-y divide-border/60 ${ROW_LIST}`}>
              {list.names.map((name) => (
                <li
                  key={name}
                  className={`py-1 @lg:items-center ${ROW_GRID}`}
                  data-testid="spam-trusted-contact"
                >
                  <span className="wrap-break-word min-w-0 text-sm text-foreground">{name}</span>
                  <div className={ROW_ACTIONS}>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={disabled}
                      onClick={() => void guard.action('deny_sender', { sender: name })}
                    >
                      {t('spam_known_never')}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SpamListGroup>
      )}
    </div>
  );
}

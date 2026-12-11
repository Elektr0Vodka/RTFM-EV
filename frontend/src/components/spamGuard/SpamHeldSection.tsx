import { useState } from 'react';

import type { SpamGuardController } from '../../hooks/useSpamGuard';
import { useT } from '../../i18n';
import type { SpamGuardState } from '../../types';
import { Button } from '../ui/button';
import { ListOrderControl } from '../ListOrderControl';
import { inListOrder, useListOrder } from '../../utils/listOrderPreference';
import { formatDuration } from './spamGuardText';

const PAGE = 10;

/**
 * "Possibly genuine, held": messages from names that look genuine, held on a
 * blocked route. On the Blocking by source repeater tab. Hidden while empty.
 */
export function SpamHeldSection({
  state,
  guard,
}: {
  state: SpamGuardState;
  guard: SpamGuardController;
}) {
  const t = useT();
  const [heldShown, setHeldShown] = useState(PAGE);
  const [order, setOrder] = useListOrder('spam-held');
  const now = Date.now() / 1000;
  const disabled = guard.busy || !state.enabled;
  if (state.held.length === 0) return null;

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">{t('spam_held_title')}</h3>
        <div className="flex items-center gap-2">
          <ListOrderControl value={order} onChange={setOrder} data-testid="spam-held-order" />
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => void guard.action('clear_held')}
          >
            {t('spam_list_clear')}
          </Button>
        </div>
      </div>
      <p className="text-compact text-muted-foreground">{t('spam_held_desc')}</p>
      <ul className="space-y-2">
        {/* The server sends the held list newest first. */}
        {inListOrder(state.held, order)
          .slice(0, heldShown)
          .map((held) => (
            <li
              key={`${held.ts}-${held.sender}-${held.matched}`}
              className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-border/60 p-3"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium text-foreground">{held.sender}</div>
                <div className="wrap-break-word text-compact text-muted-foreground">
                  {held.text}
                </div>
                <div className="text-xs text-muted-foreground">
                  {t('spam_held_meta', {
                    path: held.path.join(' > ') || t('spam_path_direct'),
                    time: formatDuration(now - held.ts, t),
                  })}
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={disabled || state.settings.allow_senders.includes(held.sender)}
                onClick={() =>
                  void guard.action(
                    'not_spam',
                    { sender: held.sender, matched: held.matched },
                    held.message_id
                  )
                }
              >
                {t('spam_let_through')}
              </Button>
            </li>
          ))}
      </ul>
      {state.held.length > heldShown && (
        <Button size="sm" variant="ghost" onClick={() => setHeldShown((n) => n + PAGE)}>
          {t('spam_show_more')}
        </Button>
      )}
    </section>
  );
}

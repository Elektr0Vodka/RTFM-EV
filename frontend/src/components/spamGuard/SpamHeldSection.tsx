import type { SpamGuardController } from '../../hooks/useSpamGuard';
import { useT } from '../../i18n';
import type { SpamGuardState } from '../../types';
import { Button } from '../ui/button';
import { ListOrderControl } from '../ListOrderControl';
import { inListOrder, useListOrder } from '../../utils/listOrderPreference';
import { formatDuration } from './spamGuardText';
import { SpamListGroup } from './SpamListGroup';
import { formatClockTime, SpamTimeControl, useSpamTimeStyle } from './SpamTimeControl';
import { ROW_ACTIONS, ROW_GRID, ROW_LIST } from './spamRowLayout';
import { useShowMore } from './useShowMore';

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
  const [order, setOrder] = useListOrder('spam-held');
  // The server sends the held list newest first.
  const { shown, remaining, showMore } = useShowMore(inListOrder(state.held, order), PAGE);
  const now = Date.now() / 1000;
  const clock = useSpamTimeStyle() === 'clock';
  const disabled = guard.busy || !state.enabled;
  if (state.held.length === 0) return null;

  return (
    <SpamListGroup
      id="held"
      title={t('spam_held_title')}
      count={state.held.length}
      remaining={remaining}
      onShowMore={showMore}
      actions={
        <>
          <SpamTimeControl data-testid="spam-held-time" />
          <ListOrderControl value={order} onChange={setOrder} data-testid="spam-held-order" />
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => void guard.action('clear_held')}
          >
            {t('spam_list_clear')}
          </Button>
        </>
      }
    >
      <p className="text-compact text-muted-foreground">{t('spam_held_desc')}</p>
      <ul className={`space-y-2 ${ROW_LIST}`}>
        {shown.map((held) => (
          <li
            key={`${held.ts}-${held.sender}-${held.matched}`}
            className={`rounded-md border border-border/60 p-3 ${ROW_GRID}`}
          >
            <div className="min-w-0">
              <div className="wrap-break-word text-sm font-medium text-foreground">
                {held.sender}
              </div>
              <div className="wrap-break-word text-compact text-muted-foreground">{held.text}</div>
              <div className="text-xs text-muted-foreground">
                {t(clock ? 'spam_held_meta_at' : 'spam_held_meta', {
                  path: held.path.join(' > ') || t('spam_path_direct'),
                  time: clock ? formatClockTime(held.ts) : formatDuration(now - held.ts, t),
                })}
              </div>
            </div>
            <div className={ROW_ACTIONS}>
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
            </div>
          </li>
        ))}
      </ul>
    </SpamListGroup>
  );
}

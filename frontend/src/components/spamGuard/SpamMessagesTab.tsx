import type { SpamGuardController } from '../../hooks/useSpamGuard';
import { useT } from '../../i18n';
import type { SpamGuardMessage, SpamGuardState } from '../../types';
import { Button } from '../ui/button';
import { ListOrderControl } from '../ListOrderControl';
import { inListOrder, useListOrder } from '../../utils/listOrderPreference';
import { activityLabel, blockLabel, formatDuration, splitTextEnd } from './spamGuardText';
import { SpamListGroup } from './SpamListGroup';
import { formatClockTime, SpamTimeControl, useSpamTimeStyle } from './SpamTimeControl';
import { ROW_ACTIONS, ROW_GRID, ROW_LIST } from './spamRowLayout';
import { useShowMore } from './useShowMore';

const PAGE = 10;

function Signal({ label, tone = 'muted' }: { label: string; tone?: 'muted' | 'warn' | 'ok' }) {
  const toneClass =
    tone === 'warn'
      ? 'bg-warning/15 text-warning'
      : tone === 'ok'
        ? 'bg-status-connected/15 text-status-connected'
        : 'bg-muted text-muted-foreground';
  return (
    <span className={`rounded px-1.5 py-0.5 text-micro uppercase tracking-wider ${toneClass}`}>
      {label}
    </span>
  );
}

function MessageRow({
  message,
  state,
  guard,
}: {
  message: SpamGuardMessage;
  state: SpamGuardState;
  guard: SpamGuardController;
}) {
  const t = useT();
  const now = Date.now() / 1000;
  const clock = useSpamTimeStyle() === 'clock';
  const block = message.matched
    ? state.block_list.find((b) => b.key === message.matched)
    : undefined;
  const disabled = guard.busy || !state.enabled;
  const caughtBy = block
    ? blockLabel(block, t) + (block.everyone ? ` (${t('spam_block_everyone')})` : '')
    : (message.matched ?? '');
  // A caught message can be caught for what it ends in, which nobody can see.
  const { body, marks, count } = splitTextEnd(message.text);
  const showEnd = Boolean(message.matched) && count > 0;
  const channel = state.settings.channels.find((c) => c.key === message.channel);
  // A channel without a stored name is shown by the start of its key.
  const channelName = channel?.name || message.channel.slice(0, 8);
  return (
    <li className={`rounded-md border border-border/60 p-3 ${ROW_GRID}`} data-testid="spam-message">
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm font-medium text-foreground">{message.sender}</span>
          {message.random && <Signal label={t('spam_signal_random')} tone="warn" />}
          {message.disguised && <Signal label={t('spam_signal_disguised')} tone="warn" />}
          {message.campaign !== null && <Signal label={t('spam_signal_campaign')} tone="warn" />}
          {message.known && <Signal label={t('spam_signal_known')} tone="ok" />}
          {message.exempt && <Signal label={t('spam_signal_exempt')} tone="ok" />}
          {message.malformed && <Signal label={t('spam_signal_malformed')} tone="warn" />}
          {message.duplicate && <Signal label={t('spam_signal_duplicate')} />}
          {message.spam && <Signal label={t('chat_spam_badge')} tone="warn" />}
          <span className="text-xs text-muted-foreground">
            {t(clock ? 'spam_message_meta_at' : 'spam_message_meta', {
              score: message.name_score,
              path: message.path.join(' > ') || t('spam_path_direct'),
              time: clock ? formatClockTime(message.ts) : formatDuration(now - message.ts, t),
            })}
          </span>
        </div>
        <div className="wrap-break-word text-compact text-foreground">
          {showEnd ? body : message.text}
          {showEnd && (
            <>
              <span aria-hidden="true" className="break-all text-warning">
                {marks}
              </span>{' '}
              <span className="text-xs text-warning">({t('spam_message_end', { count })})</span>
            </>
          )}
        </div>
        {message.matched && (
          <div className="text-xs text-muted-foreground">
            {channelName
              ? t('spam_message_caught_in', { block: caughtBy, channel: channelName })
              : t('spam_message_caught', { block: caughtBy })}
          </div>
        )}
      </div>
      <div className={ROW_ACTIONS}>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() =>
            void guard.action(
              'mark_spam',
              { text: message.text, channel: message.channel },
              message.message_id
            )
          }
        >
          {t('chat_mark_spam_action')}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() =>
            void guard.action(
              'not_spam',
              { sender: message.sender, matched: message.matched },
              message.message_id
            )
          }
        >
          {t('chat_not_spam_action')}
        </Button>
      </div>
    </li>
  );
}

export function SpamMessagesTab({
  state,
  guard,
}: {
  state: SpamGuardState;
  guard: SpamGuardController;
}) {
  const t = useT();
  const [order, setOrder] = useListOrder('spam-messages');
  const [activityOrder, setActivityOrder] = useListOrder('spam-activity');
  const now = Date.now() / 1000;
  // The server sends both lists newest first.
  const messages = inListOrder(state.messages, order);
  const activity = inListOrder(state.activity, activityOrder);
  const messageList = useShowMore(messages, PAGE);
  const campaignList = useShowMore(state.campaigns, PAGE);
  const activityList = useShowMore(activity, PAGE);

  return (
    <div className="space-y-5">
      <SpamListGroup
        id="messages"
        title={t('spam_messages_title')}
        count={state.messages.length}
        remaining={messageList.remaining}
        onShowMore={messageList.showMore}
        actions={
          state.messages.length > 0 && (
            <>
              <SpamTimeControl data-testid="spam-messages-time" />
              <ListOrderControl
                value={order}
                onChange={setOrder}
                data-testid="spam-messages-order"
              />
              <Button
                size="sm"
                variant="ghost"
                title={t('spam_messages_clear_hint')}
                disabled={guard.busy || !state.enabled}
                onClick={() => void guard.action('clear_messages')}
              >
                {t('spam_list_clear')}
              </Button>
            </>
          )
        }
      >
        <p className="text-compact text-muted-foreground">{t('spam_messages_desc')}</p>
        {state.messages.length === 0 ? (
          <p className="text-compact text-muted-foreground">{t('spam_messages_empty')}</p>
        ) : (
          <ul className={`space-y-2 ${ROW_LIST}`}>
            {messageList.shown.map((message) => (
              <MessageRow
                key={`${message.ts}-${message.message_id}-${message.sender}`}
                message={message}
                state={state}
                guard={guard}
              />
            ))}
          </ul>
        )}
      </SpamListGroup>

      {state.campaigns.length > 0 && (
        <SpamListGroup
          id="campaigns"
          title={t('spam_campaigns_title')}
          count={state.campaigns.length}
          remaining={campaignList.remaining}
          onShowMore={campaignList.showMore}
        >
          <ul className="space-y-2">
            {campaignList.shown.map((campaign) => (
              <li key={campaign.id} className="rounded-md border border-border/60 p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-compact text-foreground">
                    {t('spam_campaign_meta', {
                      senders: campaign.senders,
                      messages: campaign.messages,
                    })}
                  </span>
                  {campaign.confirmed && (
                    <Signal label={t('spam_campaign_confirmed')} tone="warn" />
                  )}
                  {campaign.strong && <Signal label={t('spam_campaign_strong')} tone="warn" />}
                </div>
                <div className="wrap-break-word text-compact text-muted-foreground">
                  {campaign.sample}
                </div>
              </li>
            ))}
          </ul>
        </SpamListGroup>
      )}

      <SpamListGroup
        id="activity"
        title={t('spam_activity_title')}
        count={state.activity.length}
        remaining={activityList.remaining}
        onShowMore={activityList.showMore}
        actions={
          state.activity.length > 1 && (
            <ListOrderControl
              value={activityOrder}
              onChange={setActivityOrder}
              data-testid="spam-activity-order"
            />
          )
        }
      >
        {state.activity.length === 0 ? (
          <p className="text-compact text-muted-foreground">{t('spam_activity_empty')}</p>
        ) : (
          <ul className="space-y-1 text-compact text-muted-foreground">
            {activityList.shown.map((entry, index) => (
              <li key={`${entry.ts}-${index}`} className="wrap-break-word">
                {t('spam_activity_line', {
                  time: formatDuration(now - entry.ts, t),
                  what: activityLabel(entry, t),
                })}
              </li>
            ))}
          </ul>
        )}
      </SpamListGroup>
    </div>
  );
}

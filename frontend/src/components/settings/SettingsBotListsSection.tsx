import { useEffect, useRef, useState } from 'react';

import { api } from '../../api';
import { useT } from '../../i18n';
import { useConfirm } from '../ui/confirm-dialog';
import type { AppSettings, AppSettingsUpdate, BotList, BotListsState } from '../../types';
import { botForwardStatusText } from '../../utils/botForwardStatus';
import { botListErrorText } from '../../utils/botListErrors';
import { loadBotLists, setBotListsState, useBotLists } from '../../utils/botLists';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { subscribeHostRepeaterEvents } from '../../utils/hostRepeaterEvents';
import { subscribeSpamGuardEvents } from '../../utils/spamGuardEvents';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { SpamListGroup } from '../spamGuard/SpamListGroup';
import { ROW_COMPACT, ROW_LIST } from '../spamGuard/spamRowLayout';
import { useShowMore } from '../spamGuard/useShowMore';
import { toast } from '../ui/sonner';
import { BotListDialog } from './BotListDialog';
import { BotListReviewDialog } from './BotListReviewDialog';
import { SubscribeBotListDialog } from './SubscribeBotListDialog';

/** Several Spam Guard or host repeater events in a burst become one reload. */
const STATUS_RELOAD_MS = 400;
/** Exception names shown before Show more. */
const EXCEPTIONS_PAGE = 50;

function hostOf(url: string | null): string {
  try {
    return new URL(url ?? '').host;
  } catch {
    return '';
  }
}

function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read'));
    reader.readAsText(file);
  });
}

/**
 * Bot lists, the Bot lists tab of the Spam Guard page: the Hide bots switch,
 * the lists with their Enabled and Block forwards switches, file import and
 * export, and the names that are never a bot.
 */
export function SettingsBotListsSection({
  appSettings,
  onSaveAppSettings,
}: {
  appSettings?: Pick<AppSettings, 'hide_bots'> | null;
  onSaveAppSettings?: (update: AppSettingsUpdate) => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  const state = useBotLists();
  const fileRef = useRef<HTMLInputElement>(null);
  const [newName, setNewName] = useState('');
  const [newException, setNewException] = useState('');
  const [openList, setOpenList] = useState<BotList | null>(null);
  const [subscribeOpen, setSubscribeOpen] = useState(false);
  const [review, setReview] = useState<{ list: BotList; mode: 'review' | 'enable' } | null>(null);
  // Subscriptions whose refresh is under way: a fetch can take up to 20 seconds.
  const [refreshing, setRefreshing] = useState<number[]>([]);

  useEffect(() => {
    void loadBotLists().catch((err) =>
      toast.error(t('common_action_failed'), {
        description: err instanceof Error ? err.message : undefined,
      })
    );
    // Load once; `t` is only for the error title.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The status of Block forwards depends on Spam Guard and on the host repeater
  // being armed; follow both. A burst of events becomes one reload.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const reload = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void loadBotLists().catch(() => undefined), STATUS_RELOAD_MS);
    };
    const offSpamGuard = subscribeSpamGuardEvents(reload);
    const offHostRepeater = subscribeHostRepeaterEvents(reload);
    return () => {
      offSpamGuard();
      offHostRepeater();
      if (timer) clearTimeout(timer);
    };
  }, []);

  const run = async (call: () => Promise<BotListsState>) => {
    try {
      setBotListsState(await call());
      return true;
    } catch (err) {
      toast.error(botListErrorText(t, err instanceof Error ? err.message : String(err)));
      return false;
    }
  };

  const lists = state?.lists ?? [];
  const exceptions = state?.exceptions ?? [];
  const exceptionList = useShowMore(exceptions, EXCEPTIONS_PAGE);
  const sourceLabel = (list: BotList) =>
    list.source === 'shipped'
      ? t('settings_bot_lists_source_shipped')
      : list.source === 'url'
        ? t('settings_bot_lists_source_url')
        : t('settings_bot_lists_source_local');

  // Host only: the full address can carry a token in its query.
  const subscriptionLine = (list: BotList) => {
    const host = hostOf(list.url);
    return list.fetched_at
      ? t('settings_bot_lists_last_refresh', {
          host,
          date: formatDateTime(new Date(list.fetched_at * 1000), {
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
          }),
        })
      : t('settings_bot_lists_never_refreshed', { host });
  };

  const refresh = async (id: number) => {
    if (refreshing.includes(id)) return;
    setRefreshing((ids) => [...ids, id]);
    try {
      await run(() => api.refreshBotList(id));
    } finally {
      setRefreshing((ids) => ids.filter((other) => other !== id));
    }
  };

  const createList = async () => {
    const name = newName.trim();
    if (!name) return;
    if (await run(() => api.createBotList(name))) setNewName('');
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    await run(async () => api.importBotList(await readText(file)));
    if (fileRef.current) fileRef.current.value = '';
  };

  const addException = async () => {
    const name = newException.trim();
    if (!name || exceptions.includes(name)) return;
    if (await run(() => api.setBotListExceptions([...exceptions, name]))) setNewException('');
  };

  return (
    <div className="space-y-3 rounded-md border border-border/60 p-3">
      <div className="text-sm font-semibold">{t('settings_bot_lists_heading')}</div>
      <p className="text-compact text-muted-foreground">{t('settings_bot_lists_desc')}</p>
      <p className="text-compact text-muted-foreground">{t('settings_bot_lists_block_help')}</p>

      <div className="flex items-start gap-3">
        <Checkbox
          id="bot-lists-hide"
          checked={appSettings?.hide_bots ?? false}
          onCheckedChange={(checked) => onSaveAppSettings?.({ hide_bots: checked === true })}
          className="mt-0.5"
        />
        <div className="space-y-1">
          <Label htmlFor="bot-lists-hide">{t('settings_bot_lists_hide_label')}</Label>
          <p className="text-compact text-muted-foreground">{t('settings_bot_lists_hide_desc')}</p>
        </div>
      </div>

      {lists.length === 0 ? (
        <p className="text-sm italic text-muted-foreground">{t('settings_bot_lists_none')}</p>
      ) : (
        <div className={`space-y-2 ${ROW_LIST}`}>
          {lists.map((list) => (
            <div
              key={list.id}
              data-testid="bot-list-row"
              className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded border border-border/40 p-2 @lg:grid-cols-[auto_minmax(10rem,1fr)_auto]"
            >
              <Checkbox
                checked={list.enabled}
                aria-label={t('settings_bot_lists_enabled_label', { name: list.name })}
                onCheckedChange={(checked) =>
                  void run(() => api.updateBotList(list.id, { enabled: checked === true }))
                }
              />
              <div className="min-w-0">
                <div className="wrap-break-word text-sm">{list.name}</div>
                <div className="text-xs text-muted-foreground">
                  <span>{sourceLabel(list)}</span>
                  {' · '}
                  <span>{t('settings_bot_lists_entry_count', { count: list.entry_count })}</span>
                </div>
                {list.source === 'url' && (
                  <div className="truncate text-xs text-muted-foreground">
                    {subscriptionLine(list)}
                  </div>
                )}
                {list.last_error && (
                  <div className="text-xs text-destructive">
                    {t('settings_bot_lists_error', {
                      error: botListErrorText(t, list.last_error),
                    })}
                  </div>
                )}
                {list.enabled && list.block_forward && state && (
                  <div className="text-xs text-muted-foreground" data-testid="bot-forward-status">
                    {botForwardStatusText(t, state.forward)}
                  </div>
                )}
                {list.review_count > 0 && (
                  <Button
                    variant="link"
                    size="inline"
                    type="button"
                    className="text-xs underline underline-offset-2"
                    aria-label={t('settings_bot_lists_review_aria', {
                      count: list.review_count,
                      name: list.name,
                    })}
                    onClick={() => setReview({ list, mode: 'review' })}
                  >
                    {t('settings_bot_lists_review_count', { count: list.review_count })}
                  </Button>
                )}
              </div>
              {/* The switch and buttons: under the name, or in a column on the right. */}
              <div className="col-start-2 flex flex-wrap items-center gap-2 @lg:col-start-3 @lg:justify-end">
                <label className="flex items-center gap-1.5 text-xs">
                  <Checkbox
                    checked={list.block_forward}
                    // Offered on an enabled list; one that is on can always be switched off.
                    disabled={!list.enabled && !list.block_forward}
                    aria-label={t('settings_bot_lists_block_aria', { name: list.name })}
                    onCheckedChange={(checked) => {
                      // A subscription's names come from someone else: show them first.
                      if (checked === true && list.source === 'url') {
                        setReview({ list, mode: 'enable' });
                        return;
                      }
                      void run(() =>
                        api.updateBotList(list.id, { block_forward: checked === true })
                      );
                    }}
                  />
                  {t('settings_bot_lists_block_label')}
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="px-3"
                  onClick={() => setOpenList(list)}
                >
                  {t('settings_bot_lists_entries_button')}
                </Button>
                {list.source === 'url' && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="px-3"
                    disabled={refreshing.includes(list.id)}
                    onClick={() => void refresh(list.id)}
                  >
                    {refreshing.includes(list.id)
                      ? t('settings_bot_lists_refreshing')
                      : t('settings_bot_lists_refresh_button')}
                  </Button>
                )}
                <Button asChild variant="ghost" size="xs" className="px-3">
                  <a href={api.botListExportUrl(list.id)} download>
                    {t('settings_bot_lists_export_button')}
                  </a>
                </Button>
                {list.source !== 'shipped' && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="px-3"
                    onClick={async () => {
                      const ok = await confirm({
                        description: t('settings_bot_lists_delete_confirm', { name: list.name }),
                        confirmLabel: t('common_delete'),
                        destructive: true,
                      });
                      if (ok) void run(() => api.deleteBotList(list.id));
                    }}
                  >
                    {t('settings_bot_lists_delete_button')}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label={t('settings_bot_lists_new_placeholder')}
          className="h-8 max-w-56"
          placeholder={t('settings_bot_lists_new_placeholder')}
          value={newName}
          maxLength={128}
          onChange={(event) => setNewName(event.target.value)}
        />
        <Button type="button" variant="outline" size="sm" onClick={() => void createList()}>
          {t('settings_bot_lists_new_button')}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
          {t('settings_bot_lists_import_button')}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setSubscribeOpen(true)}>
          {t('settings_bot_lists_subscribe_button')}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(event) => void importFile(event.target.files?.[0])}
        />
      </div>

      <SpamListGroup
        id="bot-exceptions"
        title={t('settings_bot_lists_exceptions_heading')}
        count={exceptions.length}
        level="h4"
        remaining={exceptionList.remaining}
        onShowMore={exceptionList.showMore}
        testId="bot-exceptions"
      >
        <p className="text-compact text-muted-foreground">
          {t('settings_bot_lists_exceptions_desc')}
        </p>
        {exceptionList.shown.map((name) => (
          <div key={name} className={ROW_COMPACT}>
            <span className="min-w-0 wrap-break-word text-sm">{name}</span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="px-3"
              aria-label={t('settings_bot_lists_exception_remove', { name })}
              onClick={() =>
                void run(() => api.setBotListExceptions(exceptions.filter((n) => n !== name)))
              }
            >
              ×
            </Button>
          </div>
        ))}
        <div className="flex items-center gap-2">
          <Input
            aria-label={t('settings_bot_lists_exception_placeholder')}
            className="h-8 max-w-56"
            placeholder={t('settings_bot_lists_exception_placeholder')}
            value={newException}
            maxLength={128}
            onChange={(event) => setNewException(event.target.value)}
          />
          <Button type="button" variant="outline" size="sm" onClick={() => void addException()}>
            {t('settings_bot_lists_exception_add')}
          </Button>
        </div>
      </SpamListGroup>

      <BotListDialog list={openList} onClose={() => setOpenList(null)} />
      <SubscribeBotListDialog open={subscribeOpen} onClose={() => setSubscribeOpen(false)} />
      <BotListReviewDialog
        // A dialog of its own per list and purpose: nothing of the one before is shown.
        key={review ? `${review.list.id}:${review.mode}` : 'closed'}
        list={review?.list ?? null}
        mode={review?.mode ?? 'review'}
        onClose={() => setReview(null)}
      />
    </div>
  );
}

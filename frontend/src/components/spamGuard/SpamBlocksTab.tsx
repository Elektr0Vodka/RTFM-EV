import { useState } from 'react';

import type { SpamGuardController } from '../../hooks/useSpamGuard';
import { useT } from '../../i18n';
import type { SpamBlock, SpamGuardHopMatch, SpamGuardState } from '../../types';
import { Button } from '../ui/button';
import { blockLabel, formatExpiry, reasonLabel } from './spamGuardText';
import { TAB_TUNABLES } from './spamGuardTunables';
import { SpamTunableList } from './SpamTunableList';
import type { SpamSettingsForm } from './useSpamSettingsForm';
import { Select } from '../ui/select';
import { Checkbox } from '../ui/checkbox';

const PAGE = 10;

function channelName(state: SpamGuardState, key: string | null): string {
  if (!key) return '';
  return state.settings.channels.find((c) => c.key === key)?.name ?? key.slice(0, 8);
}

function BlockRow({
  block,
  state,
  guard,
}: {
  block: SpamBlock;
  state: SpamGuardState;
  guard: SpamGuardController;
}) {
  const t = useT();
  const now = Date.now() / 1000;
  const modes: SpamGuardHopMatch[] =
    state.backend === 'host'
      ? ['contains_known', 'exact_paths', 'contains', 'starts_at']
      : ['contains_known', 'exact_paths', 'contains'];
  return (
    <li className="space-y-1.5 rounded-md border border-border/60 p-3" data-testid="spam-block">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="wrap-break-word text-sm font-medium text-foreground">
            {blockLabel(block, t)}
          </div>
          <div className="text-compact text-muted-foreground">
            {reasonLabel(block, t)}
            {block.channel ? ` | ${channelName(state, block.channel)}` : ''}
          </div>
          <div className="text-xs text-muted-foreground">
            {t('spam_block_meta', { hits: block.hits, expiry: formatExpiry(block, now, t) })}
            {block.gated ? ` | ${t('spam_block_gated')}` : ''}
            {block.observe ? ` | ${t('spam_block_observing')}` : ''}
          </div>
        </div>
        <div className="flex flex-wrap gap-1">
          <Button
            size="sm"
            variant="outline"
            disabled={guard.busy}
            onClick={() => void guard.action('extend', { key: block.key, seconds: 3600 })}
          >
            {t('spam_block_extend')}
          </Button>
          {!block.week_at_most && (
            <Button
              size="sm"
              variant="outline"
              disabled={guard.busy}
              onClick={() => void guard.action('extend', { key: block.key, permanent: true })}
            >
              {t('spam_block_keep')}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={guard.busy}
            aria-pressed={block.observe}
            onClick={() =>
              void guard.action('block_action', { key: block.key, observe: !block.observe })
            }
          >
            {t(block.observe ? 'spam_block_enforce' : 'spam_block_observe')}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={guard.busy}
            onClick={() =>
              void guard.action(
                block.kind === 'lockdown' ? 'lockdown' : 'unblock',
                block.kind === 'lockdown' ? { minutes: 0 } : { key: block.key }
              )
            }
          >
            {t('spam_block_remove')}
          </Button>
        </div>
      </div>
      {block.kind === 'hop' && (
        <label className="flex flex-wrap items-center gap-2 text-compact text-muted-foreground">
          {t('spam_set_hop_match_mode_label')}
          <Select
            fieldSize="xs"
            className="text-foreground text-compact w-auto"
            value={block.match ?? ''}
            disabled={guard.busy}
            onChange={(e) =>
              void guard.action('hop_mode', { key: block.key, match: e.target.value || null })
            }
          >
            <option value="">{t('spam_hop_mode_default')}</option>
            {modes.map((mode) => (
              <option key={mode} value={mode}>
                {t(`spam_choice_hop_match_mode_${mode}`)}
              </option>
            ))}
          </Select>
        </label>
      )}
      {block.kind === 'hop' && block.paths.length > 0 && (
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {block.paths.map((path) => (
            <li key={path} className="flex items-center gap-2">
              <code>{path.split('>').join(' > ')}</code>
              <Button
                variant="link"
                size="inline"
                type="button"
                className="underline hover:text-foreground text-current"
                disabled={guard.busy}
                onClick={() => void guard.action('forget_path', { key: block.key, path })}
              >
                {t('spam_block_forget_path')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {block.kind === 'suffix' && (
        <div className="text-xs text-muted-foreground">
          {t('spam_block_allowed_origins', {
            hops: (block.allowed_origins ?? []).join(', ') || '-',
          })}
        </div>
      )}
    </li>
  );
}

/** Active blocks, with the limit on how many rules are made at once. */
export function SpamBlocksTab({
  state,
  guard,
  form,
}: {
  state: SpamGuardState;
  guard: SpamGuardController;
  form: SpamSettingsForm;
}) {
  const t = useT();
  const [shown, setShown] = useState(PAGE);
  // Duplicate suppression makes a short-lived block for nearly every long
  // message; they are routine, so they stay out of the list unless asked for.
  const [showDuplicates, setShowDuplicates] = useState(false);
  const duplicates = state.block_list.filter((b) => b.source === 'dedupe').length;
  const listed = state.block_list.filter((b) => showDuplicates || b.source !== 'dedupe');
  const disabled = guard.busy || !state.enabled;

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">
            {t('spam_blocks_title', { count: state.block_list.length - duplicates })}
          </h3>
          {state.block_list.some((b) => b.source !== 'manual') && (
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => void guard.action('clear_auto')}
            >
              {t('spam_blocks_clear_auto')}
            </Button>
          )}
        </div>
        {duplicates > 0 && (
          <label className="flex cursor-pointer items-center gap-2 text-compact text-muted-foreground">
            <Checkbox
              checked={showDuplicates}
              onChange={(e) => setShowDuplicates(e.target.checked)}
            />
            {t('spam_blocks_show_duplicates', { count: duplicates })}
          </label>
        )}
        {listed.length === 0 ? (
          <p className="text-compact text-muted-foreground">{t('spam_blocks_empty')}</p>
        ) : (
          <ul className="space-y-2">
            {listed.slice(0, shown).map((block) => (
              <BlockRow key={block.key} block={block} state={state} guard={guard} />
            ))}
          </ul>
        )}
        {listed.length > shown && (
          <Button size="sm" variant="ghost" onClick={() => setShown((n) => n + PAGE)}>
            {t('spam_show_more')}
          </Button>
        )}
      </section>

      <SpamTunableList
        specs={TAB_TUNABLES.blocks}
        tab="blocks"
        form={form}
        backend={state.backend}
      />
    </div>
  );
}

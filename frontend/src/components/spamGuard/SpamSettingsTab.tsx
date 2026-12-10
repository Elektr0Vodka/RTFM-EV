import { useState } from 'react';

import { api } from '../../api';
import type { SpamGuardController } from '../../hooks/useSpamGuard';
import { useT } from '../../i18n';
import { useConfirm } from '../ui/confirm-dialog';
import type { SpamGuardRules, SpamGuardState } from '../../types';
import { rulesForDisplay } from '../../utils/spamRulesDisplay';
import { Button } from '../ui/button';
import { toast } from '../ui/sonner';
import { BotForwardStatusLine } from './BotForwardStatusLine';
import { SpamEvidenceSection } from './SpamEvidenceSection';
import { TAB_TUNABLES } from './spamGuardTunables';
import { SpamProfilesCard } from './SpamProfilesCard';
import { SpamTunableList } from './SpamTunableList';
import type { SpamSettingsForm } from './useSpamSettingsForm';

/**
 * What is left once every protection function has a tab of its own:
 * profiles, the evidence log, the rules preview and the resets.
 */
export function SpamSettingsTab({
  state,
  guard,
  form,
}: {
  state: SpamGuardState;
  guard: SpamGuardController;
  form: SpamSettingsForm;
}) {
  const t = useT();
  const confirm = useConfirm();
  const [rules, setRules] = useState<SpamGuardRules | null>(null);
  const disabled = guard.busy || !state.enabled;

  const resetLearned = async () => {
    const ok = await confirm({ description: t('spam_reset_learned_confirm'), destructive: true });
    if (ok) void guard.action('reset_learned');
  };

  const resetSettings = async () => {
    const ok = await confirm({
      description: t('spam_reset_settings_confirm'),
      destructive: true,
    });
    if (!ok) return;
    // The form follows the server again once there are no local edits.
    if (await guard.action('reset_settings')) form.markClean();
  };

  const showRules = async () => {
    try {
      setRules(await api.getSpamGuardRules(true));
    } catch (err) {
      toast.error(t('common_action_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <div className="space-y-6">
      <BotForwardStatusLine forward={state.bot_forward} />
      <SpamProfilesCard
        version={state.version}
        enabled={state.enabled}
        busy={guard.busy}
        formDirty={form.dirty}
        onApplied={() => void guard.reload()}
      />
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-foreground">{t('spam_group_evidence')}</h3>
        <SpamTunableList
          specs={TAB_TUNABLES.settings}
          tab="settings"
          form={form}
          backend={state.backend}
        />
      </section>

      <SpamEvidenceSection draft={form.draft} />

      <section className="space-y-2 rounded-md border border-border/60 p-3">
        <h3 className="text-sm font-semibold text-foreground">{t('spam_rules_title')}</h3>
        <p className="text-compact text-muted-foreground">{t('spam_rules_desc')}</p>
        <Button size="sm" variant="outline" onClick={() => void showRules()}>
          {t('spam_rules_show')}
        </Button>
        {rules && (
          <>
            <p className="text-compact text-muted-foreground">
              {t('spam_rules_count', {
                before: rules.before.length,
                after: rules.after.length,
                known: rules.known_senders.length,
              })}
              {rules.truncated ? ` ${t('spam_rules_truncated')}` : ''}
            </p>
            <pre className="max-h-80 overflow-auto rounded bg-muted p-2 text-tiny">
              {JSON.stringify(
                rulesForDisplay([...rules.before, ...rules.after], (count) =>
                  t('spam_rules_same_names', { count })
                ),
                null,
                2
              )}
            </pre>
          </>
        )}
      </section>

      <section className="space-y-3 rounded-md border border-destructive/40 p-3">
        <h3 className="text-sm font-semibold text-foreground">{t('spam_reset_title')}</h3>
        <p className="text-compact text-muted-foreground">{t('spam_reset_desc')}</p>
        <div className="space-y-1">
          <Button size="sm" variant="destructive" disabled={disabled} onClick={resetLearned}>
            {t('spam_reset_learned')}
          </Button>
          <p className="text-compact text-muted-foreground">{t('spam_reset_learned_help')}</p>
        </div>
        <div className="space-y-1">
          <Button
            size="sm"
            variant="destructive"
            disabled={disabled}
            onClick={() => void resetSettings()}
          >
            {t('spam_reset_settings')}
          </Button>
          <p className="text-compact text-muted-foreground">{t('spam_reset_settings_help')}</p>
        </div>
      </section>
    </div>
  );
}

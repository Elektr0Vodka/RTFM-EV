import { useEffect, useState } from 'react';

import { api } from '../api';
import { BUDDY_PREFS_CHANGE_EVENT } from '../buddy/buddyPrefs';
import { useT } from '../i18n';
import { followMadeThemes } from '../lib/themes/madeThemeSync';
import {
  answerFollowQuestion,
  isQuestionOpen,
  onFollowQuestion,
  onSharedChange,
  onSharedSaveError,
  setSharedSaver,
} from '../utils/sharedSettings';
import { ConfirmDialog } from './ui/confirm-dialog';
import { toast } from './ui/sonner';

/** Wait for the last step of a slider before asking. */
const ASK_AFTER_MS = 700;

/**
 * Connects the shared settings (utils/sharedSettings.ts) to the server and the
 * user. Mounted once by main.tsx, in the main window only: saves what changes,
 * says so when that fails, and asks an upgraded browser once whether it should
 * follow the shared settings from now on. Also keeps the themes somebody made
 * up to date with the server.
 */
export function SharedSettingsHost() {
  const t = useT();
  const [asking, setAsking] = useState(false);

  useEffect(followMadeThemes, []);

  useEffect(() => {
    setSharedSaver(api.updateSettings);
    return () => setSharedSaver(null);
  }, []);

  useEffect(
    () =>
      onSharedSaveError((error) =>
        toast.error(t('settings_save_failed'), {
          description: error instanceof Error ? error.message : t('error_unknown'),
        })
      ),
    [t]
  );

  // The buddy listens to its own event, also for what changes in this window.
  useEffect(
    () =>
      onSharedChange((ids) => {
        if (ids.includes('buddy')) window.dispatchEvent(new Event(BUDDY_PREFS_CHANGE_EVENT));
      }),
    []
  );

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onFollowQuestion(() => {
      clearTimeout(timer);
      timer = setTimeout(() => setAsking(isQuestionOpen()), ASK_AFTER_MS);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);

  const answer = (follow: boolean) => {
    setAsking(false);
    answerFollowQuestion(follow);
  };

  return (
    <ConfirmDialog
      open={asking}
      title={t('shared_settings_ask_title')}
      description={t('shared_settings_ask_text')}
      confirmLabel={t('shared_settings_ask_follow')}
      cancelLabel={t('shared_settings_ask_keep')}
      onConfirm={() => answer(true)}
      onCancel={() => answer(false)}
    />
  );
}

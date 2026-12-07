import { useEffect, useState } from 'react';

import type { SpamGuardController } from '../../hooks/useSpamGuard';
import type { SpamGuardSettings, SpamGuardState, SpamGuardTunables } from '../../types';
import type { TunableKey } from './spamGuardTunables';

export type TunableValue = SpamGuardTunables[TunableKey];

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export interface SpamSettingsForm {
  /** The settings as edited, saved together with one Save. */
  draft: SpamGuardSettings;
  dirty: boolean;
  /** Controls are off while a request runs or Spam Guard is switched off. */
  disabled: boolean;
  /** The value without an override: the sensitivity preset, else the default. */
  baseline: (key: TunableKey) => TunableValue;
  valueOf: (key: TunableKey) => TunableValue;
  setTunable: (key: TunableKey, value: TunableValue) => void;
  /** Any other edit to the draft (the protected channels). */
  edit: (change: (prev: SpamGuardSettings) => SpamGuardSettings) => void;
  save: () => Promise<void>;
  discard: () => void;
  /** Follow the server again (after a reset of the settings). */
  markClean: () => void;
}

/**
 * The Spam Guard settings form. Its fields are spread over several tabs, so
 * the draft lives with the page: an edit survives a switch to another tab and
 * one Save stores every tab's edits together.
 */
export function useSpamSettingsForm(
  state: SpamGuardState,
  guard: SpamGuardController
): SpamSettingsForm {
  const [draft, setDraft] = useState<SpamGuardSettings>(state.settings);
  const [dirty, setDirty] = useState(false);

  // Follow the server while there are no local edits. With edits, keep them but
  // take over the exception lists: those are changed by actions, not this form.
  // `dirty` is a trigger too: a save or reset clears it after the server's
  // answer may already have been rendered, and the form has to follow then.
  useEffect(() => {
    setDraft((prev) =>
      dirty
        ? {
            ...prev,
            allow_hops: state.settings.allow_hops,
            allow_senders: state.settings.allow_senders,
            allow_texts: state.settings.allow_texts,
            deny_senders: state.settings.deny_senders,
            trust_contacts: state.settings.trust_contacts,
            trust_allow_senders: state.settings.trust_allow_senders,
          }
        : state.settings
    );
  }, [state.settings, dirty]);

  const preset = state.presets[draft.sensitivity] ?? {};
  const baseline = (key: TunableKey): TunableValue =>
    (preset[key] ?? state.defaults[key]) as TunableValue;
  const valueOf = (key: TunableKey): TunableValue =>
    (draft.overrides[key] ?? baseline(key)) as TunableValue;

  const setTunable = (key: TunableKey, value: TunableValue) => {
    setDirty(true);
    setDraft((prev) => {
      const overrides = { ...prev.overrides } as Record<string, unknown>;
      if (sameValue(value, baseline(key))) delete overrides[key];
      else overrides[key] = value;
      return { ...prev, overrides: overrides as Partial<SpamGuardTunables> };
    });
  };

  const edit = (change: (prev: SpamGuardSettings) => SpamGuardSettings) => {
    setDirty(true);
    setDraft(change);
  };

  const save = async () => {
    if (await guard.save(draft)) setDirty(false);
  };

  const discard = () => {
    setDraft(state.settings);
    setDirty(false);
  };

  return {
    draft,
    dirty,
    disabled: guard.busy || !state.enabled,
    baseline,
    valueOf,
    setTunable,
    edit,
    save,
    discard,
    markClean: () => setDirty(false),
  };
}

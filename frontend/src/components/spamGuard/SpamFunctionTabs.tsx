import type { SpamGuardController } from '../../hooks/useSpamGuard';
import type { Contact, SpamGuardState } from '../../types';
import { TAB_TUNABLES } from './spamGuardTunables';
import { SpamHeldSection } from './SpamHeldSection';
import { SpamManualHopBlock, SpamManualTextBlock } from './SpamManualBlocks';
import { SpamPatternBlock } from './SpamPatternBlock';
import { SpamTunableList } from './SpamTunableList';
import type { SpamSettingsForm } from './useSpamSettingsForm';

interface TabProps {
  state: SpamGuardState;
  guard: SpamGuardController;
  form: SpamSettingsForm;
}

/** Blocking by source repeater: a hand-made block, its settings and timings, held messages. */
export function SpamRepeaterTab({
  state,
  guard,
  form,
  contacts,
}: TabProps & { contacts: Contact[] }) {
  return (
    <div className="space-y-5">
      <SpamManualHopBlock state={state} guard={guard} contacts={contacts} />
      <SpamTunableList
        specs={TAB_TUNABLES.repeater}
        tab="repeater"
        form={form}
        backend={state.backend}
      />
      <SpamHeldSection state={state} guard={guard} />
    </div>
  );
}

/** Blocking by message text: the hand-made blocks, then its settings and timings. */
export function SpamTextTab({ state, guard, form }: TabProps) {
  return (
    <div className="space-y-5">
      <SpamManualTextBlock state={state} guard={guard} />
      <SpamPatternBlock state={state} guard={guard} />
      <SpamTunableList specs={TAB_TUNABLES.text} tab="text" form={form} backend={state.backend} />
    </div>
  );
}

/** Duplicate suppression and the repeat guard. */
export function SpamDuplicatesTab({ state, form }: Omit<TabProps, 'guard'>) {
  return (
    <SpamTunableList
      specs={TAB_TUNABLES.duplicates}
      tab="duplicates"
      form={form}
      backend={state.backend}
    />
  );
}

/** How a made-up sender name is recognised. */
export function SpamNamesTab({ state, form }: Omit<TabProps, 'guard'>) {
  return (
    <SpamTunableList specs={TAB_TUNABLES.names} tab="names" form={form} backend={state.backend} />
  );
}

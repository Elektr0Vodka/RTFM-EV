// Test helper: one form that reports unsaved edits, and a "leave" button that
// goes through the same guard the settings navigation uses.
import {
  useSettingsLeaveGuard,
  useSettingsUnsaved,
} from '../components/settings/settingsUnsavedGuard';

export function SettingsAppShellGuardProbe({
  dirty,
  onLeave,
}: {
  dirty: boolean;
  onLeave: () => void;
}) {
  useSettingsUnsaved('probe', dirty);
  const leaveGuard = useSettingsLeaveGuard();
  return (
    <button
      type="button"
      onClick={() => {
        void leaveGuard().then((ok) => {
          if (ok) onLeave();
        });
      }}
    >
      leave
    </button>
  );
}

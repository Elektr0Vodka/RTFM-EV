import { useCallback } from 'react';

/** Block or unblock a key or name, then reload what the block list hides. */
export function useBlockToggles(
  handleToggleBlockedKey: (key: string) => Promise<void>,
  handleToggleBlockedName: (name: string) => Promise<void>,
  handleVisibilityPolicyChanged: () => void
) {
  const handleBlockKey = useCallback(
    async (key: string) => {
      await handleToggleBlockedKey(key);
      handleVisibilityPolicyChanged();
    },
    [handleToggleBlockedKey, handleVisibilityPolicyChanged]
  );

  const handleBlockName = useCallback(
    async (name: string) => {
      await handleToggleBlockedName(name);
      handleVisibilityPolicyChanged();
    },
    [handleToggleBlockedName, handleVisibilityPolicyChanged]
  );

  return { handleBlockKey, handleBlockName };
}

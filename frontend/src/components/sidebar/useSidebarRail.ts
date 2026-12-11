import { useCallback, useEffect, useState } from 'react';

import { SIDEBAR_DRAWER_QUERY, useIsSidebarAutoRail } from '../../map/controls/breakpoints';
import { useRailToolsMode } from '../../utils/railToolsPreference';
import { loadRailPreference, saveRailCollapsed } from '../../utils/sidebarLayout';
import { isSidebarToggleShortcut } from '../../utils/sidebarShortcut';

/** Whether the sidebar is the collapsed rail, and the ways to switch that. */
export function useSidebarRail(forceExpanded: boolean) {
  // Rail: the user's explicit choice (persisted) wins; without one, tablet
  // widths start as the rail and wider screens expanded.
  const [railPreference, setRailPreference] = useState<boolean | null>(loadRailPreference);
  const autoRail = useIsSidebarAutoRail();
  const railCollapsed = railPreference ?? autoRail;
  const railToolsMode = useRailToolsMode();
  const isRail = railCollapsed && !forceExpanded;

  const toggleRail = useCallback(() => {
    const next = !railCollapsed;
    setRailPreference(next);
    saveRailCollapsed(next);
  }, [railCollapsed]);

  // `[` toggles the rail (see sidebarShortcut). Only the fixed sidebar listens:
  // the phone drawer instance is forceExpanded, and the fixed one is hidden
  // below the drawer breakpoint.
  useEffect(() => {
    if (forceExpanded) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isSidebarToggleShortcut(event)) return;
      if (window.matchMedia?.(SIDEBAR_DRAWER_QUERY).matches) return;
      event.preventDefault();
      toggleRail();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [forceExpanded, toggleRail]);

  // Back to no explicit choice: the width decides again.
  const resetRail = () => setRailPreference(null);

  return { isRail, railToolsMode, toggleRail, resetRail };
}

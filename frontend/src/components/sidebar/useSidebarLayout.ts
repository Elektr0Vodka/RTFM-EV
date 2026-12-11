import { useEffect, useState } from 'react';

import type { FavoriteSortOrder, SidebarFavoriteSortOrders } from '../../types';
import { NAV_GROUPS, type NavGroupId } from '../../navigation/pageRegistry';
import {
  ALL_FAVORITE_GROUP_KEYS,
  ALL_TOOL_KEYS,
  loadToolGroupCollapsed,
  replaceShownGroupOrder,
  resetSidebarLayout,
  resolveFavoriteSortOrders,
  resolveFavoritesOrder,
  resolveHidden,
  resolveSectionOrder,
  resolveToolGroupOrder,
  resolveToolOrder,
  saveToolGroupCollapsed,
  serializeToolOrder,
  type FavoriteGroupKey,
  type SidebarHidden,
  type SidebarSectionKey,
  type SidebarToolKey,
} from '../../utils/sidebarLayout';
import type { SidebarProps } from './sidebarTypes';

interface UseSidebarLayoutArgs {
  /** Ids of the contact groups, each a section of its own. */
  groupIds: string[];
  sidebarSectionOrder: string[];
  sidebarToolOrder: string[];
  sidebarFavoritesOrder: string[];
  sidebarFavoriteSortOrders: SidebarProps['sidebarFavoriteSortOrders'];
  sidebarHidden: SidebarProps['sidebarHidden'];
  onSaveSidebarOrder: SidebarProps['onSaveSidebarOrder'];
}

/**
 * Layout customisation: section, tool, tool group and favorites order, the sort
 * of each favorites group and the hidden entries. All server-persisted (see App
 * -> appSettings); which tool groups are folded stays client-local.
 */
export function useSidebarLayout({
  groupIds,
  sidebarSectionOrder,
  sidebarToolOrder,
  sidebarFavoritesOrder,
  sidebarFavoriteSortOrders,
  sidebarHidden,
  onSaveSidebarOrder,
}: UseSidebarLayoutArgs) {
  const [toolOrder, setToolOrder] = useState<SidebarToolKey[]>(() =>
    resolveToolOrder(sidebarToolOrder)
  );
  const [toolGroupOrder, setToolGroupOrder] = useState<NavGroupId[]>(() =>
    resolveToolGroupOrder(sidebarToolOrder)
  );
  const [sectionOrder, setSectionOrder] = useState<SidebarSectionKey[]>(() =>
    resolveSectionOrder(sidebarSectionOrder, groupIds)
  );
  const [favoritesOrder, setFavoritesOrder] = useState<FavoriteGroupKey[]>(() =>
    resolveFavoritesOrder(sidebarFavoritesOrder)
  );
  const [favoriteSortOrders, setFavoriteSortOrders] = useState<SidebarFavoriteSortOrders>(() =>
    resolveFavoriteSortOrders(sidebarFavoriteSortOrders)
  );
  const [hidden, setHidden] = useState<SidebarHidden>(() => resolveHidden(sidebarHidden));
  const [toolGroupCollapsed, setToolGroupCollapsed] =
    useState<Record<string, boolean>>(loadToolGroupCollapsed);
  const toggleToolGroup = (group: NavGroupId) =>
    setToolGroupCollapsed((prev) => {
      const next = { ...prev, [group]: !prev[group] };
      saveToolGroupCollapsed(next);
      return next;
    });

  // Re-sync local order state when the server value (or the set of groups)
  // changes, e.g. after fetch, a PATCH round-trip, or a group being created or
  // deleted. JSON compare avoids clobbering an identical value.
  useEffect(() => {
    setSectionOrder((prev) => {
      const next = resolveSectionOrder(sidebarSectionOrder, groupIds);
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sidebarSectionOrder, groupIds.join(',')]);
  useEffect(() => {
    setToolOrder((prev) => {
      const next = resolveToolOrder(sidebarToolOrder);
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
    setToolGroupOrder((prev) => {
      const next = resolveToolGroupOrder(sidebarToolOrder);
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
  }, [sidebarToolOrder]);
  useEffect(() => {
    setFavoritesOrder((prev) => {
      const next = resolveFavoritesOrder(sidebarFavoritesOrder);
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
  }, [sidebarFavoritesOrder]);
  useEffect(() => {
    setFavoriteSortOrders((prev) => {
      const next = resolveFavoriteSortOrders(sidebarFavoriteSortOrders);
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
  }, [sidebarFavoriteSortOrders]);
  useEffect(() => {
    setHidden((prev) => {
      const next = resolveHidden(sidebarHidden);
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
  }, [sidebarHidden]);

  const handleReorderSections = (next: SidebarSectionKey[]) => {
    setSectionOrder(next);
    void onSaveSidebarOrder?.({ sidebar_section_order: next });
  };
  const handleReorderTools = (next: SidebarToolKey[]) => {
    setToolOrder(next);
    void onSaveSidebarOrder?.({ sidebar_tool_order: serializeToolOrder(next, toolGroupOrder) });
  };
  // Groups move as whole blocks; their order is stored in the same list.
  const handleReorderToolGroups = (shownOrder: NavGroupId[]) => {
    const next = replaceShownGroupOrder(toolGroupOrder, shownOrder);
    setToolGroupOrder(next);
    void onSaveSidebarOrder?.({ sidebar_tool_order: serializeToolOrder(toolOrder, next) });
  };
  const handleReorderFavoriteGroups = (next: FavoriteGroupKey[]) => {
    setFavoritesOrder(next);
    void onSaveSidebarOrder?.({ sidebar_favorites_order: next });
  };
  const handleFavoriteGroupSortToggle = (group: FavoriteGroupKey) => {
    const nextOrder: FavoriteSortOrder = favoriteSortOrders[group] === 'alpha' ? 'recent' : 'alpha';
    const next = { ...favoriteSortOrders, [group]: nextOrder };
    setFavoriteSortOrders(next);
    void onSaveSidebarOrder?.({ sidebar_favorite_sort_orders: next });
  };
  const handleToggleHidden = (kind: keyof SidebarHidden, key: string) => {
    const list = hidden[kind] as string[];
    const nextList = list.includes(key) ? list.filter((k) => k !== key) : [...list, key];
    const next = { ...hidden, [kind]: nextList } as SidebarHidden;
    setHidden(next);
    void onSaveSidebarOrder?.({ sidebar_hidden: next });
  };

  const handleResetLayout = () => {
    resetSidebarLayout();
    setSectionOrder(resolveSectionOrder([], groupIds));
    setToolOrder([...ALL_TOOL_KEYS]);
    setToolGroupOrder([...NAV_GROUPS]);
    setFavoritesOrder([...ALL_FAVORITE_GROUP_KEYS]);
    const clearedSortOrders = resolveFavoriteSortOrders({});
    setFavoriteSortOrders(clearedSortOrders);
    const clearedHidden: SidebarHidden = { sections: [], tools: [], favorites: [] };
    setHidden(clearedHidden);
    void onSaveSidebarOrder?.({
      sidebar_section_order: [],
      sidebar_tool_order: [],
      sidebar_favorites_order: [],
      sidebar_favorite_sort_orders: clearedSortOrders,
      sidebar_hidden: clearedHidden,
    });
  };

  return {
    toolOrder,
    toolGroupOrder,
    sectionOrder,
    favoritesOrder,
    favoriteSortOrders,
    hidden,
    toolGroupCollapsed,
    toggleToolGroup,
    handleReorderSections,
    handleReorderTools,
    handleReorderToolGroups,
    handleReorderFavoriteGroups,
    handleFavoriteGroupSortToggle,
    handleToggleHidden,
    handleResetLayout,
  };
}

export type SidebarLayout = ReturnType<typeof useSidebarLayout>;

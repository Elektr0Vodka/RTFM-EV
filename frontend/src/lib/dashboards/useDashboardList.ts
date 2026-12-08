import { useEffect, useState } from 'react';
import { api } from '../../api';
import type { DashboardSummary } from '../../types';
import { onDashboardsChanged } from './events';

/**
 * The dashboard list for the sidebar: loaded once, reloaded when a dashboard
 * is created, renamed, deleted, reordered or imported. A failed load keeps
 * the last list (the sidebar must never break over it).
 */
export function useDashboardList(): DashboardSummary[] {
  const [list, setList] = useState<DashboardSummary[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => {
      Promise.resolve()
        .then(() => api.listDashboards())
        .then(
          (next) => {
            if (alive && Array.isArray(next)) setList(next);
          },
          () => undefined
        );
    };
    load();
    const off = onDashboardsChanged(load);
    return () => {
      alive = false;
      off();
    };
  }, []);
  return list;
}

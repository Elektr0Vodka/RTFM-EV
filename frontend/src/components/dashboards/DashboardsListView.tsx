/**
 * Tools > Dashboards: the user's dashboards, with New, Import and reorder.
 * The built-in My Node dashboard is listed first; it cannot be moved. Local only.
 */
import { useCallback, useEffect, useState } from 'react';
import { ArrowDownUp, LayoutDashboard, Plus, Upload } from 'lucide-react';
import { api } from '../../api';
import { useT } from '../../i18n';
import { notifyDashboardsChanged, onDashboardsChanged } from '../../lib/dashboards/events';
import type { DashboardSummary } from '../../types';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { DragList } from '../sidebar/DragList';
import { Button } from '../ui/button';
import { toast } from '../ui/sonner';
import { DashboardNameDialog } from './DashboardNameDialog';
import { ImportDashboardDialog } from './ImportDashboardDialog';

interface DashboardsListViewProps {
  onOpen: (id: string, name: string) => void;
}

/** Put the reordered user dashboards back into the full list, built-in ones staying where they are. */
export function mergeOrder(all: DashboardSummary[], userOrder: string[]): string[] {
  const queue = [...userOrder];
  return all.map((d) => (d.builtin === null ? (queue.shift() ?? d.id) : d.id));
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function DashboardsListView({ onOpen }: DashboardsListViewProps) {
  const t = useT();
  const [all, setAll] = useState<DashboardSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [reordering, setReordering] = useState(false);

  const load = useCallback(() => {
    api.listDashboards().then(
      (list) => {
        setAll(list);
        setLoadError(null);
      },
      (err: unknown) => setLoadError(errorText(err))
    );
  }, []);

  useEffect(() => {
    load();
    return onDashboardsChanged(load);
  }, [load]);

  const userDashboards = (all ?? []).filter((d) => d.builtin === null);
  const builtinDashboards = (all ?? []).filter((d) => d.builtin !== null);

  const createNew = async (name: string) => {
    setNewOpen(false);
    try {
      const created = await api.createDashboard(name);
      notifyDashboardsChanged();
      onOpen(created.id, created.name);
    } catch (err) {
      toast.error(t('dashboards_create_failed'), { description: errorText(err) });
    }
  };

  const reorder = async (userOrder: string[]) => {
    if (!all) return;
    const ids = mergeOrder(all, userOrder);
    const byId = new Map(all.map((d) => [d.id, d]));
    setAll(ids.map((id) => byId.get(id)!).filter(Boolean));
    try {
      setAll(await api.orderDashboards(ids));
      notifyDashboardsChanged();
    } catch (err) {
      toast.error(t('dashboards_order_failed'), { description: errorText(err) });
      load();
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="dashboards-page">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5">
        <LayoutDashboard className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        <h2 className="text-base font-semibold">{t('nav_dashboards')}</h2>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {userDashboards.length > 1 && (
            <Button
              type="button"
              size="sm"
              variant={reordering ? 'secondary' : 'ghost'}
              aria-pressed={reordering}
              onClick={() => setReordering((on) => !on)}
            >
              <ArrowDownUp className="mr-1 h-4 w-4" aria-hidden="true" />
              {t('dashboards_change_order')}
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={() => setImportOpen(true)}>
            <Upload className="mr-1 h-4 w-4" aria-hidden="true" />
            {t('dashboards_import')}
          </Button>
          <Button type="button" size="sm" onClick={() => setNewOpen(true)}>
            <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
            {t('dashboards_new')}
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <p className="mb-3 max-w-2xl text-sm text-muted-foreground">{t('dashboards_intro')}</p>
        {loadError && (
          <p className="text-sm text-destructive" role="alert">
            {t('dashboards_list_failed', { error: loadError })}
          </p>
        )}
        {!all && !loadError && (
          <p className="text-sm text-muted-foreground">{t('common_loading')}</p>
        )}
        {builtinDashboards.length > 0 && (
          <ul className="mb-2 grid max-w-3xl gap-2 sm:grid-cols-2">
            {builtinDashboards.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => onOpen(d.id, d.name)}
                  className="w-full rounded-lg border border-border bg-card px-4 py-3 text-left hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="block truncate text-sm font-medium">{d.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {t('dashboards_builtin_tag')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {all && userDashboards.length === 0 && (
          <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            {t('dashboards_none')}
          </div>
        )}
        {reordering && userDashboards.length > 1 ? (
          <div className="max-w-md">
            <DragList
              items={userDashboards.map((d) => d.id)}
              labels={Object.fromEntries(userDashboards.map((d) => [d.id, d.name]))}
              onReorder={(next) => void reorder(next)}
              moveUpLabel={t('dashboards_move_up_list')}
              moveDownLabel={t('dashboards_move_down_list')}
            />
          </div>
        ) : (
          <ul className="grid max-w-3xl gap-2 sm:grid-cols-2">
            {userDashboards.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => onOpen(d.id, d.name)}
                  className="w-full rounded-lg border border-border bg-card px-4 py-3 text-left hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="block truncate text-sm font-medium">{d.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {t('dashboards_last_change', {
                      when: formatDateTime(d.updated_at * 1000, {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      }),
                    })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ImportDashboardDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={(created) => onOpen(created.id, created.name)}
      />
      <DashboardNameDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        title={t('dashboards_new')}
        label={t('dashboards_new_prompt')}
        confirmLabel={t('dashboards_name_create')}
        onSubmit={(name) => void createNew(name)}
      />
    </div>
  );
}

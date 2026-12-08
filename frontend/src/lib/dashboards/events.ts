/**
 * The one signal that the dashboard list changed (create, rename, delete,
 * reorder, import): the sidebar and the list page reload when it fires.
 */
const DASHBOARDS_CHANGED = 'rtfm-ev:dashboards-changed';

export function notifyDashboardsChanged(): void {
  window.dispatchEvent(new Event(DASHBOARDS_CHANGED));
}

export function onDashboardsChanged(listener: () => void): () => void {
  window.addEventListener(DASHBOARDS_CHANGED, listener);
  return () => window.removeEventListener(DASHBOARDS_CHANGED, listener);
}

import { useSyncExternalStore } from 'react';

// Browser-local list of sites whose link previews load by themselves. Any other
// link shows a button, and nothing is fetched until it is used.

export const LINK_PREVIEW_SITES_KEY = 'remoteterm-link-preview-sites';

const listeners = new Set<() => void>();
let cachedRaw: string | null = null;
let cachedSites: readonly string[] = [];

/** The site a link belongs to (host, with the port when there is one). */
export function linkPreviewSite(url: string): string | null {
  try {
    return new URL(url).host.toLowerCase() || null;
  } catch {
    return null;
  }
}

/** The same array until the stored list changes. */
export function getLinkPreviewSites(): readonly string[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(LINK_PREVIEW_SITES_KEY);
  } catch {
    // localStorage may be unavailable
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedSites = parse(raw);
  }
  return cachedSites;
}

function parse(raw: string | null): readonly string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function save(sites: readonly string[]): void {
  try {
    localStorage.setItem(LINK_PREVIEW_SITES_KEY, JSON.stringify(sites));
  } catch {
    // localStorage may be unavailable
  }
  listeners.forEach((listener) => listener());
}

export function allowLinkPreviewSite(site: string): void {
  const sites = getLinkPreviewSites();
  if (!sites.includes(site)) save([...sites, site].sort());
}

export function removeLinkPreviewSite(site: string): void {
  save(getLinkPreviewSites().filter((s) => s !== site));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export function useLinkPreviewSites(): readonly string[] {
  return useSyncExternalStore(subscribe, getLinkPreviewSites);
}

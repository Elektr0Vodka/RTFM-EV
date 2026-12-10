import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Search } from 'lucide-react';

import { api } from '../api';
import { useLocale, useT } from '../i18n';
import type { CatalogRegion, CatalogRegionCountry } from '../types';
import { countryDisplayName, defaultCountry } from './CatalogChannelsDialog';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { cn } from '@/lib/utils';
import { markSettingsSaveErrorHandled } from '../utils/settingsSaveError';
import { Select } from './ui/select';

export const REGIONS_REPO_URL = 'https://github.com/marcelverdult/meshcore-regions';
const REGIONS_REPO_NAME = 'meshcore-regions';
const REGIONS_LICENSE = 'CC0-1.0';

/** A tree row. `path` is unique: the same code can sit under two parents. */
interface RegionRow {
  node: CatalogRegion;
  depth: number;
  path: string;
  /** False for an ancestor shown only because a descendant matches the search. */
  match: boolean;
}

/** Country label in the UI language; the catalog's own name for non-ISO roots (sco, ioi). */
function regionCountryLabel(country: CatalogRegionCountry, locale: string): string {
  const label = countryDisplayName(country.code, locale);
  return label.toLowerCase() === country.code.toLowerCase() ? country.name : label;
}

function nodeMatches(node: CatalogRegion, q: string): boolean {
  return node.code.includes(q) || node.name.toLowerCase().includes(q);
}

/**
 * Rows to render. Without a search: the expanded part of the tree. With one:
 * every matching node plus its ancestors, all open.
 */
export function regionRows(tree: CatalogRegion, query: string, expanded: Set<string>): RegionRow[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    const rows: RegionRow[] = [];
    const walk = (node: CatalogRegion, depth: number, path: string) => {
      rows.push({ node, depth, path, match: true });
      if (expanded.has(path)) {
        node.regions.forEach((child, i) => walk(child, depth + 1, `${path}/${i}`));
      }
    };
    walk(tree, 0, tree.code);
    return rows;
  }
  const walk = (node: CatalogRegion, depth: number, path: string): RegionRow[] => {
    const below = node.regions.flatMap((child, i) => walk(child, depth + 1, `${path}/${i}`));
    const match = nodeMatches(node, q);
    if (!match && below.length === 0) return [];
    return [{ node, depth, path, match }, ...below];
  };
  return walk(tree, 0, tree.code);
}

/** Every code in the tree, in tree order, without repeats. */
function treeCodes(tree: CatalogRegion): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (node: CatalogRegion) => {
    if (!seen.has(node.code)) {
      seen.add(node.code);
      out.push(node.code);
    }
    node.regions.forEach(walk);
  };
  walk(tree);
  return out;
}

export function CatalogRegionsDialog({
  onClose,
  knownRegions,
  onAdd,
}: {
  onClose: () => void;
  /** Lowercased names already in known_regions (shown as known, not tickable). */
  knownRegions: Set<string>;
  /** Merge these codes into known_regions. Throwing keeps the dialog open. */
  onAdd: (codes: string[]) => Promise<void>;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [countries, setCountries] = useState<CatalogRegionCountry[] | null>(null);
  const [country, setCountry] = useState('');
  const [tree, setTree] = useState<CatalogRegion | null>(null);
  const [meta, setMeta] = useState<{ generated_at: string | null; skipped: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getCatalogRegionCountries()
      .then((res) => {
        if (cancelled) return;
        setCountries(res.countries);
        setCountry(defaultCountry(res.countries));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t('catalog_load_failed'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

  useEffect(() => {
    setTree(null);
    setMeta(null);
    setSelected(new Set());
    setQuery('');
    if (!country) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    api
      .getCatalogRegions(country)
      .then((res) => {
        if (cancelled) return;
        setTree(res.tree);
        setMeta({ generated_at: res.generated_at, skipped: res.skipped });
        setExpanded(new Set([res.tree.code]));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t('catalog_load_failed'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [country, t]);

  const sortedCountries = useMemo(
    () =>
      (countries ?? [])
        .map((c) => ({ ...c, label: regionCountryLabel(c, locale) }))
        .sort((a, b) => a.label.localeCompare(b.label, locale)),
    [countries, locale]
  );

  const rows = useMemo(
    () => (tree ? regionRows(tree, query, expanded) : []),
    [tree, query, expanded]
  );
  const searching = query.trim() !== '';

  const isKnown = (code: string) => knownRegions.has(code.toLowerCase());
  const selectable = Array.from(
    new Set(rows.filter((r) => r.match && !isKnown(r.node.code)).map((r) => r.node.code))
  );
  const allShownSelected = selectable.length > 0 && selectable.every((c) => selected.has(c));
  const picks = tree ? treeCodes(tree).filter((c) => selected.has(c)) : [];

  function toggle(code: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }

  function toggleAllShown() {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const code of selectable) {
        if (allShownSelected) next.delete(code);
        else next.add(code);
      }
      return next;
    });
  }

  function toggleExpanded(path: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  async function submit() {
    if (picks.length === 0) return;
    setBusy(true);
    setError('');
    try {
      await onAdd(picks);
      onClose();
    } catch (err) {
      markSettingsSaveErrorHandled(err);
      setError(err instanceof Error ? err.message : t('catalog_regions_add_failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[640px] max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{t('catalog_regions_title')}</DialogTitle>
        </DialogHeader>

        <p className="text-xs text-muted-foreground">
          {t('catalog_regions_explainer')}{' '}
          <a
            href={REGIONS_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-foreground"
          >
            {REGIONS_REPO_NAME}
          </a>
          {` (${REGIONS_LICENSE})`}
          {meta?.generated_at
            ? ` · ${t('catalog_updated', { date: meta.generated_at.slice(0, 10) })}`
            : ''}
        </p>
        <p className="text-xs text-muted-foreground">{t('catalog_regions_unused_note')}</p>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            fieldSize="xs"
            aria-label={t('catalog_country_label')}
            className="text-sm w-auto"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            disabled={!countries}
          >
            <option value="">{t('catalog_choose_country')}</option>
            {sortedCountries.map((c) => (
              <option key={c.code} value={c.code}>
                {t('catalog_country_option', { name: c.label, count: c.count })}
              </option>
            ))}
          </Select>
          <div className="relative flex-1 min-w-[180px]">
            <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-8 pl-7 text-sm"
              placeholder={t('catalog_regions_search_placeholder')}
              aria-label={t('catalog_regions_search_placeholder')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              disabled={!tree}
            />
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="min-h-[120px] flex-1 overflow-y-auto rounded-md border border-border">
          {loading ? (
            <div className="flex items-center justify-center gap-2 p-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('catalog_loading')}
            </div>
          ) : !country ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              {t('catalog_regions_pick_country_hint')}
            </p>
          ) : tree && rows.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              {t('catalog_regions_no_matches')}
            </p>
          ) : tree ? (
            <>
              <label className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-background px-3 py-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5"
                  checked={allShownSelected}
                  onChange={toggleAllShown}
                  disabled={selectable.length === 0}
                />
                {t('catalog_regions_select_shown', { count: selectable.length })}
              </label>
              <ul>
                {rows.map((row) => {
                  const { node } = row;
                  const known = isKnown(node.code);
                  const hasChildren = node.regions.length > 0;
                  const open = searching || expanded.has(row.path);
                  const leaf = node.code.split('-').pop() ?? node.code;
                  return (
                    <li
                      key={row.path}
                      className="flex items-center gap-1 pr-3 text-sm hover:bg-accent/30"
                      style={{ paddingLeft: `${0.5 + row.depth * 1.25}rem` }}
                    >
                      {hasChildren && !searching ? (
                        <button
                          type="button"
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                          aria-expanded={open}
                          aria-label={t(
                            open ? 'catalog_regions_collapse' : 'catalog_regions_expand',
                            { code: node.code }
                          )}
                          onClick={() => toggleExpanded(row.path)}
                        >
                          {open ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                      ) : (
                        <span className="h-5 w-5 shrink-0" />
                      )}
                      <label
                        className={cn(
                          'flex min-w-0 flex-1 items-center gap-2 py-1',
                          known ? 'cursor-default opacity-60' : 'cursor-pointer',
                          !row.match && 'text-muted-foreground'
                        )}
                      >
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5"
                          checked={selected.has(node.code)}
                          onChange={() => toggle(node.code)}
                          disabled={known}
                        />
                        <span className="font-mono">{node.code}</span>
                        {node.name.toLowerCase() !== leaf && (
                          <span className="truncate text-xs text-muted-foreground">
                            {node.name}
                          </span>
                        )}
                        {hasChildren && (
                          <span className="text-[0.6875rem] text-muted-foreground">
                            ({node.regions.length})
                          </span>
                        )}
                        {known && (
                          <span className="rounded bg-muted px-1 text-[0.6875rem] text-muted-foreground">
                            {t('catalog_regions_known')}
                          </span>
                        )}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}
        </div>

        {meta && meta.skipped > 0 && (
          <p className="text-xs text-muted-foreground">
            {t('catalog_skipped', { count: meta.skipped })}
          </p>
        )}

        <DialogFooter className="items-center gap-2 sm:justify-between">
          <span className="text-xs text-muted-foreground">
            {t('catalog_selected_count', { count: picks.length })}
          </span>
          <span className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={onClose} disabled={busy}>
              {t('common_cancel')}
            </Button>
            <Button onClick={() => void submit()} disabled={busy || picks.length === 0}>
              {t('catalog_regions_add', { count: picks.length })}
            </Button>
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

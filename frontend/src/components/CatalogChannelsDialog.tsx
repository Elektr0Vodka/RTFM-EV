import { useEffect, useMemo, useState } from 'react';
import { Loader2, Lock, Search } from 'lucide-react';

import { api } from '../api';
import { useLocale, useT } from '../i18n';
import { registryNameForCatalogChannel } from '../lib/channelManager';
import type { CatalogChannel, CatalogCountry } from '../types';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { cn } from '@/lib/utils';
import { Select } from './ui/select';

export const CATALOG_REPO_URL = 'https://github.com/marcelverdult/meshcore-channels';
const CATALOG_REPO_NAME = 'meshcore-channels';
const CATALOG_LICENSE = 'CC0-1.0';
export const MCCL_REPO_URL = 'https://github.com/Elektr0Vodka/MCCL';
const MCCL_REPO_NAME = 'MCCL';

/** countries: meshcore-channels, picked per country. mccl: the MCCL masterlist. */
export type CatalogSource = 'countries' | 'mccl';

/** Rows shown at once; "Show more" adds another page (nl has ~2400 entries). */
const PAGE_SIZE = 100;

/** Country name for a catalog code, in the given UI language; the code when unknown. */
export function countryDisplayName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

/** The browser's own region when the list has it, else '' (the user picks one). */
export function defaultCountry(countries: { code: string }[]): string {
  try {
    const region = new Intl.Locale(navigator.language).maximize().region?.toLowerCase();
    if (region && countries.some((c) => c.code === region)) return region;
  } catch {
    // No usable browser region: the user picks one.
  }
  return '';
}

export function CatalogChannelsDialog({
  onClose,
  registryNames,
  channelKeys,
  onAddToRegistry,
  onAddToChannels,
}: {
  onClose: () => void;
  /** Lowercased names already in the registry. */
  registryNames: Set<string>;
  /** Uppercase hex keys of channels already in the app's channel list. */
  channelKeys: Set<string>;
  onAddToRegistry: (picks: CatalogChannel[], countryCode: string) => void;
  /** Absent: the "and channel list" button is hidden. */
  onAddToChannels?: (picks: CatalogChannel[]) => Promise<void>;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [source, setSource] = useState<CatalogSource>('countries');
  const [countries, setCountries] = useState<CatalogCountry[] | null>(null);
  const [country, setCountry] = useState('');
  const [entries, setEntries] = useState<CatalogChannel[] | null>(null);
  const [meta, setMeta] = useState<{ generated_at: string | null; skipped: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getCatalogCountries()
      .then((res) => {
        if (cancelled) return;
        const withChannels = res.countries.filter((c) => c.count > 0);
        setCountries(withChannels);
        setCountry(defaultCountry(withChannels));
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
    setEntries(null);
    setMeta(null);
    setSelected(new Set());
    setQuery('');
    setLimit(PAGE_SIZE);
    if (source === 'countries' && !country) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    const load =
      source === 'mccl'
        ? api.getCatalogMccl().then((res) => ({ ...res, generated_at: null }))
        : api.getCatalogChannels(country);
    load
      .then((res) => {
        if (cancelled) return;
        setEntries(res.channels);
        setMeta({ generated_at: res.generated_at, skipped: res.skipped });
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
  }, [source, country, t]);

  const sortedCountries = useMemo(
    () =>
      (countries ?? [])
        .map((c) => ({ ...c, label: countryDisplayName(c.code, locale) }))
        .sort((a, b) => a.label.localeCompare(b.label, locale)),
    [countries, locale]
  );

  const filtered = useMemo(() => {
    if (!entries) return [];
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) => e.name.toLowerCase().includes(q) || e.description.toLowerCase().includes(q)
    );
  }, [entries, query]);

  const visible = filtered.slice(0, limit);

  const inRegistry = (e: CatalogChannel) =>
    registryNames.has(registryNameForCatalogChannel(e).toLowerCase());
  const inChannels = (e: CatalogChannel) => channelKeys.has(e.key);
  // Nothing left to do for an entry: the checkbox is disabled.
  const isDone = (e: CatalogChannel) => inRegistry(e) && (!onAddToChannels || inChannels(e));

  const selectable = visible.filter((e) => !isDone(e));
  const allVisibleSelected = selectable.length > 0 && selectable.every((e) => selected.has(e.name));

  function toggle(name: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function toggleAllVisible() {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const e of selectable) {
        if (allVisibleSelected) next.delete(e.name);
        else next.add(e.name);
      }
      return next;
    });
  }

  const picks = (entries ?? []).filter((e) => selected.has(e.name));

  async function submit(withChannels: boolean) {
    if (picks.length === 0) return;
    setBusy(true);
    try {
      onAddToRegistry(picks, source === 'mccl' ? '' : country);
      if (withChannels && onAddToChannels) await onAddToChannels(picks);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('catalog_add_failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[720px] max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{t('catalog_title')}</DialogTitle>
        </DialogHeader>

        <p className="text-xs text-muted-foreground">
          {t('catalog_explainer')}{' '}
          <a
            href={source === 'mccl' ? MCCL_REPO_URL : CATALOG_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-foreground"
          >
            {source === 'mccl' ? MCCL_REPO_NAME : CATALOG_REPO_NAME}
          </a>
          {source === 'mccl' ? '' : ` (${CATALOG_LICENSE})`}
          {meta?.generated_at
            ? ` · ${t('catalog_updated', { date: meta.generated_at.slice(0, 10) })}`
            : ''}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <Select
            fieldSize="xs"
            aria-label={t('catalog_source_label')}
            className="text-sm w-auto"
            value={source}
            onChange={(e) => setSource(e.target.value as CatalogSource)}
          >
            <option value="countries">{t('catalog_source_countries')}</option>
            <option value="mccl">{t('catalog_source_mccl')}</option>
          </Select>
          {source === 'countries' && (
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
          )}
          <div className="relative flex-1 min-w-[180px]">
            <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-8 pl-7 text-sm"
              placeholder={t('catalog_search_placeholder')}
              aria-label={t('catalog_search_placeholder')}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(PAGE_SIZE);
              }}
              disabled={!entries}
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
          ) : source === 'countries' && !country ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              {t('catalog_pick_country_hint')}
            </p>
          ) : entries && filtered.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              {t('catalog_no_matches')}
            </p>
          ) : entries ? (
            <>
              <label className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-background px-3 py-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5"
                  checked={allVisibleSelected}
                  onChange={toggleAllVisible}
                  disabled={selectable.length === 0}
                />
                {t('catalog_select_shown', { shown: visible.length, total: filtered.length })}
              </label>
              <ul>
                {visible.map((e) => {
                  const done = isDone(e);
                  return (
                    <li key={e.name}>
                      <label
                        className={cn(
                          'flex items-start gap-2 px-3 py-1.5 text-sm hover:bg-accent/30',
                          done ? 'cursor-default opacity-60' : 'cursor-pointer'
                        )}
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5 h-3.5 w-3.5"
                          checked={selected.has(e.name)}
                          onChange={() => toggle(e.name)}
                          disabled={done}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium">{e.name}</span>
                            {!e.hashtag && (
                              <span
                                className="inline-flex items-center gap-0.5 text-[0.6875rem] text-muted-foreground"
                                title={t('catalog_keyed_title')}
                              >
                                <Lock className="h-3 w-3" />
                                {t('catalog_keyed')}
                              </span>
                            )}
                            {inRegistry(e) && (
                              <span className="rounded bg-muted px-1 text-[0.6875rem] text-muted-foreground">
                                {t('catalog_in_registry')}
                              </span>
                            )}
                            {inChannels(e) && (
                              <span className="rounded bg-muted px-1 text-[0.6875rem] text-muted-foreground">
                                {t('catalog_in_channels')}
                              </span>
                            )}
                          </span>
                          {e.description &&
                            e.description.toLowerCase() !== e.name.replace(/^#/, '') && (
                              <span className="block truncate text-xs text-muted-foreground">
                                {e.description}
                              </span>
                            )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              {filtered.length > visible.length && (
                <div className="p-2 text-center">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => setLimit((l) => l + PAGE_SIZE)}
                  >
                    {t('catalog_show_more', { count: filtered.length - visible.length })}
                  </Button>
                </div>
              )}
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
            {onAddToChannels && (
              <Button
                variant="outline"
                onClick={() => void submit(true)}
                disabled={busy || picks.length === 0}
              >
                {t('catalog_add_to_registry_and_channels', { count: picks.length })}
              </Button>
            )}
            <Button onClick={() => void submit(false)} disabled={busy || picks.length === 0}>
              {t('catalog_add_to_registry', { count: picks.length })}
            </Button>
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

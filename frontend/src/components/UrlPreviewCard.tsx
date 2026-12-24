import { useEffect, useState, type MouseEvent } from 'react';
import { api } from '../api';
import { useT } from '../i18n';
import type { UrlPreview } from '../types';
import {
  allowLinkPreviewSite,
  linkPreviewSite,
  useLinkPreviewSites,
} from '../utils/linkPreviewSites';
import { Button } from './ui/button';

// Links asked for with the button, kept while the app is open: the message list
// unmounts rows that scroll away.
const askedFor = new Set<string>();

const BUTTON_CLASS = 'max-w-full text-muted-foreground';

// An OpenGraph preview for a URL. Nothing is fetched until the user asks, or the
// link's site is on this browser's list. The plain link stays in the text.
export function UrlPreviewCard({ url }: { url: string }) {
  const t = useT();
  const site = linkPreviewSite(url);
  const sites = useLinkPreviewSites();
  const listed = site !== null && sites.includes(site);
  const [asked, setAsked] = useState(() => askedFor.has(url));
  const load = listed || asked;
  const [preview, setPreview] = useState<UrlPreview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setAsked(askedFor.has(url));
  }, [url]);

  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    api
      .unfurl(url, controller.signal)
      .then((p) => {
        if (active) setPreview(p);
      })
      .catch(() => {
        if (active) setPreview(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [url, load]);

  // The row around the card has its own click and long-press actions.
  const press = (action: () => void) => (event: MouseEvent) => {
    event.stopPropagation();
    action();
  };

  if (!load) {
    return (
      <span className="mt-1 flex flex-wrap gap-1">
        <Button
          type="button"
          variant="outline"
          size="2xs"
          className={BUTTON_CLASS}
          onClick={press(() => {
            askedFor.add(url);
            setAsked(true);
          })}
        >
          {t('link_preview_show')}
        </Button>
        {site && (
          <Button
            type="button"
            variant="outline"
            size="2xs"
            className={BUTTON_CLASS}
            onClick={press(() => allowLinkPreviewSite(site))}
          >
            <span className="truncate">{t('link_preview_always', { site })}</span>
          </Button>
        )}
      </span>
    );
  }
  if (loading) {
    return (
      <span className="mt-1 block h-12 max-w-sm rounded border border-border bg-muted/30 animate-pulse" />
    );
  }
  if (!preview || (!preview.title && !preview.description && !preview.image)) {
    // Say so after a button press; a listed site stays quiet, as before.
    return asked && !listed ? (
      <span className="mt-1 block text-xs text-muted-foreground">
        {t('link_preview_unavailable')}
      </span>
    ) : null;
  }

  return (
    <span className="mt-1 flex flex-col items-start gap-1">
      <a
        href={preview.url}
        target="_blank"
        rel="noopener noreferrer"
        className="flex w-full max-w-sm gap-2 overflow-hidden rounded-md border border-border bg-background/50 p-2 no-underline hover:bg-accent"
      >
        {preview.image && (
          <img
            src={preview.image}
            alt=""
            loading="lazy"
            className="h-14 w-14 shrink-0 rounded object-cover"
          />
        )}
        <span className="flex min-w-0 flex-col">
          {preview.site_name && (
            <span className="truncate text-tiny uppercase tracking-wide text-muted-foreground">
              {preview.site_name}
            </span>
          )}
          {preview.title && (
            <span className="truncate font-medium leading-tight">{preview.title}</span>
          )}
          {preview.description && (
            <span className="line-clamp-2 text-xs text-muted-foreground">
              {preview.description}
            </span>
          )}
        </span>
      </a>
      {site && !listed && (
        <Button
          type="button"
          variant="outline"
          size="2xs"
          className={BUTTON_CLASS}
          onClick={press(() => allowLinkPreviewSite(site))}
        >
          <span className="truncate">{t('link_preview_always', { site })}</span>
        </Button>
      )}
    </span>
  );
}

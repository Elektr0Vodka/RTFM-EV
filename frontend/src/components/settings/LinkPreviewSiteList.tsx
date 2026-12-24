import { X } from 'lucide-react';
import { useT } from '../../i18n';
import { removeLinkPreviewSite, useLinkPreviewSites } from '../../utils/linkPreviewSites';
import { Button } from '../ui/button';

/** The sites whose link previews load by themselves, with a way to take one off. */
export function LinkPreviewSiteList() {
  const t = useT();
  const sites = useLinkPreviewSites();
  if (sites.length === 0) return null;
  return (
    <div className="space-y-1 pt-1">
      <p className="text-compact text-muted-foreground">{t('settings_chat_url_previews_sites')}</p>
      <ul className="flex flex-wrap gap-1">
        {sites.map((site) => (
          <li
            key={site}
            className="flex max-w-full items-center gap-1 rounded border border-border bg-muted/30 py-0.5 pl-2 pr-1 text-xs"
          >
            <span className="truncate">{site}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="shrink-0 text-muted-foreground"
              aria-label={t('settings_chat_url_previews_remove', { site })}
              onClick={() => removeLinkPreviewSite(site)}
            >
              <X className="h-3 w-3" aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

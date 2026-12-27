import { Binoculars } from 'lucide-react';

import { useT } from '../../i18n';
import {
  OWN_SOURCE,
  setMergedSource,
  setViewpoint,
  useViewpoint,
} from '../../stores/viewpointStore';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { useViewpointName } from './ViewpointSwitch';

/** Above every page while the viewpoint is not our own radio: whose data is shown. */
export function ViewpointBanner() {
  const t = useT();
  const viewpoint = useViewpoint();
  const name = useViewpointName(viewpoint);
  const { view, isOwn, observers, ownRadio, shown } = viewpoint;
  if (isOwn) return null;

  const shownKeys = new Set(shown.map((observer) => observer.public_key));
  const sources = [
    { key: OWN_SOURCE, label: t('viewpoint_own'), on: ownRadio },
    ...observers.map(({ public_key, name: label }) => ({
      key: public_key,
      label,
      on: shownKeys.has(public_key),
    })),
  ];
  const lastOne = sources.filter((source) => source.on).length === 1;

  return (
    <div
      role="status"
      data-testid="viewpoint-banner"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-primary/30 bg-primary/10 px-3 py-1.5 text-sm text-foreground"
    >
      <Binoculars className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words font-medium">
        {view.kind === 'merged'
          ? t('viewpoint_banner_merged')
          : view.kind === 'snmp'
            ? t('viewpoint_banner_snmp', { name })
            : t('viewpoint_banner', { name })}
      </span>
      {view.kind === 'merged' && (
        <div
          role="group"
          aria-label={t('viewpoint_sources')}
          className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1"
        >
          {sources.map((source) => (
            <label key={source.key} className="flex min-w-0 items-center gap-1.5">
              <Checkbox
                size="sm"
                checked={source.on}
                disabled={source.on && lastOne}
                onCheckedChange={(on) => setMergedSource(source.key, on)}
              />
              <span className="max-w-40 truncate">{source.label}</span>
            </label>
          ))}
        </div>
      )}
      <Button
        type="button"
        size="xs"
        variant="outline"
        className="ml-auto px-3 text-sm"
        onClick={() => setViewpoint({ kind: 'own' })}
      >
        {t('viewpoint_back')}
      </Button>
    </div>
  );
}

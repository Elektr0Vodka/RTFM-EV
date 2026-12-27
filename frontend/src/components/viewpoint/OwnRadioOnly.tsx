import type { ReactNode } from 'react';
import { Binoculars } from 'lucide-react';

import { useT } from '../../i18n';
import { setViewpoint, useViewpoint } from '../../stores/viewpointStore';
import { Button } from '../ui/button';
import { EmptyState } from '../ui/empty-state';

/**
 * Around a page, a tab or a part that knows our own radio only. Under the banner of an
 * observer it must not show our own data, so its children are not rendered then: a
 * notice takes their place. `supported` lets a caller decide per page; a page that
 * learns viewpoints flips that, or loses this wrapper.
 */
export function OwnRadioOnly({
  supported = false,
  children,
}: {
  supported?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const { isOwn, view } = useViewpoint();
  if (isOwn || supported) return <>{children}</>;
  const snmp = view.kind === 'snmp';
  return (
    <div data-testid="own-radio-only" className="flex min-h-0 flex-1 flex-col justify-center">
      <EmptyState
        icon={Binoculars}
        title={t(snmp ? 'viewpoint_snmp_only' : 'viewpoint_own_only')}
        description={t(snmp ? 'viewpoint_snmp_only_help' : 'viewpoint_own_only_help')}
        textClassName="max-w-md"
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {snmp && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  window.location.hash = '#mesh-health/trends';
                }}
              >
                {t('viewpoint_snmp_show')}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setViewpoint({ kind: 'own' })}
            >
              {t('viewpoint_back')}
            </Button>
          </div>
        }
      />
    </div>
  );
}

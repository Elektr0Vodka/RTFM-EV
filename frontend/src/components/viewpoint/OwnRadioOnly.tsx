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
  const { isOwn } = useViewpoint();
  if (isOwn || supported) return <>{children}</>;
  return (
    <div data-testid="own-radio-only" className="flex min-h-0 flex-1 flex-col justify-center">
      <EmptyState
        icon={Binoculars}
        title={t('viewpoint_own_only')}
        description={t('viewpoint_own_only_help')}
        textClassName="max-w-md"
        action={
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setViewpoint({ kind: 'own' })}
          >
            {t('viewpoint_back')}
          </Button>
        }
      />
    </div>
  );
}

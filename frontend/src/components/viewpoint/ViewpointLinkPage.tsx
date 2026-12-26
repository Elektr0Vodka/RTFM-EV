import type { ComponentProps } from 'react';
import { Link2 } from 'lucide-react';

import { useT } from '../../i18n';
import { PageBody, PageHeader, PageShell } from '../ui/page';
import { OwnRadioOnly } from './OwnRadioOnly';
import { ViewpointLinkDetail } from './ViewpointLinkDetail';

/** The page of a link of our own data (`#link/a/b`) while another viewpoint is chosen. */
export function ViewpointLinkPage({ a, b, ...rest }: ComponentProps<typeof ViewpointLinkDetail>) {
  const t = useT();
  // An end that our own data only has the first bytes of cannot be asked about.
  const whole = a?.length === 64 && b?.length === 64 && a !== b;
  return (
    <PageShell>
      <PageHeader icon={Link2} title={t('nav_link')} />
      <PageBody className="flex flex-col">
        {whole ? (
          <ViewpointLinkDetail a={a.toLowerCase()} b={b.toLowerCase()} {...rest} />
        ) : (
          <OwnRadioOnly>{null}</OwnRadioOnly>
        )}
      </PageBody>
    </PageShell>
  );
}

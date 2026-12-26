import { useState } from 'react';
import { Rocket } from 'lucide-react';

import { PageBody, PageHeader, PageShell } from '../components/ui/page';
import { useT } from '../i18n';
import { isWebglAvailable } from '../map/engine/webgl';
import { CockpitSettingsPanel } from './CockpitSettingsPanel';

/**
 * The Cockpit page as the app's page area shows it. With WebGL the scene
 * covers the whole window on top of this (see `CockpitHost`), so this is what
 * is read without it: why there is no cockpit, and the settings.
 */
export default function CockpitPage() {
  const t = useT();
  // Probed once per mount: the probe takes a WebGL context for a moment.
  const [webgl] = useState(isWebglAvailable);
  return (
    <PageShell>
      <PageHeader icon={Rocket} title={t('nav_cockpit')} subtitle={t('cockpit_page_intro')} />
      <PageBody>
        <div className="mx-auto max-w-xl space-y-4 p-4">
          {!webgl && (
            <p
              className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm"
              role="status"
              data-testid="cockpit-no-webgl"
            >
              {t('cockpit_no_webgl')}
            </p>
          )}
          <h3 className="text-base font-semibold tracking-tight">{t('cockpit_set_heading')}</h3>
          <CockpitSettingsPanel webgl={webgl} />
        </div>
      </PageBody>
    </PageShell>
  );
}

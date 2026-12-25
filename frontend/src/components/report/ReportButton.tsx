import { useState } from 'react';
import { MessageSquareWarning } from 'lucide-react';

import { useT } from '../../i18n';
import { useLanOnScreen } from '../../stores/lanOnScreen';
import { useViewpoint } from '../../stores/viewpointStore';
import { useReportButton } from '../../utils/reportButtonPreference';
import { Button } from '../ui/button';
import { ReportDialog } from './ReportDialog';

/**
 * The optional top bar button. Renders nothing while switched off, nor in a viewpoint or
 * while LAN data is on the screen: a report can carry a screenshot of the page, and LAN
 * data may not leave the app.
 */
export function ReportButton() {
  const t = useT();
  const enabled = useReportButton();
  const { isOwn } = useViewpoint();
  const lanOnScreen = useLanOnScreen();
  const [open, setOpen] = useState(false);
  if (!enabled || !isOwn || lanOnScreen) return null;
  return (
    <>
      <Button
        variant="ghost"
        size="icon-xs"
        type="button"
        onClick={() => setOpen(true)}
        className="text-muted-foreground hover:text-foreground pointer-coarse:inline-flex pointer-coarse:shrink-0 pointer-coarse:size-10 pointer-coarse:items-center pointer-coarse:justify-center"
        title={t('report_dialog_title')}
        aria-label={t('report_dialog_title')}
      >
        <MessageSquareWarning className="h-4 w-4" aria-hidden="true" />
      </Button>
      <ReportDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

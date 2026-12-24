import { useState } from 'react';

import { BUDDY_ANCHORS } from '../../buddy/buddyAnchors';
import { useT } from '../../i18n';
import { copyText } from '../../utils/clipboard';
import { setSavedReportButton, useReportButton } from '../../utils/reportButtonPreference';
import { DiagnosticsBlock, useDiagnostics } from '../report/DiagnosticsBlock';
import { ReportDialog } from '../report/ReportDialog';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { toast } from '../ui/sonner';

export function DiagnosticsCard() {
  const t = useT();
  const [anonymize, setAnonymize] = useState(true);
  const [reportOpen, setReportOpen] = useState(false);
  const showButton = useReportButton();
  const { block, failed } = useDiagnostics(anonymize);

  const copy = () => {
    if (!block) return;
    copyText(block).then(
      () => toast.success(t('settings_diag_copied')),
      () => toast.error(t('settings_diag_copy_failed'))
    );
  };

  const download = () => {
    if (!block) return;
    const url = URL.createObjectURL(new Blob([`${block}\n`], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'rtfm-ev-diagnostics.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div
        className="space-y-3 rounded-md border border-border p-3"
        data-buddy-anchor={BUDDY_ANCHORS.diagnostics}
      >
        <div className="space-y-1">
          <h3 className="text-base font-semibold">{t('settings_diag_title')}</h3>
          <p className="text-sm text-muted-foreground">{t('settings_diag_intro')}</p>
        </div>
        <DiagnosticsBlock
          anonymize={anonymize}
          onAnonymizeChange={setAnonymize}
          text={block}
          failed={failed}
          label={t('settings_diag_title')}
          actions={
            <>
              <Button type="button" variant="outline" size="sm" onClick={copy} disabled={!block}>
                {t('settings_diag_copy')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={download}
                disabled={!block}
              >
                {t('settings_diag_download')}
              </Button>
            </>
          }
        />
        <p className="text-xs text-muted-foreground">{t('settings_diag_snapshot_note')}</p>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox checked={showButton} onCheckedChange={setSavedReportButton} />
            {t('report_button_toggle')}
          </label>
          <Button type="button" size="sm" onClick={() => setReportOpen(true)}>
            {t('report_dialog_title')}
          </Button>
        </div>
      </div>

      <ReportDialog open={reportOpen} onOpenChange={setReportOpen} />

      <div className="text-center">
        <a
          href={`./api/debug?anonymize=${anonymize}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-muted-foreground hover:text-primary hover:underline"
        >
          {t('settings_about_debug_snapshot')}
        </a>
      </div>
    </>
  );
}

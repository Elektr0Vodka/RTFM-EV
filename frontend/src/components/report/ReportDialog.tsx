// "Report a bug": the user's own words plus the diagnostics block, copied to the
// clipboard and pasted into a GitHub issue by hand. Nothing is sent from here.
import { useEffect, useId, useState } from 'react';

import { useT } from '../../i18n';
import { issueUrl, pageName, REPORT_CATEGORIES, reportText } from '../../utils/bugReport';
import type { ReportCategory } from '../../utils/bugReport';
import { copyText } from '../../utils/clipboard';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { toast } from '../ui/sonner';
import { Textarea } from '../ui/textarea';
import { browserName, DiagnosticsBlock, useDiagnostics } from './DiagnosticsBlock';
import { ScreenshotAttach, useScreenshots } from './ScreenshotAttach';

function ReportForm() {
  const t = useT();
  const id = useId();
  const [category, setCategory] = useState<ReportCategory>('bug');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  // null = follow the category: on for bugs, off for the rest.
  const [includeChoice, setIncludeChoice] = useState<boolean | null>(null);
  const [anonymize, setAnonymize] = useState(true);
  const [page] = useState(() => pageName(window.location.hash));
  const { block, failed } = useDiagnostics(anonymize);
  const screenshots = useScreenshots();
  const { add } = screenshots;
  // On the document: with focus on the dialog itself a paste never reaches the form.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const images = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (!images.length) return;
      e.preventDefault();
      add(images);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [add]);
  const include = includeChoice ?? category === 'bug';

  const waiting = include && !block && !failed;
  const text = waiting
    ? null
    : reportText({
        category,
        title,
        description,
        browser: browserName(),
        page,
        diagnostics: include ? block : null,
      });

  const copy = () => {
    if (text === null) return;
    copyText(text).then(
      () => toast.success(t('report_copied')),
      () => toast.error(t('settings_diag_copy_failed'))
    );
  };

  return (
    <div className="min-w-0 space-y-3">
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
        <legend className="mb-1 text-sm font-medium">{t('report_category')}</legend>
        {REPORT_CATEGORIES.map((value) => (
          <label key={value} className="flex cursor-pointer items-center gap-1.5 text-sm">
            <input
              type="radio"
              name={`${id}-category`}
              className="accent-primary"
              checked={category === value}
              onChange={() => setCategory(value)}
            />
            {t(`report_category_${value}`)}
          </label>
        ))}
      </fieldset>
      <div className="space-y-1">
        <label htmlFor={`${id}-title`} className="text-sm font-medium">
          {t('report_title_label')}
        </label>
        <Input
          id={`${id}-title`}
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div className="space-y-1">
        <label htmlFor={`${id}-description`} className="text-sm font-medium">
          {t('report_description_label')}
        </label>
        <Textarea
          id={`${id}-description`}
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <ScreenshotAttach {...screenshots} />

      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <Checkbox checked={include} onCheckedChange={setIncludeChoice} />
        {t('report_include_diagnostics')}
      </label>
      <p className="text-xs text-muted-foreground">{t('report_preview_hint')}</p>
      <DiagnosticsBlock
        anonymize={anonymize}
        onAnonymizeChange={setAnonymize}
        text={text}
        failed={false}
        label={t('report_preview_label')}
      />
      {include && failed && <p className="text-xs text-destructive">{t('settings_diag_error')}</p>}

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={copy} disabled={text === null}>
          {t('report_copy')}
        </Button>
        <Button asChild>
          <a href={issueUrl(category, title)} target="_blank" rel="noopener noreferrer">
            {t('report_open_issue')}
          </a>
        </Button>
      </div>
    </div>
  );
}

export function ReportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Unmounted on close, so the text and screenshots do not outlive it. */}
      <DialogContent size="lg" data-capture-hide="">
        <DialogHeader>
          <DialogTitle>{t('report_dialog_title')}</DialogTitle>
          <DialogDescription>{t('report_dialog_intro')}</DialogDescription>
        </DialogHeader>
        <ReportForm />
      </DialogContent>
    </Dialog>
  );
}

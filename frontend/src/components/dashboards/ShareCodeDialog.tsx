import { useT } from '../../i18n';
import { copyText } from '../../utils/clipboard';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { toast } from '../ui/sonner';

interface ShareCodeDialogProps {
  code: string;
  onClose: () => void;
}

/** Shows a dashboard's text code to copy; it can also be selected by hand. */
export function ShareCodeDialog({ code, onClose }: ShareCodeDialogProps) {
  const t = useT();
  const copy = () => {
    copyText(code).then(
      () => toast.success(t('dashboards_code_copied')),
      () => toast.error(t('dashboards_code_copy_failed'))
    );
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('dashboards_code_title')}</DialogTitle>
          <DialogDescription>{t('dashboards_code_description')}</DialogDescription>
        </DialogHeader>
        <textarea
          readOnly
          value={code}
          rows={6}
          aria-label={t('dashboards_code_title')}
          onFocus={(e) => e.currentTarget.select()}
          className="w-full break-all rounded-md border border-input bg-background px-3 py-2 font-mono text-xs"
        />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('dashboards_close')}
          </Button>
          <Button type="button" onClick={copy}>
            {t('dashboards_copy')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

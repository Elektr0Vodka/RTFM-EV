import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { useT } from '../i18n';
import { LineOfSightPanel, type LosEndpoint } from './LineOfSightPanel';

interface LineOfSightDialogProps {
  open: boolean;
  onClose: () => void;
  a: LosEndpoint;
  b: LosEndpoint;
  radioFreqMhz?: number | null;
}

/** Line of sight between two fixed points (contact info, path modal). */
export function LineOfSightDialog({ open, onClose, a, b, radioFreqMhz }: LineOfSightDialogProps) {
  const t = useT();
  const name = (p: LosEndpoint, fallback: string) => p.label || fallback;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-full max-w-[95vw] sm:max-w-xl md:max-w-2xl max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>{t('los_title')}</DialogTitle>
          <DialogDescription>
            {t('los_dialog_description', {
              from: name(a, t('los_point_a')),
              to: name(b, t('los_point_b')),
            })}
          </DialogDescription>
        </DialogHeader>
        {open && <LineOfSightPanel a={a} b={b} radioFreqMhz={radioFreqMhz} shareable />}
      </DialogContent>
    </Dialog>
  );
}

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { lazy, Suspense } from 'react';
import { PageErrorBoundary } from '../components/PageErrorBoundary';
import { PaneSkeleton } from '../components/ui/skeleton';
import { useT } from '../i18n';
import type { LosEndpoint } from './LineOfSightPanel';

// The panel brings the profile chart (recharts); loaded when the dialog opens,
// not with the app (the path modal, which offers this dialog, is part of it).
const LineOfSightPanel = lazy(() =>
  import('./LineOfSightPanel').then((m) => ({ default: m.LineOfSightPanel }))
);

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
        {open && (
          <PageErrorBoundary resetKey="los">
            <Suspense fallback={<PaneSkeleton label={t('common_loading')} />}>
              <LineOfSightPanel a={a} b={b} radioFreqMhz={radioFreqMhz} shareable />
            </Suspense>
          </PageErrorBoundary>
        )}
      </DialogContent>
    </Dialog>
  );
}

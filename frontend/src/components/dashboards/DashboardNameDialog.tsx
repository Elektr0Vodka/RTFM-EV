import { useEffect, useId, useState, type FormEvent } from 'react';
import { useT } from '../../i18n';
import { DASHBOARD_NAME_MAX } from '../../lib/dashboards/shareFormat';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';

interface DashboardNameDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Label of the name field. */
  label: string;
  confirmLabel: string;
  /** Filled in each time the dialog opens. */
  initialName?: string;
  /** Gets the trimmed name, never empty and at most DASHBOARD_NAME_MAX characters. */
  onSubmit: (name: string) => void;
}

/** Ask for a dashboard name (New, Rename). Enter submits; the caller closes the dialog. */
export function DashboardNameDialog({
  open,
  onOpenChange,
  title,
  label,
  confirmLabel,
  initialName = '',
  onSubmit,
}: DashboardNameDialogProps) {
  const t = useT();
  const fieldId = useId();
  const [name, setName] = useState(initialName);

  useEffect(() => {
    if (open) setName(initialName);
  }, [open, initialName]);

  const trimmed = name.trim();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!trimmed) return;
    onSubmit(trimmed.slice(0, DASHBOARD_NAME_MAX));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined}>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <div className="space-y-1">
            <label htmlFor={fieldId} className="text-sm font-medium">
              {label}
            </label>
            <Input
              id={fieldId}
              value={name}
              maxLength={DASHBOARD_NAME_MAX}
              autoComplete="off"
              autoFocus
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('dashboards_cancel')}
            </Button>
            <Button type="submit" disabled={!trimmed}>
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

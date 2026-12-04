import { useState } from 'react';
import { useT } from '../i18n';
import type { ContactDeleteOptions } from '../types';
import { DEFAULT_DELETE_OPTIONS, DeleteScopeOptions } from './DeleteScopeOptions';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

interface DeleteContactDialogProps {
  open: boolean;
  contactName: string;
  onConfirm: (opts: ContactDeleteOptions) => void;
  onCancel: () => void;
}

/**
 * Asks how much to delete for one contact; replaces the old browser confirm().
 * Mount it per delete (the parent renders it only while a delete is pending), so
 * every delete starts from the safe default.
 */
export function DeleteContactDialog({
  open,
  contactName,
  onConfirm,
  onCancel,
}: DeleteContactDialogProps) {
  const t = useT();
  const [options, setOptions] = useState<ContactDeleteOptions>(DEFAULT_DELETE_OPTIONS);

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onCancel()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('delete_contact_title', { name: contactName })}</DialogTitle>
          <DialogDescription>{t('delete_contact_description')}</DialogDescription>
        </DialogHeader>
        <DeleteScopeOptions value={options} onChange={setOptions} />
        <DialogFooter className="gap-2">
          <Button type="button" variant="secondary" onClick={onCancel}>
            {t('common_cancel')}
          </Button>
          <Button type="button" variant="destructive" onClick={() => onConfirm(options)}>
            {t('common_delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

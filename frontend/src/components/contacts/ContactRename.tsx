// Local nickname for a contact: the dialog (Contact Manager rows, contact info
// header) and the small pencil button that opens it. The nickname is stored on
// the contact (contacts.nickname) and is display only: it is never sent over
// the air and adverts do not change it.
import { useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';

import { api } from '../../api';
import { useT } from '../../i18n';
import type { Contact } from '../../types';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Input } from '../ui/input';
import { toast } from '../ui/sonner';

const NICKNAME_MAX = 64;

export function ContactRenameDialog({
  contact,
  onClose,
  onSaved,
}: {
  /** The contact to rename; null keeps the dialog closed. */
  contact: Contact | null;
  onClose: () => void;
  /** After a successful save (the server also broadcasts the contact). */
  onSaved?: () => Promise<unknown> | void;
}) {
  const t = useT();
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setDraft(contact?.nickname ?? '');
  }, [contact]);
  if (!contact) return null;
  const save = async (value: string | null) => {
    setSaving(true);
    try {
      await api.updateContactAnnotations(contact.public_key, { nickname: value });
      await onSaved?.();
      onClose();
    } catch (err) {
      toast.error(t('contacts_page_rename_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t('contacts_page_rename_title')}</DialogTitle>
          <DialogDescription>{t('contacts_page_rename_desc')}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save(draft.trim() || null);
          }}
        >
          <p className="text-sm text-muted-foreground">
            {t('contacts_page_rename_advertised', {
              name: contact.name || t('contacts_page_no_advertised_name'),
            })}
          </p>
          <Input
            autoFocus
            value={draft}
            maxLength={NICKNAME_MAX}
            placeholder={contact.name ?? ''}
            aria-label={t('contacts_page_rename_label')}
            onChange={(e) => setDraft(e.target.value)}
          />
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              {t('common_cancel')}
            </Button>
            {contact.nickname && (
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={() => void save(null)}
              >
                {t('contacts_page_rename_clear')}
              </Button>
            )}
            <Button type="submit" disabled={saving}>
              {t('contacts_page_rename_save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Pencil button plus dialog, for a contact header. */
export function ContactRenameButton({ contact, label }: { contact: Contact; label: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        type="button"
        className="shrink-0 text-muted-foreground hover:text-foreground"
        aria-label={t('contacts_page_rename_row', { name: label })}
        title={t('contacts_page_rename_title')}
        onClick={() => setOpen(true)}
      >
        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
      </Button>
      <ContactRenameDialog contact={open ? contact : null} onClose={() => setOpen(false)} />
    </>
  );
}

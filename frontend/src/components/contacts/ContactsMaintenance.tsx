// Contacts page "Blocked and cleanup" dialog: the blocked keys and names with
// unblock, the bulk delete by date and the bulk name lookup. These used to sit
// in Settings > Contacts and channels; Settings now links here.
import { useState } from 'react';

import { api } from '../../api';
import { useT } from '../../i18n';
import type { Contact } from '../../types';
import { BulkDeleteContactsModal } from '../settings/BulkDeleteContactsModal';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { toast } from '../ui/sonner';

/**
 * Bulk "Resolve unnamed contacts" (plan 16 case (a)): asks the server to find
 * names for contacts known only by a full public key, newest first. It asks
 * the configured web lookups, nothing goes on air.
 */
function ResolveNamesBlock() {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const r = await api.resolveContactNames();
      const summary = t('settings_resolve_names_result', {
        checked: r.checked,
        resolved: r.resolved,
        not_found: r.not_found,
      });
      if (r.no_sources) {
        toast.info(`${summary} ${t('settings_resolve_names_no_sources')}`);
      } else {
        toast.success(summary);
      }
    } catch {
      toast.error(t('settings_resolve_names_failed'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{t('settings_resolve_names_label')}</h3>
      <p className="text-sm text-muted-foreground">{t('settings_resolve_names_desc')}</p>
      <Button variant="outline" className="w-full" disabled={busy} onClick={() => void run()}>
        {busy ? t('settings_resolve_names_busy') : t('settings_resolve_names_button')}
      </Button>
    </section>
  );
}

function BlockedList({
  blockedKeys,
  blockedNames,
  contacts,
  onUnblockKey,
  onUnblockName,
}: {
  blockedKeys: string[];
  blockedNames: string[];
  contacts: Contact[];
  onUnblockKey: (key: string) => void;
  onUnblockName: (name: string) => void;
}) {
  const t = useT();
  const nameByKey = new Map(contacts.map((c) => [c.public_key.toLowerCase(), c.name]));
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{t('settings_radioapp_blocked_contacts_heading')}</h3>
      <p className="text-sm text-muted-foreground">
        {t('settings_radioapp_blocked_contacts_desc')}
      </p>
      {blockedKeys.length === 0 && blockedNames.length === 0 ? (
        <p className="text-sm italic text-muted-foreground">
          {t('settings_radioapp_no_blocked_contacts')}
        </p>
      ) : (
        <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
          {blockedKeys.length > 0 && (
            <div>
              <span className="text-xs font-medium text-muted-foreground">
                {t('settings_radioapp_blocked_keys_label')}
              </span>
              <ul className="mt-1 space-y-1">
                {blockedKeys.map((key) => (
                  <li key={key} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 flex-1 truncate text-xs">
                      {nameByKey.get(key.toLowerCase()) && (
                        <span className="mr-2 text-sm">{nameByKey.get(key.toLowerCase())}</span>
                      )}
                      <span className="font-mono">{key}</span>
                    </span>
                    <Button
                      variant="ghost"
                      size="xs"
                      className="shrink-0 px-3"
                      onClick={() => onUnblockKey(key)}
                    >
                      {t('settings_radioapp_unblock_button')}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {blockedNames.length > 0 && (
            <div>
              <span className="text-xs font-medium text-muted-foreground">
                {t('settings_radioapp_blocked_names_label')}
              </span>
              <ul className="mt-1 space-y-1">
                {blockedNames.map((name) => (
                  <li key={name} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm">{name}</span>
                    <Button
                      variant="ghost"
                      size="xs"
                      className="shrink-0 px-3"
                      onClick={() => onUnblockName(name)}
                    >
                      {t('settings_radioapp_unblock_button')}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function ContactsMaintenanceDialog({
  open,
  onOpenChange,
  contacts,
  blockedKeys,
  blockedNames,
  onUnblockKey,
  onUnblockName,
  onContactsDeleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contacts: Contact[];
  blockedKeys: string[];
  blockedNames: string[];
  onUnblockKey: (key: string) => void;
  onUnblockName: (name: string) => void;
  onContactsDeleted: (keys: string[]) => void;
}) {
  const t = useT();
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent size="lg" className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('contacts_page_maintenance_title')}</DialogTitle>
            <DialogDescription>{t('contacts_page_maintenance_desc')}</DialogDescription>
          </DialogHeader>
          {/* min-w-0: full keys truncate instead of pushing Unblock out of view. */}
          <div className="min-w-0 space-y-6">
            <BlockedList
              blockedKeys={blockedKeys}
              blockedNames={blockedNames}
              contacts={contacts}
              onUnblockKey={onUnblockKey}
              onUnblockName={onUnblockName}
            />
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">
                {t('settings_radioapp_bulk_delete_heading')}
              </h3>
              <p className="text-sm text-muted-foreground">
                {t('settings_radioapp_bulk_delete_desc')}
              </p>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  onOpenChange(false);
                  setBulkDeleteOpen(true);
                }}
              >
                {t('settings_radioapp_open_bulk_delete_button')}
              </Button>
            </section>
            <ResolveNamesBlock />
          </div>
        </DialogContent>
      </Dialog>
      {/* Mounted only while open: closed, it still cost ~0.6 s per page render
          with 3000 contacts (measured in jsdom and the browser; cause inside
          the modal not tracked down), so every filter change was slow. */}
      {bulkDeleteOpen && (
        <BulkDeleteContactsModal
          open
          onClose={() => setBulkDeleteOpen(false)}
          contacts={contacts}
          onDeleted={onContactsDeleted}
        />
      )}
    </>
  );
}

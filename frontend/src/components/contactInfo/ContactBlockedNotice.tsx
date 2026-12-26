// Top of contact info for a blocked contact: says why it is blocked and lifts
// the block. Blocking is local to the app; nothing here is sent over RF.
import { useEffect, useRef, useState } from 'react';
import { ShieldBan } from 'lucide-react';

import { useT } from '../../i18n';
import type { Contact } from '../../types';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { nameListed } from '../../utils/meshNames';

export function ContactBlockedNotice({
  contact,
  blockedKeys,
  blockedNames,
  onToggleBlockedKey,
  onToggleBlockedName,
  className,
}: {
  contact: Contact;
  blockedKeys: string[];
  blockedNames: string[];
  onToggleBlockedKey?: (key: string) => void | Promise<void>;
  onToggleBlockedName?: (name: string) => void | Promise<void>;
  className?: string;
}) {
  const t = useT();
  const byKey = blockedKeys.includes(contact.public_key.toLowerCase());
  const byName = nameListed(blockedNames, contact.name);
  const blocked = byKey || byName;
  const [asked, setAsked] = useState(false);
  const doneRef = useRef<HTMLParagraphElement>(null);

  // The button goes away with the block, so focus moves to what replaces it.
  useEffect(() => {
    if (asked && !blocked) doneRef.current?.focus();
  }, [asked, blocked]);

  if (!blocked) {
    return asked ? (
      <p
        ref={doneRef}
        role="status"
        tabIndex={-1}
        className={cn('text-sm text-muted-foreground', className)}
      >
        {t('contact_blocked_lifted')}
      </p>
    ) : null;
  }

  const unblock = async () => {
    setAsked(true);
    // One after the other: each answer carries the whole settings document.
    if (byKey) await onToggleBlockedKey?.(contact.public_key);
    if (byName) await onToggleBlockedName?.(contact.name!);
  };
  const canUnblock = (!byKey || onToggleBlockedKey) && (!byName || onToggleBlockedName);
  const reason =
    byKey && byName
      ? t('contact_blocked_by_both', { name: contact.name! })
      : byKey
        ? t('contact_blocked_by_key')
        : t('contact_blocked_by_name', { name: contact.name! });

  return (
    <div
      data-testid="contact-blocked-notice"
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm',
        className
      )}
    >
      <ShieldBan className="h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
      <div className="min-w-0 flex-1 basis-48 break-words">
        <p className="font-medium">{reason}</p>
        <p className="text-xs text-muted-foreground">{t('contact_blocked_effect')}</p>
      </div>
      {canUnblock && (
        <Button type="button" variant="outline" size="sm" onClick={() => void unblock()}>
          {t('settings_radioapp_unblock_button')}
        </Button>
      )}
    </div>
  );
}

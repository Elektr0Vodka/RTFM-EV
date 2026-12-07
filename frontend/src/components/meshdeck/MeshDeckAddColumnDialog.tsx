import { useMemo, useState } from 'react';
import { Hash, MessageSquare, Search } from 'lucide-react';

import { useT } from '../../i18n';
import type { Channel, Contact, MeshDeckColumn, MeshDeckHide } from '../../types';
import { CONTACT_TYPE_ROOM } from '../../types';
import { MESHDECK_KEYWORD_MAX, newDeckColumnId } from '../../utils/meshDeck';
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
import { Label } from '../ui/label';
import { cn } from '@/lib/utils';

type Kind = MeshDeckColumn['kind'];

/** Contacts a DM/room column can follow: companions and rooms, most recently talked to first. */
const CONVERSATION_CONTACT_TYPES = new Set([1, CONTACT_TYPE_ROOM]);
const CONTACT_LIST_LIMIT = 60;

export interface MeshDeckAddColumnDialogProps {
  open: boolean;
  onClose: () => void;
  onAdd: (column: MeshDeckColumn) => void;
  channels: Channel[];
  contacts: Contact[];
  /** Hide filters a new column starts with (the chat's current ones). */
  defaultHide: MeshDeckHide[];
}

export function MeshDeckAddColumnDialog({
  open,
  onClose,
  onAdd,
  channels,
  contacts,
  defaultHide,
}: MeshDeckAddColumnDialogProps) {
  const t = useT();
  const [kind, setKind] = useState<Kind>('channel');
  const [channelKey, setChannelKey] = useState('');
  const [contactKey, setContactKey] = useState('');
  const [contactQuery, setContactQuery] = useState('');
  const [keyword, setKeyword] = useState('');
  const [keywordScope, setKeywordScope] = useState('');

  const sortedChannels = useMemo(
    () => [...channels].sort((a, b) => a.name.localeCompare(b.name)),
    [channels]
  );

  const contactOptions = useMemo(() => {
    const query = contactQuery.trim().toLowerCase();
    return contacts
      .filter((c) => CONVERSATION_CONTACT_TYPES.has(c.type))
      .filter(
        (c) =>
          !query ||
          (c.name ?? '').toLowerCase().includes(query) ||
          c.public_key.toLowerCase().startsWith(query)
      )
      .sort(
        (a, b) =>
          (b.last_contacted ?? 0) - (a.last_contacted ?? 0) ||
          (a.name ?? '').localeCompare(b.name ?? '')
      )
      .slice(0, CONTACT_LIST_LIMIT);
  }, [contacts, contactQuery]);

  const reset = () => {
    setKind('channel');
    setChannelKey('');
    setContactKey('');
    setContactQuery('');
    setKeyword('');
    setKeywordScope('');
  };

  const close = () => {
    reset();
    onClose();
  };

  const trimmedKeyword = keyword.trim();
  const canAdd =
    (kind === 'channel' && channelKey !== '') ||
    (kind === 'contact' && contactKey !== '') ||
    (kind === 'keyword' && trimmedKeyword !== '');

  const submit = () => {
    if (!canAdd) return;
    const filter = { sender: '', hide: [...defaultHide] };
    const id = newDeckColumnId();
    if (kind === 'channel') {
      onAdd({ id, kind, key: channelKey.toUpperCase(), keyword: null, filter, sort: 'newest' });
    } else if (kind === 'contact') {
      onAdd({ id, kind, key: contactKey.toLowerCase(), keyword: null, filter, sort: 'newest' });
    } else {
      onAdd({
        id,
        kind,
        key: keywordScope ? keywordScope.toUpperCase() : null,
        keyword: trimmedKeyword,
        filter,
        sort: 'newest',
      });
    }
    close();
  };

  const kinds: { value: Kind; label: string; icon: typeof Hash }[] = [
    { value: 'channel', label: t('meshdeck_kind_channel'), icon: Hash },
    { value: 'contact', label: t('meshdeck_kind_contact'), icon: MessageSquare },
    { value: 'keyword', label: t('meshdeck_kind_keyword'), icon: Search },
  ];

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('meshdeck_add_column')}</DialogTitle>
          <DialogDescription>{t('meshdeck_add_column_desc')}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div role="radiogroup" aria-label={t('meshdeck_kind_label')} className="flex gap-1.5">
            {kinds.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={kind === value}
                onClick={() => setKind(value)}
                className={cn(
                  'flex flex-1 items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-sm transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                  kind === value
                    ? 'border-primary bg-primary/15 text-foreground'
                    : 'border-border text-muted-foreground hover:bg-accent'
                )}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          {kind === 'channel' && (
            <div className="space-y-1">
              <Label htmlFor="meshdeck-channel">{t('meshdeck_pick_channel')}</Label>
              <select
                id="meshdeck-channel"
                className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm"
                value={channelKey}
                onChange={(e) => setChannelKey(e.target.value)}
              >
                <option value="">{t('meshdeck_pick_channel_placeholder')}</option>
                {sortedChannels.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {kind === 'contact' && (
            <div className="space-y-1">
              <Label htmlFor="meshdeck-contact-search">{t('meshdeck_pick_contact')}</Label>
              <Input
                id="meshdeck-contact-search"
                value={contactQuery}
                onChange={(e) => setContactQuery(e.target.value)}
                placeholder={t('meshdeck_pick_contact_placeholder')}
                autoComplete="off"
              />
              <div
                role="radiogroup"
                aria-label={t('meshdeck_pick_contact')}
                className="max-h-56 overflow-y-auto rounded-md border border-border"
              >
                {contactOptions.length === 0 && (
                  <p className="p-3 text-sm text-muted-foreground">{t('meshdeck_no_contacts')}</p>
                )}
                {contactOptions.map((c) => (
                  <button
                    key={c.public_key}
                    type="button"
                    role="radio"
                    aria-checked={contactKey === c.public_key}
                    onClick={() => setContactKey(c.public_key)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline-hidden focus-visible:bg-accent',
                      contactKey === c.public_key && 'bg-primary/15'
                    )}
                  >
                    <span className="truncate">{c.name || c.public_key.slice(0, 12)}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {c.type === CONTACT_TYPE_ROOM ? t('common_room') : t('common_client')}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {kind === 'keyword' && (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="meshdeck-keyword">{t('meshdeck_keyword_label')}</Label>
                <Input
                  id="meshdeck-keyword"
                  value={keyword}
                  maxLength={MESHDECK_KEYWORD_MAX}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={t('meshdeck_keyword_placeholder')}
                  autoComplete="off"
                />
                <p className="text-xs text-muted-foreground">{t('meshdeck_keyword_hint')}</p>
              </div>
              <div className="space-y-1">
                <Label htmlFor="meshdeck-keyword-scope">{t('meshdeck_keyword_scope')}</Label>
                <select
                  id="meshdeck-keyword-scope"
                  className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm"
                  value={keywordScope}
                  onChange={(e) => setKeywordScope(e.target.value)}
                >
                  <option value="">{t('meshdeck_whole_mesh')}</option>
                  {sortedChannels.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              {t('common_cancel')}
            </Button>
            <Button type="submit" disabled={!canAdd}>
              {t('meshdeck_add')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

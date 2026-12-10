import { useState } from 'react';
import {
  Bookmark,
  BookmarkMinus,
  Bot,
  Languages,
  Mail,
  NotebookPen,
  Reply,
  RotateCcw,
  ShieldAlert,
  Share2,
  ShieldCheck,
  SmilePlus,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import { useT } from '../i18n';
import { Textarea } from './ui/textarea';

// Same quick set other MeshCore clients lead with; one tap sends the reaction.
const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '👏', '🔥'];

/** Longest bookmark note the server accepts (BOOKMARK_NOTE_MAX_LENGTH). */
export const BOOKMARK_NOTE_MAX_LENGTH = 500;

/**
 * Hover actions for a chat message: react, reply, retry a failed DM, mark unread,
 * bookmark (with a note), tell Spam Guard it is (not) spam, translate, or delete.
 */
export function MessageRowActions({
  onReact,
  onReply,
  onRetry,
  onMarkUnread,
  bookmarked = false,
  bookmarkNote = null,
  onToggleBookmark,
  onSaveBookmarkNote,
  onMarkSpam,
  onNotSpam,
  onAddToBotList,
  onNotABot,
  onAddToKnown,
  onShare,
  onTranslate,
  translationShown = false,
  onDelete,
  touch = false,
  alignEnd = false,
  className,
}: {
  onReact?: (emoji: string) => void;
  onReply?: () => void;
  /** Only passed for a failed outgoing DM. Sends a new copy, so it transmits. */
  onRetry?: () => void | Promise<void>;
  onMarkUnread?: () => void;
  /** Whether the message is bookmarked; picks the bookmark button's action. */
  bookmarked?: boolean;
  bookmarkNote?: string | null;
  /** Bookmark the message, or remove its bookmark. Local only. */
  onToggleBookmark?: () => void;
  /** Save the bookmark note (null clears it). Only offered while bookmarked. */
  onSaveBookmarkNote?: (note: string | null) => void;
  /** Spam Guard feedback: blocks this text and flags the message. */
  onMarkSpam?: () => void;
  /** Spam Guard feedback: trusts the sender and clears the flag. */
  onNotSpam?: () => void;
  /** Bot lists: put this sender on one of the user's own lists. */
  onAddToBotList?: () => void;
  /** Bot lists: never treat this sender name as a bot. */
  onNotABot?: () => void;
  /** Spam Guard: add this sender to Known people. */
  onAddToKnown?: () => void;
  /** Share an image of how the message travelled (only for messages with paths). */
  onShare?: () => void;
  /** Translate: show the message's machine translation, or hide it again. Local only. */
  onTranslate?: () => void;
  /** Whether the translation is shown; picks the translate button's label. */
  translationShown?: boolean;
  onDelete?: () => void;
  /**
   * Phone in portrait (see useIsNarrowTouch): always shown, bigger tap
   * targets, and the icons wrap onto a second line instead of widening the row.
   */
  touch?: boolean;
  /** Open the quick-reaction picker from the right edge (sent messages). */
  alignEnd?: boolean;
  className?: string;
}) {
  const t = useT();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');

  if (
    !onReact &&
    !onReply &&
    !onRetry &&
    !onMarkUnread &&
    !onToggleBookmark &&
    !onMarkSpam &&
    !onNotSpam &&
    !onAddToBotList &&
    !onNotABot &&
    !onAddToKnown &&
    !onShare &&
    !onTranslate &&
    !onDelete
  )
    return null;

  const buttonClass =
    (touch ? 'rounded-md p-2' : 'rounded p-1') +
    ' text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring';

  const iconClass = touch ? 'h-4 w-4' : 'h-3.5 w-3.5';

  return (
    <div
      className={cn(
        touch
          ? 'relative flex flex-wrap items-center gap-1'
          : 'relative flex items-center gap-0.5 self-center px-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100',
        className
      )}
    >
      {onReact && (
        <button
          type="button"
          className={buttonClass}
          aria-label={t('chat_react_action')}
          title={t('chat_react_action')}
          aria-expanded={pickerOpen}
          onClick={() => setPickerOpen((open) => !open)}
        >
          <SmilePlus className={iconClass} aria-hidden="true" />
        </button>
      )}
      {onRetry && (
        <button
          type="button"
          className={buttonClass}
          aria-label={t('chat_retry_action')}
          title={t('chat_retry_action')}
          disabled={retrying}
          onClick={async () => {
            setRetrying(true);
            try {
              await onRetry();
            } finally {
              setRetrying(false);
            }
          }}
        >
          <RotateCcw className={iconClass} aria-hidden="true" />
        </button>
      )}
      {onReply && (
        <button
          type="button"
          className={buttonClass}
          aria-label={t('chat_reply_action')}
          title={t('chat_reply_action')}
          onClick={onReply}
        >
          <Reply className={iconClass} aria-hidden="true" />
        </button>
      )}
      {onMarkUnread && (
        <button
          type="button"
          className={buttonClass}
          aria-label={t('chat_mark_unread_action')}
          title={t('chat_mark_unread_action')}
          onClick={onMarkUnread}
        >
          <Mail className={iconClass} aria-hidden="true" />
        </button>
      )}
      {onToggleBookmark && (
        <button
          type="button"
          className={buttonClass}
          aria-label={t(bookmarked ? 'chat_remove_bookmark_action' : 'chat_bookmark_action')}
          title={t(bookmarked ? 'chat_remove_bookmark_action' : 'chat_bookmark_action')}
          onClick={onToggleBookmark}
        >
          {bookmarked ? (
            <BookmarkMinus className={iconClass} aria-hidden="true" />
          ) : (
            <Bookmark className={iconClass} aria-hidden="true" />
          )}
        </button>
      )}
      {bookmarked && onSaveBookmarkNote && (
        <button
          type="button"
          className={buttonClass}
          aria-label={t('chat_bookmark_note_action')}
          title={t('chat_bookmark_note_action')}
          aria-expanded={noteOpen}
          onClick={() => {
            setNoteDraft(bookmarkNote ?? '');
            setNoteOpen((open) => !open);
          }}
        >
          <NotebookPen className={iconClass} aria-hidden="true" />
        </button>
      )}
      {onMarkSpam && (
        <button
          type="button"
          className={buttonClass}
          aria-label={t('chat_mark_spam_action')}
          title={t('chat_mark_spam_action')}
          onClick={onMarkSpam}
        >
          <ShieldAlert className={iconClass} aria-hidden="true" />
        </button>
      )}
      {onNotSpam && (
        <button
          type="button"
          className={buttonClass}
          aria-label={t('chat_not_spam_action')}
          title={t('chat_not_spam_action')}
          onClick={onNotSpam}
        >
          <ShieldCheck className={iconClass} aria-hidden="true" />
        </button>
      )}
      {onAddToBotList && (
        <button
          type="button"
          className={buttonClass}
          aria-label={t('chat_add_to_bot_list_action')}
          title={t('chat_add_to_bot_list_action')}
          onClick={onAddToBotList}
        >
          <Bot className={iconClass} aria-hidden="true" />
        </button>
      )}
      {onNotABot && (
        <button
          type="button"
          className={buttonClass}
          aria-label={t('chat_not_a_bot_action')}
          title={t('chat_not_a_bot_action')}
          onClick={onNotABot}
        >
          <UserCheck className={iconClass} aria-hidden="true" />
        </button>
      )}
      {onAddToKnown && (
        <button
          type="button"
          className={buttonClass}
          aria-label={t('chat_add_to_known_action')}
          title={t('chat_add_to_known_action')}
          onClick={onAddToKnown}
        >
          <UserPlus className={iconClass} aria-hidden="true" />
        </button>
      )}
      {onShare && (
        <button
          type="button"
          className={buttonClass}
          aria-label={t('share_message_title')}
          title={t('share_message_title')}
          onClick={onShare}
        >
          <Share2 className={iconClass} aria-hidden="true" />
        </button>
      )}
      {onTranslate && (
        <button
          type="button"
          className={buttonClass}
          aria-label={t(translationShown ? 'chat_translate_hide_action' : 'chat_translate_action')}
          title={t(translationShown ? 'chat_translate_hide_action' : 'chat_translate_action')}
          aria-pressed={translationShown}
          onClick={onTranslate}
        >
          <Languages className={iconClass} aria-hidden="true" />
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          // On a phone the strip is always shown: keep delete apart from its neighbour.
          className={cn(
            buttonClass,
            'hover:bg-destructive/10 hover:text-destructive',
            touch && 'ml-6'
          )}
          aria-label={t('chat_delete_message_action')}
          title={t('chat_delete_message_action')}
          onClick={onDelete}
        >
          <Trash2 className={iconClass} aria-hidden="true" />
        </button>
      )}
      {noteOpen && bookmarked && onSaveBookmarkNote && (
        <form
          className={cn(
            'absolute bottom-full z-20 mb-1 flex w-64 flex-col gap-1.5 rounded-md border border-border bg-popover p-2 shadow-md',
            // Under a received message on a phone the strip starts at the left edge.
            touch && !alignEnd ? 'left-0' : 'right-0'
          )}
          onSubmit={(event) => {
            event.preventDefault();
            setNoteOpen(false);
            onSaveBookmarkNote(noteDraft.trim() || null);
          }}
        >
          <Textarea
            fieldSize="xs"
            className="min-h-16 resize-y text-[0.8125rem]"
            aria-label={t('chat_bookmark_note_label')}
            placeholder={t('chat_bookmark_note_placeholder')}
            maxLength={BOOKMARK_NOTE_MAX_LENGTH}
            value={noteDraft}
            autoFocus
            onChange={(event) => setNoteDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setNoteOpen(false);
            }}
          />
          <div className="flex justify-end gap-1">
            <button
              type="button"
              className="rounded px-2 py-0.5 text-xs hover:bg-accent"
              onClick={() => setNoteOpen(false)}
            >
              {t('common_cancel')}
            </button>
            <button
              type="submit"
              className="rounded bg-primary px-2 py-0.5 text-xs text-primary-foreground hover:bg-primary/90"
            >
              {t('chat_bookmark_note_save')}
            </button>
          </div>
        </form>
      )}
      {pickerOpen && onReact && (
        <div
          className={cn(
            'absolute bottom-full z-20 mb-1 flex gap-0.5 rounded-full border border-border bg-card px-1.5 py-1 shadow-md',
            alignEnd && 'right-0'
          )}
        >
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="rounded-full px-1 text-lg leading-none hover:bg-accent"
              aria-label={t('chat_react_with', { emoji })}
              onClick={() => {
                setPickerOpen(false);
                onReact(emoji);
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

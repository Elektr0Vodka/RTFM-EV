import type { Message } from '../../types';
import { parseSenderFromText } from '../../utils/messageParser';
import { handleKeyboardActivate } from '../../utils/a11y';
import { type ReplyAnchor } from '../../utils/chatMarkup';
import { cn } from '@/lib/utils';
import { useT } from '../../i18n';

// The exact reply anchor of a message (reply_to_id), with the quoted text the
// server read alongside it (channel rows lose their "Sender: " prefix).
export function replyAnchorOf(msg: Message): ReplyAnchor | null {
  if (msg.reply_to_id == null) return null;
  if (msg.reply_to_text == null) return { id: msg.reply_to_id, text: null, sender: null };
  const parsed =
    msg.type === 'CHAN'
      ? parseSenderFromText(msg.reply_to_text)
      : { sender: null, content: msg.reply_to_text };
  return { id: msg.reply_to_id, text: parsed.content, sender: parsed.sender };
}

// Quote above a reply: a quote reply's quoted message (or its fragment when the
// message is not found) and an MCOimg picture's reply_to name. A found message
// is a button that jumps to it.
export function ReplyQuote({
  name,
  text,
  found,
  onJump,
}: {
  name: string;
  text?: string;
  found?: boolean;
  onJump?: () => void;
}) {
  const t = useT();
  const content = (
    <>
      <span className="block text-xs font-medium text-muted-foreground">@{name}</span>
      {text && (
        <span className="block line-clamp-2 text-xs text-foreground/80 wrap-break-word">
          {text}
        </span>
      )}
      {found === false && (
        <span className="block text-tiny italic text-muted-foreground">
          {t('chat_quote_not_found')}
        </span>
      )}
    </>
  );
  const className =
    'mb-1 block max-w-full rounded-r border-l-2 border-primary/60 bg-muted/40 px-2 py-0.5 text-left';
  if (found && onJump) {
    return (
      <span
        className={cn(className, 'cursor-pointer hover:bg-muted/70')}
        role="button"
        tabIndex={0}
        onKeyDown={handleKeyboardActivate}
        onClick={(e) => {
          e.stopPropagation();
          onJump();
        }}
        title={t('chat_quote_jump')}
        data-testid="reply-quote"
      >
        {content}
      </span>
    );
  }
  return (
    <span className={className} data-testid="reply-quote">
      {content}
    </span>
  );
}
